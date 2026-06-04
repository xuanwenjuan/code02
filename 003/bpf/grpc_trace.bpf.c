//go:build ignore

#include "bpf_helpers.h"

#define MAX_PAYLOAD 512
#define GRPC_PORT 50051
#define MAX_ENTRIES 65536
#define MAX_PENDING_EVENTS 65536
#define SAMPLE_RATE 100

struct grpc_event {
    __u64 timestamp;
    __u32 pid;
    __u8  src_ip[16];
    __u8  dst_ip[16];
    __u16 src_port;
    __u16 dst_port;
    __u32 payload_len;
    __u8  payload[MAX_PAYLOAD];
};

struct {
    __uint(type, BPF_MAP_TYPE_PERF_EVENT_ARRAY);
    __uint(key_size, sizeof(__u32));
    __uint(value_size, sizeof(__u32));
    __uint(max_entries, MAX_ENTRIES);
    __uint(pinning, LIBBPF_PIN_BY_NAME);
} events SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_PERCPU_ARRAY);
    __uint(key_size, sizeof(__u32));
    __uint(value_size, sizeof(struct grpc_event));
    __uint(max_entries, 1);
} event_buffer SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(key_size, sizeof(__u64));
    __uint(value_size, sizeof(__u64));
    __uint(max_entries, 1024);
} stats SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_HASH);
    __uint(key_size, sizeof(__u32));
    __uint(value_size, sizeof(__u32));
    __uint(max_entries, 64);
} cpu_mask SEC(".maps");

struct {
    __uint(type, BPF_MAP_TYPE_ARRAY);
    __uint(key_size, sizeof(__u32));
    __uint(value_size, sizeof(__u32));
    __uint(max_entries, 1);
} sample_rate_map SEC(".maps");

static __always_inline __u32 get_sample_rate() {
    __u32 key = 0;
    __u32 *rate = bpf_map_lookup_elem(&sample_rate_map, &key);
    if (rate) {
        return *rate;
    }
    return SAMPLE_RATE;
}

static __always_inline bool should_sample() {
    __u32 rate = get_sample_rate();
    if (rate == 0) {
        return true;
    }
    __u64 rand = bpf_ktime_get_ns() & 0xFFFF;
    return (rand % rate) == 0;
}

static __always_inline int is_grpc_port(__u16 port) {
    return port == bpf_htons(GRPC_PORT);
}

static __always_inline void inc_stat(__u32 key) {
    __u64 *val = bpf_map_lookup_elem(&stats, &key);
    if (val) {
        __sync_fetch_and_add(val, 1);
    } else {
        __u64 init = 1;
        bpf_map_update_elem(&stats, &key, &init, BPF_ANY);
    }
}

static __always_inline void parse_ipv4(struct __sk_buff *skb, struct grpc_event *event) {
    void *data = (void *)(long)skb->data;
    void *data_end = (void *)(long)skb->data_end;

    struct ethhdr *eth = data;
    if ((void *)(eth + 1) > data_end) return;

    if (eth->h_proto != bpf_htons(ETH_P_IP)) return;

    struct iphdr *ip = (void *)(eth + 1);
    if ((void *)(ip + 1) > data_end) return;

    __builtin_memset(event->src_ip, 0, 12);
    __builtin_memset(event->dst_ip, 0, 12);
    event->src_ip[12] = (ip->saddr) & 0xFF;
    event->src_ip[13] = (ip->saddr >> 8) & 0xFF;
    event->src_ip[14] = (ip->saddr >> 16) & 0xFF;
    event->src_ip[15] = (ip->saddr >> 24) & 0xFF;
    event->dst_ip[12] = (ip->daddr) & 0xFF;
    event->dst_ip[13] = (ip->daddr >> 8) & 0xFF;
    event->dst_ip[14] = (ip->daddr >> 16) & 0xFF;
    event->dst_ip[15] = (ip->daddr >> 24) & 0xFF;

    if (ip->protocol != IPPROTO_TCP) return;

    struct tcphdr *tcp = (void *)(ip + 1);
    if ((void *)(tcp + 1) > data_end) return;

    event->src_port = tcp->source;
    event->dst_port = tcp->dest;

    if (!is_grpc_port(tcp->source) && !is_grpc_port(tcp->dest)) return;

    __u32 ip_header_len = ip->ihl * 4;
    __u32 tcp_header_len = tcp->doff * 4;
    __u32 offset = sizeof(struct ethhdr) + ip_header_len + tcp_header_len;
    void *payload = data + offset;
    __u32 payload_len = data_end - payload;

    if (payload_len <= 0) return;
    if (payload_len > MAX_PAYLOAD) payload_len = MAX_PAYLOAD;

    event->payload_len = payload_len;
    __builtin_memcpy(event->payload, payload, payload_len);
}

