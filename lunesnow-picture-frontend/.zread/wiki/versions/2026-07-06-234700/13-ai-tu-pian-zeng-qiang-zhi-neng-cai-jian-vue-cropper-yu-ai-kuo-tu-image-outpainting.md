图片上传后的增强处理是云图库区别于传统存储的核心增值能力。本页解析两个互补的图片增强组件——**ImageCropper**（基于 vue-cropper 的交互式裁剪）与 **ImageOutPainting**（基于阿里云通义万相 API 的 AI 扩图）——的架构设计与实现细节。前者解决"如何精确截取图片的局部区域"，后者解决"如何用 AI 智能扩展图片的边界内容"。两个组件均以 **Modal 弹窗**形式嵌入 `AddPicturePage.vue` 的编辑栏，通过 `defineExpose({ openModal })` 暴露给父组件调用。特别值得关注的是，裁剪组件在团队空间中集成了 **WebSocket 实时协作锁机制**，而扩图组件则完整展示了**异步任务创建 + 指数退避轮询**的经典模式。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L1-L507) | [ImageOutPainting.vue](src/components/image/ImageOutPainting.vue#L1-L275) | [AddPicturePage.vue](src/pages/picture/AddPicturePage.vue#L1-L328)

---

## 一、架构全景：从入口到组件的集成路径

```mermaid
flowchart TD
    A[AddPicturePage.vue] -->|uploadType !== 'batch'| B[编辑栏 edit-bar]
    B --> C[ImageCropper - 编辑图片按钮]
    B --> D[ImageOutPainting - AI扩图按钮]
    
    C --> E{空间类型判断}
    E -->|团队空间| F[WebSocket 协作锁]
    E -->|私有空间| G[直接编辑]
    
    F --> H[PictureEditWebSocket]
    F --> I[DeltaEncoder 防抖合并]
    
    D --> J[创建扩图任务 API]
    J --> K[指数退避轮询]
    K --> L{任务状态}
    L -->|SUCCEEDED| M[显示结果 → 上传]
    L -->|FAILED| N[显示失败]
    L -->|PENDING/RUNNING| K
    
    C --> O[获取裁剪 Blob]
    O --> P[uploadPictureUsingPost]
    
    M --> Q[uploadPictureByUrlUsingPost]
```

**集成方式**：父组件通过模板引用（`ref`）获取子组件实例，调用 `openModal()` 打开弹窗。裁剪或扩图完成后，子组件通过 `onSuccess` 回调将新图片数据传回父组件，更新 `picture` 响应式引用，使下方的图片信息表单始终与最新版本同步。

Sources: [AddPicturePage.vue](src/pages/picture/AddPicturePage.vue#L103-L122)

---

## 二、ImageCropper：智能裁剪组件

### 2.1 跨域图片处理的基石问题

vue-cropper 依赖于 `<canvas>` 进行图片裁剪操作。当图片源为跨域资源时（所有从 CDN 或对象存储加载的图片均属此类），Canvas 会被标记为"被污染"（tainted），调用 `toDataURL()` 或 `getCropBlob()` 时会抛出安全错误。

**解决方案**：利用 Fetch API 将跨域图片转换为 Blob，再通过 `URL.createObjectURL()` 创建同源 Blob URL 传递给 vue-cropper。

```typescript
// 将跨域 URL 转为 Blob，传给 vue-cropper 后 Canvas 不会被污染
watch(
  () => props.imageUrl,
  async (newUrl) => {
    releaseBlobUrl()                 // 释放前一个 Blob URL
    if (newUrl) {
      try {
        const res = await fetch(newUrl, { mode: 'cors' })
        const blob = await res.blob()
        imageUrlBlob.value = URL.createObjectURL(blob)
      } catch {
        imageUrlBlob.value = newUrl || ''  // 降级：同源时直接用原 URL
      }
    }
  },
  { immediate: true },
)
```

**关键设计决策**：
- 使用 `watch` 而非 `watchEffect`：因 async watchEffect 会在 `await` 之后写入已追踪的 `imageUrlBlob`，触发无限循环
- `releaseBlobUrl()` 必须在每次更新和组件卸载时调用，防止 Blob URL 内存泄漏

### 2.2 裁剪操作与上传流程

用户对 vue-cropper 组件进行缩放、旋转操作后，点击"确认"触发完整链路：

```
handleConfirm()
  → cropperRef.value.getCropBlob(blob => { ... })
  → new File([blob], fileName, { type: blob.type })
  → uploadPictureUsingPost(params, {}, file)
  → props.onSuccess?.(res.data.data)
  → closeModal()
```

其中 `uploadPictureUsingPost` 使用 `FormData` 格式上传文件，若 `picture.id` 存在则传入 ID 实现覆盖更新。裁剪后的图片统一输出为 PNG 格式（`output-type="png"`），以保证透明背景信息的保留。四个操作按钮（左旋、右旋、放大、缩小）均通过 cropperRef 调用 vue-cropper 的底层 API 实现。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L72-L140)

### 2.3 团队空间协作锁机制

这是本组件最复杂的功能模块。在团队空间中，同一张图片可能被多个成员同时编辑，需要通过 WebSocket 实现**编辑权互斥**。

#### 2.3.1 锁状态机

```
空闲 (editingUser = undefined)
  └─ 用户点击"进入编辑" → 发送 ENTER_EDIT → 服务端广播 ENTER_EDIT
     └─ 锁定 (editingUser = 某用户)
        ├─ 编辑者本人：按钮可用、显示计时器、可退出
        ├─ 其他用户：按钮禁用、显示"XXX 正在编辑"
        └─ 退出编辑 → 发送 EXIT_EDIT → 服务端广播 EXIT_EDIT → 回到空闲
```

#### 2.3.2 权限派生计算

```typescript
const canEdit = computed(() => {
  if (!isTeamSpace.value) return true       // 私有空间无限制
  return editingUser.value?.id === loginUser.id  // 团队空间需锁定
})

const lockDisabledReason = computed(() => {
  if (!editingUser.value) return ''
  if (isEditingByMe.value) return ''
  return `${editingUser.value.userName} 正在编辑，请等待退出后操作`
})
```

退出编辑时使用 `Modal.confirm` 二次确认，防止误操作导致编辑权被他人抢占。编辑持续时长通过 `setInterval` 实时计算并以 `MM:SS` 格式展示。

#### 2.3.3 WebSocket 事件驱动架构

组件在弹窗打开且为团队空间时，通过 `watch([visible, isTeamSpace], ...)` 初始化 WebSocket 连接。使用 `PictureEditWebSocket` 类管理连接生命周期，监听以下协议事件：

| 消息类型 | 方向 | 用途 |
|---------|------|------|
| `ENTER_EDIT` | 发→收 | 请求进入编辑 / 广播编辑者加入 |
| `EXIT_EDIT` | 发→收 | 请求退出编辑 / 广播编辑者离开 |
| `EDIT_ACTION` | 收 | 接收远程用户的编辑操作并执行 |
| `BATCH` | 发 | 发送防抖聚合后的批量操作 |
| `INFO` / `ERROR` | 收 | 服务端推送的通知或错误信息 |
| `PING` / `PONG` | 双向 | 心跳保活（30s 间隔，10s 超时） |

**广播回环防护**：通过 `isRemoteAction` 标志位实现——远程触发的 `executeAction()` 设置标志为 `true`，本地的 `editAction()` 检查该标志，远程操作不广播回去。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L213-L460)

