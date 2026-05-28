package ebpf

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/cilium/ebpf"
	"github.com/cilium/ebpf/link"
	"github.com/cilium/ebpf/ringbuf"
	"github.com/cilium/ebpf/rlimit"
)

//go:generate go run github.com/cilium/ebpf/cmd/bpf2go -target amd64,arm64 -type event -type agg_key -type agg_value tracer tracer.c

const (
	EventOpenat  = 1
	EventConnect = 2
)

type Event struct {
	Timestamp uint64
	Pid       uint32
	Comm      [16]byte
	EventType uint8
	Pathname  [256]byte
	IPRaw     [16]byte
	Port      uint16
	IPFamily  uint8
	_         uint8
	CgroupID  uint64
	StackID   int32
	_         [4]byte
}

func (e *Event) CommStr() string {
	return string(bytes.TrimRight(e.Comm[:], "\x00"))
}

func (e *Event) PathnameStr() string {
	return string(bytes.TrimRight(e.Pathname[:], "\x00"))
}

func (e *Event) IPStr() string {
	switch e.IPFamily {
	case 2:
		return net.IP(e.IPRaw[:4]).String()
	case 10:
		return net.IP(e.IPRaw[:]).String()
	default:
		return ""
	}
}

type AggKey struct {
	Pid        uint32
	EventType  uint8
	_          [3]byte
	TargetHash uint64
}

type AggValue struct {
	Count     uint64
	Timestamp uint64
	Comm      [16]byte
	Pathname  [256]byte
	IPRaw     [16]byte
	Port      uint16
	IPFamily  uint8
	_         uint8
	CgroupID  uint64
	StackID   int32
	_         [4]byte
}

func (v *AggValue) CommStr() string {
	return string(bytes.TrimRight(v.Comm[:], "\x00"))
}

func (v *AggValue) PathnameStr() string {
	return string(bytes.TrimRight(v.Pathname[:], "\x00"))
}

func (v *AggValue) IPStr() string {
	switch v.IPFamily {
	case 2:
		return net.IP(v.IPRaw[:4]).String()
	case 10:
		return net.IP(v.IPRaw[:]).String()
	default:
		return ""
	}
}

type AggregatedEvent struct {
	Key        AggKey
	Value      AggValue
	StackAddrs []uint64
}

type StackFrame struct {
	Addr   uint64
	Symbol string
	Offset uint64
}

type ksym struct {
	addr   uint64
	name   string
	offset uint64
}

type symbolCache struct {
	mu    sync.RWMutex
	syms  []ksym
	built bool
}

var symCache symbolCache

func (sc *symbolCache) load() {
	sc.mu.Lock()
	defer sc.mu.Unlock()

	if sc.built {
		return
	}

	f, err := os.Open("/proc/kallsyms")
	if err != nil {
		return
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 3 {
			continue
		}
		addr, err := strconv.ParseUint(fields[0], 16, 64)
		if err != nil {
			continue
		}
		sc.syms = append(sc.syms, ksym{
			addr: addr,
			name: fields[2],
		})
	}

	sort.Slice(sc.syms, func(i, j int) bool {
		return sc.syms[i].addr < sc.syms[j].addr
	})

	sc.built = true
}

func (sc *symbolCache) resolve(addr uint64) (string, uint64) {
	sc.mu.RLock()
	defer sc.mu.RUnlock()

	if !sc.built || len(sc.syms) == 0 {
		return fmt.Sprintf("0x%x", addr), 0
	}

	idx := sort.Search(len(sc.syms), func(i int) bool {
		return sc.syms[i].addr > addr
	})

	if idx > 0 {
		sym := sc.syms[idx-1]
		return sym.name, addr - sym.addr
	}
	return fmt.Sprintf("0x%x", addr), 0
}

func ResolveStack(addrs []uint64) []StackFrame {
	symCache.load()

	frames := make([]StackFrame, 0, len(addrs))
	for _, addr := range addrs {
		if addr == 0 {
			continue
		}
		sym, off := symCache.resolve(addr)
		frames = append(frames, StackFrame{
			Addr:   addr,
			Symbol: sym,
			Offset: off,
		})
	}
	return frames
}

type Tracer struct {
	collection  *tracerObjects
	openatLink  link.Link
	connLink    link.Link
	reader      *ringbuf.Reader
	aggMap      *ebpf.Map
	stackMap    *ebpf.Map
}

func NewTracer() (*Tracer, error) {
	if err := rlimit.RemoveMemlock(); err != nil {
		return nil, fmt.Errorf("remove memlock: %w", err)
	}

	symCache.load()

	objs := &tracerObjects{}
	if err := loadTracerObjects(objs, nil); err != nil {
		return nil, fmt.Errorf("load eBPF objects: %w", err)
	}

	openatLink, err := link.Kprobe("__x64_sys_openat", objs.TraceOpenat, nil)
	if err != nil {
		objs.Close()
		return nil, fmt.Errorf("attach kprobe openat: %w", err)
	}

	connLink, err := link.Kprobe("__x64_sys_connect", objs.TraceConnect, nil)
	if err != nil {
		openatLink.Close()
		objs.Close()
		return nil, fmt.Errorf("attach kprobe connect: %w", err)
	}

	reader, err := ringbuf.NewReader(objs.Events)
	if err != nil {
		openatLink.Close()
		connLink.Close()
		objs.Close()
		return nil, fmt.Errorf("create ringbuf reader: %w", err)
	}

	return &Tracer{
		collection:  objs,
		openatLink:  openatLink,
		connLink:    connLink,
		reader:      reader,
		aggMap:      objs.Aggregation,
		stackMap:    objs.StackTraces,
	}, nil
}

func (t *Tracer) ReadEvents() (<-chan Event, error) {
	ch := make(chan Event, 256)

	go func() {
		defer close(ch)
		for {
			record, err := t.reader.Read()
			if err != nil {
				if errors.Is(err, ringbuf.ErrClosed) {
					return
				}
				continue
			}

			var e Event
			if err := binary.Read(bytes.NewReader(record.RawSample), binary.LittleEndian, &e); err != nil {
				continue
			}

			ch <- e
		}
	}()

	return ch, nil
}

func (t *Tracer) GetStackAddrs(stackID int32) []uint64 {
	if stackID < 0 {
		return nil
	}

	var stack [128]uint64
	err := t.stackMap.Lookup(&stackID, &stack)
	if err != nil {
		return nil
	}

	var addrs []uint64
	for _, addr := range stack {
		if addr == 0 {
			break
		}
		addrs = append(addrs, addr)
	}
	return addrs
}

func (t *Tracer) FlushAggregated() []AggregatedEvent {
	var results []AggregatedEvent

	var key AggKey
	var val AggValue

	iter := t.aggMap.Iterate()
	keysToDelete := make([]AggKey, 0)

	for iter.Next(&key, &val) {
		addrs := t.GetStackAddrs(val.StackID)

		results = append(results, AggregatedEvent{
			Key:        key,
			Value:      val,
			StackAddrs: addrs,
		})
		keysToDelete = append(keysToDelete, key)
	}

	for _, k := range keysToDelete {
		t.aggMap.Delete(&k)
	}

	return results
}

func (t *Tracer) Close() {
	if t.reader != nil {
		t.reader.Close()
	}
	if t.openatLink != nil {
		t.openatLink.Close()
	}
	if t.connLink != nil {
		t.connLink.Close()
	}
	if t.collection != nil {
		t.collection.Close()
	}
}
