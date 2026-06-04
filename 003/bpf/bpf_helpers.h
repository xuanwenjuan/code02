#ifndef BPF_HELPERS_H
#define BPF_HELPERS_H

#include <stdint.h>
#include <stddef.h>
#include <linux/bpf.h>
#include <linux/types.h>

#define __uint(name, val) int (*name)[val]
#define __type(name, val) val *name
#define __array(name, val, size) val (*name)[size]
#define __ulong(name, val) int (*name)[val]

#define LIBBPF_PIN_NONE 0
#define LIBBPF_PIN_BY_NAME 1

#ifndef SEC
#define SEC(NAME) __attribute__((section(NAME), used))
#endif

#ifndef BPF_FUNC
#define BPF_FUNC(NAME, ...) (*NAME)(__VA_ARGS__) = (void *)BPF_FUNC_##NAME
#endif

static void *(*BPF_FUNC(bpf_map_lookup_elem), void *map, const void *key) = (void *)1;
static int (*BPF_FUNC(bpf_map_update_elem), void *map, const void *key, const void *value, __u64 flags) = (void *)2;
static int (*BPF_FUNC(bpf_map_delete_elem), void *map, const void *key) = (void *)3;
static int (*BPF_FUNC(bpf_probe_read), void *dst, __u32 size, const void *unsafe_ptr) = (void *)4;
static __u64 (*BPF_FUNC(bpf_ktime_get_ns), void) = (void *)5;
static int (*BPF_FUNC(bpf_trace_printk), const char *fmt, __u32 fmt_size, ...) = (void *)6;
static __u64 (*BPF_FUNC(bpf_get_current_pid_tgid), void) = (void *)14;
static int (*BPF_FUNC(bpf_perf_event_output), void *ctx, void *map, __u64 flags, void *data, __u64 size) = (void *)25;
static __u32 (*BPF_FUNC(bpf_get_smp_processor_id), void) = (void *)8;
static long (*BPF_FUNC(bpf_probe_read_kernel), void *dst, __u32 size, const void *unsafe_ptr) = (void *)113;
static long (*BPF_FUNC(bpf_probe_read_user), void *dst, __u32 size, const void *unsafe_ptr) = (void *)112;

#define bpf_htons(x) (__u16)__builtin_bswap16(x)
#define bpf_htonl(x) (__u32)__builtin_bswap32(x)

#define ETH_P_IP 0x0800
#define ETH_P_IPV6 0x86DD
#define IPPROTO_TCP 6

#define TC_ACT_OK 0
#define TC_ACT_SHOT 2
#define TC_ACT_RECLASSIFY 1

#define BPF_F_CURRENT_CPU 0xFFFFFFFFULL

struct ethhdr {
	unsigned char h_dest[6];
	unsigned char h_source[6];
	__u16 h_proto;
} __attribute__((packed));

struct iphdr {
	__u8 ihl:4;
	__u8 version:4;
	__u8 tos;
	__u16 tot_len;
	__u16 id;
	__u16 frag_off;
	__u8 ttl;
	__u8 protocol;
	__u16 check;
	__u32 saddr;
	__u32 daddr;
} __attribute__((packed));

struct ipv6hdr {
	__u8 version:4;
	__u8 priority:4;
	__u8 flow_lbl[3];
	__u16 payload_len;
	__u8 nexthdr;
	__u8 hop_limit;
	struct in6_addr {
		union {
			__u8 u6_addr8[16];
			__u16 u6_addr16[8];
			__u32 u6_addr32[4];
		} in6_u;
#define s6_addr in6_u.u6_addr8
	} saddr, daddr;
} __attribute__((packed));

struct tcphdr {
	__u16 source;
	__u16 dest;
	__u32 seq;
	__u32 ack_seq;
	__u16 res1:4;
	__u16 doff:4;
	__u16 fin:1;
	__u16 syn:1;
	__u16 rst:1;
	__u16 psh:1;
	__u16 ack:1;
	__u16 urg:1;
	__u16 ece:1;
	__u16 cwr:1;
	__u16 window;
	__u16 check;
	__u16 urg_ptr;
} __attribute__((packed));

struct __sk_buff {
	__u32 len;
	__u32 pkt_type;
	__u32 mark;
	__u32 queue_mapping;
	__u32 protocol;
	__u32 vlan_present;
	__u32 vlan_tci;
	__u32 vlan_proto;
	__u32 priority;
	__u32 ingress_ifindex;
	__u32 ifindex;
	__u32 tc_index;
	__u32 cb[5];
	__u32 hash;
	__u32 tc_classid;
	__u32 data;
	__u32 data_end;
	__u32 napi_id;
	__u32 family;
	__u32 xmit_more;
	__u32 remote_ip4;
	__u32 local_ip4;
	__u32 remote_ip6[4];
	__u32 local_ip6[4];
	__u32 remote_port;
	__u32 local_port;
	__u32 data_meta;
};

#define __builtin_memcpy __builtin_memcpy
#define __builtin_memset __builtin_memset

#endif
