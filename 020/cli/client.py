#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import socket
import struct
import json
import argparse
import sys
import io

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')

RPC_HOST = '127.0.0.1'
RPC_PORT = 9000

COMMANDS = {
    'QUERY_TEMP': 0x01,
    'SET_TEMP': 0x02
}

def build_packet(command_id, payload_obj=None):
    if payload_obj is not None:
        payload_str = json.dumps(payload_obj)
        payload_bytes = payload_str.encode('utf-8')
    else:
        payload_bytes = b''
    
    header = struct.pack('<I', len(payload_bytes))
    cmd_id = struct.pack('<H', command_id)
    return header + cmd_id + payload_bytes

def parse_response(command_id, response_data):
    if not response_data:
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

def send_packet(packet):
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.connect((RPC_HOST, RPC_PORT))
        sock.sendall(packet)
        response = sock.recv(1024)
        return response
    finally:
        sock.close()

def query_temperature():
    print("[*] Sending QUERY_TEMP command...")
    packet = build_packet(COMMANDS['QUERY_TEMP'], {})
    print(f"[+] Packet hex: {packet.hex()}")
    
    response = send_packet(packet)
    result = parse_response(COMMANDS['QUERY_TEMP'], response)
    
    if result and result['success']:
        print(f"[OK] Success! Current temperature: {result['temperature']:.2f}C")
    else:
        print(f"[FAIL] Failed! Response: {result}")
    print(f"[+] Response hex: {response.hex()}")
    return result

def set_temperature(temp):
    print(f"[*] Sending SET_TEMP command with temperature: {temp}C")
    payload = {'temperature': temp}
    packet = build_packet(COMMANDS['SET_TEMP'], payload)
    print(f"[+] Packet hex: {packet.hex()}")
    
    response = send_packet(packet)
    result = parse_response(COMMANDS['SET_TEMP'], response)
    
    if result and result['success']:
        print(f"[OK] Success! Temperature set to {temp}C")
    else:
        print(f"[FAIL] Failed! Response: {result}")
    print(f"[+] Response hex: {response.hex()}")
    return result

def send_raw_hex(hex_str):
    print(f"[*] Sending raw hex packet: {hex_str}")
    packet = bytes.fromhex(hex_str)
    print(f"[+] Packet bytes: {len(packet)} bytes")
    
    response = send_packet(packet)
    print(f"[+] Response hex: {response.hex()}")
    return response

def interactive_mode():
    print("\n=== Interactive Mode ===")
    print("1. Query temperature")
    print("2. Set temperature")
    print("3. Send raw hex packet")
    print("4. Exit")
    
    while True:
        try:
            choice = input("\nSelect operation: ").strip()
            if choice == '1':
                query_temperature()
            elif choice == '2':
                temp = float(input("Enter target temperature: "))
                set_temperature(temp)
            elif choice == '3':
                hex_str = input("Enter hex packet: ").strip()
                send_raw_hex(hex_str)
            elif choice == '4':
                print("Goodbye!")
                break
            else:
                print("Invalid choice, please try again")
        except KeyboardInterrupt:
            print("\nGoodbye!")
            break
        except Exception as e:
            print(f"[FAIL] Error: {e}")

def main():
    global RPC_HOST, RPC_PORT
    
    parser = argparse.ArgumentParser(description='Binary RPC Protocol Client')
    parser.add_argument('--query', action='store_true', help='Query current temperature')
    parser.add_argument('--set', type=float, metavar='TEMP', help='Set target temperature')
    parser.add_argument('--raw', type=str, metavar='HEX', help='Send raw hex packet')
    parser.add_argument('--interactive', '-i', action='store_true', help='Interactive mode')
    parser.add_argument('--host', default=RPC_HOST, help='RPC server host')
    parser.add_argument('--port', type=int, default=RPC_PORT, help='RPC server port')
    
    args = parser.parse_args()
    
    RPC_HOST = args.host
    RPC_PORT = args.port
    
    if args.interactive:
        interactive_mode()
    elif args.query:
        query_temperature()
    elif args.set is not None:
        set_temperature(args.set)
    elif args.raw:
        send_raw_hex(args.raw)
    else:
        parser.print_help()
        print("\nExamples:")
        print(f"  {sys.argv[0]} --query")
        print(f"  {sys.argv[0]} --set 26.5")
        print(f"  {sys.argv[0]} --raw 0a00000001007b2274657374223a317d")
        print(f"  {sys.argv[0]} -i")

if __name__ == '__main__':
    main()
