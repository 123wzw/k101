package stackcollapse

import (
	"fmt"
	"strings"
	"sync"

	"github.com/ebpf-monitor/agent/internal/ebpf"
)

type Entry struct {
	Comm      string
	EventType uint8
	Symbol    string
	Count     uint64
}

type Collapser struct {
	mu      sync.RWMutex
	stacks  map[string]uint64
	byEvent map[uint8]map[string]uint64
}

func NewCollapser() *Collapser {
	return &Collapser{
		stacks:  make(map[string]uint64),
		byEvent: make(map[uint8]map[string]uint64),
	}
}

func (c *Collapser) Add(batch []ebpf.AggregatedEvent) {
	c.mu.Lock()
	defer c.mu.Unlock()

	for _, ae := range batch {
		if ae.Value.Count == 0 {
			continue
		}

		frames := ebpf.ResolveStack(ae.StackAddrs)
		if len(frames) == 0 {
			frames = []ebpf.StackFrame{{Symbol: fmt.Sprintf("[unknown:pid_%d]", ae.Key.Pid)}}
		}

		path := c.buildPath(frames, ae.Value.CommStr(), ae.Key.EventType)

		c.stacks[path] += ae.Value.Count

		if _, ok := c.byEvent[ae.Key.EventType]; !ok {
			c.byEvent[ae.Key.EventType] = make(map[string]uint64)
		}
		c.byEvent[ae.Key.EventType][path] += ae.Value.Count
	}
}

func (c *Collapser) buildPath(frames []ebpf.StackFrame, comm string, eventType uint8) string {
	var parts []string

	parts = append(parts, comm)

	var eventLabel string
	switch eventType {
	case ebpf.EventOpenat:
		eventLabel = "sys_openat"
	case ebpf.EventConnect:
		eventLabel = "sys_connect"
	default:
		eventLabel = fmt.Sprintf("syscall_%d", eventType)
	}
	parts = append(parts, eventLabel)

	for i := len(frames) - 1; i >= 0; i-- {
		parts = append(parts, frames[i].Symbol)
	}

	return strings.Join(parts, ";")
}

func (c *Collapser) Generate() string {
	c.mu.RLock()
	defer c.mu.RUnlock()

	return c.generateFromMap(c.stacks)
}

func (c *Collapser) GenerateByEventType(eventType uint8) string {
	c.mu.RLock()
	defer c.mu.RUnlock()

	m, ok := c.byEvent[eventType]
	if !ok || len(m) == 0 {
		return ""
	}
	return c.generateFromMap(m)
}

func (c *Collapser) generateFromMap(m map[string]uint64) string {
	var sb strings.Builder

	for path, count := range m {
		if count == 0 {
			continue
		}
		sb.WriteString(path)
		sb.WriteString(" ")
		sb.WriteString(fmt.Sprintf("%d\n", count))
	}

	return sb.String()
}

func (c *Collapser) Reset() {
	c.mu.Lock()
	defer c.mu.Unlock()

	c.stacks = make(map[string]uint64)
	c.byEvent = make(map[uint8]map[string]uint64)
}
