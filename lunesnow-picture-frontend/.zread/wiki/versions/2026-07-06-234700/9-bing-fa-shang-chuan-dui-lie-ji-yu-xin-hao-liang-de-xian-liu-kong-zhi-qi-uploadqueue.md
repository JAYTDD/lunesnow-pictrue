在选择"批量上传"模式时，用户一次可能拖入 20 张甚至 50 张图片。如果所有文件同时发起 HTTP 请求，浏览器连接池会迅速饱和、服务端负载飙升，最终反而导致整体吞吐量下降。这正是 **UploadQueue** 要解决的经典工程问题——**用有限的并发窗口，换取传输的稳定与高效**。

UploadQueue 是一个轻量级的通用并发控制器，核心思想是**信号量（Semaphore）模式**：维护一个固定大小的"运行槽位"，槽位满则任务排队等待，槽位空则从队列中取出下一个任务执行。它不依赖任何第三方库，全部基于 Promise 实现，源码仅有 116 行。

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L1-L116)

---

## 架构总览：信号量与 Promise 队列

UploadQueue 的设计可以拆解为三个层次：

```mermaid
flowchart TD
    A[外部调用 enqueue task] --> B{检查<br/>running < maxConcurrent<br/>&& !paused && !cancelled}
    B -->|是| C[执行任务 running++]
    B -->|否| D[任务入队等待]
    C --> E[task() 执行异步操作]
    E --> F[任务完成 running--]
    F --> G{已取消或暂停？}
    G -->|否| B
    G -->|是| H[停止调度]
    
    style B fill:#f9f,stroke:#333,stroke-width:2px
    style E fill:#bbf,stroke:#333,stroke-width:2px
```

从数据结构角度，队列内部维护两个核心状态：

| 属性 | 类型 | 作用 |
|------|------|------|
| `queue` | `Array<{task, resolve, reject}>` | 等待队列，存储尚未分配槽位的任务及其 Promise 控制器 |
| `running` | `number` | 当前正在执行的任务数，取值范围 `[0, maxConcurrent]` |
| `maxConcurrent` | `number` | 最大并发数，构造函数传入，默认 3 |
| `paused` | `boolean` | 暂停标记，暂停时新任务入队但不执行 flush |
| `cancelled` | `boolean` | 取消标记，取消后清空队列且不再调度新任务 |

关键设计细节在于 `queue` 数组存储的元素——每项包含 `task`（真正的上传函数）、`resolve` 和 `reject`（外层 Promise 的控制器）。这种"Promise 嵌套"模式实现了 **任务入队时即返回一个 Promise**，调用方可以 `await` 整个队列完成，而不需要感知调度细节。

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L7-L32)

---

## 核心机制：flush 调度器

`flush()` 是整个队列的心脏，它在一个 while 循环中不断检查**是否可以取出新任务执行**：

```typescript
private flush() {
  while (this.running < this.maxConcurrent && this.queue.length > 0 && !this.paused && !this.cancelled) {
    const item = this.queue.shift()!   // 从队首取出
    this.running++                     // 占用一个槽位
    item
      .task()                          // 执行真正的异步操作
      .then(item.resolve)              // 成功→resolve 外层 Promise
      .catch(item.reject)              // 失败→reject 外层 Promise
      .finally(() => {
        this.running--                 // 释放槽位
        if (!this.cancelled && !this.paused) {
          this.flush()                 // 递归调度下一个任务
        }
      })
  }
}
```

这个循环的**退出条件**包含四个维度，任意一个满足即停止：

| 条件 | 含义 |
|------|------|
| `this.running >= this.maxConcurrent` | 并发槽位已满，等正在运行的任务完成后再尝试 |
| `this.queue.length === 0` | 队列已空，无任务可调度 |
| `this.paused === true` | 用户主动暂停，保留已运行的任务继续执行 |
| `this.cancelled === true` | 用户主动取消，不再调度任何新任务 |

最值得注意的细节是 `finally` 回调中的处理：当一个任务完成后（无论成功或失败），`running--` 释放槽位，然后**递归调用 `flush()`** 尝试取出下一个等待任务。这种递归设计保证了并发量始终维持在 `maxConcurrent` 水平，不会因为某个任务提前完成而出现"空窗期"。

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L94-L114)

---

## 队列生命周期：enqueue → pause / resume → cancel / reset

UploadQueue 提供了完整的生命周期控制方法，对应批量上传 UI 中的"暂停 / 继续 / 全部取消"操作：

### enqueue——入队即返回 Promise

```typescript
enqueue<T>(task: UploadTask<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    this.queue.push({ task, resolve, reject })
    if (!this.paused) {
      this.flush()
    }
  })
}
```

每次入队都创建一个新的 Promise，并将 `resolve` 和 `reject` 连同 `task` 一起存入队列。如果当前非暂停状态，立即触发 `flush()` 尝试执行。这意味着**调用方不需要手动管理调度逻辑**，只需 `await uploadQueue.enqueue(() => uploadFile(...))` 即可。

### pause / resume——精细化的用户控制

- **pause()**: 将 `paused` 置为 `true`，`flush()` 循环立即退出，已运行的任务继续执行不受影响
- **resume()**: 将 `paused` 置为 `false`，立即调用 `flush()` 恢复调度

这种设计与"取消"的关键区别在于：**暂停保留等待队列，恢复后继续执行；取消清空等待队列，已运行的任务完成后不再调度新任务**。

### cancelAll / reset——完整的清理链路

```typescript
cancelAll() {
  this.cancelled = true
  this.clear()       // 清空等待队列，reject 所有等待中的 Promise
  this.paused = false
}

reset() {
  this.cancelled = false
  this.paused = false
  this.running = 0
  this.queue = []
}
```

