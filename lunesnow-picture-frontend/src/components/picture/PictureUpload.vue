<template>
  <div class="picture-upload">
    <a-upload
      list-type="picture-card"
      :show-upload-list="false"
      :custom-request="handleUpload"
      :before-upload="beforeUpload"
      :disabled="loading"
    >
      <img v-if="picture?.url" :src="picture?.url" alt="avatar" />
      <div v-else>
        <loading-outlined v-if="loading"></loading-outlined>
        <plus-outlined v-else></plus-outlined>
        <div class="ant-upload-text">点击或拖拽上传图片</div>
      </div>
    </a-upload>
    <a-progress
      v-if="uploadProgress > 0 && loading"
      :percent="uploadProgress"
      size="small"
      :stroke-color="{ '0%': '#D97706', '100%': '#F59E0B' }"
      style="margin-top: 8px"
    />
    <!-- 队列控制栏 -->
    <div v-if="queueTotal > 0" class="upload-queue-bar">
      <span class="queue-text">
        <template v-if="uploadQueue.isPaused">⏸ 已暂停</template>
        <template v-else-if="uploadQueue.runningCount > 0">↑ 上传中</template>
        <template v-else>⏳ 等待中</template>
        <span class="queue-count">（{{ uploadQueue.runningCount }} / {{ queueTotal }}）</span>
      </span>
      <span class="queue-actions">
        <a-button
          v-if="!uploadQueue.isPaused"
          size="small"
          type="link"
          @click="doPause"
        >暂停</a-button>
        <a-button
          v-else
          size="small"
          type="link"
          @click="doResume"
        >继续</a-button>
        <a-button size="small" type="link" danger @click="doCancelAll">全部取消</a-button>
      </span>
    </div>
  </div>
</template>
<script lang="ts" setup>
import { ref } from 'vue'
import { LoadingOutlined, PlusOutlined } from '@ant-design/icons-vue'
import type { UploadProps } from 'ant-design-vue'
import { message } from 'ant-design-vue'
import { uploadPictureUsingPost } from '@/api/pictureController.ts'
import { compressImage, formatFileSize } from '@/utils/compressImage'
import UploadQueue from '@/utils/uploadQueue'

interface Props {
  picture?: API.PictureVO
  spaceId?: number
  onSuccess?: (newPicture: API.PictureVO) => void
}

const props = defineProps<Props>()

const uploadQueue = new UploadQueue(3)
const uploadProgress = ref(0)
const queueTotal = ref(0)
const loading = ref(false)
const activeCount = ref(0)  // 追踪正在活跃的上传数，避免单个完成就关 loading

const syncQueueTotal = () => {
  queueTotal.value = uploadQueue.size
}

const stopLoading = () => {
  if (activeCount.value > 0) {
    activeCount.value--
  }
  if (activeCount.value === 0 && queueTotal.value === 0) {
    loading.value = false
    uploadProgress.value = 0
  }
}

const doPause = () => {
  uploadQueue.pause()
  syncQueueTotal()
}

const doResume = () => {
  uploadQueue.resume()
  syncQueueTotal()
}

const doCancelAll = () => {
  uploadQueue.cancelAll()
  uploadQueue.reset()  // 重置状态，允许下次上传
  queueTotal.value = 0
  activeCount.value = 0
  loading.value = false
  uploadProgress.value = 0
}

/**
 * 上传图片
 * @param file
 */
const handleUpload = async ({ file }: any) => {
  // 重置队列状态（上次可能被取消过）
  uploadQueue.reset()
  syncQueueTotal()

  loading.value = true
  activeCount.value++
  uploadProgress.value = 0
  try {
    await uploadQueue.enqueue(async () => {
      let uploadFile: File = file

      // 超过 500KB 自动压缩
      if (file.size > 500 * 1024) {
        const originalSize = file.size
        message.info(`正在压缩图片（${formatFileSize(originalSize)}）...`)
        uploadFile = await compressImage(file)
        if (uploadFile.size < originalSize) {
          const ratio = ((1 - uploadFile.size / originalSize) * 100).toFixed(0)
          message.success(
            `压缩完成：${formatFileSize(originalSize)} → ${formatFileSize(uploadFile.size)}（减少 ${ratio}%）`,
          )
        } else {
          message.info('图片已是最优体积，无需压缩')
        }
      }

      uploadProgress.value = 30

      const params: API.PictureUploadRequest = props.picture ? { id: props.picture.id } : {}
      params.spaceId = props.spaceId
      const res = await uploadPictureUsingPost({}, params, uploadFile, {
        onUploadProgress: (progressEvent: any) => {
          if (progressEvent.total) {
            uploadProgress.value = Math.round(30 + (progressEvent.loaded / progressEvent.total) * 70)
          }
        },
      } as any)
      uploadProgress.value = 100
      if (res.data.code === 0 && res.data.data) {
        message.success('图片上传成功')
        props.onSuccess?.(res.data.data)
      } else {
        message.error('图片上传失败，' + res.data.message)
      }
    })
    syncQueueTotal()
  } catch (error: any) {
    // 队列被取消时静默处理
    if (error?.message === '上传队列已清空') return
    console.error('图片上传失败', error)
    message.error('图片上传失败，' + (error as Error).message)
  } finally {
    syncQueueTotal()
    stopLoading()
  }
}

/**
 * 上传前的校验
 * @param file
 */
const beforeUpload = (file: UploadProps['fileList'][number]) => {
  const isSupported =
    file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp'
  if (!isSupported) {
    message.error('不支持上传该格式的图片，推荐 jpg、png 或 webp')
  }
  return isSupported
}
</script>
<style scoped>
.picture-upload :deep(.ant-upload) {
  width: 100% !important;
  height: 100% !important;
  min-width: 152px;
  min-height: 152px;
  border-radius: var(--radius-lg);
  transition: all var(--transition-normal);
}

.picture-upload :deep(.ant-upload:hover) {
  border-color: var(--color-accent) !important;
  background: var(--color-accent-bg) !important;
}

.picture-upload img {
  max-width: 100%;
  max-height: 480px;
  border-radius: var(--radius-md);
}

.ant-upload-select-picture-card i {
  font-size: 32px;
  color: var(--color-text-tertiary);
}

.ant-upload-select-picture-card .ant-upload-text {
  margin-top: var(--spacing-sm);
  color: var(--color-text-secondary);
}

.upload-queue-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 8px;
  padding: 6px 12px;
  background: #fafafa;
  border: 1px solid #f0f0f0;
  border-radius: 8px;
  font-size: 13px;
}

.queue-text {
  color: #666;
}

.queue-count {
  color: #999;
  margin-left: 4px;
}

.queue-actions {
  display: flex;
  gap: 4px;
}
</style>
