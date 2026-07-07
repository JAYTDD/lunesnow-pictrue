## 概览：基于锁的实时编辑同步模型

当多位编辑者在团队空间中同时操作同一张图片时，如何确保每位参与者都能实时看到他人的编辑动作，同时避免操作冲突和数据覆盖？本系统采用的方案是 **"锁 + 广播"** 模型：编辑权是一种互斥资源（mutex），同一时刻只允许一位用户持有编辑锁；持有锁的用户所做的每一次缩放、旋转操作，都会被实时广播给所有在线观察者。该模型通过四种核心消息类型（`ENTER_EDIT`、`EXIT_EDIT`、`EDIT_ACTION`、`BATCH`）实现状态同步，辅以 `DeltaEncoder` 进行高频操作的防抖合并，以降低带宽消耗。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L243-L264), [picture.ts](src/constants/picture.ts#L35-L53)

## 消息类型体系

协议定义了七种标准消息类型，涵盖了连接保活、编辑权协商、操作同步和系统通知四个维度。

| 消息类型 | 方向 | 用途 | 触发条件 |
|---------|------|------|---------|
| `PING` | 客户端 → 服务端 | 心跳探测 | 每 30 秒定时发送 |
| `PONG` | 服务端 → 客户端 | 心跳应答 | 收到 PING 后回应 |
| `ENTER_EDIT` | 双向 | 请求 / 广播进入编辑状态 | 用户点击"进入编辑"按钮 |
| `EXIT_EDIT` | 双向 | 请求 / 广播退出编辑状态 | 用户主动退出或关闭弹窗 |
| `EDIT_ACTION` | 服务端 → 客户端 | 广播单次编辑操作 | 服务端收到用户的编辑动作后转发 |
| `BATCH` | 客户端 → 服务端 | 批量发送聚合后的编辑操作 | DeltaEncoder 100ms 窗口到期 |
| `INFO` / `ERROR` | 服务端 → 客户端 | 系统通知或错误提示 | 后端业务逻辑触发 |

Sources: [picture.ts](src/constants/picture.ts#L35-L53), [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L119-L145)

消息传输采用 JSON 序列化格式，通过 `WebSocket.send(JSON.stringify(message))` 发送。服务端收到 `BATCH` 消息后，会将其中的操作拆解并重新以 `EDIT_ACTION` 广播给其他客户端。

## 编辑锁机制：互斥与所有权模型

编辑锁是冲突避免的核心。其设计原则是：**锁即编辑权，持有锁才能操作**。

### 锁状态机

```
                  ┌─────────────────┐
                  │   无人编辑(idle)  │
                  └────────┬────────┘
                           │ 用户 A 发送 ENTER_EDIT
                           ▼
                  ┌─────────────────┐
                  │  A 持有锁(active) │
                  │  编辑时长计时开始  │
                  └────────┬────────┘
               ┌───────────┼───────────┐
               │           │           │
               ▼           ▼           ▼
          A 发送 EXIT_EDIT  弹窗关闭     断开连接
               │           │           │
               └───────┬───┘           │
                       ▼               ▼
                  ┌─────────────────┐
                  │   无人编辑(idle)  │
                  └─────────────────┘
```

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L243-L267)

### 锁的边界条件

**首次请求**：用户点击"进入编辑"按钮，发送 `{ type: 'ENTER_EDIT' }`。服务端检查当前锁状态：若空闲则授予锁，并向所有连接广播 `ENTER_EDIT` 消息（含用户信息）；若已被他人持有则拒绝并返回 `ERROR`。

**持有中退出**：持有锁的用户通过三种方式释放锁：主动点击退出编辑（发送 `EXIT_EDIT`）、关闭编辑弹窗（`closeModal` 中调用 `websocket.disconnect(true)`）、或网络断开触发 `onclose`。无论何种方式，服务端检测到连接断开后自动释放锁并广播 `EXIT_EDIT`。

**二次确认保护**：退出编辑时弹出确认对话框，提示"退出后其他成员可以编辑此图片"，避免误操作导致编辑中断。这一设计考虑了团队协作中编辑工作的连续性和不可打断性。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L268-L278)

