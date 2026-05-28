package main

import (
	"context"
	"flag"
	"log"
	"os/signal"
	"syscall"
	"time"

	"github.com/ebpf-monitor/agent/internal/aggregator"
	"github.com/ebpf-monitor/agent/internal/ebpf"
	"github.com/ebpf-monitor/agent/internal/server"
	"github.com/ebpf-monitor/agent/internal/stackcollapse"
)

func main() {
	port := flag.String("port", ":8080", "HTTP server listen address")
	cgroupID := flag.Uint64("cgroup", 0, "Filter events by cgroup ID (0 = no filter)")
	flushInterval := flag.Duration("flush", time.Second, "LRU map flush interval")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	tracer, err := ebpf.NewTracer()
	if err != nil {
		log.Fatalf("Failed to create tracer: %v", err)
	}
	defer tracer.Close()

	agg := aggregator.NewAggregator()
	collapser := stackcollapse.NewCollapser()

	srv := server.New(agg, collapser, *port)

	eventCh, err := tracer.ReadEvents()
	if err != nil {
		log.Fatalf("Failed to start reading events: %v", err)
	}

	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case e, ok := <-eventCh:
				if !ok {
					return
				}
				if *cgroupID != 0 && e.CgroupID != *cgroupID {
					continue
				}
				agg.ProcessEvent(e)
				srv.AddEvent(e)
			}
		}
	}()

	go func() {
		ticker := time.NewTicker(*flushInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				batch := tracer.FlushAggregated()
				if len(batch) == 0 {
					continue
				}
				if *cgroupID != 0 {
					filtered := batch[:0]
					for _, ae := range batch {
						if ae.Value.CgroupID == *cgroupID {
							filtered = append(filtered, ae)
						}
					}
					batch = filtered
				}
				agg.ProcessAggregated(batch)
				collapser.Add(batch)
				srv.AddAggregatedEvents(batch)
			}
		}
	}()

	go func() {
		statsTicker := time.NewTicker(5 * time.Second)
		defer statsTicker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-statsTicker.C:
				srv.BroadcastStats()
			}
		}
	}()

	go func() {
		log.Printf("Server starting on %s (flush interval: %s)", *port, flushInterval)
		if err := srv.Run(); err != nil {
			log.Printf("Server error: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("Shutting down...")
}
