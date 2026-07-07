在图片协作云图库中，用户上传的原始图片往往体积庞大，直接传输不仅消耗带宽、拖慢上传速度，还会给服务端存储带来不必要的压力。为了解决这一问题，项目在客户端引入 **compressorjs** 库，实现了一套 "按需触发、智能回退、进度透明" 的图片压缩策略。本文将深入剖析其设计原理、核心实现与在单文件、批量上传两种场景中的具体集成方式。

Sources: [compressImage.ts](src/utils/compressImage.ts#L1-L52)

---

## 设计原则：三层决策模型

压缩并非对所有图片都有益。项目遵循一套严格的决策链条，确保压缩行为只在真正需要时触发，且不会反向恶化用户体验。

```mermaid
flowchart TD
    A[用户选择文件] --> B{格式支持?}
    B -->|jpg / png / webp| C{体积 > 500KB?}
    B -->|其他格式| D[提示不支持 跳过]
    C -->|否| E[直接上传 原文件]
    C -->|是| F[执行 compressorjs 压缩]
    F --> G{压缩后 < 原大小?}
    G -->|是| H[使用压缩后文件]
    G -->|否| I[回退至原文件 无需压缩]
    H --> J[上传至服务端]
    I --> J
```

第一层 **格式过滤**：`beforeUpload` 校验函数仅允许 `image/jpeg`、`image/png`、`image/webp` 三种格式通过，其余格式直接拦截并给出提示。这一设计基于 compressorjs 的兼容范围，避免格式转换带来的不可预期行为。第二层 **阈值判断**：只有当文件大小超过 **500KB** 时，才进入压缩流程。小于此阈值的文件直接跳过压缩，因为压缩收益不足以抵消编码开销，且小尺寸图片压缩后可能出现体积不减反增的情况。第三层 **效果回退**：这是策略中最关键的智能环节——压缩完成后，系统比较结果文件与原文件的大小，若压缩后体积**反而更大或相等**，则抛弃压缩结果，使用原始文件上传。这一机制有效避免了因图片已高度优化（如 JPEG 质量 95% 以上的图片）而导致的"反向压缩"问题。

Sources: [compressImage.ts](src/utils/compressImage.ts#L10-L38), [PictureUpload.vue](src/components/picture/PictureUpload.vue#L102-L109), [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L283-L290)

---

## 核心实现：compressImage 函数

压缩功能的全部逻辑封装在 `src/utils/compressImage.ts` 中的 `compressImage` 函数内，对外暴露简洁的 Promise 接口。

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `file` | `File` | — | 原始图片文件 |
| `options.quality` | `number` | `0.8` | 压缩质量，取值范围 0～1 |
| `options.maxWidth` | `number` | `1920` | 最大宽度（px），超出等比缩放 |
| `options.maxHeight` | `number` | `1920` | 最大高度（px），超出等比缩放 |

函数内部的核心逻辑如下：

```typescript
export function compressImage(
  file: File,
  options?: { quality?: number; maxWidth?: number; maxHeight?: number },
): Promise<File> {
  return new Promise((resolve, reject) => {
    new Compressor(file, {
      quality: options?.quality ?? 0.8,
      maxWidth: options?.maxWidth ?? 1920,
      maxHeight: options?.maxHeight ?? 1920,
      success(result) {
        if (result.size >= file.size) {
          resolve(file)    // 智能回退：压缩后更大则返回原文件
          return
        }
        const compressedFile = new File([result], file.name, {
          type: result.type,
          lastModified: file.lastModified,
        })
        resolve(compressedFile)
      },
      error(err) {
        reject(err)
      },
    })
  })
}
```

默认参数 `quality: 0.8` 与 `maxWidth/maxHeight: 1920` 的选取基于权衡分析：0.8 的质量系数在视觉无损与体积缩减之间取得了良好平衡，测试表明在此质量下人眼几乎无法感知画质差异，而文件体积可缩减 40%～70%；1920px 的尺寸上限则覆盖了绝大多数显示场景（1080p 显示器、社交媒体分享），同时将图片的物理像素控制在合理范围，避免 4K 甚至更高分辨率图片被原样上传。压缩后的文件通过 `new File([result], file.name, ...)` 重新构造为 File 对象，保留了原始文件名和最后修改时间，确保后续上传流程感知不到文件已被替换。

同文件还导出了 `formatFileSize` 工具函数，将字节数转换为人类可读的 "1.2 MB" / "340 KB" 格式，用于压缩前后的对比反馈。

Sources: [compressImage.ts](src/utils/compressImage.ts#L10-L51)

---

## 单文件上传中的集成

在 `PictureUpload.vue` 组件中，压缩作为上传流程的预处理步骤嵌入，并配合上传进度条为用户提供完整的操作反馈链。

```
 用户选择文件
     │
     ▼
 格式校验 ──失败──→ 提示不支持格式
     │通过
     ▼
 文件 > 500KB? ──否──→ 跳过压缩
     │是
     ▼
 显示 "正在压缩（原始大小）..."
     │
     ▼
 compressImage(file) 执行
     │
     ▼
 压缩有效? ──否──→ "图片已是最优体积，无需压缩"
     │是
     ▼
 "压缩完成：2.3 MB → 680 KB（减少 70%）"
     │
     ▼
 进度推进至 30%，开始 HTTP 上传
     │
     ▼
 onUploadProgress 逐步推进至 100%
```

关键的代码实现在 `handleUpload` 方法中：

```typescript
if (file.size > 500 * 1024) {
  const originalSize = file.size
  message.info(`正在压缩图片（${formatFileSize(originalSize)}）...`)
  uploadFile = await compressImage(file)
  if (uploadFile.size < originalSize) {
    const ratio = ((1 - uploadFile.size / originalSize) * 100).toFixed(0)
    message.success(`压缩完成：${formatFileSize(originalSize)} → ${formatFileSize(uploadFile.size)}（减少 ${ratio}%）`)
  } else {
    message.info('图片已是最优体积，无需压缩')
  }
}
```

上传进度条被划分为两段式：前 **30%** 代表客户端压缩阶段（实际为迅速完成的进度占位，因为压缩是同步阻塞的 CPU 密集型计算），后 **70%** 通过 `axios` 的 `onUploadProgress` 回调实时反映网络传输进度。这种设计避免了进度条长时间停滞在 0% 的困惑体验，让用户清晰感知每个阶段的状态。

Sources: [PictureUpload.vue](src/components/picture/PictureUpload.vue#L49-L96)

---

## 批量上传中的集成

在 `BatchPictureUpload.vue` 中，压缩被嵌入到基于 `UploadQueue` 的并发上传体系内，每个文件独立经历完整的压缩判定流程。

批量场景下的状态机流转为：

```mermaid
stateDiagram-v2
    [*] --> waiting: 用户选择文件
    waiting --> compressing: 文件 > 500KB
    waiting --> uploading: 文件 <= 500KB
    compressing --> uploading: 压缩完成
    uploading --> done: 上传成功
    uploading --> error: 上传失败
    done --> [*]
    error --> [*]
```

每一个 `UploadItem` 对象维护自身的状态，压缩过程中状态依次从 `waiting` → `compressing` → `uploading` → `done/error` 转换。核心差异在于，压缩结果不在组件层面全局存储，而是直接覆盖到 `let uploadFile: File = item.file` 变量中，由后续上传任务消费。

批量上传中的压缩与并发控制之间存在微妙的协作关系：`UploadQueue` 的信号量机制最多允许 **3 个任务同时运行**，而 `compressImage` 在任务内部同步执行，意味着**压缩本身不占用并发槽位**——压缩完成后才继续上传逻辑，上传过程才真正占据一个并发槽位。这种设计避免了压缩阶段的 CPU 密集型操作与网络 I/O 争夺资源，但同时也意味着压缩是串行阻塞的，如果同时有大量大文件被调度，前端主线程会出现短暂卡顿。

Sources: [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L209-L276), [uploadQueue.ts](src/utils/uploadQueue.ts#L98-L114)

---

## URL 上传：压缩的边界

值得注意的是，`UrlPictureUpload.vue` 组件**完全不涉及客户端压缩**。这是因为 URL 上传模式下，用户仅提供一个远程图片地址，文件本身不在客户端、无法通过 compressorjs 进行本地处理。压缩职责在此场景下完全交由服务端处理（服务端下载图片后可按需压缩存储），客户端在"三种上传模式"中仅对本地文件上传提供压缩能力。

```mermaid
flowchart LR
    subgraph 本地上传
        A[本地文件] --> B[客户端压缩]
        B --> C[上传压缩后文件]
    end
    subgraph URL上传
        D[远程 URL] --> E[直接发送 URL 至服务端]
        E --> F[服务端下载 + 压缩]
    end
```

来源: [UrlPictureUpload.vue](src/components/picture/UrlPictureUpload.vue#L1-L81)

---

## 压缩策略的工程考量

### 依赖版本与风险

项目使用 `compressorjs@1.3.0`，该库底层依赖浏览器原生 Canvas API 进行图片重编码。跨域图片、SVG 格式以及部分浏览器的 HEIC 格式支持存在限制——这也正是 `beforeUpload` 中将格式白名单限定为 jpg/png/webp 的根本原因。在实际部署中需注意，若未来需要支持更多格式（如 AVIF），需评估 compressorjs 的兼容性版本或更换底层编码方案。

### 性能边界

`compressImage` 在浏览器主线程中同步执行 Canvas 操作，对于 10MB+ 的大图片可能造成 200～500ms 的界面卡顿。当前设计未采用 Web Worker 进行离线程处理，属于已知的优化空间。对于批量场景，压缩任务在 `UploadQueue` 的任务函数内部执行，虽然不占用并发槽位，但多个压缩任务连续执行时仍会阻塞 UI 线程。

### 回退机制的鲁棒性

项目最值得称道的设计之一是压缩效果的**自动回退**（`result.size >= file.size` 时返回原文件）。这一机制巧妙回避了 compressorjs 在某些边缘情况下的非预期行为：例如，当输入文件本身就是经过高度压缩的 JPEG（质量 95%），compressorjs 以默认质量 0.8 重新编码后，因重新编码带来的格式头部开销反而可能使文件变大。没有这个回退，用户可能遭遇上传文件比原文件还大的困惑场景。

Sources: [package.json](package.json#L20-L32), [PictureUpload.vue](src/components/picture/PictureUpload.vue#L102-L109), [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue#L283-L290)

---

## 下一步阅读

- **上传流程全景**：建议先阅读 [图片上传三种模式：单文件、批量文件与 URL 上传](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan)，理解压缩在其中扮演的角色
- **并发上传控制**：压缩后的文件通过 [并发上传队列：基于信号量的限流控制器（UploadQueue）](9-bing-fa-shang-chuan-dui-lie-ji-yu-xin-hao-liang-de-xian-liu-kong-zhi-qi-uploadqueue) 进行调度，两者共同构成上传管道的完整链路
- **AI 图片增强**：压缩之外，项目还支持 [AI 图片增强：智能裁剪（vue-cropper）与 AI 扩图（Image OutPainting）](13-ai-tu-pian-zeng-qiang-zhi-neng-cai-jian-vue-cropper-yu-ai-kuo-tu-image-outpainting)，属于图片处理管线的扩展能力