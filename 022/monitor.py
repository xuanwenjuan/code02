#!/usr/bin/env python3
import argparse
import ctypes
import logging
import signal
import sys
import time
from collections import defaultdict
from typing import Dict, List

from bcc import BPF

from log_store import LogStore
from api import start_api, set_whitelist_callback, set_exemption_callbacks

BPF_PROGRAM = r"""
#include <uapi/linux/ptrace.h>
#include <linux/sched.h>

#define EPERM 1

struct event {
    u32 pid;
    u32 syscall_id;
    char comm[TASK_COMM_LEN];
};

BPF_HASH(monitored_pids, u32, u64);
BPF_HASH(whitelists, u64, u8);
BPF_HASH(exemptions, u64, u64);
BPF_PERF_OUTPUT(events);

static inline u64 make_key(u32 pid, u32 syscall_id) {
    return ((u64)pid << 32) | syscall_id;
}

TRACEPOINT_PROBE(raw_syscalls, sys_enter) {
    u32 pid = bpf_get_current_pid_tgid() >> 32;
    u64 *monitored = monitored_pids.lookup(&pid);

    if (!monitored) {
        return 0;
    }

    struct pt_regs *ctx = (struct pt_regs *)args->regs;
    u32 syscall_id = ctx->ax;

    u64 key = make_key(pid, syscall_id);
    u8 *allowed = whitelists.lookup(&key);

    if (allowed) {
        return 0;
    }

    u64 *expires_at = exemptions.lookup(&key);
    if (expires_at) {
        u64 now_ns = bpf_ktime_get_ns();
        if (*expires_at > now_ns) {
            return 0;
        }
    }

    struct event e = {};
    e.pid = pid;
    e.syscall_id = syscall_id;
    bpf_get_current_comm(&e.comm, sizeof(e.comm));
    events.perf_submit(ctx, &e, sizeof(e));

    bpf_override_return(ctx, -EPERM);

    return 0;
}
"""

