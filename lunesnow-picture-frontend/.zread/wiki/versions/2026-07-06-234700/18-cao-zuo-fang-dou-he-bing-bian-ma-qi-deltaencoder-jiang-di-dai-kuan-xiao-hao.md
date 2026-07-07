在实时协作编辑场景中，用户的每一次操作（如画笔描边、滤镜调整、形状变换）都会生成一条 WebSocket 消息发送到服务端。若用户连续快速操作（例如拖动滑块调整亮度），原生的事件频率可达每秒数十次甚至上百次。若每条操作都独立发送，不仅会造成带宽的成倍浪费，还会给服务端带来不必要的消息解析压力。`DeltaEncoder` 正是为此设计的前端防抖合并编码器——它将时间窗口内的相同操作聚合为一条带计数的批量消息，以微小的延迟代价换取显著的带宽压缩收益。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L4)

---

## 一、设计动机：实时协作中的带宽瓶颈

### 1.1 问题域分析

实时图片协作编辑的操作流具有三个显著特征：

| 特征 | 描述 | 对带宽的影响 |
|------|------|-------------|
| **高频性** | 鼠标移动、滑块拖动等操作每秒产生10~60次事件 | 每条消息即使只有几十字节，10人同时编辑带宽也会迅速膨胀 |
| **重复性** | 连续多次操作往往属于同一种编辑动作（如连续缩放） | 后N-1次操作本质上只是第1次的"增量重复"，无需逐条传递 |
| **可合并性** | 多次同类型操作最终等效于一个带计数的批量操作 | 服务端只需要知道"亮度增加了5个单位"，而非5次"增加1个单位"的独立消息 |

`DeltaEncoder` 正是利用了"可合并性"这一特征：将 `[+1, +1, +1, +1, +1]` 五条独立消息合并为 `{ editAction: "brightness_up", count: 5 }` 一条消息，带宽压缩比为 **5:1**。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L6-L10)

### 1.2 与 WebSocket 连接管理器的协作定位

`DeltaEncoder` 并不直接管理 WebSocket 连接，它位于编辑操作流与 `PictureEditWebSocket` 之间，扮演**操作聚合层**的角色：

```mermaid
flowchart LR
    User["👤 用户连续操作"]
    DE["DeltaEncoder<br/>防抖合并编码器"]
    PEW["PictureEditWebSocket<br/>连接管理器"]
    Server["🔧 后端服务"]
    
    User -->|"pushAction('brush')×N"| DE
    DE -->|"每100ms flush 一次<br/>{ editAction:'brush', count:N }"| PEW
    PEW -->|"sendMessage()<br/>JSON 序列化"| Server
    
    style DE fill:#1a1a2e,stroke:#e94560,color:#fff
    style PEW fill:#16213e,stroke:#0f3460,color:#fff
```

`PictureEditWebSocket` 负责连接保活（心跳、重连）与消息投递，而 `DeltaEncoder` 负责消息内容优化。两者职责分离，各自聚焦单一关注点——这正是本项目中工具类设计的一贯风格（与 `UploadQueue` 的单一职责原则一致）。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L4), [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L1-L8)

---

## 二、核心架构：定时合并 + 计数累加

`DeltaEncoder` 的实现围绕一个简单的数学模型：**相同操作在时间窗口内线性可加**。整体架构分为三个层次：

```mermaid
flowchart TB
    subgraph 数据层
        PM["pendingOps: Map<string, number>"]
        FI["FLUSH_INTERVAL: number<br/>默认 100ms"]
    end
    
    subgraph 控制层
        PS["pushAction(action: string)<br/>关键入口"]
        FT["flushTimer: setTimeout<br/>一次性定时器"]
    end
    
    subgraph 输出层
        FL["flush()<br/>私有方法"]
        CB["flushCallback<br/>外部注入的回调"]
    end
    
    PS -->|"累加计数<br/>if timer===null 启动定时器"| PM
    FT -->|"超时时调用"| FL
    FL -->|"遍历 Map → 转为 EditOperation[]"| CB
    CB -->|"将聚合后的操作数组<br/>传递给 WebSocket 发送"| PEW["PictureEditWebSocket.sendMessage()"]
    
    style PS fill:#e94560,color:#fff,stroke:#c23152
    style FL fill:#0f3460,color:#fff,stroke:#0a2647
    style PM fill:#1a1a2e,color:#fff,stroke:#16213e
```

