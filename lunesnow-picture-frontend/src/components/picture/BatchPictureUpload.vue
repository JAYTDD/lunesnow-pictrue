<template>
  <div class="batch-picture-upload">
    <!-- 选取文件 -->
    <div class="batch-upload-area">
      <a-upload
        list-type="picture-card"
        :show-upload-list="false"
        :custom-request="handleUpload"
        :before-upload="beforeUpload"
        :disabled="phase === 'uploading' || phase === 'done'"
        multiple
      >
        <div>
          <loading-outlined v-if="phase === 'uploading'" />
          <plus-outlined v-else />
          <div class="ant-upload-text">
            {{
              phase === 'done' ? '上传完成' : phase === 'uploading' ? '上传中...' : '选择多张图片'
            }}
          </div>
        </div>
      </a-upload>
    </div>

    <!-- 队列控制栏（上传中） -->
    <div v-if="phase === 'uploading'" class="upload-queue-bar">
      <span class="queue-text">
        <template v-if="uploadQueue.isPaused">⏸ 已暂停</template>
        <template v-else-if="uploadQueue.runningCount > 0">↑ 上传中</template>
        <template v-else>⏳ 等待中</template>
        <span class="queue-count">（{{ uploadItems.length }} 张）</span>
      </span>
      <span class="queue-actions">
        <a-button v-if="!uploadQueue.isPaused" size="small" type="link" @click="doPause"
          >暂停</a-button
        >
        <a-button v-else size="small" type="link" @click="doResume">继续</a-button>
        <a-button size="small" type="link" danger @click="doCancelAll">全部取消</a-button>
      </span>
    </div>

    <!-- 文件进度列表 -->
    <div v-if="uploadItems.length > 0" class="batch-item-list">
      <div
        v-for="(item, index) in uploadItems"
        :key="item.id"
        class="batch-item"
        :class="{
          'batch-item--done': item.status === 'done',
          'batch-item--error': item.status === 'error',
        }"
        :style="{ '--item-index': index }"
      >
        <span class="batch-item-name">{{ item.fileName }}</span>
        <span class="batch-item-status">{{ statusLabel(item) }}</span>
        <a-progress
          v-if="item.status === 'compressing' || item.status === 'uploading'"
          :percent="item.progress"
          size="small"
          :show-info="false"
          style="flex: 1; min-width: 80px"
        />
      </div>
    </div>

    <!-- 创建全部按钮（收集阶段） -->
    <a-button
      v-if="phase === 'collecting' && uploadItems.length > 0"
      type="primary"
      block
      size="large"
      style="margin-top: 16px"
      @click="doCreate"
    >
      创建全部（{{ uploadItems.length }} 张）
    </a-button>

    <!-- 预览 + 上传完成 -->
    <template v-if="phase === 'done'">
      <div v-if="previewPictures.length > 0" class="batch-preview">
        <h4>已上传 {{ uploadedCount }} 张</h4>
        <div class="batch-preview-grid">
          <img
            v-for="pic in previewPictures"
            :key="pic.id"
            :src="pic.thumbnailUrl ?? pic.url"
            :alt="pic.name"
          />
        </div>
      </div>
      <a-button
        v-if="uploadedCount > 0"
        type="primary"
        block
        size="large"
        style="margin-top: 16px"
        @click="doBatchDone"
      >
        完成（{{ uploadedCount }} 张）
      </a-button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { LoadingOutlined, PlusOutlined } from '@ant-design/icons-vue'
import type { UploadProps } from 'ant-design-vue'
import { message } from 'ant-design-vue'
import { uploadPictureUsingPost } from '@/api/pictureController.ts'
import { compressImage, formatFileSize } from '@/utils/compressImage'
import UploadQueue from '@/utils/uploadQueue'

// 一个上传项的完整信息
// status 流转：waiting → compressing(可选) → uploading → done/error
interface UploadItem {
  id: number
  fileName: string
  file: File
  progress: number
  status: 'waiting' | 'compressing' | 'uploading' | 'done' | 'error'
  picture?: API.PictureVO
}

// 组件属性
// spaceId：空间ID，用于指定上传图片的目标空间
// onBatchDone：完成后回调，参数为上传成功的图片列表
interface Props {
  spaceId?: number | string
  onBatchDone?: (pictures: API.PictureVO[]) => void
}

const props = withDefaults(defineProps<Props>(), {
  onBatchDone: undefined,
})

// 组件事件
// done：上传完成，参数为上传成功的图片列表
const emit = defineEmits<{
  (e: 'done', pictures: API.PictureVO[]): void
}>()

let nextId = 0 // 自增ID，给每个文件唯一标识
let cancelled = false // 用户取消时置 true，防止 phase 切到 done
const uploadQueue = new UploadQueue(3) // 并发队列，最多同时跑 3 个
const uploadItems = ref<UploadItem[]>([]) // 用户已选的全部文件
const phase = ref<'collecting' | 'uploading' | 'done'>('collecting') // 三阶段：收集、上传、完成

