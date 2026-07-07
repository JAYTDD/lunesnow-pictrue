图片上传是云图库的核心入口。系统设计了三种互补的上传模式，分别对应不同的使用场景：**单文件上传**用于精确控制每一张图片（支持预览和编辑），**批量文件上传**用于高效处理大量本地图片（带并发队列控制），**URL 上传**用于从网络地址导入图片。三种模式共享同一套客户端压缩策略和后端上传接口，通过 `AddPicturePage` 中的 Tab 切换组织为统一的上传体验。

## 整体架构

```mermaid
flowchart TB
    subgraph User[用户操作层]
        Single[单文件拖拽/点击]
        Batch[多文件选择/拖拽]
        URL[粘贴图片链接]
    end

    subgraph Component[组件层]
        PUP[PictureUpload.vue<br/>单文件上传组件]
        BPUP[BatchPictureUpload.vue<br/>批量上传组件]
        UPUP[UrlPictureUpload.vue<br/>URL上传组件]
    end

    subgraph Page[页面层]
        APP[AddPicturePage.vue<br/>创建图片页<br/>Tab切换三种模式]
        ABP[AddPictureBatchPage.vue<br/>批量抓取页<br/>后端抓取模式]
    end

    subgraph Pipe[上传流水线]
        Validate[格式校验<br/>jpg/png/webp]
        Compress[客户端压缩<br/>compressorjs<br/>>500KB触发]
        Upload[上传执行<br/>multipart/form-data]
        Queue[并发队列控制<br/>UploadQueue<br/>max=3]
    end

    subgraph API[API层]
        UploadAPI[POST /api/picture/upload<br/>multipart上传]
        UrlAPI[POST /api/picture/upload/url<br/>JSON body]
        BatchAPI[POST /api/picture/upload/batch<br/>后端抓取]
    end

    subgraph Backend[后端处理]
        Store[存储OSS]
        DB[数据库记录]
    end

    Single --> PUP
    Batch --> BPUP
    URL --> UPUP

    PUP --> Validate
    BPUP --> Validate
    Validate --> Compress
    Compress --> Queue
    Queue --> Upload
    Upload --> UploadAPI

    UPUP --> UrlAPI

    APP --> PUP
    APP --> BPUP
    APP --> UPUP
    ABP --> BatchAPI

    UploadAPI --> Store
    UrlAPI --> Store
    BatchAPI --> Store
    Store --> DB
```

三种模式在架构上共享格式校验和客户端压缩逻辑，而批量上传额外引入了 `UploadQueue` 信号量控制器。`URL 上传` 直接提交 JSON 让服务端拉取，不走前端压缩流水线。`批量抓取` 则是一个独立页面，由后端直接执行爬取任务。