### 2.1 核心数据结构：`pendingOps: Map<string, number>`

这是整个编码器的"工作台"。以 `editAction` 的字符串名称为键，以累计次数为值。选择 `Map` 而非普通对象 `{}`，基于三个工程考量：

- **O(1) 增删查性能**：`Map` 的读写操作时间复杂度稳定为 O(1)，与操作种类数量无关
- **原生迭代支持**：`Map.prototype.forEach` 可直接遍历键值对，无需 `Object.keys()` 转换
- **类型安全**：TypeScript 泛型 `Map<string, number>` 天然保证键值类型约束

### 2.2 时间窗口机制：`flushTimer`

`DeltaEncoder` 采用**一次性定时器**（而非周期性定时器）来控制刷新节奏。其设计精妙之处在于：

- 仅在首次 `pushAction` 调用时启动定时器（`this.flushTimer === null` 判断）
- 后续 `pushAction` 仅累加计数，不重启定时器
- 定时器触发 `flush()` 后，将 `flushTimer` 重置为 `null`，等待下一轮首个操作重新启动

这种"懒启动"模式避免了无操作时的空转轮询，与 `PictureEditWebSocket` 的 `heartbeatTimer`（周期性 `setInterval`）形成互补：心跳需要持续保活，因此用周期定时器；操作合并需要按需触发，因此用一次性定时器。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L14-L17)

---

## 三、API 参考：四个公开方法与两个核心类型

### 3.1 类型定义

```typescript
export interface EditOperation {
  editAction: string   // 编辑动作标识，如 'brush', 'brightness', 'crop'
  count: number        // 该动作在窗口内的累计次数
}

export type FlushCallback = (ops: EditOperation[]) => void
```

`EditOperation` 是编码器的输出格式——一个扁平化的操作描述，不含嵌套结构，序列化后极为轻量。`FlushCallback` 的类型签名明确了回调函数的入参是一个数组，意味着调用方（通常为 `PictureEditWebSocket.sendMessage()` ）可以一次性批量处理多条聚合后的操作。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L6-L12)

### 3.2 构造函数

```typescript
constructor(callback: FlushCallback, flushInterval: number = 100)
```

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `callback` | `FlushCallback` | — | 聚合后的操作数组回调，由调用方（如 WebSocket 管理器）注入 |
| `flushInterval` | `number` | `100` | 防抖窗口长度（毫秒），决定操作在内存中等待合并的最长时间 |

**参数配置建议**：

| 场景 | 推荐窗口 | 说明 |
|------|---------|------|
| 高频笔触（画笔、橡皮擦） | `50ms` | 降低延迟感，保证笔触流畅 |
| 滑块微调（亮度、对比度） | `100ms` | 默认值，平衡实时性与压缩比 |
| 批量属性修改（滤镜链） | `300ms` | 最大化合并效率，用户感知延迟可接受 |

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L22-L26)

### 3.3 `pushAction(action: string): void` — 核心入口

这是 DeltaEncoder 唯一的公开数据入口，调用方每次用户操作时调用：

```typescript
pushAction(action: string): void {
  const count = this.pendingOps.get(action) || 0
  this.pendingOps.set(action, count + 1)

  if (this.flushTimer === null) {
    this.flushTimer = setTimeout(() => {
      this.flush()
    }, this.FLUSH_INTERVAL)
  }
}
```

**执行路径解析**：

1. **查询累加**：从 `Map` 中取出当前动作的已有次数（不存在则为 0），加 1 后写回
2. **条件启动定时器**：仅在 `flushTimer === null` 时启动，确保每个时间窗口只有一个定时器在运行
3. **边界情况**：若 `action` 为空字符串，仍会正常累加，但建议调用方保证动作名称非空（否则服务端无法识别）

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L32-L42)

### 3.4 `flush()` — 私有刷新方法

定时器触发后调用，完成从 `Map` 到 `EditOperation[]` 的转换：