### 前端锁状态派生

前端并不存储锁本身，而是通过 `editingUser` 响应式变量追踪"当前谁在编辑"。由此派生出三个关键计算属性：

```typescript
// 是否可进入编辑：无人编辑时可用
const canEnterEdit = computed(() => !editingUser.value)

// 当前编辑者是否是本人
const isEditingByMe = computed(() => editingUser.value?.id === loginUser.id)

// 是否可操作编辑按钮：非团队空间默认可操作，团队空间仅锁持有者可操作
const canEdit = computed(() => {
  if (!isTeamSpace.value) return true
  return editingUser.value?.id === loginUser.id
})
```

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L235-L253)

当 `canEdit` 为 `false` 时，所有编辑按钮（旋转、缩放、确认裁切）均被禁用，并显示 tooltip 提示 `"{editingUser.userName} 正在编辑，请等待退出后操作"`。这种设计将锁的约束直接映射到 UI 交互层，从源头上杜绝了非授权操作。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L256-L262)

## 编辑动作同步：操作编码与广播

### 操作枚举

系统支持四种基本的图片编辑操作，定义在 `PICTURE_EDIT_ACTION_ENUM` 中：

| 操作标识 | 含义 | 对应 vue-cropper 方法 |
|---------|------|---------------------|
| `ZOOM_IN` | 放大 | `changeScale(1)` |
| `ZOOM_OUT` | 缩小 | `changeScale(-1)` |
| `ROTATE_LEFT` | 向左旋转 | `rotateLeft()` |
| `ROTATE_RIGHT` | 向右旋转 | `rotateRight()` |

Sources: [picture.ts](src/constants/picture.ts#L55-L73), [ImageCropper.vue](src/components/image/ImageCropper.vue#L72-L90)

### 操作执行与广播链路

```
┌──────────────┐      ┌───────────────┐      ┌──────────────┐      ┌──────────────┐
│  用户 A 点击   │ ──▶ │  changeScale() │ ──▶ │  editAction() │ ──▶ │ DeltaEncoder │
│  放大按钮      │     │  (vue-cropper) │     │  (本地方便)   │     │  pushAction  │
└──────────────┘      └──────────────┘      └──────────────┘      └──────┬───────┘
                                                                         │ 100ms 后
                                                                         ▼
┌──────────────┐      ┌───────────────┐      ┌──────────────┐      ┌──────────────┐
│  用户 B 的     │ ◀── │  executeAction │ ◀── │  WebSocket    │ ◀── │  BATCH 消息   │
│  vue-cropper  │     │  (isRemote)    │     │  onmessage    │     │  {ops: [...]}│
└──────────────┘      └──────────────┘      └──────────────┘      └──────────────┘
```

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L96-L100, L487-L492)

### 防广播回环（isRemoteAction 标志）

在分布式同步系统中，一个经典问题是**广播回环**：当用户 A 的操作通过 WebSocket 到达用户 B 时，如果用户 B 也在编辑同一张图片，B 不该将收到的远程操作再次广播回去，否则会形成无限循环。

解决方案是 `isRemoteAction` 标志位。在 `executeAction` 函数中，执行远程操作之前将标志置为 `true`，执行完毕后恢复 `false`。而 `editAction` 函数在广播前检查此标志：

```typescript
const editAction = (action: string) => {
  if (isRemoteAction) return  // 远程触发的操作不广播
  deltaEncoder?.pushAction(action)
}
```

同时 `executeAction` 内部调用的 `rotateLeft()`、`rotateRight()`、`changeScale()` 等函数也会调用 `editAction`，但因为有 `isRemoteAction` 守卫，这些调用不会产生新的广播。这一机制确保了操作在本地执行和远程同步之间的清晰分离。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L283-L290, L487-L492)

## DeltaEncoder：操作防抖与批量编码

`DeltaEncoder` 是一个基于时间窗口的操作聚合器。其核心思想是：将用户高频触发的离散操作（如连续点击放大按钮）在 100ms 窗口内合并为一条 `BATCH` 消息，统一发送。