SYSCALL_TABLE = {
    0: 'read', 1: 'write', 2: 'open', 3: 'close', 4: 'stat', 5: 'fstat', 6: 'lstat',
    7: 'poll', 8: 'lseek', 9: 'mmap', 10: 'mprotect', 11: 'munmap', 12: 'brk',
    13: 'rt_sigaction', 14: 'rt_sigprocmask', 15: 'rt_sigreturn', 16: 'ioctl',
    17: 'pread64', 18: 'pwrite64', 19: 'readv', 20: 'writev', 21: 'access',
    22: 'pipe', 23: 'select', 24: 'sched_yield', 25: 'mremap', 26: 'msync',
    27: 'mincore', 28: 'madvise', 29: 'shmget', 30: 'shmat', 31: 'shmctl',
    32: 'dup', 33: 'dup2', 34: 'pause', 35: 'nanosleep', 36: 'getitimer',
    37: 'alarm', 38: 'setitimer', 39: 'getpid', 40: 'sendfile', 41: 'socket',
    42: 'connect', 43: 'accept', 44: 'sendto', 45: 'recvfrom', 46: 'sendmsg',
    47: 'recvmsg', 48: 'shutdown', 49: 'bind', 50: 'listen', 51: 'getsockname',
    52: 'getpeername', 53: 'socketpair', 54: 'setsockopt', 55: 'getsockopt',
    56: 'clone', 57: 'fork', 58: 'vfork', 59: 'execve', 60: 'exit',
    61: 'wait4', 62: 'kill', 63: 'uname', 64: 'semget', 65: 'semop',
    66: 'semctl', 67: 'shmdt', 68: 'msgget', 69: 'msgsnd', 70: 'msgrcv',
    71: 'msgctl', 72: 'fcntl', 73: 'flock', 74: 'fsync', 75: 'fdatasync',
    76: 'truncate', 77: 'ftruncate', 78: 'getdents', 79: 'getcwd',
    80: 'chdir', 81: 'fchdir', 82: 'rename', 83: 'mkdir', 84: 'rmdir',
    85: 'creat', 86: 'link', 87: 'unlink', 88: 'symlink', 89: 'readlink',
    90: 'chmod', 91: 'fchmod', 92: 'chown', 93: 'fchown', 94: 'lchown',
    95: 'umask', 96: 'gettimeofday', 97: 'getrlimit', 98: 'getrusage',
    99: 'sysinfo', 100: 'times', 101: 'ptrace', 102: 'getuid', 103: 'syslog',
    104: 'getgid', 105: 'setuid', 106: 'setgid', 107: 'geteuid', 108: 'getegid',
    109: 'setpgid', 110: 'getppid', 111: 'getpgrp', 112: 'setsid',
    113: 'setreuid', 114: 'setregid', 115: 'getgroups', 116: 'setgroups',
    117: 'setresuid', 118: 'getresuid', 119: 'setresgid', 120: 'getresgid',
    121: 'getpgid', 122: 'setfsuid', 123: 'setfsgid', 124: 'getsid',
    125: 'capget', 126: 'capset', 127: 'rt_sigpending', 128: 'rt_sigtimedwait',
    129: 'rt_sigqueueinfo', 130: 'rt_sigsuspend', 131: 'sigaltstack',
    132: 'utime', 133: 'mknod', 134: 'uselib', 135: 'personality',
    136: 'ustat', 137: 'statfs', 138: 'fstatfs', 139: 'sysfs',
    140: 'getpriority', 141: 'setpriority', 142: 'sched_setparam',
    143: 'sched_getparam', 144: 'sched_setscheduler', 145: 'sched_getscheduler',
    146: 'sched_get_priority_max', 147: 'sched_get_priority_min',
    148: 'sched_rr_get_interval', 149: 'mlock', 150: 'munlock',
    151: 'mlockall', 152: 'munlockall', 153: 'vhangup', 154: 'modify_ldt',
    155: 'pivot_root', 156: '_sysctl', 157: 'prctl', 158: 'arch_prctl',
    159: 'adjtimex', 160: 'setrlimit', 161: 'chroot', 162: 'sync',
    163: 'acct', 164: 'settimeofday', 165: 'mount', 166: 'umount2',
    167: 'swapon', 168: 'swapoff', 169: 'reboot', 170: 'sethostname',
    171: 'setdomainname', 172: 'iopl', 173: 'ioperm', 174: 'create_module',
    175: 'init_module', 176: 'delete_module', 177: 'get_kernel_syms',
    178: 'query_module', 179: 'quotactl', 180: 'nfsservctl',
    181: 'getpmsg', 182: 'putpmsg', 183: 'afs_syscall', 184: 'tuxcall',
    185: 'security', 186: 'gettid', 187: 'readahead', 188: 'setxattr',
    189: 'lsetxattr', 190: 'fsetxattr', 191: 'getxattr', 192: 'lgetxattr',
    193: 'fgetxattr', 194: 'listxattr', 195: 'llistxattr', 196: 'flistxattr',
    197: 'removexattr', 198: 'lremovexattr', 199: 'fremovexattr',
    200: 'tkill', 201: 'time', 202: 'futex', 203: 'sched_setaffinity',
    204: 'sched_getaffinity', 205: 'set_thread_area', 206: 'io_setup',
    207: 'io_destroy', 208: 'io_getevents', 209: 'io_submit', 210: 'io_cancel',
    211: 'get_thread_area', 212: 'lookup_dcookie', 213: 'epoll_create',
    214: 'epoll_ctl_old', 215: 'epoll_wait_old', 216: 'remap_file_pages',
    217: 'getdents64', 218: 'set_tid_address', 219: 'restart_syscall',
    220: 'semtimedop', 221: 'fadvise64', 222: 'timer_create',
    223: 'timer_settime', 224: 'timer_gettime', 225: 'timer_getoverrun',
    226: 'timer_delete', 227: 'clock_settime', 228: 'clock_gettime',
    229: 'clock_getres', 230: 'clock_nanosleep', 231: 'exit_group',
    232: 'epoll_wait', 233: 'epoll_ctl', 234: 'tgkill', 235: 'utimes',
    236: 'vserver', 237: 'mbind', 238: 'set_mempolicy', 239: 'get_mempolicy',
    240: 'mq_open', 241: 'mq_unlink', 242: 'mq_timedsend', 243: 'mq_timedreceive',
    244: 'mq_notify', 245: 'mq_getsetattr', 246: 'kexec_load',
    247: 'waitid', 248: 'add_key', 249: 'request_key', 250: 'keyctl',
    251: 'ioprio_set', 252: 'ioprio_get', 253: 'inotify_init',
    254: 'inotify_add_watch', 255: 'inotify_rm_watch', 256: 'migrate_pages',
    257: 'openat', 258: 'mkdirat', 259: 'mknodat', 260: 'fchownat',
    261: 'futimesat', 262: 'newfstatat', 263: 'unlinkat', 264: 'renameat',
    265: 'linkat', 266: 'symlinkat', 267: 'readlinkat', 268: 'fchmodat',
    269: 'faccessat', 270: 'pselect6', 271: 'ppoll', 272: 'unshare',
    273: 'set_robust_list', 274: 'get_robust_list', 275: 'splice',
    276: 'tee', 277: 'sync_file_range', 278: 'vmsplice', 279: 'move_pages',
    280: 'utimensat', 281: 'epoll_pwait', 282: 'signalfd', 283: 'timerfd_create',
    284: 'eventfd', 285: 'fallocate', 286: 'timerfd_settime',
    287: 'timerfd_gettime', 288: 'accept4', 289: 'signalfd4',
    290: 'eventfd2', 291: 'epoll_create1', 292: 'dup3', 293: 'pipe2',
    294: 'inotify_init1', 295: 'preadv', 296: 'pwritev', 297: 'rt_tgsigqueueinfo',
    298: 'perf_event_open', 299: 'recvmmsg', 300: 'fanotify_init',
    301: 'fanotify_mark', 302: 'prlimit64', 303: 'name_to_handle_at',
    304: 'open_by_handle_at', 305: 'clock_adjtime', 306: 'syncfs',
    307: 'sendmmsg', 308: 'setns', 309: 'getcpu', 310: 'process_vm_readv',
    311: 'process_vm_writev', 312: 'kcmp', 313: 'finit_module',
    314: 'sched_setattr', 315: 'sched_getattr', 316: 'renameat2',
    317: 'seccomp', 318: 'getrandom', 319: 'memfd_create', 320: 'kexec_file_load',
    321: 'bpf', 322: 'execveat', 323: 'userfaultfd', 324: 'membarrier',
    325: 'mlock2', 326: 'copy_file_range', 327: 'preadv2', 328: 'pwritev2',
    329: 'pkey_mprotect', 330: 'pkey_alloc', 331: 'pkey_free',
    332: 'statx', 333: 'io_pgetevents', 334: 'rseq',
}