```typescript
private flush(): void {
  if (this.pendingOps.size === 0) {
    this.flushTimer = null
    return
  }

  const ops: EditOperation[] = []
  this.pendingOps.forEach((count, action) => {
    ops.push({ editAction: action, count })
  })

  this.pendingOps.clear()
  this.flushTimer = null

  this.flushCallback(ops)
}
```

**关键设计点**：

- **空 Map 短路**：如果在定时器创建后、触发前，所有操作被外部 `reset()` 清空，则 `flush()` 直接跳过回调，避免发送空数组
- **清空早于回调**：先 `clear()` 再触发回调，确保回调执行期间若有新的 `pushAction` 调用，不会污染已清空的 Map
- **O(n) 转换**：遍历 Map 生成数组，时间复杂度与操作种类数（而非总次数）成正比。若 100 次 `pushAction('brush')` 只会产生 1 个 `EditOperation` 元素

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L47-L65)

### 3.5 `reset()` 与 `destroy()` — 资源清理

```typescript
reset(): void {
  this.pendingOps.clear()
  if (this.flushTimer !== null) {
    clearTimeout(this.flushTimer)
    this.flushTimer = null
  }
}

destroy(): void {
  this.reset()
}
```

`reset()` 用于**软重置**——清空待发送队列并取消定时器，但保留 `flushCallback` 和 `FLUSH_INTERVAL` 配置，实例可继续使用。典型场景：用户离开编辑页面时调用 `reset()`，丢弃未发送的缓存操作；返回后实例无需重建即可继续工作。

`destroy()` 是 `reset()` 的别名代理，提供语义上的**生命周期终结标识**。虽然当前实现与 `reset()` 完全一致，但在未来的版本迭代中，`destroy()` 可能会增加额外的资源回收逻辑（如取消事件监听、释放闭包引用），而 `reset()` 保持轻量。建议调用方在组件 `onUnmounted` 中调用 `destroy()`。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L70-L84)

---

## 四、集成模式：与 PictureEditWebSocket 的配合

### 4.1 典型集成代码

```typescript
import DeltaEncoder from '@/utils/DeltaEncoder'
import PictureEditWebSocket from '@/utils/pictureEditWebSocket'

// 在图片编辑组件中
const ws = new PictureEditWebSocket(pictureId)
ws.connect()

const encoder = new DeltaEncoder((ops) => {
  // 聚合后的操作数组，通过 WebSocket 发送
  ws.sendMessage({
    type: 'EDIT_OPERATIONS',
    operations: ops,
  })
}, 100)

// 用户拖动亮度滑块时
function onBrightnessChange(value: number) {
  encoder.pushAction('brightness_adjust')
}

// 组件卸载时清理
onUnmounted(() => {
  encoder.destroy()
  ws.disconnect(true)
})
```

### 4.2 消息格式对比

| 方案 | 5次亮度调节产生的消息量 | 带宽占用 | 压缩比 |
|------|------------------------|---------|--------|
| 无聚合（逐条发送） | 5条 `{ type: "OP", action: "brightness" }` | ~250字节 | 1x |
| 使用 DeltaEncoder | 1条 `{ type: "EDIT_OPERATIONS", operations: [{ editAction: "brightness", count: 5 }] }` | ~90字节 | ~2.8x |
| 多种操作混合场景 | N种操作在100ms内聚合为N条记录 | 随操作种类线性增长 | 随频率非线性增长 |

值得注意的是，当用户在100ms窗口内执行**多种不同操作**时（如先画笔、再橡皮、再滤镜），每条操作独立成记录，压缩比为1:1。但实际编辑场景中，用户在短时间内倾向于重复执行同类微调，因此平均压缩比远高于该下限。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L32-L42), [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L103-L111)

---

## 五、性能分析与边界情况

### 5.1 时间复杂度

| 操作 | 时间复杂度 | 说明 |
|------|-----------|------|
| `pushAction` | O(1) | Map.get/set 均为常数时间 |
| `flush` | O(k) | k = 操作种类数（非总次数），100ms内通常 ≤3 |
| `reset` | O(k) + O(1) | clear 为 O(k)，clearTimeout 为 O(1) |
| `destroy` | O(k) + O(1) | 同 reset |