static __always_inline void parse_ipv6(struct __sk_buff *skb, struct grpc_event *event) {
    void *data = (void *)(long)skb->data;
    void *data_end = (void *)(long)skb->data_end;

    struct ethhdr *eth = data;
    if ((void *)(eth + 1) > data_end) return;

    if (eth->h_proto != bpf_htons(ETH_P_IPV6)) return;

    struct ipv6hdr *ip6 = (void *)(eth + 1);
    if ((void *)(ip6 + 1) > data_end) return;

    __builtin_memcpy(event->src_ip, ip6->saddr.in6_u.u6_addr8, 16);
    __builtin_memcpy(event->dst_ip, ip6->daddr.in6_u.u6_addr8, 16);

    if (ip6->nexthdr != IPPROTO_TCP) return;

    struct tcphdr *tcp = (void *)(ip6 + 1);
    if ((void *)(tcp + 1) > data_end) return;

    event->src_port = tcp->source;
    event->dst_port = tcp->dest;

    if (!is_grpc_port(tcp->source) && !is_grpc_port(tcp->dest)) return;

    __u32 tcp_header_len = tcp->doff * 4;
    __u32 offset = sizeof(struct ethhdr) + sizeof(struct ipv6hdr) + tcp_header_len;
    void *payload = data + offset;
    __u32 payload_len = data_end - payload;

    if (payload_len <= 0) return;
    if (payload_len > MAX_PAYLOAD) payload_len = MAX_PAYLOAD;

    event->payload_len = payload_len;
    __builtin_memcpy(event->payload, payload, payload_len);
}

SEC("tc")
int grpc_trace_ingress(struct __sk_buff *skb) {
    __u32 cpu = bpf_get_smp_processor_id();

    inc_stat(0);

    if (!should_sample()) {
        inc_stat(1);
        return TC_ACT_OK;
    }

    struct grpc_event event = {};
    event.timestamp = bpf_ktime_get_ns();
    event.pid = bpf_get_current_pid_tgid() >> 32;

    parse_ipv4(skb, &event);
    if (event.payload_len == 0) {
        parse_ipv6(skb, &event);
    }

    if (event.payload_len > 0) {
        int ret = bpf_perf_event_output(skb, &events, BPF_F_CURRENT_CPU, &event, sizeof(event));
        if (ret != 0) {
            inc_stat(2);
        } else {
            inc_stat(3);
        }
    }

    return TC_ACT_OK;
}

SEC("tc")
int grpc_trace_egress(struct __sk_buff *skb) {
    __u32 cpu = bpf_get_smp_processor_id();

    inc_stat(4);

    if (!should_sample()) {
        inc_stat(5);
        return TC_ACT_OK;
    }

    struct grpc_event event = {};
    event.timestamp = bpf_ktime_get_ns();
    event.pid = bpf_get_current_pid_tgid() >> 32;

    parse_ipv4(skb, &event);
    if (event.payload_len == 0) {
        parse_ipv6(skb, &event);
    }

    if (event.payload_len > 0) {
        int ret = bpf_perf_event_output(skb, &events, BPF_F_CURRENT_CPU, &event, sizeof(event));
        if (ret != 0) {
            inc_stat(6);
        } else {
            inc_stat(7);
        }
    }

    return TC_ACT_OK;
}

char _license[] SEC("license") = "GPL";
