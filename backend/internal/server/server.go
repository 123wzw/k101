package server

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/ebpf-monitor/agent/internal/aggregator"
	"github.com/ebpf-monitor/agent/internal/ebpf"
	"github.com/ebpf-monitor/agent/internal/stackcollapse"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

var upgrader = websocket.Upgrader{
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		return origin == "http://localhost:5173" || origin == ""
	},
}

type wsMessage struct {
	Type string      `json:"type"`
	Data interface{} `json:"data"`
}

type eventJSON struct {
	ID        uint64 `json:"id"`
	Timestamp uint64 `json:"timestamp"`
	Pid       uint32 `json:"pid"`
	Comm      string `json:"comm"`
	EventType string `json:"eventType"`
	Pathname  string `json:"pathname"`
	IP        string `json:"ip"`
	Port      uint16 `json:"port"`
	CgroupID  uint64 `json:"cgroupId"`
	Count     uint64 `json:"count"`
}

type client struct {
	conn *websocket.Conn
	send chan []byte
}

type hub struct {
	mu      sync.RWMutex
	clients map[*client]struct{}
}

func newHub() *hub {
	return &hub{
		clients: make(map[*client]struct{}),
	}
}

func (h *hub) register(c *client) {
	h.mu.Lock()
	h.clients[c] = struct{}{}
	h.mu.Unlock()
}

func (h *hub) unregister(c *client) {
	h.mu.Lock()
	delete(h.clients, c)
	h.mu.Unlock()
}

func (h *hub) broadcast(msg []byte) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	for c := range h.clients {
		select {
		case c.send <- msg:
		default:
		}
	}
}

type Server struct {
	engine    *gin.Engine
	agg       *aggregator.Aggregator
	collapser *stackcollapse.Collapser
	hub       *hub
	events    []eventJSON
	eventsMu  sync.RWMutex
	addr      string
	eventID   atomic.Uint64
}

func New(agg *aggregator.Aggregator, collapser *stackcollapse.Collapser, addr string) *Server {
	gin.SetMode(gin.ReleaseMode)
	engine := gin.Default()

	s := &Server{
		engine:    engine,
		agg:       agg,
		collapser: collapser,
		hub:       newHub(),
		events:    make([]eventJSON, 0),
		addr:      addr,
	}

	engine.Use(func(c *gin.Context) {
		c.Header("Access-Control-Allow-Origin", "http://localhost:5173")
		c.Header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		c.Header("Access-Control-Allow-Headers", "Content-Type")
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		c.Next()
	})

	api := engine.Group("/api")
	{
		api.GET("/events", s.getEvents)
		api.GET("/stats", s.getStats)
		api.GET("/events/ws", s.handleWebSocket)
		api.GET("/flamegraph", s.getFlamegraph)
		api.POST("/flamegraph/reset", s.resetFlamegraph)
	}

	return s
}

func (s *Server) getFlamegraph(c *gin.Context) {
	eventType := c.DefaultQuery("type", "all")

	var data string
	switch eventType {
	case "openat":
		data = s.collapser.GenerateByEventType(ebpf.EventOpenat)
	case "connect":
		data = s.collapser.GenerateByEventType(ebpf.EventConnect)
	default:
		data = s.collapser.Generate()
	}

	c.Header("Content-Type", "text/plain; charset=utf-8")
	c.String(http.StatusOK, data)
}

func (s *Server) resetFlamegraph(c *gin.Context) {
	s.collapser.Reset()
	c.Status(http.StatusNoContent)
}

func eventTypeStr(t uint8) string {
	switch t {
	case ebpf.EventOpenat:
		return "openat"
	case ebpf.EventConnect:
		return "connect"
	default:
		return fmt.Sprintf("unknown(%d)", t)
	}
}

func (s *Server) storeEvent(ej eventJSON) {
	s.eventsMu.Lock()
	s.events = append(s.events, ej)
	if len(s.events) > 1000 {
		s.events = s.events[len(s.events)-1000:]
	}
	s.eventsMu.Unlock()
}