// 已上传的图片列表
const uploadedPictures = computed(() =>
  uploadItems.value
    .filter((item) => item.status === 'done' && item.picture)
    .map((item) => item.picture!),
)

// 已上传的图片数量
const uploadedCount = computed(() => uploadedPictures.value.length)

// 预览图片列表
// 最多显示 3 张
const previewPictures = computed(() => uploadedPictures.value.slice(0, 3))

// 上传状态标签
// 显示等待中、压缩中、上传中、成功、失败
const statusLabel = (item: UploadItem) => {
  switch (item.status) {
    case 'waiting':
      return '等待中'
    case 'compressing':
      return '压缩中'
    case 'uploading':
      return '上传中'
    case 'done':
      return '✓'
    case 'error':
      return '失败'
    default:
      return ''
  }
}
// 暂停上传
const doPause = () => {
  uploadQueue.pause()
}

const doResume = () => {
  uploadQueue.resume()
}

const doCancelAll = () => {
  cancelled = true
  uploadQueue.cancelAll()
  uploadQueue.reset()
  uploadItems.value = []
  phase.value = 'collecting'
}
// 完成上传
// 触发 done 事件，参数为上传成功的图片列表
const doBatchDone = () => {
  const pictures = uploadedPictures.value
  if (props.onBatchDone) {
    props.onBatchDone(pictures)
  }
  emit('done', pictures)
}

// 处理上传文件
// 将文件添加到上传队列中
const handleUpload = ({ file }: any) => {
  const item = reactive<UploadItem>({
    id: ++nextId,
    fileName: file.name,
    file,
    progress: 0,
    status: 'waiting',
  })
  uploadItems.value.push(item)
}

const doCreate = () => {
  cancelled = false
  phase.value = 'uploading'

  /** 上传队列中的任务，按顺序执行 */
  // 每个任务返回一个 Promise，用于等待所有任务完成
  const promises = uploadItems.value.map((item) =>
    uploadQueue.enqueue(async () => {
      let uploadFile: File = item.file

      if (item.file.size > 500 * 1024) {
        item.status = 'compressing'
        item.progress = 0
        const originalSize = item.file.size
        message.info(`${item.fileName} 正在压缩（${formatFileSize(originalSize)}）...`)
        uploadFile = await compressImage(item.file)
        if (uploadFile.size < originalSize) {
          const ratio = ((1 - uploadFile.size / originalSize) * 100).toFixed(0)
          message.success(`${item.fileName} 压缩 ${ratio}%`)
        }
      }

      item.status = 'uploading'
      item.progress = 30

      const params: API.PictureUploadRequest = {}
      if (props.spaceId) {
        params.spaceId = props.spaceId as number
      }

      try {
        const res = await uploadPictureUsingPost({}, params, uploadFile, {
          onUploadProgress: (progressEvent: any) => {
            if (progressEvent.total) {
              item.progress = Math.round(30 + (progressEvent.loaded / progressEvent.total) * 70)
            }
          },
        } as any)

        // 上传成功
        if (res.data.code === 0 && res.data.data) {
          item.status = 'done'
          item.progress = 100
          item.picture = res.data.data
        } else {
          item.status = 'error'
          message.error(`${item.fileName} 上传失败：${res.data.message}`)
        }
      } catch (e) {
        item.status = 'error'
        message.error(`${item.fileName} 上传失败`)
        console.error(`${item.fileName} 上传异常`, e)
      }
    }),
  )

  // 等待所有任务完成
  Promise.all(promises).finally(() => {
    if (!cancelled) {
      phase.value = 'done'
    }
  })
}

/**
 * 上传前校验文件格式
 * @param file 上传的文件
 * @returns 是否支持上传
 */
const beforeUpload = (file: UploadProps['fileList'][number]) => {
  const isSupported =
    file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp'
  if (!isSupported) {
    message.error(`${file.name} 格式不支持，请使用 jpg、png 或 webp`)
  }
  return isSupported
}
</script>

<style scoped>
/* ── Upload Area — Double-Bezel Architecture ── */
.batch-upload-area {
  position: relative;
}

.batch-upload-area :deep(.ant-upload) {
  width: 100% !important;
  min-height: 140px;
  background: var(--bezel-outer-bg);
  border: 1.5px dashed var(--color-border);
  border-radius: var(--bezel-outer-radius);
  padding: var(--bezel-outer-padding);
  transition:
    transform var(--transition-fast),
    box-shadow var(--transition-normal),
    border-color var(--transition-fast);
}

.batch-upload-area :deep(.ant-upload:hover) {
  transform: scale(0.995);
  border-color: var(--color-accent);
  box-shadow: var(--shadow-glow);
}

.batch-upload-area :deep(.ant-upload:active) {
  transform: scale(0.99);
}

.batch-upload-area :deep(.ant-upload-drag) {
  background: transparent;
  border: none;
}

/* ── Queue Control Bar — Elevated Glass ── */
.upload-queue-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: var(--spacing-md);
  padding: var(--spacing-md) var(--spacing-lg);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-lg);
  font-family: var(--font-sans);
  font-size: var(--text-base);
  box-shadow: var(--shadow-sm);
  animation: slideDown 300ms var(--ease-spring) forwards;
}

@keyframes slideDown {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.queue-text {
  color: var(--color-text-secondary);
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
}

.queue-count {
  color: var(--color-text-tertiary);
  font-size: var(--text-sm);
}

.queue-actions {
  display: flex;
  gap: var(--spacing-xs);
}

.queue-actions :deep(.ant-btn) {
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  border-radius: var(--radius-pill);
  height: 32px;
  padding: 0 var(--spacing-md);
  transition:
    transform var(--transition-fast),
    background var(--transition-fast);
}

.queue-actions :deep(.ant-btn:hover) {
  transform: scale(0.97);
}

.queue-actions :deep(.ant-btn:active) {
  transform: scale(0.95);
}

/* ── File Item List — Staggered Cascade ── */
.batch-item-list {
  margin-top: var(--spacing-lg);
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
}

/* ── File Item — Double-Bezel Card ── */
.batch-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  padding: var(--spacing-sm);
  background: var(--bezel-outer-bg);
  border: 1px solid var(--bezel-outer-border);
  border-radius: var(--radius-md);
  font-family: var(--font-sans);
  font-size: var(--text-base);
  animation: itemReveal 400ms var(--ease-spring) forwards;
  animation-delay: calc(var(--item-index, 0) * 60ms);
  opacity: 0;
  transform: translateY(8px);
  transition:
    background var(--transition-fast),
    border-color var(--transition-fast),
    box-shadow var(--transition-fast);
}

@keyframes itemReveal {
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.batch-item:hover {
  background: var(--color-bg-elevated);
  border-color: var(--color-border);
  box-shadow: var(--shadow-xs);
}

.batch-item--done {
  background: var(--color-success-bg);
  border-color: var(--color-success);
  box-shadow: var(--shadow-xs);
}

.batch-item--error {
  background: var(--color-error-bg);
  border-color: var(--color-error);
  box-shadow: var(--shadow-xs);
}

.batch-item-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-primary);
  font-weight: 500;
}

.batch-item-status {
  font-size: var(--text-sm);
  color: var(--color-text-tertiary);
  min-width: 48px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

/* ── Preview Section ── */
.batch-preview {
  margin-top: var(--spacing-xl);
  animation: fadeIn 400ms var(--ease-spring) forwards;
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.batch-preview h4 {
  font-family: var(--font-sans);
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text-primary);
  margin-bottom: var(--spacing-md);
  letter-spacing: -0.01em;
}

.batch-preview-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: var(--spacing-md);
}

.batch-preview-grid img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-subtle);
  box-shadow: var(--shadow-sm);
  transition:
    transform var(--transition-fast),
    box-shadow var(--transition-fast);
}

.batch-preview-grid img:hover {
  transform: scale(1.03);
  box-shadow: var(--shadow-md);
}

/* ── Primary Button — Pill CTA ── */
:deep(.ant-btn-primary) {
  font-family: var(--font-sans);
  font-weight: 600;
  border-radius: var(--radius-pill);
  height: 48px;
  font-size: var(--text-lg);
  background: var(--color-accent);
  border: none;
  box-shadow: var(--shadow-sm);
  transition:
    transform var(--transition-fast),
    background var(--transition-fast),
    box-shadow var(--transition-fast);
}

:deep(.ant-btn-primary:hover) {
  background: var(--color-accent-hover);
  transform: scale(0.98);
  box-shadow: var(--shadow-md);
}

:deep(.ant-btn-primary:active) {
  background: var(--color-accent-active);
  transform: scale(0.96);
  box-shadow: var(--shadow-xs);
}

/* ── Progress Bar — Slim Accent ── */
:deep(.ant-progress-inner) {
  border-radius: var(--radius-pill);
}

:deep(.ant-progress-bg) {
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, var(--color-accent) 0%, var(--color-accent-hover) 100%);
}

/* ── Responsive — Mobile Collapse ── */
@media (max-width: 768px) {
  .batch-upload-area :deep(.ant-upload) {
    min-height: 120px;
  }

  .upload-queue-bar {
    flex-direction: column;
    gap: var(--spacing-sm);
    padding: var(--spacing-md);
  }

  .queue-actions {
    width: 100%;
    justify-content: flex-end;
  }

  .batch-item {
    padding: var(--spacing-md);
  }

  .batch-item-name {
    font-size: var(--text-sm);
  }

  .batch-preview-grid {
    grid-template-columns: repeat(2, 1fr);
    gap: var(--spacing-sm);
  }

  :deep(.ant-btn-primary) {
    height: 52px;
    font-size: var(--text-xl);
  }
}
</style>
