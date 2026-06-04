import sqlite3
import threading
import time
import queue
from datetime import datetime, timezone
from typing import List, Dict, Optional, Tuple

DB_PATH = "firewall.db"

BATCH_SIZE = 100
FLUSH_INTERVAL = 5.0


class AsyncBatchWriter:
    def __init__(self, store: 'LogStore'):
        self.store = store
        self._buffer: List[Tuple[int, str, int, float, str]] = []
        self._lock = threading.Lock()
        self._last_flush = time.time()
        self._running = True
        self._thread = threading.Thread(target=self._flush_loop, daemon=True)
        self._thread.start()
        self.pending_count = 0
        self.total_written = 0
        self.total_batches = 0

    def enqueue(self, pid: int, syscall: str, syscall_id: int, timestamp: float, comm: str):
        with self._lock:
            self._buffer.append((pid, syscall, syscall_id, timestamp, comm))
            self.pending_count = len(self._buffer)

    def _flush_loop(self):
        while self._running:
            try:
                now = time.time()
                with self._lock:
                    should_flush = (
                        len(self._buffer) >= BATCH_SIZE or
                        (len(self._buffer) > 0 and (now - self._last_flush) >= FLUSH_INTERVAL)
                    )
                    if should_flush:
                        batch = self._buffer
                        self._buffer = []
                        self._last_flush = now
                        self.pending_count = 0
                    else:
                        batch = []

                if batch:
                    self._write_batch(batch)
                    self.total_written += len(batch)
                    self.total_batches += 1
            except Exception as e:
                import logging
                logging.error(f"Batch writer error: {e}")
            time.sleep(0.5)

    def _write_batch(self, batch: List[Tuple[int, str, int, float, str]]):
        by_day: Dict[str, List[Tuple]] = {}
        for pid, syscall, syscall_id, timestamp, comm in batch:
            day_key = datetime.fromtimestamp(timestamp, tz=timezone.utc).strftime('%Y%m%d')
            if day_key not in by_day:
                by_day[day_key] = []
            by_day[day_key].append((pid, syscall, syscall_id, timestamp, comm))

        for day_key, records in by_day.items():
            table_name = f"violations_{day_key}"
            self.store._ensure_violations_table(table_name)
            cursor = self.store.conn.cursor()
            cursor.executemany(
                f'''INSERT INTO {table_name} (pid, syscall, syscall_id, timestamp, comm)
                   VALUES (?, ?, ?, ?, ?)''',
                records
            )
            self.store.conn.commit()

    def flush(self):
        with self._lock:
            if not self._buffer:
                return
            batch = self._buffer
            self._buffer = []
            self._last_flush = time.time()
            self.pending_count = 0

        if batch:
            self._write_batch(batch)
            self.total_written += len(batch)
            self.total_batches += 1

    def stop(self):
        self._running = False
        self.flush()
        self._thread.join(timeout=10)


