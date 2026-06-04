#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import socket
import struct
import json
import random
import string
import time
import argparse
import sys
import io
import copy

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

RPC_HOST = '127.0.0.1'
RPC_PORT = 9000

COMMANDS = {
    'QUERY_TEMP': 0x01,
    'SET_TEMP': 0x02
}

VALID_COMMANDS = [0x01, 0x02]

FUZZ_DICT = {
    'numbers': [
        -999999999, -2147483648, -32768, -128, -1, 0, 1, 127, 32767, 2147483647,
        999999999, 3.1415926535, -273.15, 1000000.0, float('inf'), float('-inf'),
        1e308, -1e308, 0.0000001
    ],
    'strings': [
        '', ' ', '\x00', '\x00\x00\x00', '\xff', '\xff\xff\xff',
        'A' * 1000, '\\x00test', 'test\x00test', '../../../../etc/passwd',
        '<script>alert(1)</script>', 'OR 1=1--', 'null', 'undefined',
        'NaN', 'Infinity', '-Infinity', 'true', 'false', 'None'
    ],
    'special_bytes': [
        b'\x00', b'\x01', b'\x02', b'\x7f', b'\x80', b'\xff',
        b'\x00\x00\x00\x00', b'\xff\xff\xff\xff', b'\x00\xff\x00\xff',
        b'\x7f\xff\xff\xff', b'\x80\x00\x00\x00'
    ]
}

TEMPLATE_PACKETS = [
    {'command_id': 0x01, 'payload': {}},
    {'command_id': 0x02, 'payload': {'temperature': 25.0}},
    {'command_id': 0x02, 'payload': {'temperature': 0}},
    {'command_id': 0x02, 'payload': {'temperature': 100}}
]

