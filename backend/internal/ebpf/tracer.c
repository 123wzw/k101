//go:build ignore

#include <linux/types.h>
#include <linux/bpf.h>
#include <bpf/bpf_helpers.h>
#include <bpf/bpf_tracing.h>
#include <bpf/bpf_core_read.h>
#include <linux/socket.h>

#define EVENT_OPENAT  1
#define EVENT_CONNECT 2
#define COMM_LEN     16
#define PATH_LEN     256
#define IP_RAW_LEN   16
#define AGG_MAX      8192
#define STACK_MAX    128

struct event {
	__u64 timestamp;
	__u32 pid;
	char  comm[COMM_LEN];
	__u8  event_type;
	char  pathname[PATH_LEN];
	__u8  ip_raw[IP_RAW_LEN];
	__u16 port;
	__u8  ip_family;
	__u8  _pad;
	__u64 cgroup_id;
	__s32 stack_id;
	__u8  _pad2[4];
};

struct agg_key {
	__u32 pid;
	__u8  event_type;
	__u8  _pad[3];
	__u64 target_hash;
};

struct agg_value {
	__u64 count;
	__u64 timestamp;
	char  comm[COMM_LEN];
	char  pathname[PATH_LEN];
	__u8  ip_raw[IP_RAW_LEN];
	__u16 port;
	__u8  ip_family;
	__u8  _pad2;
	__u64 cgroup_id;
	__s32 stack_id;
	__u8  _pad3[4];
};

struct {
	__uint(type, BPF_MAP_TYPE_RINGBUF);
	__uint(max_entries, 1 << 24);
} events SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_LRU_HASH);
	__uint(max_entries, AGG_MAX);
	__type(key, struct agg_key);
	__type(value, struct agg_value);
} aggregation SEC(".maps");

struct {
	__uint(type, BPF_MAP_TYPE_STACK_TRACE);
	__uint(max_entries, 16384);
	__type(key, __s32);
	__type(value, __u64[STACK_MAX]);
} stack_traces SEC(".maps");

static __always_inline __u64 fnv_hash(const void *data, __u32 len)
{
	__u64 h = 0xcbf29ce484222325ULL;
	const __u8 *p = (const __u8 *)data;
	__u32 i;

	#pragma unroll
	for (i = 0; i < len && i < 64; i++) {
		h ^= p[i];
		h *= 0x100000001b3ULL;
		if (p[i] == 0)
			break;
	}
	return h;
}

SEC("kprobe/__x64_sys_openat")
int trace_openat(struct pt_regs *ctx)
{
	struct event *e;
	struct agg_key key = {};
	struct agg_value *val, new_val = {};
	__s32 stack_id;

	__u64 pid_tgid = bpf_get_current_pid_tgid();
	__u32 pid = pid_tgid >> 32;
	__u64 ts = bpf_ktime_get_ns();
	__u64 cgid = bpf_get_current_cgroup_id();

	char comm[COMM_LEN] = {};
	char pathname[PATH_LEN] = {};

	bpf_get_current_comm(&comm, sizeof(comm));

	const char *filename = (const char *)PT_REGS_PARM2(ctx);
	bpf_probe_read_user_str(pathname, sizeof(pathname), filename);

	stack_id = bpf_get_stackid(ctx, &stack_traces, BPF_F_USER_STACK);

	key.pid = pid;
	key.event_type = EVENT_OPENAT;
	key.target_hash = fnv_hash(pathname, PATH_LEN);

	val = bpf_map_lookup_elem(&aggregation, &key);
	if (val) {
		__sync_fetch_and_add(&val->count, 1);
		return 0;
	}

	new_val.count = 1;
	new_val.timestamp = ts;
	new_val.cgroup_id = cgid;
	new_val.port = 0;
	new_val.ip_family = 0;
	new_val.stack_id = stack_id;
	__builtin_memcpy(new_val.comm, comm, COMM_LEN);
	__builtin_memcpy(new_val.pathname, pathname, PATH_LEN);
	__builtin_memset(new_val.ip_raw, 0, IP_RAW_LEN);

	bpf_map_update_elem(&aggregation, &key, &new_val, BPF_ANY);

	e = bpf_ringbuf_reserve(&events, sizeof(*e), 0);
	if (!e)
		return 0;

	e->timestamp = ts;
	e->pid = pid;
	e->event_type = EVENT_OPENAT;
	e->cgroup_id = cgid;
	e->port = 0;
	e->ip_family = 0;
	e->_pad = 0;
	e->stack_id = stack_id;
	__builtin_memcpy(e->comm, comm, COMM_LEN);
	__builtin_memcpy(e->pathname, pathname, PATH_LEN);
	__builtin_memset(e->ip_raw, 0, IP_RAW_LEN);

	bpf_ringbuf_submit(e, 0);
	return 0;
}