### 数据结构

内部使用 `Map<string, number>` 作为待处理操作的缓冲区。`key` 为操作标识（如 `ZOOM_IN`），`value` 为该操作在窗口内的累计次数。

```typescript
interface EditOperation {
  editAction: string  // 操作标识
  count: number       // 窗口内该操作的累计次数
}
```

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L13)

### 工作流程

```
用户操作时间线：
  ZOOM_IN  ZOOM_IN  ROTATE_LEFT         ZOOM_IN
    │        │         │                  │
    ▼        ▼         ▼                  ▼
┌─────────────────────────────────────────────┐
│  pendingOps: { ZOOM_IN: 2, ROTATE_LEFT: 1 } │
└─────────────────────┬───────────────────────┘
                      │ 100ms 定时器到期
                      ▼
┌─────────────────────────────────────────────┐
│  BATCH 消息: { type: "BATCH", ops: [        │
│    { editAction: "ZOOM_IN", count: 2 },     │
│    { editAction: "ROTATE_LEFT", count: 1 }  │
│  ]}                                         │
└─────────────────────────────────────────────┘
```

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L15-L57)

### 关键设计决策

**100ms 窗口的合理性**：100ms 对应约 10fps 的发送频率。对于图片编辑操作（缩放、旋转），人眼的感知阈值约为 30-60fps，100ms 的聚合窗口在保持流畅度的同时，将单次操作的消息量降低了 5-10 倍（取决于用户点击频率）。

**首个操作触发定时器**：定时器仅在首次 `pushAction` 时启动，后续操作只做累加。这意味着如果用户只做一次操作，消息会在 100ms 后发出；如果用户连续操作，所有操作会被合并到同一条消息中。

**`reset()` 与 `destroy()` 的资源清理**：在组件卸载时调用 `deltaEncoder.destroy()` 清除定时器，避免内存泄漏。这与 WebSocket 的 `disconnect(true)` 形成配套的资源释放链。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L27-L34, L73-L83)

## PictureEditWebSocket：消息传输层

`PictureEditWebSocket` 是连接管理器，实现了心跳保活、指数退避重连和离线消息队列三个关键能力。这些能力在前一篇文档 [WebSocket 实时编辑架构：心跳保活与指数退避重连](17-websocket-shi-shi-bian-ji-jia-gou-xin-tiao-bao-huo-yu-zhi-shu-tui-bi-zhong-lian) 中已有详细阐述，此处仅讨论与消息协议直接相关的设计。

### 消息分发模式

采用**事件订阅**模式而非传统的回调注册。`on(type, handler)` 方法支持为同一消息类型注册多个监听器，`triggerEvent(type, data)` 会遍历并调用所有注册的处理器。这种模式与 Vue 的响应式系统配合良好——ImageCropper 的 `initWebsocket` 方法中为每种消息类型注册了独立的处理逻辑。

Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L108-L128)

### 离线消息队列

当网络断开时，`sendMessage` 不会丢弃消息，而是将其暂存到 `messageQueue` 数组中。重连成功后，`flushQueue` 方法会逐条发送队列中的所有消息。这对于 `ENTER_EDIT` 和 `EXIT_EDIT` 这类关键状态变更消息尤为重要——确保编辑权请求不会因网络抖动而丢失。

```typescript
sendMessage(message: object) {
  if (this.socket && this.socket.readyState === WebSocket.OPEN) {
    this.socket.send(JSON.stringify(message))
  } else {
    this.messageQueue.push(message)
  }
}
```

Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L77-L88)

## 冲突处理的边界场景分析

### 场景一：同时请求编辑锁

两个用户几乎同时点击"进入编辑"。由于 WebSocket 消息是串行到达服务端的，服务端可以原子地判断锁状态并决定授予谁。后到达的请求会收到 `ERROR` 类型消息告知"已被他人编辑"。前端通过 `message.error(msg.message)` 展示给用户。

### 场景二：编辑者断线

