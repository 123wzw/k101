## 1. 架构设计

```mermaid
flowchart TB
    subgraph Kernel["内核空间"]
        EBPF["eBPF 程序<br/>trace_openat + trace_connect"]
        RB["Ring Buffer"]
    end
    subgraph Backend["Go 后端（用户空间）"]
        LOADER["eBPF Loader<br/>cilium/ebpf"]
        READER["Ring Buffer Reader"]
        AGG["Aggregator<br/>数据聚合与过滤"]
        WS["WebSocket Server<br/>gorilla/websocket"]
        API["HTTP API<br/>gin-gonic"]
    end
    subgraph Frontend["React 前端"]
        DASH["监控仪表盘"]
        HOOK["useWebSocket Hook"]
        STORE["Zustand Store"]
    end

    EBPF --> RB
    RB --> READER
    LOADER --> EBPF
    READER --> AGG
    AGG --> WS
    API --> WS
    WS -->|推送事件| HOOK
    HOOK --> STORE
    STORE --> DASH
```

## 2. 技术说明

- **eBPF 内核程序**：C 语言编写，使用 `bpf_trace_printk` 调试，BPF_MAP_TYPE_RINGBUF 传递事件
- **Go 后端**：Go 1.22+，使用 `cilium/ebpf` 库加载编译后的 eBPF 对象文件，`gorilla/websocket` 推送实时数据，`gin-gonic` 提供 HTTP API
- **前端**：React 18 + TypeScript + Tailwind CSS + Vite，使用 `zustand` 状态管理
- **构建工具**：`bpf2go`（cilium/ebpf 内置）编译 eBPF C 代码为 Go 字节码

## 3. 路由定义

| 路由 | 用途 |
|------|------|
| `/` | 监控仪表盘主页 |
| `/api/events` | HTTP GET 获取历史事件（JSON） |
| `/api/events/ws` | WebSocket 实时事件推送 |
| `/api/stats` | HTTP GET 获取聚合统计 |

## 4. API 定义

### 4.1 WebSocket 消息格式（`/api/events/ws`）

**服务端推送 - 事件消息：**
```typescript
interface SyscallEvent {
  id: number
  timestamp: number
  pid: number
  comm: string
  eventType: "openat" | "connect"
  pathname: string
  ip: string
  port: number
  cgroupId: number
}

interface WSMessage {
  type: "event" | "stats" | "connected"
  data: SyscallEvent | StatsData | null
}
```

### 4.2 HTTP API 响应格式

**GET /api/events：**
```typescript
interface EventsResponse {
  events: SyscallEvent[]
  total: number
}
```

**GET /api/stats：**
```typescript
interface StatsData {
  openatCount: number
  connectCount: number
  activeProcesses: number
  uptime: number
}
```

## 5. 项目目录结构

```
k101/
├── frontend/                  # React 前端
│   ├── src/
│   │   ├── components/        # UI 组件
│   │   │   ├── EventTable.tsx
│   │   │   ├── StatsCards.tsx
│   │   │   ├── FilterBar.tsx
│   │   │   └── ConnectionStatus.tsx
│   │   ├── hooks/
│   │   │   └── useWebSocket.ts
│   │   ├── store/
│   │   │   └── useMonitorStore.ts
│   │   ├── pages/
│   │   │   └── Dashboard.tsx
│   │   ├── types/
│   │   │   └── index.ts
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   └── tsconfig.json
├── backend/                   # Go 后端
│   ├── cmd/
│   │   └── agent/
│   │       └── main.go        # 入口
│   ├── internal/
│   │   ├── ebpf/
│   │   │   ├── tracer.c       # eBPF C 源码
│   │   │   ├── tracer.go      # eBPF 加载与管理
│   │   │   └── headers/       # 内核头文件
│   │   ├── aggregator/
│   │   │   └── aggregator.go  # 事件聚合
│   │   └── server/
│   │       ├── server.go      # HTTP/WS 服务器
│   │       └── handler.go     # 请求处理器
│   ├── go.mod
│   └── go.sum
└── .trae/documents/
    ├── prd.md
    └── tech-arch.md
```

## 6. eBPF 程序设计

### 6.1 追踪点

| 系统调用 | 追踪方式 | Hook 点 |
|----------|----------|---------|
| openat | kprobe | `__x64_sys_openat` 入口 |
| connect | kprobe | `__x64_sys_connect` 入口 |

### 6.2 数据流

```
系统调用触发 → kprobe handler 采集 PID/comm/参数 → 写入 Ring Buffer → Go 用户空间读取
```

### 6.3 关键实现

- 使用 `bpf_get_current_pid_tgid()` 获取 PID
- 使用 `bpf_get_current_comm()` 获取进程名
- 使用 `bpf_probe_read_user_str()` 读取用户空间字符串（文件路径、IP 地址）
- 使用 `BPF_MAP_TYPE_RINGBUF` 高效传递事件到用户空间
- 通过 cgroup ID 过滤目标容器事件

## 7. 前端状态管理

```typescript
interface MonitorState {
  events: SyscallEvent[]
  stats: StatsData
  filter: {
    eventType: "all" | "openat" | "connect"
    searchQuery: string
  }
  connectionStatus: "connected" | "disconnected" | "reconnecting"
  setFilter: (filter: Partial<MonitorState["filter"]>) => void
  addEvent: (event: SyscallEvent) => void
  updateStats: (stats: StatsData) => void
  setConnectionStatus: (status: MonitorState["connectionStatus"]) => void
}
```