### 5.2 内存占用

实例的内存开销由 `Map` 中存储的键值对数量决定。每个键值对约占用 80~120 字节（含字符串引用与 Number 值），即使 100 种不同操作同时在 Map 中，内存占用也不超过 12KB，完全可忽略。

### 5.3 边界情况

| 场景 | 行为 | 合理性 |
|------|------|--------|
| 窗口内无操作 | `flush()` 检测 `size===0` 直接返回，不触发回调 | 正确，避免发送空消息 |
| 窗口内仅1次操作 | 生成 `[{ editAction: "x", count: 1 }]`，与原方案等价 | 正确，额外开销仅1次序列化 |
| `pushAction` 在 `flush` 回调执行期间被调用 | 由于 `clear()` 先于回调执行，新操作进入新的空 Map | 正确，无竞态 |
| 连续 `reset()` | 多次 clear + clearTimeout 安全，clearTimeout 对 null 无副作用 | 安全，幂等 |
| 未调用 `destroy()` 的组件卸载 | `flushTimer` 会持续驻留，可能导致内存泄漏 | **需要警惕**，建议在组件卸载时务必调用 |

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L47-L65)

---

## 六、测试策略指引

`DeltaEncoder` 的测试应覆盖以下四个维度：

### 6.1 功能正确性

- 单次 `pushAction` → 窗口结束后回调收到 `[{ editAction, count: 1 }]`
- 多次相同 `pushAction` → 回调收到 `[{ editAction, count: N }]`
- 多次不同 `pushAction` → 回调收到多个独立元素
- 空 Map → 回调不被触发

### 6.2 时间窗口

- `flushInterval=50` → 50ms 后触发回调
- 窗口内连续 `pushAction` → 仅一次回调，计数累加正确
- 窗口结束后新操作 → 启动新窗口，再次触发回调

### 6.3 生命周期

- `reset()` 取消未触发的定时器，清空 Map
- `destroy()` 后实例不可再使用（当前实现等同 reset，预留语义扩展空间）
- 未清理时组件卸载 → 定时器被 GC 回收（Vue 组件销毁后闭包不再被引用）

### 6.4 压力测试

- 1000 次 `pushAction('a')` → 回调收到 `count: 1000`
- 混合 10 种操作各 100 次 → 10 个元素，每 count 为 100

---

## 七、设计哲学：与项目工具类的统一风格

纵观 `src/utils/` 目录下的工具类，可以提炼出三条贯穿始终的设计原则：

| 原则 | DeltaEncoder | UploadQueue | useInfiniteScroll |
|------|:---:|:---:|:---:|
| **构造函数注入回调/依赖** | `constructor(callback, interval)` | `constructor(maxConcurrent)` | `useInfiniteScroll(loadMore, dataList, options)` |
| **统一的生命周期管理** | `destroy()` | `reset()` / `cancelAll()` | `onUnmounted` 清理 |
| **单一职责，无副作用** | 只做合并，不负责发送 | 只做限流，不负责上传 | 只做检测，不负责渲染 |

`DeltaEncoder` 的设计语言与前两者保持高度一致，使得这一工具集在协作编辑模块中形成了一套可预测、可组合的**基础设施层**。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L81-L84), [uploadQueue.ts](src/utils/uploadQueue.ts#L61-L75), [useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L98-L102)

---

## 延伸阅读

- [WebSocket 实时编辑架构：心跳保活与指数退避重连](17-websocket-shi-shi-bian-ji-jia-gou-xin-tiao-bao-huo-yu-zhi-shu-tui-bi-zhong-lian) — 了解消息的下游投递机制
- [协作消息协议：编辑动作同步与冲突处理](19-xie-zuo-xiao-xi-xie-yi-bian-ji-dong-zuo-tong-bu-yu-chong-tu-chu-li) — 了解聚合后的消息如何在协作上下文中被消费
- [并发上传队列：基于信号量的限流控制器（UploadQueue）](9-bing-fa-shang-chuan-dui-lie-ji-yu-xin-hao-liang-de-xian-liu-kong-zhi-qi-uploadqueue) — 同一设计风格下的并发控制工具对比