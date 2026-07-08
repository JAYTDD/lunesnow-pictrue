<template>
  <a-modal
    class="image-out-painting"
    v-model:visible="visible"
    title="AI 扩图"
    :footer="false"
    @cancel="closeModal"
  >
    <a-row gutter="16">
      <a-col span="12">
        <h4>原始图片</h4>
        <img :src="picture?.url" :alt="picture?.name" style="max-width: 100%" />
      </a-col>
      <a-col span="12">
        <h4>扩图结果</h4>
        <img
          v-if="resultImageUrl"
          :src="resultImageUrl"
          :alt="picture?.name"
          style="max-width: 100%"
        />
      </a-col>
    </a-row>
    <div style="margin-bottom: 16px" />
    <a-flex justify="center" gap="16">
      <a-button type="primary" :loading="!!taskId" ghost @click="createTask">生成图片</a-button>
      <a-button v-if="taskId" danger @click="cancelTask">取消任务</a-button>
      <a-button v-if="resultImageUrl" type="primary" :loading="uploadLoading" @click="handleUpload">
        应用结果
      </a-button>
    </a-flex>
  </a-modal>
</template>

<script lang="ts" setup>
import { onUnmounted, ref } from 'vue'
import {
  createPictureOutPaintingTaskUsingPost,
  getPictureOutPaintingTaskUsingGet,
  uploadPictureByUrlUsingPost,
} from '@/api/pictureController.ts'
import { message } from 'ant-design-vue'

interface Props {
  picture?: API.PictureVO
  spaceId?: number
  onSuccess?: (newPicture: API.PictureVO) => void
}

const props = defineProps<Props>()

const resultImageUrl = ref<string>('')

// 任务 id
const taskId = ref<string>()

/**
 * 创建任务
 */
const createTask = async () => {
  if (!props.picture?.id) {
    return
  }
  const res = await createPictureOutPaintingTaskUsingPost({
    pictureId: props.picture.id,
    parameters: {
      xScale: 2,
      yScale: 2,
    },
  })
  if (res.data.code === 0 && res.data.data) {
    message.success('创建任务成功，请耐心等待，不要退出界面')
    taskId.value = res.data.data.output.taskId
    startPolling()
  } else {
    message.error('图片任务失败，' + res.data.message)
  }
}

// 轮询定时器
let pollingTimer: ReturnType<typeof setTimeout> | null = null
// 轮询开始时间
let pollingStartTime = 0
// 当前轮询间隔
const pollingDelay = ref(2000) // 初始轮询间隔 2 秒
const POLLING_MAX_DELAY = 30000 // 最大轮询间隔 30 秒
const POLLING_MAX_DURATION = 5 * 60 * 1000 // 5 分钟熔断
const MAX_POLL_FAIL = 3 // 连续失败上限

// AbortController（取消进行中的轮询请求）
let abortController: AbortController | null = null
// 连续失败计数
let pollFailCount = 0

// 开始轮询
const startPolling = () => {
  if (!taskId.value) {
    return
  }
  // 先清理旧轮询（防止重复调用产生并行定时器）
  if (pollingTimer) {
    clearTimeout(pollingTimer)
    pollingTimer = null
  }
  abortController?.abort()
  pollingStartTime = Date.now()
  pollingDelay.value = 2000
  pollFailCount = 0
  schedulePolling()
}

// 调度下一次轮询（递归 setTimeout 实现 1.5x 指数退避）
const schedulePolling = () => {
  pollingTimer = setTimeout(pollTask, pollingDelay.value)
}

// 执行轮询任务
const pollTask = async () => {
  if (!taskId.value) {
    return
  }

  // 超时熔断
  if (Date.now() - pollingStartTime > POLLING_MAX_DURATION) {
    message.warning('扩图任务超时，请稍后手动查看结果')
    clearPolling()
    return
  }

  abortController = new AbortController()
  try {
    // 轮询获取任务状态
    const res = await getPictureOutPaintingTaskUsingGet({
      taskId: taskId.value,
      signal: abortController.signal,
    } as API.getPictureOutPaintingTaskUsingGETParams)
    // 成功则重置失败计数
    pollFailCount = 0 // 成功则重置失败计数
    if (res.data.code === 0 && res.data.data) {
      const taskResult = res.data.data.output
      if (taskResult.taskStatus === 'SUCCEEDED') {
        message.success('扩图任务执行成功')
        resultImageUrl.value = taskResult.outputImageUrl
        clearPolling()
        return
      } else if (taskResult.taskStatus === 'FAILED') {
        message.error('扩图任务执行失败')
        clearPolling()
        return
      }
    }
  } catch (error: any) {
    // 请求被取消（modal 关闭或主动取消），静默处理
    if (error?.name === 'CanceledError' || error?.name === 'AbortError') {
      return
    }
    pollFailCount++
    console.error('扩图任务轮询失败', error)
    if (pollFailCount >= MAX_POLL_FAIL) {
      message.error('扩图任务连续失败，请稍后重试')
      clearPolling()
      return
    }
    // 未超限则继续轮询，不中断
  }

  // 1.5x 指数退避：2s → 3s → 4.5s → 7s → 10s → 15s → 22s → 30s
  pollingDelay.value = Math.min(Math.round(pollingDelay.value * 1.5), POLLING_MAX_DELAY)
  schedulePolling()
}

// 取消任务（用户主动取消）
const cancelTask = () => {
  abortController?.abort()
  clearPolling()
  message.info('已取消扩图任务')
}

// 清理轮询
const clearPolling = () => {
  if (pollingTimer) {
    clearTimeout(pollingTimer)
    pollingTimer = null
  }
  abortController?.abort()
  abortController = null
  pollingStartTime = 0
  pollFailCount = 0
  taskId.value = null
}

// 是否正在上传
const uploadLoading = ref(false)

/**
 * 上传图片
 * @param file
 */
const handleUpload = async () => {
  uploadLoading.value = true
  try {
    const params: API.PictureUploadRequest = {
      fileUrl: resultImageUrl.value,
      spaceId: props.spaceId,
    }
    if (props.picture) {
      params.id = props.picture.id
    }
    const res = await uploadPictureByUrlUsingPost(params)
    if (res.data.code === 0 && res.data.data) {
      message.success('图片上传成功')
      // 将上传成功的图片信息传递给父组件
      props.onSuccess?.(res.data.data)
      // 关闭弹窗
      closeModal()
    } else {
      message.error('图片上传失败，' + res.data.message)
    }
  } catch (error) {
    console.error('图片上传失败', error)
    message.error('图片上传失败，' + error.message)
  }
  uploadLoading.value = false
}

// 是否可见
// 组件卸载时清理轮询
onUnmounted(() => {
  clearPolling()
})

// 是否可见
const visible = ref(false)

// 打开弹窗
const openModal = () => {
  visible.value = true
}

// 关闭弹窗
const closeModal = () => {
  visible.value = false
  clearPolling()
  resultImageUrl.value = ''
}

// 暴露函数给父组件
defineExpose({
  openModal,
})
</script>

<style>
.image-out-painting img {
  border-radius: var(--radius-lg);
}

.image-out-painting h4 {
  font-family: var(--font-sans);
  font-weight: 500;
  color: var(--color-text-secondary);
  margin-bottom: var(--spacing-md);
  font-size: var(--text-sm);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.image-out-painting .ant-btn {
  border-radius: var(--radius-pill);
  transition: all var(--transition-slow);
}

.image-out-painting .ant-btn:active {
  transform: scale(0.97);
}
</style>