REVERSE_SYSCALL_TABLE = {v: k for k, v in SYSCALL_TABLE.items()}

class Event(ctypes.Structure):
    _fields_ = [
        ('pid', ctypes.c_uint32),
        ('syscall_id', ctypes.c_uint32),
        ('comm', ctypes.c_char * 16),
    ]

class SyscallFirewall:
    def __init__(self):
        self.bpf = None
        self.store = LogStore()
        self.monitored_pids: Dict[int, List[str]] = {}
        self.active_exemptions: Dict[tuple, float] = {}
        self._running = True
        self._exemption_cleanup_thread = None
        self._boot_epoch: float = 0.0

    def syscall_name(self, syscall_id: int) -> str:
        return SYSCALL_TABLE.get(syscall_id, f'syscall_{syscall_id}')

    def syscall_id(self, name: str) -> int:
        return REVERSE_SYSCALL_TABLE.get(name, -1)

    def _epoch_to_boot_ns(self, epoch_seconds: float) -> int:
        if self._boot_epoch <= 0:
            return int(epoch_seconds * 1e9)
        return int((epoch_seconds - self._boot_epoch) * 1e9)

    def _read_boot_epoch(self) -> float:
        try:
            with open('/proc/stat', 'r') as f:
                for line in f:
                    if line.startswith('btime'):
                        return float(line.split()[1])
        except (IOError, OSError, IndexError):
            pass
        try:
            with open('/proc/uptime', 'r') as f:
                uptime_sec = float(f.read().split()[0])
                return time.time() - uptime_sec
        except (IOError, OSError, IndexError, ValueError):
            pass
        return 0.0

    def load_bpf(self):
        logging.info("Loading BPF program...")
        self.bpf = BPF(text=BPF_PROGRAM)
        self._boot_epoch = self._read_boot_epoch()
        if self._boot_epoch > 0:
            logging.info(f"Boot epoch: {self._boot_epoch}, time conversion enabled")
        else:
            logging.warning("Could not determine boot time, exemption expiry may be inaccurate")
        logging.info("BPF program loaded successfully")

    def monitor_pid(self, pid: int, syscalls: List[str]):
        if pid <= 0:
            raise ValueError(f"Invalid PID: {pid}")

        invalid = [s for s in syscalls if self.syscall_id(s) == -1]
        if invalid:
            raise ValueError(f"Unknown syscalls: {', '.join(invalid)}")

        self.monitored_pids[pid] = list(syscalls)
        self.store.set_whitelist(pid, syscalls)
        self._update_bpf_whitelist(pid, syscalls)
        logging.info(f"Now monitoring PID {pid} with whitelist: {syscalls}")

    def _update_bpf_whitelist(self, pid: int, syscalls: List[str]):
        if not self.bpf:
            return

        pid_c = ctypes.c_uint32(pid)
        self.bpf['monitored_pids'][pid_c] = ctypes.c_uint64(1)

        for name in syscalls:
            sc_id = self.syscall_id(name)
            if sc_id == -1:
                continue
            key = (ctypes.c_uint64(pid) << 32) | ctypes.c_uint64(sc_id)
            key_c = ctypes.c_uint64(key)
            self.bpf['whitelists'][key_c] = ctypes.c_uint8(1)

        logging.info(f"Updated BPF whitelist for PID {pid}: {syscalls}")

    def update_whitelist(self, pid: int, syscalls: List[str]):
        if not self.bpf:
            return

        if pid in self.monitored_pids:
            old_syscalls = self.monitored_pids[pid]
            for name in old_syscalls:
                sc_id = self.syscall_id(name)
                if sc_id == -1:
                    continue
                key = (ctypes.c_uint64(pid) << 32) | ctypes.c_uint64(sc_id)
                try:
                    del self.bpf['whitelists'][ctypes.c_uint64(key)]
                except KeyError:
                    pass

        self.monitor_pid(pid, syscalls)

    def add_exemption(self, pid: int, syscall: str, syscall_id: int, duration_seconds: int):
        if not self.bpf:
            return

        if pid not in self.monitored_pids:
            logging.warning(f"PID {pid} is not being monitored, exemption may have no effect")

        sc_id = syscall_id if syscall_id != -1 else self.syscall_id(syscall)
        if sc_id == -1:
            raise ValueError(f"Unknown syscall: {syscall}")

        key = (pid, syscall)
        expires_at_epoch = time.time() + duration_seconds
        self.active_exemptions[key] = expires_at_epoch

        expires_at_boot_ns = self._epoch_to_boot_ns(expires_at_epoch)
        bpf_key = (ctypes.c_uint64(pid) << 32) | ctypes.c_uint64(sc_id)
        self.bpf['exemptions'][ctypes.c_uint64(bpf_key)] = ctypes.c_uint64(expires_at_boot_ns)

        self.store.add_exemption(pid, syscall, sc_id, duration_seconds)
        logging.info(
            f"TEMPORARY EXEMPTION: PID {pid}, syscall {syscall} (id={sc_id}) "
            f"allowed for {duration_seconds}s, expires at {time.ctime(expires_at_epoch)}"
        )

    def remove_exemption(self, pid: int, syscall: str, syscall_id: int = -1):
        if not self.bpf:
            return

        key = (pid, syscall)
        self.active_exemptions.pop(key, None)

        sc_id = syscall_id if syscall_id != -1 else self.syscall_id(syscall)
        if sc_id != -1:
            bpf_key = (ctypes.c_uint64(pid) << 32) | ctypes.c_uint64(sc_id)
            try:
                del self.bpf['exemptions'][ctypes.c_uint64(bpf_key)]
            except KeyError:
                pass

        self.store.remove_exemption(pid, syscall)
        logging.info(f"EXEMPTION REMOVED: PID {pid}, syscall {syscall}")

    def _exemption_cleanup_loop(self):
        while self._running:
            try:
                now = time.time()
                expired = []
                for (pid, syscall), expires_at in list(self.active_exemptions.items()):
                    if expires_at <= now:
                        expired.append((pid, syscall))

                for pid, syscall in expired:
                    self.remove_exemption(pid, syscall)

                self._cleanup_bpf_expired_exemptions()

                db_expired = self.store.cleanup_expired_exemptions()
                for item in db_expired:
                    key = (item['pid'], item['syscall'])
                    if key in self.active_exemptions:
                        self.remove_exemption(item['pid'], item['syscall'], item['syscall_id'])

            except Exception as e:
                logging.error(f"Exemption cleanup error: {e}")
            time.sleep(1)

    def _cleanup_bpf_expired_exemptions(self):
        if not self.bpf:
            return
        try:
            now_epoch = time.time()
            now_boot_ns = self._epoch_to_boot_ns(now_epoch)
            exemptions_map = self.bpf['exemptions']
            keys_to_delete = []
            for key in exemptions_map.keys():
                key_val = key.value
                if key_val == 0:
                    continue
                try:
                    val = exemptions_map[key]
                    if val.value <= now_boot_ns:
                        keys_to_delete.append(key)
                except KeyError:
                    continue
            for key in keys_to_delete:
                try:
                    del exemptions_map[key]
                    pid = key_val >> 32
                    sc_id = key_val & 0xFFFFFFFF
                    syscall_name = self.syscall_name(sc_id)
                    logging.info(f"BPF EXEMPTION AUTO-EXPIRED: PID={pid}, syscall={syscall_name} (id={sc_id})")
                except KeyError:
                    pass
        except Exception as e:
            logging.debug(f"BPF exemption cleanup scan: {e}")

    def handle_event(self, cpu, data, size):
        event = ctypes.cast(data, ctypes.POINTER(Event)).contents
        pid = event.pid
        syscall_id = event.syscall_id
        comm = event.comm.decode('utf-8', errors='replace').strip('\x00')
        syscall_name = self.syscall_name(syscall_id)

        self.store.log_violation(pid, syscall_name, syscall_id, comm)
        logging.warning(
            f"VIOLATION: PID={pid}, COMM={comm}, SYSCALL={syscall_name} (id={syscall_id}) -> BLOCKED (EPERM)"
        )

    def run(self, host: str, port: int, buffer_pages: int = 2048):
        if not self.bpf:
            raise RuntimeError("BPF program not loaded")

        self.bpf['events'].open_perf_buffer(self.handle_event, page_cnt=buffer_pages)
        buffer_mb = buffer_pages * 4 / 1024
        logging.info(f"Perf ring buffer size: {buffer_mb:.1f}MB ({buffer_pages} pages)")

        set_whitelist_callback(self.update_whitelist)
        set_exemption_callbacks(self.add_exemption, self.remove_exemption)

        for pid, syscalls in self.monitored_pids.items():
            self.store.set_whitelist(pid, syscalls)

        self._exemption_cleanup_thread = threading.Thread(
            target=self._exemption_cleanup_loop,
            daemon=True
        )
        self._exemption_cleanup_thread.start()

        start_api(host, port)
        logging.info(f"API server running on http://{host}:{port}")
        logging.info(f"Dashboard available at http://{host}:{port}/dashboard.html")

        logging.info("Starting event loop. Press Ctrl+C to stop.")
        try:
            while self._running:
                self.bpf.perf_buffer_poll(timeout=1000)
        except KeyboardInterrupt:
            logging.info("Received interrupt, shutting down...")
        finally:
            self.cleanup()

    def cleanup(self):
        self._running = False
        logging.info("Cleaning up...")
        self.store.batch_writer.flush()
        dropped = self.store.drop_old_partitions(keep_days=30)
        if dropped:
            logging.info(f"Dropped {dropped} old partition(s)")
        if self.bpf:
            for pid in list(self.monitored_pids.keys()):
                try:
                    del self.bpf['monitored_pids'][ctypes.c_uint32(pid)]
                    for name in self.monitored_pids[pid]:
                        sc_id = self.syscall_id(name)
                        if sc_id != -1:
                            key = (ctypes.c_uint64(pid) << 32) | ctypes.c_uint64(sc_id)
                            try:
                                del self.bpf['whitelists'][ctypes.c_uint64(key)]
                            except KeyError:
                                pass
                except KeyError:
                    pass
            for (pid, syscall), expires_at in list(self.active_exemptions.items()):
                sc_id = self.syscall_id(syscall)
                if sc_id != -1:
                    key = (ctypes.c_uint64(pid) << 32) | ctypes.c_uint64(sc_id)
                    try:
                        del self.bpf['exemptions'][ctypes.c_uint64(key)]
                    except KeyError:
                        pass
            self.active_exemptions.clear()
            self.bpf.cleanup()
        self.store.close()
        logging.info("Cleanup complete")