SEC("kprobe/__x64_sys_connect")
int trace_connect(struct pt_regs *ctx)
{
	struct event *e;
	struct agg_key key = {};
	struct agg_value *val, new_val = {};
	__s32 stack_id;

	struct sockaddr addr = {};

	__u64 pid_tgid = bpf_get_current_pid_tgid();
	__u32 pid = pid_tgid >> 32;
	__u64 ts = bpf_ktime_get_ns();
	__u64 cgid = bpf_get_current_cgroup_id();

	char comm[COMM_LEN] = {};
	__u8  ip_raw[IP_RAW_LEN] = {};
	__u16 port = 0;
	__u8  ip_family = 0;

	bpf_get_current_comm(&comm, sizeof(comm));

	struct sockaddr __user *usr_addr = (struct sockaddr __user *)PT_REGS_PARM2(ctx);
	bpf_probe_read_user(&addr, sizeof(addr), usr_addr);

	if (addr.sa_family == 2) {
		struct sockaddr_in sin = {};
		bpf_probe_read_user(&sin, sizeof(sin), usr_addr);
		port = __builtin_bswap16(sin.sin_port);
		ip_family = 2;
		__builtin_memcpy(ip_raw, &sin.sin_addr, 4);
	} else if (addr.sa_family == 10) {
		struct sockaddr_in6 sin6 = {};
		bpf_probe_read_user(&sin6, sizeof(sin6), usr_addr);
		port = __builtin_bswap16(sin6.sin6_port);
		ip_family = 10;
		__builtin_memcpy(ip_raw, &sin6.sin6_addr, 16);
	}

	stack_id = bpf_get_stackid(ctx, &stack_traces, BPF_F_USER_STACK);

	key.pid = pid;
	key.event_type = EVENT_CONNECT;
	key.target_hash = fnv_hash(ip_raw, IP_RAW_LEN) ^ ((__u64)port << 48);

	val = bpf_map_lookup_elem(&aggregation, &key);
	if (val) {
		__sync_fetch_and_add(&val->count, 1);
		return 0;
	}

	new_val.count = 1;
	new_val.timestamp = ts;
	new_val.cgroup_id = cgid;
	new_val.port = port;
	new_val.ip_family = ip_family;
	new_val.stack_id = stack_id;
	__builtin_memcpy(new_val.comm, comm, COMM_LEN);
	__builtin_memcpy(new_val.ip_raw, ip_raw, IP_RAW_LEN);
	__builtin_memset(new_val.pathname, 0, PATH_LEN);

	bpf_map_update_elem(&aggregation, &key, &new_val, BPF_ANY);

	e = bpf_ringbuf_reserve(&events, sizeof(*e), 0);
	if (!e)
		return 0;

	e->timestamp = ts;
	e->pid = pid;
	e->event_type = EVENT_CONNECT;
	e->cgroup_id = cgid;
	e->port = port;
	e->ip_family = ip_family;
	e->_pad = 0;
	e->stack_id = stack_id;
	__builtin_memcpy(e->comm, comm, COMM_LEN);
	__builtin_memset(e->pathname, 0, PATH_LEN);
	__builtin_memcpy(e->ip_raw, ip_raw, IP_RAW_LEN);

	bpf_ringbuf_submit(e, 0);
	return 0;
}

char LICENSE[] SEC("license") = "GPL";
