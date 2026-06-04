import os
import threading
import json
from typing import Callable, Optional, Dict, List, Tuple
from flask import Flask, request, jsonify, send_from_directory
from log_store import LogStore

app = Flask(__name__, static_folder='.', static_url_path='')
store = LogStore()

whitelist_callback: Optional[Callable[[int, List[str]], None]] = None
exemption_add_callback: Optional[Callable[[int, str, int, int], None]] = None
exemption_remove_callback: Optional[Callable[[int, str, int], None]] = None

def set_whitelist_callback(callback: Callable[[int, List[str]], None]):
    global whitelist_callback
    whitelist_callback = callback

def set_exemption_callbacks(
    add_cb: Callable[[int, str, int, int], None],
    remove_cb: Callable[[int, str, int], None]
):
    global exemption_add_callback, exemption_remove_callback
    exemption_add_callback = add_cb
    exemption_remove_callback = remove_cb

def _parse_time_range():
    start_time = request.args.get('start_time', type=float)
    end_time = request.args.get('end_time', type=float)
    start_str = request.args.get('start')
    end_str = request.args.get('end')

    import time as _time
    from datetime import datetime as _dt, timezone as _tz

    if start_str and start_time is None:
        try:
            dt = _dt.fromisoformat(start_str.replace('Z', '+00:00'))
            start_time = dt.timestamp()
        except (ValueError, TypeError):
            pass
    if end_str and end_time is None:
        try:
            dt = _dt.fromisoformat(end_str.replace('Z', '+00:00'))
            end_time = dt.timestamp()
        except (ValueError, TypeError):
            pass

    return start_time, end_time

@app.route('/')
def index():
    return send_from_directory('.', 'dashboard.html')

@app.route('/dashboard.html')
def dashboard():
    return send_from_directory('.', 'dashboard.html')

@app.route('/api/whitelist', methods=['POST'])
def post_whitelist():
    data = request.get_json()
    if not data or 'pid' not in data or 'syscalls' not in data:
        return jsonify({'error': 'Missing pid or syscalls'}), 400
    pid = int(data['pid'])
    syscalls = data['syscalls']
    if not isinstance(syscalls, list) or not all(isinstance(s, str) for s in syscalls):
        return jsonify({'error': 'syscalls must be a list of strings'}), 400
    store.set_whitelist(pid, syscalls)
    if whitelist_callback:
        try:
            whitelist_callback(pid, syscalls)
        except Exception as e:
            return jsonify({'error': f'Failed to apply whitelist: {str(e)}'}), 500
    return jsonify({'status': 'ok', 'pid': pid, 'syscalls': syscalls})

@app.route('/api/whitelist/<int:pid>', methods=['GET'])
def get_whitelist(pid: int):
    syscalls = store.get_whitelist(pid)
    return jsonify({'pid': pid, 'syscalls': syscalls})

@app.route('/api/whitelist', methods=['GET'])
def get_all_whitelists():
    whitelists = store.get_all_whitelists()
    return jsonify({'whitelists': {str(k): v for k, v in whitelists.items()}})

@app.route('/api/exempt', methods=['POST'])
def post_exempt():
    data = request.get_json()
    if not data or 'pid' not in data or 'syscall' not in data:
        return jsonify({'error': 'Missing pid or syscall'}), 400
    pid = int(data['pid'])
    syscall = data['syscall']
    syscall_id = data.get('syscall_id', -1)
    duration = int(data.get('duration', 60))
    if duration <= 0 or duration > 3600:
        return jsonify({'error': 'Duration must be between 1 and 3600 seconds'}), 400

    exemption = store.add_exemption(pid, syscall, syscall_id, duration)
    if exemption_add_callback:
        try:
            exemption_add_callback(pid, syscall, syscall_id, duration)
        except Exception as e:
            return jsonify({'error': f'Failed to apply exemption: {str(e)}'}), 500
    return jsonify({
        'status': 'ok',
        'pid': pid,
        'syscall': syscall,
        'syscall_id': syscall_id,
        'duration_seconds': duration,
        'expires_at': exemption['expires_at']
    })

@app.route('/api/exemptions', methods=['GET'])
def get_all_exemptions():
    exemptions = store.get_active_exemptions()
    return jsonify({'exemptions': exemptions})

@app.route('/api/exemptions/<int:pid>', methods=['GET'])
def get_exemptions_by_pid(pid: int):
    exemptions = store.get_active_exemptions(pid=pid)
    return jsonify({'pid': pid, 'exemptions': exemptions})

@app.route('/api/violations', methods=['GET'])
def get_all_violations():
    limit = int(request.args.get('limit', 1000))
    start_time, end_time = _parse_time_range()
    violations = store.get_violations(limit=limit, start_time=start_time, end_time=end_time)
    result = {'violations': violations}
    if start_time is not None:
        result['start_time'] = start_time
    if end_time is not None:
        result['end_time'] = end_time
    return jsonify(result)

@app.route('/api/violations/<int:pid>', methods=['GET'])
def get_violations_by_pid(pid: int):
    limit = int(request.args.get('limit', 1000))
    start_time, end_time = _parse_time_range()
    violations = store.get_violations(pid=pid, limit=limit, start_time=start_time, end_time=end_time)
    result = {'pid': pid, 'violations': violations}
    if start_time is not None:
        result['start_time'] = start_time
    if end_time is not None:
        result['end_time'] = end_time
    return jsonify(result)

@app.route('/api/stats', methods=['GET'])
def get_stats():
    pid = request.args.get('pid', type=int)
    start_time, end_time = _parse_time_range()
    stats = store.get_violation_stats(pid=pid, start_time=start_time, end_time=end_time)
    if start_time is not None:
        stats['start_time'] = start_time
    if end_time is not None:
        stats['end_time'] = end_time
    return jsonify(stats)

@app.route('/api/violations/<int:pid>', methods=['DELETE'])
def clear_violations_by_pid(pid: int):
    start_time, end_time = _parse_time_range()
    deleted = store.clear_violations(pid=pid, start_time=start_time, end_time=end_time)
    return jsonify({'status': 'ok', 'pid': pid, 'deleted': deleted})

@app.route('/api/violations', methods=['DELETE'])
def clear_all_violations():
    start_time, end_time = _parse_time_range()
    deleted = store.clear_violations(start_time=start_time, end_time=end_time)
    return jsonify({'status': 'ok', 'deleted': deleted})

@app.route('/api/batch-stats', methods=['GET'])
def get_batch_stats():
    stats = store.get_batch_stats()
    return jsonify(stats)

@app.route('/api/partitions', methods=['GET'])
def get_partitions():
    with store._tables_lock:
        tables = sorted(store._violations_tables)
    return jsonify({'partitions': tables, 'count': len(tables)})

@app.route('/api/partitions/drop-old', methods=['POST'])
def drop_old_partitions():
    data = request.get_json() or {}
    keep_days = int(data.get('keep_days', 30))
    dropped = store.drop_old_partitions(keep_days=keep_days)
    return jsonify({'status': 'ok', 'dropped': dropped, 'keep_days': keep_days})

def start_api(host: str = '127.0.0.1', port: int = 8080):
    thread = threading.Thread(
        target=app.run,
        kwargs={'host': host, 'port': port, 'debug': False, 'use_reloader': False},
        daemon=True
    )
    thread.start()
    return thread