Sources: [AddPicturePage.vue](src/pages/picture/AddPicturePage.vue#L6-L17), [pictureController.ts](src/api/pictureController.ts#L268-L293)

## 单文件上传：PictureUpload 组件

`PictureUpload.vue` 是最核心的基础上传组件，支持**点击选择**和**拖拽上传**两种交互方式。它复用了 Ant Design Vue 的 `a-upload` 组件，通过 `custom-request` 接管上传逻辑，实现完整的进度跟踪和客户端压缩。

### 组件 Props 接口

| 属性 | 类型 | 说明 |
|---|---|---|
| `picture` | `API.PictureVO` | 已有图片对象，传入时进入**编辑模式**（更新已有图片） |
| `spaceId` | `number` | 目标空间 ID，为空则上传到公共图库 |
| `onSuccess` | `(newPicture) => void` | 上传成功的回调，传递完整的 PictureVO |

Sources: [PictureUpload.vue](src/components/picture/PictureUpload.vue#L3-L18)

### 上传流程

上传流程分为四个阶段，每个阶段都通过 `uploadProgress` 变量向用户呈现进度条反馈：

| 阶段 | 触发条件 | 进度范围 | 关键操作 |
|---|---|---|---|
| **格式校验** | 用户选择文件后 | — | 校验 `file.type` 是否为 `image/jpeg`、`image/png`、`image/webp` |
| **客户端压缩** | 文件大小 > 500KB | 0% → 30% | 调用 `compressImage()` 压缩至 80% 质量，最大 1920px |
| **上传执行** | 压缩完成 | 30% → 100% | 构造 FormData，通过 `uploadPictureUsingPost` 提交，监听 `onUploadProgress` |
| **成功回调** | 服务端返回 `code===0` | 100% | 调用 `props.onSuccess(newPicture)`，父组件更新预览 |

其中进度计算采用分段式算法：压缩阶段占据 0-30%（压缩本身不含进度信息，仅作为状态标记），网络上传阶段占据 30-100%，由 axios 的 `onUploadProgress` 提供实时百分比：

```typescript
uploadProgress.value = Math.round(
  30 + (progressEvent.loaded / progressEvent.total) * 70,
)
```

Sources: [PictureUpload.vue](src/components/picture/PictureUpload.vue#L24-L87), [compressImage.ts](src/utils/compressImage.ts#L1-L31)

### 重传机制（编辑模式）

组件同时支持图片更新场景。当 `props.picture` 有值时，upload 请求的 `params.id` 会被赋值为已有图片的 ID，服务端执行覆盖更新而非新建记录。上传成功后，父组件中的图片预览也会同步更新。

```typescript
const params: API.PictureUploadRequest = props.picture ? { id: props.picture.id } : {}
```

Sources: [PictureUpload.vue](src/components/picture/PictureUpload.vue#L46-L47)

## 批量文件上传：BatchPictureUpload 组件

`BatchPictureUpload.vue` 是针对多文件上传场景设计的重量级组件，支持**单次选择多张图片**、**并发限流上传**、**暂停/恢复/取消**等操作控制。其内部实现了完整的状态机管理——从 "收集"（collecting）到 "上传中"（uploading）再到 "完成"（done），每个状态都有对应的 UI 呈现。

### 三阶段状态机

```mermaid
stateDiagram-v2
    [*] --> collecting: 用户选择文件
    collecting --> uploading: 点击"创建全部"
    uploading --> uploading: 单文件完成/失败
    uploading --> done: 所有 Promise 完成
    done --> [*]: 点击"完成"

    note right of collecting: 文件暂存 uploadItems<br/>未开始上传
    note right of uploading: UploadQueue 并发执行<br/>最多 3 个同时上传
    note right of done: 展示缩略图预览<br/>最多 3 张
```

Sources: [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L52-L55)

### 文件项状态流转

每个上传项（`UploadItem`）都维护独立的状态和进度，通过响应式对象实时驱动 UI 更新：

```
waiting → compressing (可选) → uploading → done
                                       ↘ error
```

其中 `compressing` 状态仅当文件大小超过 500KB 时才会进入。状态值通过 `statusLabel()` 函数转换为中文描述展示在列表中：

| 状态 | 展示文案 | 样式类 |
|---|---|---|
| `waiting` | 等待中 | 默认 |
| `compressing` | 压缩中 | 默认 |
| `uploading` | 上传中 | 默认 + 进度条 |
| `done` | ✓ | `batch-item--done`（绿色背景） |
| `error` | 失败 | `batch-item--error`（红色背景） |

Sources: [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L62-L91)

### UploadQueue 并发控制

批量上传的核心在于 `UploadQueue` 类——一个基于 Promise 信号量模式实现的并发限流器。它控制最多同时运行 3 个上传任务，其余任务在队列中等待，当任一运行中任务完成后自动从队列头部取出下一个任务执行。

```typescript
const uploadQueue = new UploadQueue(3) // 最多同时跑 3 个
```

`UploadQueue` 对外暴露的核心 API：

| 方法 | 功能 |
|---|---|
| `enqueue(task)` | 入队一个上传任务，返回 Promise |
| `pause()` | 暂停队列（正在运行的任务不取消） |
| `resume()` | 恢复队列执行 |
| `cancelAll()` | 取消全部任务（清空等待队列，标记已取消） |
| `reset()` | 重置队列状态（取消后重新使用） |

队列的 `flush()` 方法在每次任务入队、恢复或上一个任务完成时被触发，检查 `running < maxConcurrent && queue.length > 0 && !paused && !cancelled` 条件，满足则启动新任务。取消时通过 `cancelled` 标志阻止任务完成后的自动 `flush`，确保所有运行中任务自然结束后队列彻底停止。

Sources: [uploadQueue.ts](src/utils/uploadQueue.ts#L1-L116)

### 批量上传 UI 反馈

组件提供完整的操作控制栏和动画反馈：

- **队列控制栏**（上传中阶段显示）：展示当前状态（上传中/已暂停/等待中）、文件总数、暂停/继续按钮、全部取消按钮
- **文件进度列表**：每个文件单独一行，显示文件名、状态标签、进度条；采用交错动画入场（`animation-delay: calc(var(--item-index) * 60ms)`）
- **完成预览**：上传完成后展示前三张图片的缩略图网格（`object-fit: cover`, `aspect-ratio: 4/3`）
- **批完成回调**：通过 `onBatchDone` prop 或 `done` emit 将上传成功的图片列表传递给父组件，父组件据此跳转到空间详情页

Sources: [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L21-L49)

## URL 上传：UrlPictureUpload 组件

`UrlPictureUpload.vue` 是最轻量的上传组件——仅需用户输入一个网络图片地址，点击"提交"即可完成上传。与文件上传不同，URL 上传不走前端压缩流水线，而是直接将 URL 提交给服务端，由后端从目标地址拉取图片并存储。

### 交互设计

```vue
<a-input-group compact>
  <a-input v-model:value="fileUrl" style="width: calc(100% - 120px)" 
           placeholder="请输入图片地址" />
  <a-button type="primary" style="width: 120px" :loading="loading" @click="handleUpload">
    提交
  </a-button>
</a-input-group>
```

输入框和按钮通过 `a-input-group compact` 合并为一个整体，按钮固定 120px 宽度，输入框占据剩余空间。输入框无文件格式校验——校验完全交给后端处理。

Sources: [UrlPictureUpload.vue](src/components/picture/UrlPictureUpload.vue#L3-L10)

### API 调用差异

URL 上传调用的接口路径为 `POST /api/picture/upload/url`，请求体是 JSON 格式的 `PictureUploadRequest`，而非 `multipart/form-data`：

```typescript
const params: API.PictureUploadRequest = { fileUrl: fileUrl.value }
params.spaceId = props.spaceId
if (props.picture) {
  params.id = props.picture.id
}
const res = await uploadPictureByUrlUsingPost(params)
```

其中 `PictureUploadRequest` 类型定义包含 `fileUrl`、`id`（编辑模式）、`picName`、`spaceId` 四个可选字段。与文件上传类似，URL 上传同样支持**编辑模式**——传入 `props.picture` 时带上 `id` 即可更新已有图片。

Sources: [UrlPictureUpload.vue](src/components/picture/UrlPictureUpload.vue#L19-L35), [typings.d.ts](src/api/typings.d.ts#L377-L382)

## 页面路由集成

三种上传组件在 `AddPicturePage` 中通过 `<a-tabs>` 组织为统一的创建图片页面：

```vue
<a-tabs v-model:activeKey="uploadType">
  <a-tab-pane key="file" tab="单个文件上传">
    <PictureUpload :picture="picture" :spaceId="spaceId" :onSuccess="onSuccess" />
  </a-tab-pane>
  <a-tab-pane key="batch" tab="批量文件上传">
    <BatchPictureUpload :spaceId="spaceId" :onBatchDone="onBatchDone" />
  </a-tab-pane>
  <a-tab-pane key="url" tab="URL 上传" force-render>
    <UrlPictureUpload :picture="picture" :spaceId="spaceId" :onSuccess="onSuccess" />
  </a-tab-pane>
</a-tabs>
```

页面内嵌的 `a-tabs` 通过 `uploadType` 响应式变量切换 Tab；`force-render` 确保 URL 上传组件在非活跃 Tab 下不会被销毁。路由路径为 `/add_picture`，从空间详情页跳转时携带 `?spaceId=` 查询参数。

此外，还有一个独立的 `AddPictureBatchPage`（路由 `/add_picture/batch`），用于"批量抓取"——用户输入关键词、数量和名称前缀，表单提交后由后端通过 `POST /api/picture/upload/batch` 执行图片爬取和导入。这是第四种上传路径，但它在架构上属于**后端驱动的批量导入**，与前端组件层的三种模式分离。

Sources: [AddPicturePage.vue](src/pages/picture/AddPicturePage.vue#L6-L17), [AddPictureBatchPage.vue](src/pages/picture/AddPictureBatchPage.vue#L1-L82), [router/index.ts](src/router/index.ts#L55-L64)

## 三种模式对比总结

| 维度 | 单文件上传 | 批量文件上传 | URL 上传 |
|---|---|---|---|
| **交互方式** | 点击/拖拽选择单文件 | 点击选择多文件 | 粘贴 URL + 点击提交 |
| **组件文件** | `PictureUpload.vue` | `BatchPictureUpload.vue` | `UrlPictureUpload.vue` |
| **API 接口** | `POST /api/picture/upload` (multipart) | `POST /api/picture/upload` (multipart, 多并发) | `POST /api/picture/upload/url` (JSON) |
| **客户端压缩** | ✅ 文件 >500KB 触发 | ✅ 每个文件独立压缩 | ❌ 不压缩，由后端拉取 |
| **并发控制** | ❌ 单文件单请求 | ✅ UploadQueue (max=3) | ❌ 单 URL 单请求 |
| **进度反馈** | 全局进度条 | 每项独立进度 + 队列状态 | 按钮 loading |
| **格式校验** | 前端 jpg/png/webp | 前端 jpg/png/webp | 无前端校验 |
| **编辑模式** | ✅ 支持 | ❌ 不支持 | ✅ 支持 |
| **典型场景** | 精确上传单张图片，需要编辑元数据 | 批量导入本地照片集 | 从网络引用/迁移图片 |

三种模式各自聚焦一个典型场景，共同构成了从"单张精控"到"批量高效"再到"网络引用"的完整上传能力矩阵。模式选择由用户在实际使用中根据图片来源和数量自由切换，组件之间通过 `AddPicturePage` 的 Tab 管理保持独立且解耦。

Sources: [PictureUpload.vue](src/components/picture/PictureUpload.vue#L1-L143), [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L1-L582), [UrlPictureUpload.vue](src/components/picture/UrlPictureUpload.vue#L1-L81)

## 建议阅读顺序

理解图片上传机制后，建议按以下顺序深入相关模块：

- [客户端图片压缩：基于 compressorjs 的智能压缩策略](8-ke-hu-duan-tu-pian-ya-suo-ji-yu-compressorjs-de-zhi-neng-ya-suo-ce-lue) —— 深入理解 `compressImage` 的压缩参数和优化策略
- [并发上传队列：基于信号量的限流控制器（UploadQueue）](9-bing-fa-shang-chuan-dui-lie-ji-yu-xin-hao-liang-de-xian-liu-kong-zhi-qi-uploadqueue) —— 详细分析信号量模式的实现细节
- [HTTP 客户端封装：自动重试、请求防抖与 401 统一跳转](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) —— 了解请求层如何处理上传超时和 Token 过期
- [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan) —— 了解上传权限控制的完整链路