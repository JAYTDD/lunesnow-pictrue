<template>
  <a-modal
    class="image-cropper"
    v-model:visible="visible"
    title="编辑图片"
    :footer="false"
    @cancel="closeModal"
  >
    <!-- 图片裁切组件 -->
    <vue-cropper
      ref="cropperRef"
      :img="imageUrlBlob"
      output-type="png"
      :info="true"
      :can-move-box="true"
      :fixed-box="false"
      :auto-crop="true"
      :center-box="true"
    />
    <div style="margin-bottom: 16px" />
    <!-- 协同编辑 - 锁状态面板 -->
    <div class="lock-panel" v-if="isTeamSpace">
      <!-- 有人编辑中 -->
      <div v-if="editingUser" class="lock-panel-active">
        <a-badge status="processing" />
        <a-avatar :src="editingUser.userAvatar" :size="28" />
        <span class="lock-editor-name">{{ editingUser.userName }}</span>
        <span class="lock-label">正在编辑</span>
        <span v-if="isEditingByMe" class="lock-timer">{{ editingDuration }}</span>
        <a-button v-if="isEditingByMe" danger ghost size="small" @click="confirmExitEdit">
          退出编辑
        </a-button>
        <a-button v-else type="primary" ghost size="small" disabled> 申请编辑 </a-button>
      </div>
      <!-- 无人编辑 -->
      <div v-else class="lock-panel-idle">
        <a-button type="primary" ghost @click="enterEdit"> 进入编辑 </a-button>
      </div>
    </div>
    <div style="margin-bottom: 16px" />
    <!-- 图片操作 -->
    <div class="image-cropper-actions">
      <a-space>
        <a-tooltip :title="canEdit ? '向左旋转' : lockDisabledReason">
          <a-button @click="rotateLeft" :disabled="!canEdit">向左旋转</a-button>
        </a-tooltip>
        <a-tooltip :title="canEdit ? '向右旋转' : lockDisabledReason">
          <a-button @click="rotateRight" :disabled="!canEdit">向右旋转</a-button>
        </a-tooltip>
        <a-tooltip :title="canEdit ? '放大' : lockDisabledReason">
          <a-button @click="changeScale(1)" :disabled="!canEdit">放大</a-button>
        </a-tooltip>
        <a-tooltip :title="canEdit ? '缩小' : lockDisabledReason">
          <a-button @click="changeScale(-1)" :disabled="!canEdit">缩小</a-button>
        </a-tooltip>
        <a-tooltip :title="canEdit ? '确认裁切并上传' : lockDisabledReason">
          <a-button type="primary" :loading="loading" :disabled="!canEdit" @click="handleConfirm"
            >确认
          </a-button>
        </a-tooltip>
      </a-space>
    </div>
  </a-modal>
</template>

<script lang="ts" setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import { uploadPictureUsingPost } from '@/api/pictureController.ts'
import { message, Modal } from 'ant-design-vue'
import { useLoginUserStore } from '@/stores/useLoginUserStore.ts'
import PictureEditWebSocket from '@/utils/pictureEditWebSocket.ts'
import DeltaEncoder from '@/utils/DeltaEncoder.ts'
import { PICTURE_EDIT_ACTION_ENUM, PICTURE_EDIT_MESSAGE_TYPE_ENUM } from '@/constants/picture.ts'
import { SPACE_TYPE_ENUM } from '@/constants/space.ts'

// 图片裁切器组件的 props 定义
interface Props {
  imageUrl?: string // 图片 URL
  visible?: boolean // 是否可见
  picture?: API.PictureVO // 图片信息VO
  spaceId?: number // 空间 ID
  space?: API.SpaceVO // 空间信息VO
  onSuccess?: (newPicture: API.PictureVO) => void // 上传成功回调
}

const props = defineProps<Props>()

// 是否为团队空间
const isTeamSpace = computed(() => {
  return props.space?.spaceType === SPACE_TYPE_ENUM.TEAM
})

// 获取图片裁切器的引用
const cropperRef = ref()

// ====== 跨域图片处理：URL 转 Blob 避免 Canvas 被污染 ======
const imageUrlBlob = ref('')