`cancelAll()` 采用"两阶段终止"策略：先标记 `cancelled = true` 阻止 `flush()` 调度新任务，再清空等待队列。正在运行的任务会在 `finally` 回调中检查 `cancelled` 标志，发现已取消则不再递归调度 `flush()`。`reset()` 用于**在取消后复用同一个队列实例**，将所有状态恢复初始值。

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L34-L92)

---

## 实战整合：BatchPictureUpload 中的队列消费

UploadQueue 在 `BatchPictureUpload.vue` 中与图片上传流程深度集成，形成了一套"选择 → 收集 → 并发上传 → 完成"的完整工作流：

```mermaid
flowchart LR
    subgraph 收集阶段[collecting]
        A[用户拖入文件] --> B[创建 UploadItem 列表]
        B --> C[点击"创建全部"按钮]
    end
    
    subgraph 上传阶段[uploading]
        C --> D[遍历 items 逐个 enqueue]
        D --> E[UploadQueue 限流执行]
        E --> F[每个任务：压缩 + 上传]
    end
    
    subgraph 完成阶段[done]
        F --> G[Promise.all 等待全部完成]
        G --> H[展示预览 + "完成"按钮]
    end
```

具体的任务函数结构如下：

```typescript
uploadQueue.enqueue(async () => {
  // 1. 超过 500KB 则先压缩
  if (item.file.size > 500 * 1024) {
    item.status = 'compressing'
    uploadFile = await compressImage(item.file)
  }
  
  // 2. 调用 API 上传，实时更新进度
  item.status = 'uploading'
  item.progress = 30
  const res = await uploadPictureUsingPost({}, params, uploadFile, {
    onUploadProgress: (e) => {
      item.progress = 30 + (e.loaded / e.total) * 70
    }
  })
  
  // 3. 更新状态为 done 或 error
  item.status = res.data.code === 0 ? 'done' : 'error'
})
```

每个 UploadItem 经历的状态流转为：**waiting → compressing（可选）→ uploading → done / error**。上传进度条分为两段：0-30% 表示压缩阶段（如果未压缩直接跳到 30%），30%-100% 表示 HTTP 上传进度。

UI 层通过 `uploadQueue.isPaused`、`uploadQueue.runningCount` 等计算属性驱动控制栏的显示状态，实现了"暂停 / 继续 / 全部取消"的实时交互反馈。

Sources: [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L1-L260)

---

## 设计权衡与使用边界

UploadQueue 的设计选择体现了**简洁优于完整、足够好优于全面**的工程哲学：

| 方面 | 当前实现 | 可能的替代方案 | 评价 |
|------|----------|---------------|------|
| **信号量机制** | 基于 Promise + 计数器的软件信号量 | 使用 `p-limit`、`async-mutex` 等库 | 零依赖，逻辑清晰，适合当前场景 |
| **取消策略** | 标记取消 + 不再调度（软取消） | AbortController + 网络请求中止 | 已运行的任务无法真正中止，但用户感知上队列不再执行 |
| **错误处理** | 单个任务失败不影响其他任务 | 失败自动重试 / 失败即终止全部 | 当前方案容错性好，符合用户体验预期 |
| **队列持久化** | 内存队列，刷新即丢失 | localStorage 持久化 + 断点续传 | 复杂度与收益的折中，当前方案已满足需求 |

一个重要的边界是：**UploadQueue 控制的是"发起请求的并发数"，而非"网络连接的并发数"**。浏览器对同一域名有默认的 `maxConnectionsPerOrigin` 限制（通常为 6），而队列默认 `maxConcurrent = 3`，因此在 Chrome / Firefox 等主流浏览器上不会触发连接池瓶颈。

---

## 单元测试结构

UploadQueue 的测试应当覆盖以下关键路径，但目前项目中尚未包含独立的测试文件。以下是建议的测试矩阵：

| 测试类别 | 验证点 |
|----------|--------|
| **正常流量** | enqueue 多个任务，验证最多同时执行 `maxConcurrent` 个 |
| **暂停恢复** | pause 后新任务不入队执行，resume 后恢复调度 |
| **取消清空** | cancelAll 后等待队列被清空，等待中的 Promise 被 reject |
| **错误传播** | 单个 task 抛出异常，reject 正确传递到外层 Promise |
| **重置复用** | reset 后队列可重新执行新任务 |
| **边界情况** | maxConcurrent = 1 串行执行 / maxConcurrent 大于任务数 |

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L1-L116)

---

## 延伸思考

UploadQueue 的实现虽然简单，但其背后的"信号量限流"思想贯穿整个前端工程领域：**HTTP 连接池限制、WebSocket 消息节流、IndexedDB 事务排队、GPU 纹理上传调度**——本质都在解决同一个问题：如何在不耗尽系统资源的前提下，最大化吞吐量。

对于本项目而言，当前 `maxConcurrent = 3` 是一个经过权衡的经验值。如果未来需要支持更大的批量上传（如 100+ 张），可以考虑引入**动态并发控制**：根据最近任务的平均耗时和错误率自动调整并发数，在稳定性和速度之间寻找最优平衡点。

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L1-L116)

---

**下一步阅读建议**：
- 如果你想了解上传前的**客户端图片压缩策略**，请阅读： [客户端图片压缩：基于 compressorjs 的智能压缩策略](8-ke-hu-duan-tu-pian-ya-suo-ji-yu-compressorjs-de-zhi-neng-ya-suo-ce-lue)
- 如果你想了解**单文件上传和 URL 上传**的实现差异，请阅读： [图片上传三种模式：单文件、批量文件与 URL 上传](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan)
- 如果你想了解整体的 **HTTP 客户端封装**（请求防抖、自动重试），请阅读： [HTTP 客户端封装：自动重试、请求防抖与 401 统一跳转](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan)