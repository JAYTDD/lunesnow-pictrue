# 图片压缩 + 并发上传控制器代码审查与修复计划

## 当前状态分析

### 相关文件
- [compressImage.ts](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/utils/compressImage.ts) — compressorjs 压缩工具
- [uploadQueue.ts](file:///d:/ProjectSave/lunesnow-picture-frontend/src/utils/uploadQueue.ts) — Promise 信号量并发控制器
- [PictureUpload.vue](file:///d:/ProjectSave/lunesnow-picture-frontend/src/components/picture/PictureUpload.vue) — 上传组件

### 发现的问题

#### 问题 1：`compressImage` 压缩后可能体积反而变大（严重）
- **位置**：[compressImage.ts#L19-32](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/utils/compressImage.ts#L19-L32)
- **描述**：没有比较压缩前后体积。对于已经很小或已经是低质量的图片，compressorjs 压缩后体积可能反而增大（例如 PNG 转 JPEG 再封装）。
- **修复**：压缩后比较 `result.size` 与 `file.size`，若更大则返回原文件。

#### 问题 2：`compressImage` 丢失文件元信息（中等）
- **位置**：[compressImage.ts#L24-26](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/utils/compressImage.ts#L24-L26)
- **描述**：`new File([result], file.name, { type: result.type })` 只保留了 name 和 type，丢失了 `lastModified`。
- **修复**：传入 `lastModified: file.lastModified`。

#### 问题 3：`UploadQueue.cancelAll()` 未取消正在运行的任务（严重）
- **位置**：[uploadQueue.ts#L60-64](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/utils/uploadQueue.ts#L60-L64)
- **描述**：`cancelAll()` 清空了等待队列并将 `running` 归零，但正在执行的上传请求仍在进行中。`running` 归零后，`flush` 中的 `.finally(() => { this.running--; this.flush() })` 会导致 `running` 变为负数，后续入队的任务可能异常触发。
- **修复**：`cancelAll()` 不应重置 `running`，只清空等待队列；或引入 `cancelled` 标志位，在 `.finally` 中检查是否已取消。

#### 问题 4：`UploadQueue` 暂停后入队直接 reject（中等）
- **位置**：[uploadQueue.ts#L25-27](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/utils/uploadQueue.ts#L25-L27)
- **描述**：`enqueue` 在 `paused` 状态下直接 `reject`，但用户可能先暂停再添加文件后恢复，期望恢复后自动执行。当前行为是暂停期间添加的文件直接报错。
- **修复**：暂停期间入队应放入队列等待，恢复后自动执行。

#### 问题 5：`PictureUpload` 单文件进度与队列不匹配（中等）
- **位置**：[PictureUpload.vue#L43](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/components/picture/PictureUpload.vue#L43)
- **描述**：`uploadProgress` 是单个 ref，但 `UploadQueue` 支持多文件并发。如果用户连续上传多个文件，进度会互相覆盖。当前 `a-upload` 设置了 `:show-upload-list="false"` 所以只显示单文件，但 `uploadQueue` 是组件级实例，多个文件会共用同一个进度条。
- **修复**：由于当前是单文件上传场景（`show-upload-list="false"`），问题不大。但 `uploadQueue` 是组件级实例，每次上传都 `enqueue` 同一个队列，如果用户快速连续点击上传，多个任务会并发执行，进度条会错乱。应在 `loading` 为 true 时禁止再次上传（当前 UI 层面已有 `loading-outlined` 替换按钮，但未禁用点击）。

#### 问题 6：`AddPictureBatchPage` 未使用压缩和队列（低）
- **位置**：[AddPictureBatchPage.vue#L59](file:///d:/ProjectSave/lunesnow-pictrue/lunesnow-picture-frontend/src/pages/picture/AddPictureBatchPage.vue#L59)
- **描述**：批量创建走的是后端抓取（`uploadPictureByBatchUsingPost`），不涉及前端上传，所以不需要压缩和队列。这是合理的，无需修改。

## 修复方案

### 1. `compressImage.ts` — 压缩后体积比较 + 保留元信息
```ts
success(result) {
  // 压缩后体积反而更大则返回原文件
  if (result.size >= file.size) {
    resolve(file)
    return
  }
  const compressedFile = new File([result], file.name, {
    type: result.type,
    lastModified: file.lastModified,
  })
  resolve(compressedFile)
}
```

### 2. `uploadQueue.ts` — 修复 cancelAll + 暂停入队逻辑
- `cancelAll()`：不再重置 `running`，改为设 `cancelled = true`；`.finally` 中检查 `cancelled` 则不再 `flush`
- `enqueue()`：暂停时入队等待而非直接 reject

### 3. `PictureUpload.vue` — 上传中禁用点击
- `a-upload` 添加 `:disabled="loading"` 防止并发上传导致进度错乱

## 验证步骤
1. `npx vue-tsc --noEmit` 类型检查通过
2. 手动测试：上传大图片 → 压缩后体积小于原文件
3. 手动测试：上传已压缩的小图片 → 不压缩直接上传
4. 手动测试：暂停 → 添加文件 → 恢复 → 文件正常上传
5. 手动测试：上传中再次点击 → 按钮禁用