### 2.4 DeltaEncoder：操作防抖合并编码器

连续快速的缩放/旋转操作会产生大量 WebSocket 消息。`DeltaEncoder` 通过**100ms 聚合窗口**将同类型操作合并为一条 `BATCH` 消息：

```typescript
pushAction('ZOOM_IN')   // count: 1
pushAction('ZOOM_IN')   // count: 2
pushAction('ZOOM_IN')   // count: 3
// 100ms 后发送：{ type: 'BATCH', ops: [{ editAction: 'ZOOM_IN', count: 3 }] }
```

这种设计将原本每次操作都发送一条消息的模式，降级为"同类型操作聚合后一次性发送"，在大幅减少消息量的同时不丢失操作语义。服务端收到 `BATCH` 消息后可根据 `count` 值回放多次操作。

Sources: [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L85)

---

## 三、ImageOutPainting：AI 扩图组件

### 3.1 异步任务架构

AI 扩图基于阿里云通义万相 API（Image OutPainting），采用**异步任务模式**：前端发起创建任务请求 → 服务端返回 `taskId` → 前端轮询任务状态 → 任务完成时获取结果 URL。

```
createTask()
  → createPictureOutPaintingTaskUsingPost({ pictureId, parameters: { xScale: 2, yScale: 2 } })
  → 获得 taskId
  → startPolling()  // 开始异步轮询
```

**扩图参数**：当前默认 `xScale: 2, yScale: 2`，即宽高各扩展至原来的 2 倍。完整的参数体系包含 `topOffset`、`bottomOffset`、`leftOffset`、`rightOffset`（各方向扩展像素数）、`outputRatio`（输出比例）、`addWatermark` 等选项。

### 3.2 指数退避轮询机制

轮询逻辑采用了企业级轮询的标准实现：