持有锁的用户网络断开时，`onclose` 触发，服务端感知到连接关闭后自动释放锁。其他用户通过 `EXIT_EDIT` 消息得知锁已释放，`editingUser` 置为 `undefined`，"进入编辑"按钮重新可用。释放延迟取决于心跳超时时间（10 秒），即最多 10 秒后锁可用。

### 场景三：操作执行时序交错

由于 WebSocket 的 TCP 传输保障了消息的有序性（FIFO），加之编辑锁机制确保同一时刻只有一人能产生操作，因此不存在操作序列的冲突。所有 `EDIT_ACTION` 消息的到达顺序即为其在服务端的接收顺序，各客户端按相同顺序执行，最终状态一致。

### 场景四：组件销毁时的资源释放

当用户关闭编辑弹窗时，`closeModal` 触发以下清理链：
1. 释放跨域 Blob URL（`releaseBlobUrl()`）
2. 发送 `EXIT_EDIT` 或调用 `websocket.disconnect(true)`
3. 清空 `messageQueue`（手动关闭时不重连，无需保留消息）
4. 销毁 `DeltaEncoder`（清除定时器）
5. 停止编辑时长计时器
6. 重置 `editingUser` 状态

这一完整的资源释放链确保了组件重新打开时不会残留旧的连接或状态。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L214-L228, L442-L456)

## 与后端协作的消息契约

前端发送的 `BATCH` 消息格式如下：

```json
{
  "type": "BATCH",
  "ops": [
    { "editAction": "ZOOM_IN", "count": 3 },
    { "editAction": "ROTATE_LEFT", "count": 1 }
  ]
}
```

服务端收到后，负责：
1. 解包 `ops` 数组
2. 将每条 `EditOperation` 按照 `count` 次数展开为单次操作
3. 向**除发送者外**的所有客户端广播 `EDIT_ACTION` 消息

服务端广播的 `EDIT_ACTION` 消息格式为：

```json
{
  "type": "EDIT_ACTION",
  "editActions": ["ZOOM_IN", "ZOOM_IN", "ZOOM_IN", "ROTATE_LEFT"],
  "user": { "id": 1, "userName": "Alice", "userAvatar": "..." }
}
```

前端收到后通过 `executeAction` 逐个执行，并依靠 `isRemoteAction` 标志防止回环广播。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L296-L307, L362-L373)

## 与其他模块的关系

该消息协议依赖以下基础设施：

- **PictureEditWebSocket**（消息传输层）：提供可靠的双向通信管道，心跳保活确保连接活跃度，指数退避重连增强网络容错性。详见 [WebSocket 实时编辑架构：心跳保活与指数退避重连](17-websocket-shi-shi-bian-ji-jia-gou-xin-tiao-bao-huo-yu-zhi-shu-tui-bi-zhong-lian)。
- **DeltaEncoder**（操作编码层）：降低高频操作的网络带宽消耗。详见 [操作防抖合并编码器（DeltaEncoder）：降低带宽消耗](18-cao-zuo-fang-dou-he-bing-bian-ma-qi-deltaencoder-jiang-di-dai-kuan-xiao-hao)。
- **空间权限枚举**：协作编辑仅在团队空间中启用（通过 `spaceType === SPACE_TYPE_ENUM.TEAM` 判断），个人空间不涉及多用户编辑锁。详见 [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan)。

## 总结：架构视角下的设计权衡

本协议的设计折射出实时协作系统中一个经典权衡：**一致性与可用性**。锁定模型选择了强一致性（strong consistency）——同一时刻只有一人能编辑，这彻底避免了操作冲突，但也牺牲了一定的并发可用性。这一决策符合图片编辑的业务特性：编辑是一个长耗时、不可中断的操作，不支持"合并"或"覆盖"语义，因此互斥锁定是自然且恰当的选择。

从实现层面看，协议核心代码仅涉及两个工具类（`PictureEditWebSocket`、`DeltaEncoder`）和一个组件（`ImageCropper`），总代码量约 800 行，却实现了心跳保活、断线重连、操作聚合、状态广播、冲突避免、资源清理等完整能力。这种"小而精"的设计符合该项目的整体架构哲学——每一层做且只做一件事。