func (s *Server) AddEvent(e ebpf.Event) {
	ej := eventJSON{
		ID:        s.eventID.Add(1),
		Timestamp: e.Timestamp,
		Pid:       e.Pid,
		Comm:      e.CommStr(),
		EventType: eventTypeStr(e.EventType),
		Pathname:  e.PathnameStr(),
		IP:        e.IPStr(),
		Port:      e.Port,
		CgroupID:  e.CgroupID,
		Count:     1,
	}

	s.storeEvent(ej)

	msg, _ := json.Marshal(wsMessage{Type: "event", Data: ej})
	s.hub.broadcast(msg)
}

func (s *Server) AddAggregatedEvents(batch []ebpf.AggregatedEvent) {
	items := make([]eventJSON, 0, len(batch))

	for _, ae := range batch {
		ej := eventJSON{
			ID:        s.eventID.Add(1),
			Timestamp: ae.Value.Timestamp,
			Pid:       ae.Key.Pid,
			Comm:      ae.Value.CommStr(),
			EventType: eventTypeStr(ae.Key.EventType),
			Pathname:  ae.Value.PathnameStr(),
			IP:        ae.Value.IPStr(),
			Port:      ae.Value.Port,
			CgroupID:  ae.Value.CgroupID,
			Count:     ae.Value.Count,
		}
		items = append(items, ej)
	}

	for _, ej := range items {
		s.storeEvent(ej)
	}

	msg, _ := json.Marshal(wsMessage{Type: "aggregated", Data: items})
	s.hub.broadcast(msg)
}

func (s *Server) BroadcastStats() {
	stats := s.agg.GetStats()
	msg, _ := json.Marshal(wsMessage{Type: "stats", Data: stats})
	s.hub.broadcast(msg)
}

func (s *Server) getEvents(c *gin.Context) {
	s.eventsMu.RLock()
	defer s.eventsMu.RUnlock()
	c.JSON(http.StatusOK, gin.H{
		"events": s.events,
		"total":  len(s.events),
	})
}

func (s *Server) getStats(c *gin.Context) {
	c.JSON(http.StatusOK, s.agg.GetStats())
}

func (s *Server) handleWebSocket(c *gin.Context) {
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		return
	}

	cl := &client{
		conn: conn,
		send: make(chan []byte, 256),
	}
	s.hub.register(cl)

	connectedMsg, _ := json.Marshal(wsMessage{Type: "connected", Data: nil})
	conn.WriteMessage(websocket.TextMessage, connectedMsg)

	go s.writePump(cl)
	go s.readPump(cl)
}

func (s *Server) writePump(cl *client) {
	ticker := time.NewTicker(5 * time.Second)
	defer func() {
		ticker.Stop()
		cl.conn.Close()
		s.hub.unregister(cl)
	}()

	for {
		select {
		case msg, ok := <-cl.send:
			if !ok {
				cl.conn.WriteMessage(websocket.CloseMessage, []byte{})
				return
			}
			cl.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := cl.conn.WriteMessage(websocket.TextMessage, msg); err != nil {
				return
			}
		case <-ticker.C:
			cl.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
			if err := cl.conn.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		}
	}
}

func (s *Server) readPump(cl *client) {
	defer func() {
		cl.conn.Close()
		s.hub.unregister(cl)
	}()

	cl.conn.SetReadDeadline(time.Now().Add(60 * time.Second))
	cl.conn.SetPongHandler(func(string) error {
		cl.conn.SetReadDeadline(time.Now().Add(60 * time.Second))
		return nil
	})

	for {
		_, _, err := cl.conn.ReadMessage()
		if err != nil {
			if websocket.IsUnexpectedCloseError(err, websocket.CloseGoingAway, websocket.CloseNormalClosure) {
				log.Printf("websocket read error: %v", err)
			}
			return
		}
	}
}

func (s *Server) Run() error {
	return s.engine.Run(s.addr)
}