// 释放 Blob URL，避免内存泄漏
const releaseBlobUrl = () => {
  if (imageUrlBlob.value && imageUrlBlob.value.startsWith('blob:')) {
    URL.revokeObjectURL(imageUrlBlob.value)
  }
  imageUrlBlob.value = ''
}

// 将跨域 URL 转为 Blob，传给 vue-cropper 后 Canvas 不会被污染
// 必须用 watch 而非 watchEffect：async watchEffect 会在 await 后写入已追踪的 imageUrlBlob，触发死循环
watch(
  () => props.imageUrl,
  async (newUrl) => {
    releaseBlobUrl()
    if (newUrl) {
      try {
        const res = await fetch(newUrl, { mode: 'cors' })
        const blob = await res.blob()
        imageUrlBlob.value = URL.createObjectURL(blob)
      } catch {
        // 降级：直接用原 URL（同源时可用）
        imageUrlBlob.value = newUrl || ''
      }
    }
  },
  { immediate: true },
)

// 缩放比例
const changeScale = (num) => {
  cropperRef.value?.changeScale(num)
  if (num > 0) {
    editAction(PICTURE_EDIT_ACTION_ENUM.ZOOM_IN)
  } else {
    editAction(PICTURE_EDIT_ACTION_ENUM.ZOOM_OUT)
  }
}

// 向左旋转
const rotateLeft = () => {
  cropperRef.value?.rotateLeft()
  editAction(PICTURE_EDIT_ACTION_ENUM.ROTATE_LEFT)
}

// 向右旋转
const rotateRight = () => {
  cropperRef.value?.rotateRight()
  editAction(PICTURE_EDIT_ACTION_ENUM.ROTATE_RIGHT)
}

// 确认裁切
const handleConfirm = () => {
  cropperRef.value.getCropBlob((blob: Blob) => {
    // blob 为已经裁切好的文件
    const fileName = (props.picture?.name || 'image') + '.png'
    const file = new File([blob], fileName, { type: blob.type })
    // 上传图片
    handleUpload({ file })
  })
}

const loading = ref(false)

/**
 * 上传图片
 * @param file
 */
const handleUpload = async ({ file }: any) => {
  loading.value = true
  try {
    const params: API.PictureUploadRequest = props.picture ? { id: props.picture.id } : {}
    params.spaceId = props.spaceId
    // 上传图片
    const res = await uploadPictureUsingPost(params, {}, file)
    if (res.data.code === 0 && res.data.data) {
      message.success('图片上传成功')
      // 将上传成功的图片信息传递给父组件
      props.onSuccess?.(res.data.data)
      closeModal()
    } else {
      message.error('图片上传失败，' + res.data.message)
    }
  } catch (error: any) {
    console.error('图片上传失败', error)
    message.error('图片上传失败，' + error.message)
  }
  loading.value = false
}

// 是否可见
const visible = ref(false)

// 打开弹窗
const openModal = () => {
  visible.value = true
}

// 关闭弹窗
const closeModal = () => {
  visible.value = false
  // 释放跨域 Blob URL
  releaseBlobUrl()
  // 断开 WebSocket 连接（手动关闭，不触发重连）
  if (websocket) {
    websocket.disconnect(true)
  }
  if (deltaEncoder) {
    deltaEncoder.destroy()
  }
  editingUser.value = undefined
  stopDurationTimer()
}

// 暴露函数给父组件
defineExpose({
  openModal,
})

// --------- 实时编辑 ---------
const loginUserStore = useLoginUserStore()
const loginUser = loginUserStore.loginUser

// 正在编辑的用户
const editingUser = ref<API.UserVO>()

// 可以点击编辑图片的操作按钮
const canEdit = computed(() => {
  // 不是团队空间，默认就可以编辑
  if (!isTeamSpace.value) {
    return true
  }
  // 团队空间，只有编辑者才能协同编辑
  return editingUser.value?.id === loginUser.id
})

// ====== 锁相关状态 ======
// 是否是自己在编辑
const isEditingByMe = computed(() => {
  return editingUser.value?.id === loginUser.id
})