| 参数 | 值 | 说明 |
|------|-----|------|
| 初始延迟 | 2000ms | 首次轮询间隔 |
| 退避因子 | 1.5x | `delay = delay * 1.5` |
| 最大延迟 | 30000ms | 上限 30s |
| 最大耗时 | 5 min | 熔断阈值 |
| 连续失败上限 | 3 次 | 网络异常保护 |

退避序列：`2s → 3s → 4.5s → 7s → 10.5s → 15.75s → 23.63s → 30s`

**熔断保护**：轮询超过 5 分钟时提示用户手动查看结果；连续 3 次 HTTP 请求失败则终止轮询。

**AbortController 联动**：每次发起轮询请求前创建新的 `AbortController`，当用户主动取消任务或关闭弹窗时，通过 `abortController.abort()` 取消进行中的请求，避免不必要的网络开销。

### 3.3 结果应用流程

任务成功后获取 `outputImageUrl`，用户点击"应用结果"触发：

```typescript
handleUpload()
  → uploadPictureByUrlUsingPost({ fileUrl: resultImageUrl, spaceId, id: picture.id })
  → props.onSuccess?.(res.data.data)
  → closeModal()
```

区别于裁剪组件使用 `uploadPictureUsingPost`（文件上传），扩图组件使用 `uploadPictureByUrlUsingPost`（URL 上传），直接传入扩图结果 URL，由服务端负责下载和存储。

Sources: [ImageOutPainting.vue](src/components/image/ImageOutPainting.vue#L1-L275)

---

## 四、组件对比与选型指南

| 维度 | ImageCropper（智能裁剪） | ImageOutPainting（AI 扩图） |
|------|------------------------|----------------------------|
| 技术基础 | vue-cropper（客户端 Canvas） | 通义万相 API（服务端 AI） |
| 交互模式 | 实时拖拽 + 旋转缩放 | 一键生成 + 等待异步结果 |
| 团队协作 | ✅ WebSocket 锁机制 | ❌ 独占操作 |
| 网络依赖 | 仅上传时需网络 | 全程依赖网络（创建 + 轮询 + 上传） |
| 结果输出 | PNG Blob → 文件上传 | URL → URL 上传 |
| 内存管理 | Blob URL 手动释放 | 无额外内存开销 |
| 适用场景 | 用户手动精确裁切 | 自动扩展图片边界 |

---

## 五、关键设计原则

**分层解耦**：两个增强组件均不直接依赖父组件，通过 Props（`picture`, `spaceId`, `onSuccess`）和 Expose（`openModal`）完成双向通信。这使得它们可在任意页面复用——例如未来可能在图片详情页直接嵌入编辑功能。

**渐进增强**：WebSocket 协作锁仅在团队空间激活（`isTeamSpace`），私有空间下裁剪组件退化为单人编辑工具。这种"核心功能无条件可用，高级功能按空间类型增强"的设计避免了不必要的复杂性。

**防御性编程**：`releaseBlobUrl()` 在 modal 关闭、watch 触发、组件卸载三处调用确保无泄漏；`AbortController` 取消进行中的轮询请求；`pollFailCount` 连续失败计数防止无限重试；`isRemoteAction` 标志预防广播回环。

**资源生命周期管理**：两个组件均在 `onUnmounted` 钩子中执行清理——裁剪组件释放 Blob URL、断开 WebSocket、销毁 DeltaEncoder；扩图组件清除轮询定时器、取消进行中的 HTTP 请求。

Sources: [ImageCropper.vue](src/components/image/ImageCropper.vue#L196-L214) | [ImageOutPainting.vue](src/components/image/ImageOutPainting.vue#L242-L250)

---

## 延伸阅读

- 详细了解 WebSocket 连接管理的心跳保活和重连策略： [WebSocket 实时编辑架构：心跳保活与指数退避重连](17-websocket-shi-shi-bian-ji-jia-gou-xin-tiao-bao-huo-yu-zhi-shu-tui-bi-zhong-lian)
- 深入了解 DeltaEncoder 的防抖合并算法： [操作防抖合并编码器（DeltaEncoder）：降低带宽消耗](18-cao-zuo-fang-dou-he-bing-bian-ma-qi-deltaencoder-jiang-di-dai-kuan-xiao-hao)
- 图片上传的三种模式选择： [图片上传三种模式：单文件、批量文件与 URL 上传](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan)
- 空间类型体系如何影响功能可用性： [个人空间与团队空间：空间类型与级别体系](14-ge-ren-kong-jian-yu-tuan-dui-kong-jian-kong-jian-lei-xing-yu-ji-bie-ti-xi)