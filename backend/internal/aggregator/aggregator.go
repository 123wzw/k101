package aggregator

import (
	"sync"
	"time"

	"github.com/ebpf-monitor/agent/internal/ebpf"
)

type StatsData struct {
	OpenatCount     uint64 `json:"openatCount"`
	ConnectCount    uint64 `json:"connectCount"`
	ActiveProcesses int    `json:"activeProcesses"`
	Uptime          int64  `json:"uptime"`
}

type Aggregator struct {
	mu              sync.RWMutex
	openatCount     uint64
	connectCount    uint64
	activeProcesses map[uint32]struct{}
	startTime       time.Time
}

func NewAggregator() *Aggregator {
	return &Aggregator{
		activeProcesses: make(map[uint32]struct{}),
		startTime:       time.Now(),
	}
}

func (a *Aggregator) ProcessEvent(e ebpf.Event) {
	a.mu.Lock()
	defer a.mu.Unlock()

	a.activeProcesses[e.Pid] = struct{}{}

	switch e.EventType {
	case ebpf.EventOpenat:
		a.openatCount++
	case ebpf.EventConnect:
		a.connectCount++
	}
}

func (a *Aggregator) ProcessAggregated(batch []ebpf.AggregatedEvent) {
	a.mu.Lock()
	defer a.mu.Unlock()

	for _, ae := range batch {
		a.activeProcesses[ae.Key.Pid] = struct{}{}

		count := ae.Value.Count
		switch ae.Key.EventType {
		case ebpf.EventOpenat:
			a.openatCount += count
		case ebpf.EventConnect:
			a.connectCount += count
		}
	}
}

func (a *Aggregator) GetStats() StatsData {
	a.mu.RLock()
	defer a.mu.RUnlock()

	return StatsData{
		OpenatCount:     a.openatCount,
		ConnectCount:    a.connectCount,
		ActiveProcesses: len(a.activeProcesses),
		Uptime:          int64(time.Since(a.startTime).Seconds()),
	}
}