// 按钮禁用原因文本
const lockDisabledReason = computed(() => {
  if (!editingUser.value) return ''
  if (isEditingByMe.value) return ''
  return `${editingUser.value.userName} 正在编辑，请等待退出后操作`
})

const editingStartTime = ref<number>(0) // 编辑开始时间
const editingDuration = ref('') // 编辑时长
// 编辑时长计时器
let durationTimer: ReturnType<typeof setInterval> | null = null

// 开始编辑时长计时
const startDurationTimer = () => {
  stopDurationTimer()
  editingStartTime.value = Date.now() // 记录编辑开始时间
  durationTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - editingStartTime.value) / 1000)
    const min = Math.floor(elapsed / 60)
    const sec = elapsed % 60
    editingDuration.value = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }, 1000)
}

// 停止编辑时长计时
const stopDurationTimer = () => {
  if (durationTimer) {
    clearInterval(durationTimer)
    durationTimer = null
  }
  editingDuration.value = ''
}

// 退出编辑二次确认
const confirmExitEdit = () => {
  Modal.confirm({
    title: '退出编辑',
    content: '退出后其他成员可以编辑此图片，确认退出？',
    okText: '确认退出',
    okType: 'danger',
    cancelText: '取消',
    onOk: () => exitEdit(),
  })
}

// 编写 WebSocket 逻辑
let websocket: PictureEditWebSocket | null // WebSocket 连接实例
let deltaEncoder: DeltaEncoder | null // Delta 编码器实例

// 标记当前操作是否来自远程 WebSocket，防止广播回环
let isRemoteAction = false

// 执行单个编辑操作（远程触发，不广播回服务器）
const executeAction = (action: string) => {
  isRemoteAction = true
  switch (action) {
    case PICTURE_EDIT_ACTION_ENUM.ROTATE_LEFT:
      rotateLeft()
      break
    case PICTURE_EDIT_ACTION_ENUM.ROTATE_RIGHT:
      rotateRight()
      break
    case PICTURE_EDIT_ACTION_ENUM.ZOOM_IN:
      changeScale(1)
      break
    case PICTURE_EDIT_ACTION_ENUM.ZOOM_OUT:
      changeScale(-1)
      break
  }
  isRemoteAction = false
}

// 初始化 WebSocket 连接，绑定监听事件
const initWebsocket = () => {
  const pictureId = props.picture?.id
  if (!pictureId || !visible.value) {
    return
  }
  // 防止之前的连接未释放
  if (websocket) {
    websocket.disconnect()
  }
  if (deltaEncoder) {
    deltaEncoder.destroy()
  }
  // 创建 websocket 实例
  websocket = new PictureEditWebSocket(pictureId)
  // 创建 DeltaEncoder，回调为发送 BATCH 消息
  deltaEncoder = new DeltaEncoder((ops) => {
    websocket?.sendMessage({
      type: PICTURE_EDIT_MESSAGE_TYPE_ENUM.BATCH, // 编辑操作类型
      ops: ops,
    })
  })
  // 建立连接
  websocket.connect()

  // 监听一系列的事件
  // 通知消息
  websocket.on(PICTURE_EDIT_MESSAGE_TYPE_ENUM.INFO, (msg) => {
    console.log('收到通知消息：', msg)
    message.info(msg.message)
  })

  // 错误通知
  websocket.on(PICTURE_EDIT_MESSAGE_TYPE_ENUM.ERROR, (msg) => {
    console.log('收到错误通知：', msg)
    message.error(msg.message)
  })

  // 进入编辑状态通知
  websocket.on(PICTURE_EDIT_MESSAGE_TYPE_ENUM.ENTER_EDIT, (msg) => {
    console.log('收到进入编辑状态的消息：', msg)
    editingUser.value = msg.user
    // 是自己进入编辑 → 启动计时
    if (msg.user?.id === loginUser.id) {
      startDurationTimer()
      message.success('已获取编辑权限')
    } else {
      message.info(`${msg.user.userName} 正在编辑`)
    }
  })

  // 编辑操作通知
  websocket.on(PICTURE_EDIT_MESSAGE_TYPE_ENUM.EDIT_ACTION, (msg) => {
    console.log('收到编辑操作的消息：', msg)
    // 不弹通知，避免频繁操作时弹窗刷屏
    if (msg.editActions && Array.isArray(msg.editActions)) {
      msg.editActions.forEach((action: string) => {
        executeAction(action)
      })
    } else if (msg.editAction) {
      executeAction(msg.editAction)
    }
  })

  // 退出编辑状态通知
  websocket.on(PICTURE_EDIT_MESSAGE_TYPE_ENUM.EXIT_EDIT, (msg) => {
    console.log('收到退出编辑状态的消息：', msg)
    editingUser.value = undefined
    stopDurationTimer() // 停止编辑时长计时
    // 区分自己退出和他人退出
    if (msg.user?.id === loginUser.id) {
      message.success('已退出编辑')
    } else {
      message.info(`${msg.user.userName} 已退出编辑`)
    }
  })

  // 监听重连事件
  websocket.on('reconnect', (data) => {
    console.log(`第 ${data.retryCount} 次重连，延迟 ${data.delay}ms`)
    message.warning(`连接已断开，正在第 ${data.retryCount} 次重连...`)
  })

  // 重连失败通知
  websocket.on('reconnect_failed', () => {
    message.error('重连失败次数过多，请检查网络后刷新页面')
  })
}

