团队空间中的图片编辑面临天然的多用户并发挑战：当多位成员同时对一张图片进行旋转和缩放时，如何保证操作不被覆盖、状态始终一致？传统 REST API 的请求-响应模型在此场景下力不从心，因为后端无法主动推送其他用户的编辑操作。`PictureEditWebSocket` 正是为应对这一挑战而设计的纯传输层工具类——它聚焦于连接的生命周期管理，通过**双定时器心跳保活**检测幽灵连接，以**指数退避重连**策略在断线后渐进恢复，搭配**断线消息队列**确保操作不丢失。本文将逐层剖析其架构设计，并结合 `ImageCropper.vue` 中的集成实践，展示从裸 WebSocket 到协同编辑状态机的完整链路。
Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L1-L242), [ImageCropper.vue](src/components/image/ImageCropper.vue#L1-L507)

## 三层架构总览：传输层、协议层与应用层

协同编辑系统的架构可以拆解为三个逻辑层次，每一层关注不同粒度的职责。以下 Mermaid 图展示了数据从前端用户操作到后端广播的完整流动路径：

```mermaid
flowchart LR
    subgraph A[应用层]
        V[Vue 组件<br/>ImageCropper.vue] --> D[DeltaEncoder<br/>操作聚合 100ms]
        D -->|BATCH 消息| W
    end

    subgraph B[传输层]
        W[PictureEditWebSocket<br/>连接管理器] -->|PING/PONG| S[心跳保活]
        W -->|指数退避| R[重连恢复]
        W --> MQ[messageQueue<br/>断线缓存]
    end

    subgraph C[协议层]
        W -->|JSON 消息| WS[WebSocket 连接]
        WS -->|EDIT_ACTION| O[其他客户端]
    end

    A --> B --> C
```

**传输层**（`PictureEditWebSocket`）是基石，它不关心消息的业务含义，只负责：建立/关闭连接、心跳检测连接活性、断线后按指数退避策略重连、缓存断线期间的消息。**协议层**定义了消息类型枚举（`PICTURE_EDIT_MESSAGE_TYPE_ENUM`），包括 `ENTER_EDIT`、`EXIT_EDIT`、`EDIT_ACTION`、`BATCH` 等 8 种消息类型，以及由此构成的编辑锁状态机。**应用层**（`ImageCropper.vue`）通过 `DeltaEncoder` 聚合连续操作后，调用 `PictureEditWebSocket.sendMessage()` 发送消息，并通过 `on()` 注册的事件监听器响应远程操作。
Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L1-L50), [picture.ts](src/constants/picture.ts#L22-L57), [ImageCropper.vue](src/components/image/ImageCropper.vue#L270-L398)

## 双定时器心跳保活：30s PING / 10s 超时检测

WebSocket 的长连接特性在网络不稳定的环境中面临一个核心困境：连接断开时，客户端和服务端都不会立即感知，导致"幽灵连接"——客户端认为连接还在，但实际上消息已无法送达。浏览器 WebSocket API 仅提供 `onclose` 回调，但很多网络异常（如 Wi-Fi 断连、路由器重启）不会触发它。

`PictureEditWebSocket` 采用**双定时器模式**解决此问题：一个定时器负责定期发送心跳，另一个负责检测心跳响应是否超时。其运作时序如下：

1. 连接建立（`onopen`）后立即调用 `startHeartbeat()`，启动 `heartbeatTimer`（`setInterval`），每 **30 秒**发送一条 `{ type: 'PING' }` 消息
2. 每次 PING 发送后，同时启动一个 **10 秒**的 `heartbeatTimeout` 定时器（`setTimeout`）
3. 若在 10 秒内收到服务端回复的 `{ type: 'PONG' }` 消息，`onmessage` 中检测到 `PONG` 类型后调用 `stopHeartbeatTimeout()` 清除超时定时器
4. 若 10 秒内未收到 PONG，`heartbeatTimeout` 到期执行，调用 `this.socket?.close()` 主动关闭连接，进而触发 `onclose` 进入重连流程

这个 30s/10s 的双窗口设计经过精细考量：30 秒的心跳间隔足够宽松，不会对网络产生显著负担——一条 `{"type":"PING"}` 消息仅约 15 字节；10 秒的超时窗口则足够紧凑，能在 40 秒内（30s 发送间隔 + 10s 等待超时）检测到连接中断，相比 TCP keepalive 默认的 2 小时超时，响应速度快了近两个数量级。

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server

    C->>S: PING (每 30s)
    C->>C: 启动 10s 超时定时器
    S->>C: PONG
    C->>C: 清除超时定时器

    Note over C,S: 第二次心跳 - 异常场景
    C->>S: PING
    C->>C: 启动 10s 超时定时器
    Note over S: 网络中断
    C->>C: 10s 后超时
    C->>C: socket.close()
    C->>C: 触发 onclose → 进入重连
```

Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L107-L153)

| 定时器 | 类型 | 职责 | 时间 | 关联方法 |
|--------|------|------|------|----------|
| `heartbeatTimer` | `setInterval` | 周期性发送 PING | 每 30s | `startHeartbeat()` / `stopHeartbeat()` |
| `heartbeatTimeout` | `setTimeout` | PONG 到达超时检测 | 10s | `startHeartbeatTimeout()` / `stopHeartbeatTimeout()` |

一个值得留意的实现细节是：`stopHeartbeat()` 方法内部同时调用了 `stopHeartbeatTimeout()`——这意味着无论是正常关闭连接还是收到 PONG，心跳超时定时器都会被清除，避免了多个定时器竞争导致的误判。此外，`onclose` 回调中调用 `stopHeartbeat()` 确保连接关闭后不会再有心跳残留。
Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L119-L153)

## 指数退避重连：从 1s 到 16s 的渐进式恢复

当连接断开时，简单的固定间隔重连策略存在两个相互矛盾的问题：若间隔过短（如 1 秒固定重试），在网络尚未恢复时会产生大量无效请求，既浪费带宽又可能被服务端限流；若间隔过长（如 30 秒固定重试），用户会感到明显的卡顿。`PictureEditWebSocket` 采用**指数退避**（Exponential Backoff）策略来解决这个权衡。

重连的入口是 `onclose` 回调。但并非所有 `onclose` 都应触发重连——用户手动调用 `disconnect(true)` 时，`isManualClose` 标志被设为 `true`，`onclose` 中会跳过重连逻辑。这个标志是区分"用户主动断开"和"意外断开"的核心开关：

```typescript
// 手动关闭：不触发重连
disconnect(manual: boolean = false) {
  if (manual) {
    this.isManualClose = true
    this.stopHeartbeat()
    this.stopHeartbeatTimeout()
    this.stopReconnect()
    this.clearQueue()
  }
  this.socket?.close()
}

// onclose 中判断
onclose = (event) => {
  if (!this.isManualClose) {
    this.reconnect()  // 仅非手动关闭触发重连
  }
}
```

重连延迟的计算公式为 `Math.min(1000 * Math.pow(2, this.retryCount), 16_000)`，产生的退避序列为：**1s → 2s → 4s → 8s → 16s**（上限 5 次）。值得注意的是，第 5 次重试理论延迟应为 `2^5 = 32s`，但被 `Math.min()` 截断至 16s——这是因为超过 30 秒的重试间隔会超过心跳间隔（30s），可能导致用户在重试成功前就触发了心跳超时误判。5 次重试全部失败后，触发 `reconnect_failed` 事件，`ImageCropper.vue` 中对应的处理是提示用户"请检查网络后刷新页面"。

```mermaid
flowchart TD
    A[onclose 触发] --> B{isManualClose?}
    B -->|true| C[不处理]
    B -->|false| D{retryCount >= maxRetry?}
    D -->|是| E[触发 reconnect_failed]
    D -->|否| F[计算延迟<br/>1s * 2^retryCount]
    F --> G[延迟上限 16s]
    G --> H[retryCount++]
    H --> I[setTimeout 等待]
    I --> J[调用 connect()]
    J --> K{连接成功?}
    K -->|是| L[resetReconnect<br/>retryCount=0]
    K -->|否| D
```

`resetReconnect()` 方法在 `onopen`（连接成功建立）时被调用，将 `retryCount` 归零、`isManualClose` 重置为 `false`、并清除尚未触发的重连定时器。这个复位操作确保了下次断线从 1 秒重新开始退避，不会因历史重试次数累积而跳过低延迟阶段。
Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L156-L191)

## 断线消息队列：可靠投递的防御性拷贝

WebSocket 断开期间，用户的操作不能凭空消失——这是协同编辑最基本的一致性要求。`PictureEditWebSocket` 通过 `messageQueue` 数组实现了断线缓存，其核心逻辑在 `sendMessage()` 方法中：

```typescript
sendMessage(message: object) {
  if (this.socket && this.socket.readyState === WebSocket.OPEN) {
    this.socket.send(JSON.stringify(message))
  } else {
    this.messageQueue.push(message)
    console.warn('WebSocket 未连接，消息已入队，等待重连后发送')
  }
}
```

当连接处于 `OPEN` 状态时，消息直接序列化为 JSON 发送；否则消息被推入 `messageQueue` 数组暂存。重连成功后，`onopen` 回调调用 `flushQueue()` 逐条发送缓存消息：

```typescript
private flushQueue() {
  if (this.messageQueue.length === 0) return
  const queue = [...this.messageQueue]
  this.messageQueue = []
  queue.forEach((msg) => this.sendMessage(msg))
}
```

这里有一个精巧的**防御性拷贝模式**：先将 `messageQueue` 的内容通过扩展运算符 `[...this.messageQueue]` 复制到局部变量 `queue`，然后立即清空原队列（`this.messageQueue = []`），最后逐条调用 `this.sendMessage(msg)`。这样做的原因是：`sendMessage` 在被 `flushQueue` 调用时，由于连接已处于 OPEN 状态，消息会直接通过 WebSocket 发送而不会再次入队——但若在遍历过程中连接意外断开，`sendMessage` 会将后续消息再次推入队列。防御性拷贝确保了：即使遍历中断，新入队的消息不会与已发送的消息混淆。

此外，手动关闭连接时调用的 `clearQueue()` 会清空所有缓存消息，避免用户主动离开后残留的无效消息在下次意外重连时发送。
Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L72-L91)

## 自定义事件系统：轻量级发布-订阅

`PictureEditWebSocket` 内部实现了一个轻量级的发布-订阅事件系统，用于解耦 WebSocket 原始消息与业务逻辑。`eventHandlers` 是一个以字符串为键、处理器函数数组为值的 `Record<string, Function[]>` 字典：

```typescript
private eventHandlers: Record<string, ((data?: any) => void)[]>

on(type: string, handler: (data?: any) => void) {
  if (!this.eventHandlers[type]) {
    this.eventHandlers[type] = []
  }
  this.eventHandlers[type].push(handler)
}

private triggerEvent(type: string, data?: any) {
  const handlers = this.eventHandlers[type]
  if (handlers) {
    handlers.forEach((handler) => handler(data))
  }
}
```

这个事件系统相比直接使用 `addEventListener` 有三个优势：第一，类型安全——`on(type, handler)` 的 `type` 参数支持 `PICTURE_EDIT_MESSAGE_TYPE_ENUM` 中的任意值，也支持自定义事件名如 `'reconnect'` 和 `'reconnect_failed'`；第二，`triggerEvent` 被封装在内部，外部无法直接触发事件，只能通过 `on()` 注册监听，体现了封装性；第三，事件处理器的注册和清理均由 `PictureEditWebSocket` 管理，不会与 Vue 组件的生命周期产生耦合。

`ImageCropper.vue` 中注册了 7 个事件监听器，覆盖了协同编辑的全部通信场景：

| 事件类型 | 来源 | 触发时机 | 消费者行为 |
|---------|------|---------|-----------|
| `INFO` | 服务端 | 后端通知（如"新用户加入"） | `message.info()` 展示提示 |
| `ERROR` | 服务端 | 操作被拒绝或异常 | `message.error()` 展示错误 |
| `ENTER_EDIT` | 服务端广播 | 某用户获得编辑锁 | 设置 `editingUser`、启动计时器 |
| `EXIT_EDIT` | 服务端广播 | 某用户退出编辑 | 清除 `editingUser`、停止计时器 |
| `EDIT_ACTION` | 服务端广播 | 其他用户执行编辑操作 | `executeAction()` 本地镜像操作 |
| `reconnect` | 内部触发 | 即将进行第 N 次重连 | 展示重连进度提示 |
| `reconnect_failed` | 内部触发 | 5 次重连全部失败 | 提示用户刷新页面 |

Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L83-L104), [ImageCropper.vue](src/components/image/ImageCropper.vue#L275-L398)

## 连接生命周期管理：从创建到销毁

WebSocket 连接的创建和销毁与 `ImageCropper` 弹窗的可见性严格绑定。这是通过 Vue 的 `watch` 和 `onUnmounted` 生命周期钩子实现的：

```typescript
watch(
  [() => visible.value, isTeamSpace],
  () => {
    if (isTeamSpace.value && visible.value) {
      initWebsocket()
    }
  },
)
```

只有当模态框 `visible` 为 `true` **且**当前空间为团队空间（`isTeamSpace`）时，才初始化 WebSocket 连接。个人空间中的图片编辑不需协同同步，直接操作本地 `vue-cropper` 实例即可，无需创建 WebSocket。

`initWebsocket()` 方法每次调用前都会先断开旧连接并销毁旧的 `DeltaEncoder`：

```typescript
const initWebsocket = () => {
  // 防止之前的连接未释放
  if (websocket) {
    websocket.disconnect()
  }
  if (deltaEncoder) {
    deltaEncoder.destroy()
  }
  websocket = new PictureEditWebSocket(pictureId)
  // ... 注册事件、建立连接
}
```

组件卸载时，`onUnmounted` 钩子执行完整的清理链：释放跨域 Blob URL → 手动断开 WebSocket（`disconnect(true)`，设置 `isManualClose` 避免触发重连）→ 销毁 DeltaEncoder → 清除编辑状态 → 停止计时器。这一清理链中的每一步都带有防御性判断（`if (websocket)`、`if (deltaEncoder)`），确保在组件尚未初始化完成就卸载时不会报错。

一个值得注意的设计是：`closeModal()`（弹窗关闭事件的回调）和 `onUnmounted` 执行的清理逻辑几乎完全一致。虽然是冗余代码，但体现了防御性编程思想——Vue 的异步卸载机制可能存在时序问题（如 `<KeepAlive>` 缓存场景），独立的清理路径确保了 WebSocket 不会在任何情况下泄漏。
Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L195-L436)

## 编辑锁状态机：协同协议落地

`PictureEditWebSocket` 本身不包含任何业务逻辑——它是纯粹的传输层工具。协同编辑的**锁状态机**实现在 `ImageCropper.vue` 中，这是 WebSocket 事件与 Vue 响应式系统交汇的地方。锁状态机的核心状态是 `editingUser` 响应式引用：

```typescript
const editingUser = ref<API.UserVO>()
const isEditingByMe = computed(() => editingUser.value?.id === loginUser.id)
const canEdit = computed(() => {
  if (!isTeamSpace.value) return true
  return editingUser.value?.id === loginUser.id
})
```

编辑锁的完整生命周期如下：

**进入编辑**：用户点击"进入编辑"按钮 → `enterEdit()` 发送 `{ type: 'ENTER_EDIT' }` → 服务端确认后广播 `ENTER_EDIT` 消息携带 `user` 信息 → 所有客户端设置 `editingUser.value = msg.user` → 如果 `msg.user.id === loginUser.id`，启动编辑时长计时器（`startDurationTimer()`）。

**编辑操作广播**：用户旋转/缩放图片 → `editAction()` 被调用 → 内部检查 `isRemoteAction` 标志（防止广播回环）→ 通过 `DeltaEncoder.pushAction()` 聚合操作 → 100ms 后以 `BATCH` 消息发送给后端 → 后端解包并广播 `EDIT_ACTION` 给其他客户端 → 远程客户端通过 `executeAction()` 在本地镜像执行。

**退出编辑**：用户点击"退出编辑" → `confirmExitEdit()` 弹出确认对话框（防止误操作）→ 确认后发送 `{ type: 'EXIT_EDIT' }` → 服务端广播 `EXIT_EDIT` → 所有客户端将 `editingUser.value` 置为 `undefined`。

**广播回环防护**是协议中最微妙的设计：当本地用户执行旋转操作时，`rotateLeft()` 会调用 `editAction()`；但在 `editAction()` 内部，首先检查 `isRemoteAction` 标志——如果 `true`（表示该操作由 WebSocket 远程触发），则跳过 `deltaEncoder.pushAction()`，避免将本地已执行的远程操作再次广播回服务端形成无限循环。

```mermaid
stateDiagram-v2
    [*] --> IDLE: 弹窗打开
    IDLE --> EDITING: 用户点击"进入编辑"
    EDITING --> IDLE: 用户点击"退出编辑"
    EDITING --> EDITING: 执行编辑操作
    EDITING --> IDLE: 其他用户抢占（服务器策略）
    IDLE --> LOCKED: 其他用户进入编辑
    LOCKED --> IDLE: 其他用户退出编辑
    IDLE --> [*]: 弹窗关闭
```

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L220-L470), [picture.ts](src/constants/picture.ts#L22-L68)

## 与 DeltaEncoder 的集成：操作去重与频控合并

`DeltaEncoder` 是协同编辑系统中的"节流阀"。当用户快速连续点击旋转按钮时，如果不加控制地逐条发送 WebSocket 消息，不仅浪费带宽，还会给后端造成不必要的处理压力。`DeltaEncoder` 采用**聚合窗口**模式：在 100ms 的时间窗口内，相同类型的操作会被合并为一条消息，并累加计数。

在 `ImageCropper.vue` 中，`DeltaEncoder` 与 `PictureEditWebSocket` 的集成点位于 `initWebsocket()` 方法：

```typescript
deltaEncoder = new DeltaEncoder((ops) => {
  websocket?.sendMessage({
    type: PICTURE_EDIT_MESSAGE_TYPE_ENUM.BATCH,
    ops: ops,
  })
})
```

`ops` 是一个 `EditOperation[]` 数组，每个元素包含 `editAction`（操作类型，如 `'ZOOM_IN'`）和 `count`（执行次数）。例如，用户连续点击了 5 次放大按钮，`DeltaEncoder` 不会发送 5 条消息，而是发送一条 `{ type: 'BATCH', ops: [{ editAction: 'ZOOM_IN', count: 5 }] }`。后端收到 `BATCH` 消息后解包，逐条广播 `EDIT_ACTION` 给其他客户端，其他客户端通过 `executeAction()` 在本地镜像执行对应次数。

这种"前端聚合、后端解包"的协作模式，将网络传输的消息量从 O(n) 降低到 O(1)（相同操作类型下），在快速连续操作的场景中效果显著。`DeltaEncoder` 的独立原理详解可参见[操作防抖合并编码器（DeltaEncoder）：降低带宽消耗](18-cao-zuo-fang-dou-he-bing-bian-ma-qi-deltaencoder-jiang-di-dai-kuan-xiao-hao)。
Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L318-L326), [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L85)

## 消息协议全景枚举

整个编辑协议的 8 种消息类型定义在 `src/constants/picture.ts` 中：

| 消息类型 | 方向 | 触发条件 | 响应行为 |
|----------|------|----------|----------|
| `INFO` | Server → Client | 服务端状态变更或通知 | 展示 `message.info()` |
| `ERROR` | Server → Client | 操作被拒绝或异常 | 展示 `message.error()` |
| `ENTER_EDIT` | Client → Server → Broadcast | 用户点击"进入编辑" | 设置 `editingUser`，启动计时器 |
| `EXIT_EDIT` | Client → Server → Broadcast | 用户点击"退出编辑" | 清除 `editingUser`，停止计时器 |
| `EDIT_ACTION` | Server → Client | 其他用户操作 | `executeAction()` 本地镜像执行 |
| `BATCH` | Client → Server | DeltaEncoder 聚合后 | 服务端解包并广播 `EDIT_ACTION` |
| `PING` | Client → Server | 心跳定时器触发（30s） | 服务端回复 PONG |
| `PONG` | Server → Client | 收到 PING | 清除心跳超时定时器 |

其中 `PING`/`PONG` 由心跳子系统在 `onmessage` 中直接处理，不由 `triggerEvent` 分发——这是性能考量，避免心跳消息经过事件系统增加不必要的处理开销。
Sources: [picture.ts](src/constants/picture.ts#L22-L57)

## 架构决策与设计哲学

`PictureEditWebSocket` 的设计体现了前端长连接项目中几个容易被忽视的核心原则：

**网络的不可靠性是常态而非异常。** 代码中超过 40% 的代码量（心跳 + 重连 + 消息队列）都在处理异常场景——这不是过度工程，而是对网络本质的尊重。双定时器心跳将连接中断的检测时间从 TCP 默认的 2 小时压缩到 40 秒，指数退避避免了重连风暴，消息队列确保了零丢失。

**关注点分离。** 将 `PictureEditWebSocket` 设计为纯传输层工具、将协同状态机放在 `ImageCropper.vue` 中，使 WebSocket 层不关心消息的业务含义，只负责可靠投递和生命周期管理。这使得 `PictureEditWebSocket` 可以在不修改内部逻辑的情况下，复用于其他实时场景（如消息通知、数据同步）。

**防御性编程。** 从 `flushQueue` 的防御性拷贝、到 `stopHeartbeat` 同时清除心跳超时定时器、再到 `closeModal` 和 `onUnmounted` 的冗余清理路径——每个看似"多余"的代码都在防范某个已经被经验验证过的边界场景。

若要深入理解协同编辑的完整链路，建议继续阅读[操作防抖合并编码器（DeltaEncoder）：降低带宽消耗](18-cao-zuo-fang-dou-he-bing-bian-ma-qi-deltaencoder-jiang-di-dai-kuan-xiao-hao)了解操作聚合原理，以及[协作消息协议：编辑动作同步与冲突处理](19-xie-zuo-xiao-xi-xie-yi-bian-ji-dong-zuo-tong-bu-yu-chong-tu-chu-li)了解服务端的消息分发与冲突解决策略。