class LogStore:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls):
        with cls._lock:
            if cls._instance is None:
                cls._instance = super().__new__(cls)
                cls._instance._init_db()
            return cls._instance

    def _init_db(self):
        self.conn = sqlite3.connect(DB_PATH, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute('PRAGMA journal_mode=WAL')
        self.conn.execute('PRAGMA synchronous=NORMAL')
        self.conn.execute('PRAGMA cache_size=-64000')
        self._violations_tables: set = set()
        self._tables_lock = threading.Lock()
        self._create_tables()
        self._discover_violations_tables()
        self.batch_writer = AsyncBatchWriter(self)

    def _create_tables(self):
        cursor = self.conn.cursor()
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS whitelist (
                pid INTEGER NOT NULL,
                syscall TEXT NOT NULL,
                created_at REAL NOT NULL,
                PRIMARY KEY (pid, syscall)
            )
        ''')
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS exemptions (
                pid INTEGER NOT NULL,
                syscall TEXT NOT NULL,
                syscall_id INTEGER NOT NULL,
                expires_at REAL NOT NULL,
                created_at REAL NOT NULL,
                PRIMARY KEY (pid, syscall)
            )
        ''')
        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_exemptions_expires ON exemptions(expires_at)
        ''')
        self.conn.commit()

    def _ensure_violations_table(self, table_name: str):
        with self._tables_lock:
            if table_name in self._violations_tables:
                return
        cursor = self.conn.cursor()
        cursor.execute(f'''
            CREATE TABLE IF NOT EXISTS {table_name} (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pid INTEGER NOT NULL,
                syscall TEXT NOT NULL,
                syscall_id INTEGER NOT NULL,
                timestamp REAL NOT NULL,
                comm TEXT NOT NULL
            )
        ''')
        cursor.execute(f'''
            CREATE INDEX IF NOT EXISTS idx_{table_name}_pid ON {table_name}(pid)
        ''')
        cursor.execute(f'''
            CREATE INDEX IF NOT EXISTS idx_{table_name}_ts ON {table_name}(timestamp)
        ''')
        self.conn.commit()
        with self._tables_lock:
            self._violations_tables.add(table_name)

    def _discover_violations_tables(self):
        cursor = self.conn.cursor()
        cursor.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'violations_%'"
        )
        with self._tables_lock:
            for row in cursor.fetchall():
                self._violations_tables.add(row['name'])

    def _get_tables_for_range(self, start_time: Optional[float] = None, end_time: Optional[float] = None) -> List[str]:
        with self._tables_lock:
            all_tables = sorted(self._violations_tables)

        if not all_tables:
            return []

        if start_time is None and end_time is None:
            return all_tables

        start_day = datetime.fromtimestamp(start_time, tz=timezone.utc).strftime('%Y%m%d') if start_time else None
        end_day = datetime.fromtimestamp(end_time, tz=timezone.utc).strftime('%Y%m%d') if end_time else None

        result = []
        for t in all_tables:
            day_str = t.replace('violations_', '')
            if len(day_str) != 8 or not day_str.isdigit():
                continue
            if start_day and day_str < start_day:
                continue
            if end_day and day_str > end_day:
                continue
            result.append(t)

        return result if result else all_tables

    def set_whitelist(self, pid: int, syscalls: List[str]) -> None:
        cursor = self.conn.cursor()
        cursor.execute('DELETE FROM whitelist WHERE pid = ?', (pid,))
        now = time.time()
        for syscall in syscalls:
            cursor.execute(
                'INSERT OR REPLACE INTO whitelist (pid, syscall, created_at) VALUES (?, ?, ?)',
                (pid, syscall, now)
            )
        self.conn.commit()

    def get_whitelist(self, pid: int) -> List[str]:
        cursor = self.conn.cursor()
        cursor.execute('SELECT syscall FROM whitelist WHERE pid = ?', (pid,))
        rows = cursor.fetchall()
        return [row['syscall'] for row in rows]

    def get_all_whitelists(self) -> Dict[int, List[str]]:
        cursor = self.conn.cursor()
        cursor.execute('SELECT pid, syscall FROM whitelist ORDER BY pid, syscall')
        rows = cursor.fetchall()
        result = {}
        for row in rows:
            pid = row['pid']
            if pid not in result:
                result[pid] = []
            result[pid].append(row['syscall'])
        return result

    def log_violation(self, pid: int, syscall: str, syscall_id: int, comm: str) -> None:
        timestamp = time.time()
        self.batch_writer.enqueue(pid, syscall, syscall_id, timestamp, comm)

    def log_violation_sync(self, pid: int, syscall: str, syscall_id: int, comm: str, timestamp: Optional[float] = None) -> None:
        ts = timestamp or time.time()
        day_key = datetime.fromtimestamp(ts, tz=timezone.utc).strftime('%Y%m%d')
        table_name = f"violations_{day_key}"
        self._ensure_violations_table(table_name)
        cursor = self.conn.cursor()
        cursor.execute(
            f'''INSERT INTO {table_name} (pid, syscall, syscall_id, timestamp, comm)
               VALUES (?, ?, ?, ?, ?)''',
            (pid, syscall, syscall_id, ts, comm)
        )
        self.conn.commit()

    def get_violations(
        self,
        pid: Optional[int] = None,
        limit: int = 1000,
        start_time: Optional[float] = None,
        end_time: Optional[float] = None
    ) -> List[Dict]:
        tables = self._get_tables_for_range(start_time, end_time)
        if not tables:
            return []

        all_results = []
        cursor = self.conn.cursor()

        for table in tables:
            conditions = []
            params = []

            if pid is not None:
                conditions.append("pid = ?")
                params.append(pid)
            if start_time is not None:
                conditions.append("timestamp >= ?")
                params.append(start_time)
            if end_time is not None:
                conditions.append("timestamp <= ?")
                params.append(end_time)

            where = " AND ".join(conditions) if conditions else "1=1"
            query = f"SELECT * FROM {table} WHERE {where} ORDER BY timestamp DESC LIMIT ?"
            params.append(limit)

            try:
                cursor.execute(query, params)
                all_results.extend([dict(row) for row in cursor.fetchall()])
            except sqlite3.OperationalError:
                continue

        all_results.sort(key=lambda x: x['timestamp'], reverse=True)
        return all_results[:limit]

    def get_violation_stats(
        self,
        pid: Optional[int] = None,
        start_time: Optional[float] = None,
        end_time: Optional[float] = None
    ) -> Dict:
        tables = self._get_tables_for_range(start_time, end_time)
        if not tables:
            return {'total': 0, 'by_syscall': {}, 'by_hour': {}, 'pids_affected': 0}

        cursor = self.conn.cursor()
        by_syscall: Dict[str, int] = {}
        by_hour: Dict[str, int] = {}
        total = 0
        all_pids: set = set()

        for table in tables:
            conditions = []
            params = []

            if pid is not None:
                conditions.append("pid = ?")
                params.append(pid)
            if start_time is not None:
                conditions.append("timestamp >= ?")
                params.append(start_time)
            if end_time is not None:
                conditions.append("timestamp <= ?")
                params.append(end_time)

            where = " AND ".join(conditions) if conditions else "1=1"

            try:
                cursor.execute(
                    f"SELECT syscall, COUNT(*) as count FROM {table} WHERE {where} GROUP BY syscall",
                    params
                )
                for row in cursor.fetchall():
                    sc = row['syscall']
                    by_syscall[sc] = by_syscall.get(sc, 0) + row['count']
                    total += row['count']

                cursor.execute(
                    f"""SELECT strftime('%Y-%m-%d %H:00:00', timestamp, 'unixepoch') as hour,
                               COUNT(*) as count
                        FROM {table} WHERE {where}
                        GROUP BY hour ORDER BY hour DESC LIMIT 24""",
                    params
                )
                for row in cursor.fetchall():
                    h = row['hour']
                    by_hour[h] = by_hour.get(h, 0) + row['count']

                cursor.execute(
                    f"SELECT COUNT(DISTINCT pid) as pids FROM {table} WHERE {where}",
                    params
                )
                pids_row = cursor.fetchone()
                if pids_row:
                    all_pids.add(pids_row['pids'])
            except sqlite3.OperationalError:
                continue

        sorted_syscall = dict(sorted(by_syscall.items(), key=lambda x: x[1], reverse=True))
        sorted_hour = dict(sorted(by_hour.items(), reverse=True)[:24])

        return {
            'total': total,
            'by_syscall': sorted_syscall,
            'by_hour': sorted_hour,
            'pids_affected': len(all_pids) if pid is None else (1 if pid in all_pids else 0)
        }

    def clear_violations(self, pid: Optional[int] = None, start_time: Optional[float] = None, end_time: Optional[float] = None) -> int:
        tables = self._get_tables_for_range(start_time, end_time)
        if not tables:
            return 0

        cursor = self.conn.cursor()
        total_deleted = 0

        for table in tables:
            conditions = []
            params = []

            if pid is not None:
                conditions.append("pid = ?")
                params.append(pid)
            if start_time is not None:
                conditions.append("timestamp >= ?")
                params.append(start_time)
            if end_time is not None:
                conditions.append("timestamp <= ?")
                params.append(end_time)

            where = " AND ".join(conditions) if conditions else "1=1"

            try:
                cursor.execute(f"SELECT COUNT(*) as c FROM {table} WHERE {where}", params)
                count = cursor.fetchone()['c']
                cursor.execute(f"DELETE FROM {table} WHERE {where}", params)
                total_deleted += count
            except sqlite3.OperationalError:
                continue

        self.conn.commit()
        return total_deleted

    def drop_old_partitions(self, keep_days: int = 30) -> int:
        cutoff = datetime.now(tz=timezone.utc)
        cutoff_day = cutoff.strftime('%Y%m%d')

        with self._tables_lock:
            to_drop = []
            for t in self._violations_tables:
                day_str = t.replace('violations_', '')
                if len(day_str) == 8 and day_str.isdigit():
                    days_diff = (int(cutoff_day) - int(day_str))
                    if days_diff > keep_days:
                        to_drop.append(t)

        cursor = self.conn.cursor()
        for table in to_drop:
            try:
                cursor.execute(f"DROP TABLE IF EXISTS {table}")
                with self._tables_lock:
                    self._violations_tables.discard(table)
            except sqlite3.OperationalError:
                pass

        self.conn.commit()
        return len(to_drop)

    def add_exemption(self, pid: int, syscall: str, syscall_id: int, duration_seconds: int = 60) -> Dict:
        cursor = self.conn.cursor()
        now = time.time()
        expires_at = now + duration_seconds
        cursor.execute(
            '''INSERT OR REPLACE INTO exemptions
               (pid, syscall, syscall_id, expires_at, created_at)
               VALUES (?, ?, ?, ?, ?)''',
            (pid, syscall, syscall_id, expires_at, now)
        )
        self.conn.commit()
        return {
            'pid': pid,
            'syscall': syscall,
            'syscall_id': syscall_id,
            'expires_at': expires_at,
            'duration_seconds': duration_seconds
        }

    def remove_exemption(self, pid: int, syscall: str) -> None:
        cursor = self.conn.cursor()
        cursor.execute(
            'DELETE FROM exemptions WHERE pid = ? AND syscall = ?',
            (pid, syscall)
        )
        self.conn.commit()

    def get_exemption(self, pid: int, syscall: str) -> Optional[Dict]:
        cursor = self.conn.cursor()
        now = time.time()
        cursor.execute(
            '''SELECT * FROM exemptions
               WHERE pid = ? AND syscall = ? AND expires_at > ?''',
            (pid, syscall, now)
        )
        row = cursor.fetchone()
        return dict(row) if row else None

    def get_active_exemptions(self, pid: Optional[int] = None) -> List[Dict]:
        cursor = self.conn.cursor()
        now = time.time()
        if pid is not None:
            cursor.execute(
                '''SELECT * FROM exemptions WHERE pid = ? AND expires_at > ?
                   ORDER BY expires_at ASC''',
                (pid, now)
            )
        else:
            cursor.execute(
                '''SELECT * FROM exemptions WHERE expires_at > ?
                   ORDER BY expires_at ASC''',
                (now,)
            )
        return [dict(row) for row in cursor.fetchall()]

    def cleanup_expired_exemptions(self) -> List[Dict]:
        cursor = self.conn.cursor()
        now = time.time()
        cursor.execute(
            'SELECT * FROM exemptions WHERE expires_at <= ?',
            (now,)
        )
        expired = [dict(row) for row in cursor.fetchall()]
        if expired:
            cursor.execute('DELETE FROM exemptions WHERE expires_at <= ?', (now,))
            self.conn.commit()
        return expired

    def get_batch_stats(self) -> Dict:
        bw = self.batch_writer
        return {
            'pending_count': bw.pending_count,
            'total_written': bw.total_written,
            'total_batches': bw.total_batches,
            'partitions': len(self._violations_tables)
        }

    def close(self):
        self.batch_writer.stop()
        self.conn.close()