// 监听 visible 和团队空间变化，初始化 WebSocket 连接
watch([() => visible.value, isTeamSpace], () => {
  if (isTeamSpace.value && visible.value) {
    initWebsocket()
  }
})

// 组件销毁时，断开 WebSocket 连接
onUnmounted(() => {
  // 释放跨域 Blob URL
  releaseBlobUrl()
  // 断开 WebSocket 连接（手动关闭，不触发重连）
  if (websocket) {
    websocket.disconnect(true)
  }
  if (deltaEncoder) {
    deltaEncoder.destroy()
  }
  editingUser.value = undefined
  stopDurationTimer()
})

// 进入编辑状态
const enterEdit = () => {
  if (websocket) {
    // 发送进入编辑状态的请求
    websocket.sendMessage({
      type: PICTURE_EDIT_MESSAGE_TYPE_ENUM.ENTER_EDIT,
    })
  }
}

// 退出编辑状态
const exitEdit = () => {
  if (websocket) {
    // 发送退出编辑状态的请求
    websocket.sendMessage({
      type: PICTURE_EDIT_MESSAGE_TYPE_ENUM.EXIT_EDIT,
    })
  }
}

// 编辑图片操作（仅本地操作才广播，远程操作跳过）
const editAction = (action: string) => {
  if (isRemoteAction) return
  // 通过 DeltaEncoder 聚合操作，100ms 后统一发送
  deltaEncoder?.pushAction(action)
}
</script>

<style>
.image-cropper .lock-panel {
  padding: 10px 16px;
  margin-bottom: 12px;
  border-radius: 12px;
  background: var(--color-bg-secondary, #fafafa);
  border: 1px solid var(--color-border-secondary, #f0f0f0);
}

.image-cropper .lock-panel-active {
  display: flex;
  align-items: center;
  gap: 8px;
}

.image-cropper .lock-editor-name {
  font-weight: 500;
  color: rgba(0, 0, 0, 0.88);
}

.image-cropper .lock-label {
  color: rgba(0, 0, 0, 0.45);
  font-size: 13px;
}

.image-cropper .lock-timer {
  font-family: 'Geist Mono', monospace;
  font-size: 12px;
  color: rgba(0, 0, 0, 0.45);
  background: #f5f5f5;
  padding: 2px 6px;
  border-radius: 4px;
}

.image-cropper .lock-panel-idle {
  display: flex;
  justify-content: center;
}

.image-cropper .image-cropper-actions {
  padding: 12px 0;
  display: flex;
  justify-content: center;
}

.image-cropper .image-cropper-actions .ant-btn {
  border-radius: var(--radius-pill, 20px);
  transition: all var(--transition-slow, 0.3s);
}

.image-cropper .image-cropper-actions .ant-btn:active {
  transform: scale(0.97);
}
</style>