class MutationEngine:
    def __init__(self, config=None):
        self.config = config or {
            'bit_flip': True,
            'byte_flip': True,
            'boundary_insert': True,
            'dict_replace': True,
            'length_mutation': True,
            'command_mutation': True,
            'bit_flip_prob': 0.1,
            'byte_flip_prob': 0.1,
            'boundary_prob': 0.15,
            'dict_prob': 0.2
        }
        self.mutation_stats = {}

    def build_base_packet(self, command_id, payload_obj=None):
        if payload_obj is not None:
            payload_str = json.dumps(payload_obj)
            payload_bytes = payload_str.encode('utf-8')
        else:
            payload_bytes = b''
        
        header = struct.pack('<I', len(payload_bytes))
        cmd_id = struct.pack('<H', command_id)
        return header + cmd_id + payload_bytes

    def mutate_bit_flip(self, data):
        if not data or not self.config.get('bit_flip', False):
            return data
        
        if random.random() > self.config.get('bit_flip_prob', 0.1):
            return data
        
        data_list = list(data)
        num_flips = random.randint(1, max(1, len(data_list) // 10))
        
        for _ in range(num_flips):
            byte_idx = random.randint(0, len(data_list) - 1)
            bit_idx = random.randint(0, 7)
            data_list[byte_idx] ^= (1 << bit_idx)
        
        self._record_mutation('bit_flip')
        return bytes(data_list)

    def mutate_byte_flip(self, data):
        if not data or not self.config.get('byte_flip', False):
            return data
        
        if random.random() > self.config.get('byte_flip_prob', 0.1):
            return data
        
        data_list = list(data)
        byte_idx = random.randint(0, len(data_list) - 1)
        data_list[byte_idx] = random.randint(0, 255)
        
        self._record_mutation('byte_flip')
        return bytes(data_list)

    def mutate_boundary_insert(self, data):
        if not self.config.get('boundary_insert', False):
            return data
        
        if random.random() > self.config.get('boundary_prob', 0.15):
            return data
        
        boundary_bytes = random.choice(FUZZ_DICT['special_bytes'])
        insert_pos = random.randint(0, len(data))
        
        result = data[:insert_pos] + boundary_bytes + data[insert_pos:]
        self._record_mutation('boundary_insert')
        return result

    def mutate_dict_replace(self, payload_obj):
        if not self.config.get('dict_replace', False):
            return payload_obj
        
        if random.random() > self.config.get('dict_prob', 0.2):
            return payload_obj
        
        if not isinstance(payload_obj, dict):
            return payload_obj
        
        mutated = copy.deepcopy(payload_obj)
        
        for key in mutated:
            if isinstance(mutated[key], (int, float)):
                if random.random() < 0.5:
                    mutated[key] = random.choice(FUZZ_DICT['numbers'])
                    self._record_mutation('dict_replace_number')
            elif isinstance(mutated[key], str):
                if random.random() < 0.5:
                    mutated[key] = random.choice(FUZZ_DICT['strings'])
                    self._record_mutation('dict_replace_string')
        
        if random.random() < 0.3:
            new_key = random.choice(FUZZ_DICT['strings'])
            mutated[new_key] = random.choice(FUZZ_DICT['numbers'])
            self._record_mutation('dict_add_field')
        
        return mutated

    def mutate_length(self, data):
        if not self.config.get('length_mutation', False):
            return data
        
        if len(data) < 6:
            return data
        
        if random.random() > 0.15:
            return data
        
        real_payload_len = len(data) - 6
        fake_length = random.choice([
            0,
            real_payload_len + random.randint(1, 100),
            max(0, real_payload_len - random.randint(1, real_payload_len)),
            random.randint(0, 10000)
        ])
        
        header = struct.pack('<I', fake_length)
        result = header + data[4:]
        self._record_mutation('length_mutation')
        return result

    def mutate_command_id(self, data):
        if not self.config.get('command_mutation', False):
            return data
        
        if len(data) < 6:
            return data
        
        if random.random() > 0.1:
            return data
        
        invalid_cmds = [0x0000, 0xFFFF, 0x0003, 0x00FF, 0x0100, 0xFFF0]
        new_cmd = random.choice(invalid_cmds)
        cmd_bytes = struct.pack('<H', new_cmd)
        result = data[:4] + cmd_bytes + data[6:]
        self._record_mutation('command_mutation')
        return result

    def mutate_payload_content(self, payload_obj):
        if random.random() > 0.2:
            return payload_obj
        
        mutation_type = random.choice(['truncate', 'append', 'corrupt', 'structure'])
        
        if mutation_type == 'truncate' and isinstance(payload_obj, str):
            if len(payload_obj) > 0:
                result = payload_obj[:random.randint(0, len(payload_obj)-1)]
                self._record_mutation('payload_truncate')
                return result
        elif mutation_type == 'append' and isinstance(payload_obj, str):
            result = payload_obj + random.choice(FUZZ_DICT['strings'])
            self._record_mutation('payload_append')
            return result
        elif mutation_type == 'corrupt':
            if isinstance(payload_obj, dict):
                if random.random() < 0.5:
                    keys = list(payload_obj.keys())
                    if keys:
                        del payload_obj[random.choice(keys)]
                        self._record_mutation('payload_delete_field')
                else:
                    payload_obj[random.choice(FUZZ_DICT['strings'])] = None
                    self._record_mutation('payload_null_value')
        elif mutation_type == 'structure':
            if isinstance(payload_obj, dict):
                nested = {'nested': {'deep': {'value': random.choice(FUZZ_DICT['numbers'])}}}
                payload_obj.update(nested)
                self._record_mutation('payload_nested')
        
        return payload_obj

    def generate_mutation(self, template=None):
        if template is None:
            template = random.choice(TEMPLATE_PACKETS)
        
        payload_obj = copy.deepcopy(template['payload'])
        command_id = template['command_id']
        
        if random.random() < 0.4:
            payload_obj = self.mutate_dict_replace(payload_obj)
        
        if random.random() < 0.3:
            payload_obj = self.mutate_payload_content(payload_obj)
        
        try:
            packet = self.build_base_packet(command_id, payload_obj)
        except:
            packet = self.build_base_packet(command_id, {})
        
        mutations = [
            self.mutate_bit_flip,
            self.mutate_byte_flip,
            self.mutate_boundary_insert,
            self.mutate_length,
            self.mutate_command_id
        ]
        
        random.shuffle(mutations)
        num_mutations = random.randint(1, 3)
        
        for i in range(num_mutations):
            if i < len(mutations):
                packet = mutations[i](packet)
        
        return packet

    def _record_mutation(self, mutation_type):
        self.mutation_stats[mutation_type] = self.mutation_stats.get(mutation_type, 0) + 1

    def get_stats(self):
        return self.mutation_stats

    def reset_stats(self):
        self.mutation_stats = {}


def send_packet(packet):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.settimeout(2.0)
        sock.connect((RPC_HOST, RPC_PORT))
        sock.sendall(packet)
        try:
            response = sock.recv(1024)
            return response
        except socket.timeout:
            return b''
    except ConnectionRefusedError:
        return 'CONN_REFUSED'
    except ConnectionResetError:
        return 'CONN_RESET'
    except Exception as e:
        print(f"[!] Connection error: {e}")
        return None
    finally:
        try:
            sock.close()
        except:
            pass

def parse_response(command_id, response_data):
    if not response_data or isinstance(response_data, str):
        return None
    
    code = response_data[0]
    success = code == 0
    
    result = {
        'success': success,
        'code': code,
        'hex': response_data.hex()
    }
    
    if command_id == COMMANDS['QUERY_TEMP'] and len(response_data) >= 5:
        temp = struct.unpack('<f', response_data[1:5])[0]
        result['temperature'] = temp
    
    return result

def classify_response(response):
    if response == 'CONN_REFUSED' or response == 'CONN_RESET':
        return 'CRASH'
    if response is None:
        return 'CONN_ERROR'
    if len(response) == 0:
        return 'TIMEOUT'
    if response[0] == 0:
        return 'SUCCESS'
    if len(response) >= 1 and response[0] == 1:
        return 'REJECTED'
    return 'UNKNOWN'

def classify_anomaly(parsed_packet, response):
    anomalies = []
    
    if response == 'CONN_REFUSED' or response == 'CONN_RESET':
        anomalies.append('CRASH')
    elif parsed_packet and not parsed_packet.get('isValid', True):
        errors = parsed_packet.get('errors', [])
        for err in errors:
            if 'length' in err.lower() or 'Length' in err:
                anomalies.append('PROTOCOL_VIOLATION_LENGTH')
            elif 'command' in err.lower() or 'command ID' in err:
                anomalies.append('PROTOCOL_VIOLATION_COMMAND')
            elif 'JSON' in err or 'parse' in err.lower():
                anomalies.append('PARSE_ERROR')
            else:
                anomalies.append('PROTOCOL_VIOLATION')
    
    return anomalies

def run_intelligent_fuzzer(count=100, delay=0.1, config=None, session_id=None):
    engine = MutationEngine(config)
    
    print(f"=== Intelligent Fuzzing Start ===")
    print(f"Target: {RPC_HOST}:{RPC_PORT}")
    print(f"Count: {count}")
    print(f"Delay: {delay}s")
    if session_id:
        print(f"Session: {session_id}")
    print(f"Config: {json.dumps(config, indent=2) if config else 'default'}")
    print(f"{'='*50}\n")
    
    stats = {
        'sent': 0,
        'success': 0,
        'crash': 0,
        'parse_error': 0,
        'protocol_violation': 0,
        'timeout': 0,
        'conn_error': 0,
        'anomalies': {}
    }
    
    for i in range(count):
        try:
            packet = engine.generate_mutation()
            
            response = send_packet(packet)
            stats['sent'] += 1
            
            resp_class = classify_response(response)
            
            if resp_class == 'SUCCESS':
                stats['success'] += 1
            elif resp_class == 'CRASH':
                stats['crash'] += 1
                stats['anomalies']['CRASH'] = stats['anomalies'].get('CRASH', 0) + 1
            elif resp_class == 'TIMEOUT':
                stats['timeout'] += 1
            elif resp_class == 'CONN_ERROR':
                stats['conn_error'] += 1
            else:
                stats['protocol_violation'] += 1
            
            print(f"[{i+1:4d}/{count}] {resp_class:8s} | {packet.hex()[:60]}...")
            
            if delay > 0:
                time.sleep(delay)
                
        except KeyboardInterrupt:
            print("\n[!] Interrupted by user")
            break
        except Exception as e:
            stats['conn_error'] += 1
            print(f"[{i+1:4d}/{count}] ERROR    | {e}")
    
    mutation_stats = engine.get_stats()
    
    print(f"\n{'='*50}")
    print(f"=== Fuzzing Statistics ===")
    print(f"Sent: {stats['sent']}")
    print(f"Success: {stats['success']} ({stats['success']/max(1,stats['sent'])*100:.1f}%)")
    print(f"Crash: {stats['crash']}")
    print(f"Protocol Violation: {stats['protocol_violation']}")
    print(f"Timeout: {stats['timeout']}")
    print(f"Connection Error: {stats['conn_error']}")
    print(f"\n=== Mutation Stats ===")
    for mut_type, count in sorted(mutation_stats.items(), key=lambda x: -x[1]):
        print(f"  {mut_type}: {count}")
    print(f"{'='*50}")
    
    return stats, mutation_stats

def run_simple_fuzzer(count=100, delay=0.1, mode='mixed'):
    print(f"=== Simple Fuzzing Start ===")
    print(f"Target: {RPC_HOST}:{RPC_PORT}")
    print(f"Mode: {mode}")
    print(f"Count: {count}")
    print(f"Delay: {delay}s")
    print(f"{'='*40}\n")
    
    engine = MutationEngine({})
    
    mutation_map = {
        'length': lambda: engine.mutate_length(engine.build_base_packet(random.choice(VALID_COMMANDS), {})),
        'command': lambda: engine.mutate_command_id(engine.build_base_packet(random.choice(VALID_COMMANDS), {})),
        'payload': lambda: engine.mutate_payload_content(engine.generate_mutation()),
        'valid': lambda: engine.build_base_packet(
            random.choice(VALID_COMMANDS),
            {'temperature': random.uniform(-50, 150)} if random.choice(VALID_COMMANDS) == COMMANDS['SET_TEMP'] else {}
        ),
        'mixed': lambda: engine.generate_mutation()
    }
    
    mutation_func = mutation_map.get(mode, lambda: engine.generate_mutation())
    
    stats = {
        'sent': 0,
        'success': 0,
        'failed': 0,
        'errors': 0
    }
    
    for i in range(count):
        try:
            packet = mutation_func()
            
            response = send_packet(packet)
            stats['sent'] += 1
            
            resp_class = classify_response(response)
            
            if resp_class == 'SUCCESS':
                stats['success'] += 1
                status = "SUCCESS"
            elif resp_class == 'CRASH':
                stats['errors'] += 1
                status = "CRASH"
            elif resp_class == 'TIMEOUT':
                stats['failed'] += 1
                status = "TIMEOUT"
            else:
                stats['failed'] += 1
                status = "REJECTED"
            
            print(f"[{i+1:4d}/{count}] {status:8s} | {packet.hex()[:60]}...")
            
            if delay > 0:
                time.sleep(delay)
                
        except KeyboardInterrupt:
            print("\n[!] Interrupted by user")
            break
        except Exception as e:
            stats['errors'] += 1
            print(f"[{i+1:4d}/{count}] ERROR    | {e}")
    
    print(f"\n{'='*40}")
    print(f"=== Fuzzing Statistics ===")
    print(f"Sent: {stats['sent']}")
    print(f"Success: {stats['success']} ({stats['success']/max(1,stats['sent'])*100:.1f}%)")
    print(f"Rejected: {stats['failed']} ({stats['failed']/max(1,stats['sent'])*100:.1f}%)")
    print(f"Errors: {stats['errors']}")
    print(f"{'='*40}")
    
    return stats

def main():
    global RPC_HOST, RPC_PORT
    
    parser = argparse.ArgumentParser(description='Binary RPC Protocol Fuzzer with Intelligent Mutation Engine')
    parser.add_argument('--count', '-c', type=int, default=100, help='Number of packets (default: 100)')
    parser.add_argument('--delay', '-d', type=float, default=0.1, help='Delay between packets (default: 0.1s)')
    parser.add_argument('--mode', '-m', choices=['length', 'command', 'payload', 'valid', 'mixed', 'intelligent'], 
                        default='intelligent', help='Fuzzing mode')
    parser.add_argument('--host', default=RPC_HOST, help='RPC server host')
    parser.add_argument('--port', type=int, default=RPC_PORT, help='RPC server port')
    parser.add_argument('--session-id', help='Fuzzing session ID for tracking')
    
    parser.add_argument('--no-bit-flip', action='store_true', help='Disable bit flip mutation')
    parser.add_argument('--no-byte-flip', action='store_true', help='Disable byte flip mutation')
    parser.add_argument('--no-boundary', action='store_true', help='Disable boundary insertion')
    parser.add_argument('--no-dict', action='store_true', help='Disable dictionary replacement')
    parser.add_argument('--no-length', action='store_true', help='Disable length mutation')
    parser.add_argument('--no-command', action='store_true', help='Disable command ID mutation')
    
    parser.add_argument('--bit-flip-prob', type=float, help='Bit flip probability')
    parser.add_argument('--byte-flip-prob', type=float, help='Byte flip probability')
    parser.add_argument('--boundary-prob', type=float, help='Boundary insertion probability')
    parser.add_argument('--dict-prob', type=float, help='Dictionary replacement probability')
    
    args = parser.parse_args()
    
    RPC_HOST = args.host
    RPC_PORT = args.port
    
    config = {
        'bit_flip': not args.no_bit_flip,
        'byte_flip': not args.no_byte_flip,
        'boundary_insert': not args.no_boundary,
        'dict_replace': not args.no_dict,
        'length_mutation': not args.no_length,
        'command_mutation': not args.no_command,
    }
    
    if args.bit_flip_prob:
        config['bit_flip_prob'] = args.bit_flip_prob
    if args.byte_flip_prob:
        config['byte_flip_prob'] = args.byte_flip_prob
    if args.boundary_prob:
        config['boundary_prob'] = args.boundary_prob
    if args.dict_prob:
        config['dict_prob'] = args.dict_prob
    
    print("\nFuzzing Modes:")
    print("  length      - Mutate payload length field")
    print("  command     - Mutate command ID (use invalid IDs)")
    print("  payload     - Mutate payload content (invalid JSON, etc.)")
    print("  valid       - Send only valid packets for comparison")
    print("  mixed       - Mixed simple mutation modes")
    print("  intelligent - Intelligent mutation engine (default)\n")
    
    if args.mode == 'intelligent':
        print("Intelligent Mutation Strategies:")
        print(f"  bit_flip:        {'ON' if config['bit_flip'] else 'OFF'} - Flip random bits")
        print(f"  byte_flip:       {'ON' if config['byte_flip'] else 'OFF'} - Replace random bytes")
        print(f"  boundary_insert: {'ON' if config['boundary_insert'] else 'OFF'} - Insert 0x00, 0xFF, etc.")
        print(f"  dict_replace:    {'ON' if config['dict_replace'] else 'OFF'} - Replace with dictionary values")
        print(f"  length_mutation: {'ON' if config['length_mutation'] else 'OFF'} - Mismatch payload length")
        print(f"  command_mutation:{'ON' if config['command_mutation'] else 'OFF'} - Use invalid command IDs\n")
        
        run_intelligent_fuzzer(
            count=args.count, 
            delay=args.delay, 
            config=config,
            session_id=args.session_id
        )
    else:
        run_simple_fuzzer(count=args.count, delay=args.delay, mode=args.mode)

if __name__ == '__main__':
    main()