def parse_args():
    parser = argparse.ArgumentParser(
        description='Process-level syscall whitelist firewall (eBPF-based)'
    )
    parser.add_argument(
        '--pid', '-p',
        type=int,
        action='append',
        required=False,
        help='PID to monitor (can be specified multiple times)'
    )
    parser.add_argument(
        '--whitelist', '-w',
        type=str,
        default='read,write,close',
        help='Comma-separated list of allowed syscalls (default: read,write,close)'
    )
    parser.add_argument(
        '--host',
        type=str,
        default='127.0.0.1',
        help='API server host (default: 127.0.0.1)'
    )
    parser.add_argument(
        '--port',
        type=int,
        default=8080,
        help='API server port (default: 8080)'
    )
    parser.add_argument(
        '--verbose', '-v',
        action='store_true',
        help='Enable verbose logging'
    )
    parser.add_argument(
        '--buffer-size',
        type=int,
        default=8,
        help='Perf ring buffer size in MB (default: 8)'
    )
    return parser.parse_args()

def main():
    args = parse_args()

    log_level = logging.DEBUG if args.verbose else logging.INFO
    logging.basicConfig(
        level=log_level,
        format='%(asctime)s [%(levelname)s] %(message)s',
        datefmt='%Y-%m-%d %H:%M:%S'
    )

    whitelist = [s.strip() for s in args.whitelist.split(',') if s.strip()]
    if not whitelist:
        logging.error("Whitelist cannot be empty")
        sys.exit(1)

    firewall = SyscallFirewall()

    try:
        firewall.load_bpf()
    except Exception as e:
        logging.error(f"Failed to load BPF program: {e}")
        logging.error("Make sure you are running as root with BCC installed.")
        sys.exit(1)

    if args.pid:
        for pid in args.pid:
            try:
                firewall.monitor_pid(pid, whitelist)
            except ValueError as e:
                logging.error(f"Failed to monitor PID {pid}: {e}")
                sys.exit(1)
    else:
        logging.warning("No PID specified. Use --pid to monitor a process.")
        logging.warning("PIDs can also be added dynamically via POST /api/whitelist")

    buffer_pages = args.buffer_size * 1024 // 4

    firewall.run(args.host, args.port, buffer_pages=buffer_pages)

if __name__ == '__main__':
    main()
