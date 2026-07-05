<template>
  <div id="pictureDetailPage">
    <div class="detail-layout">
      <!-- 图片预览 -->
      <div class="detail-preview">
        <a-card title="图片预览">
          <div class="preview-container">
            <a-image
              :src="picture.url"
              :preview-mask="false"
              class="preview-image"
            />
          </div>
        </a-card>
      </div>
      <!-- 图片信息区域 -->
      <div class="detail-info">
        <a-card title="图片信息">
          <div class="info-meta">
            <div class="meta-row">
              <span class="meta-label">作者</span>
              <span class="meta-value">
                <a-avatar :size="22" :src="picture.user?.userAvatar" />
                {{ picture.user?.userName }}
              </span>
            </div>
            <div class="meta-row">
              <span class="meta-label">名称</span>
              <span class="meta-value meta-value--bold">{{ picture.name ?? '未命名' }}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">简介</span>
              <span class="meta-value">{{ picture.introduction ?? '-' }}</span>
            </div>
            <div class="meta-row">
              <span class="meta-label">分类</span>
              <span class="meta-value">{{ picture.category ?? '默认' }}</span>
            </div>
            <div class="meta-row" v-if="picture.tags?.length">
              <span class="meta-label">标签</span>
              <span class="meta-value">
                <a-tag v-for="tag in picture.tags" :key="tag">{{ tag }}</a-tag>
              </span>
            </div>
            <div class="meta-divider" />
            <div class="meta-grid">
              <div class="meta-cell">
                <span class="meta-cell-label">格式</span>
                <span class="meta-cell-value">{{ picture.picFormat ?? '-' }}</span>
              </div>
              <div class="meta-cell">
                <span class="meta-cell-label">尺寸</span>
                <span class="meta-cell-value">{{ picture.picWidth ?? '-' }} × {{ picture.picHeight ?? '-' }}</span>
              </div>
              <div class="meta-cell">
                <span class="meta-cell-label">宽高比</span>
                <span class="meta-cell-value">{{ picture.picScale ?? '-' }}</span>
              </div>
              <div class="meta-cell">
                <span class="meta-cell-label">大小</span>
                <span class="meta-cell-value">{{ formatSize(picture.picSize) }}</span>
              </div>
            </div>
            <div class="meta-row" v-if="picture.picColor">
              <span class="meta-label">主色调</span>
              <span class="meta-value">
                {{ picture.picColor }}
                <span class="color-dot" :style="{ backgroundColor: toHexColor(picture.picColor) }" />
              </span>
            </div>
          </div>
          <!-- 图片操作 -->
          <div class="action-grid">
            <a-button type="primary" block @click="doDownload">
              <DownloadOutlined /> 免费下载
            </a-button>
            <a-button block @click="doShare">
              <ShareAltOutlined /> 分享
            </a-button>
            <a-button v-if="canEdit" block @click="doEdit">
              <EditOutlined /> 编辑
            </a-button>
            <a-button v-if="canDelete" block danger @click="doDelete">
              <DeleteOutlined /> 删除
            </a-button>
          </div>
        </a-card>
      </div>
    </div>
    <ShareModal ref="shareModalRef" :link="shareLink" />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { deletePictureUsingPost, getPictureVoByIdUsingGet } from '@/api/pictureController.ts'
import { message } from 'ant-design-vue'
import {
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ShareAltOutlined,
} from '@ant-design/icons-vue'
import { useRouter } from 'vue-router'
import { downloadImage, formatSize, toHexColor } from '@/utils'
import ShareModal from '@/components/ShareModal.vue'
import { SPACE_PERMISSION_ENUM } from '@/constants/space.ts'

interface Props {
  id: string | number
}

const props = defineProps<Props>()
const picture = ref<API.PictureVO>({})

// 通用权限检查函数
function createPermissionChecker(permission: string) {
  return computed(() => {
    return (picture.value.permissionList ?? []).includes(permission)
  })
}

// 定义权限检查
const canEdit = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
const canDelete = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE)

// 获取图片详情
const fetchPictureDetail = async () => {
  try {
    const res = await getPictureVoByIdUsingGet({
      id: props.id,
    })
    if (res.data.code === 0 && res.data.data) {
      picture.value = res.data.data
    } else {
      message.error('获取图片详情失败，' + res.data.message)
    }
  } catch (e: any) {
    message.error('获取图片详情失败：' + e.message)
  }
}

onMounted(() => {
  fetchPictureDetail()
})

const router = useRouter()

// 编辑
const doEdit = () => {
  router.push({
    path: '/add_picture',
    query: {
      id: picture.value.id,
      spaceId: picture.value.spaceId,
    },
  })
}

// 删除数据
const doDelete = async () => {
  const id = picture.value.id
  if (!id) {
    return
  }
  const res = await deletePictureUsingPost({ id })
  if (res.data.code === 0) {
    message.success('删除成功')
  } else {
    message.error('删除失败')
  }
}

// 下载图片
const doDownload = () => {
  downloadImage(picture.value.url)
}

// ----- 分享操作 ----
const shareModalRef = ref()
// 分享链接
const shareLink = ref<string>()
// 分享
const doShare = () => {
  shareLink.value = `${window.location.protocol}//${window.location.host}/picture/${picture.value.id}`
  if (shareModalRef.value) {
    shareModalRef.value.openModal()
  }
}
</script>

<style scoped>
#pictureDetailPage {
  max-width: var(--bento-max-width);
  margin: 0 auto;
  padding: 0 var(--bento-gap);
  padding-bottom: var(--spacing-2xl);
}

.detail-layout {
  display: grid;
  grid-template-columns: 1fr 400px;
  gap: var(--spacing-xl);
  align-items: start;
}

@media (max-width: 960px) {
  .detail-layout {
    grid-template-columns: 1fr;
  }
}

.detail-preview :deep(.ant-card),
.detail-info :deep(.ant-card) {
  background: var(--color-bg-elevated-new) !important;
  border: 1px solid var(--glass-border) !important;
  border-radius: var(--bento-card-radius) !important;
  box-shadow: var(--glass-shadow) !important;
  backdrop-filter: blur(var(--glass-blur)) !important;
  -webkit-backdrop-filter: blur(var(--glass-blur)) !important;
  overflow: hidden;
}

.detail-preview :deep(.ant-card-head),
.detail-info :deep(.ant-card-head) {
  padding: var(--bento-card-padding) var(--bento-card-padding) 12px !important;
  border-bottom: 1px solid var(--color-border-new) !important;
  min-height: auto;
  margin-bottom: 0;
  background: transparent !important;
  color: var(--color-text-primary-new) !important;
}

.detail-preview :deep(.ant-card-body),
.detail-info :deep(.ant-card-body) {
  padding: var(--bento-card-padding) !important;
}

/* Image preview */
.preview-container {
  display: flex;
  justify-content: center;
  align-items: center;
  background: var(--color-bg-muted);
  border-radius: var(--radius-md);
  overflow: hidden;
  min-height: 300px;
}

.preview-container :deep(.ant-image) {
  max-height: 560px;
  display: flex;
  justify-content: center;
}

.preview-container :deep(.ant-image-img) {
  max-height: 560px;
  object-fit: contain;
  width: auto !important;
}

/* Info meta */
.info-meta {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.meta-row {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--text-base);
}

.meta-label {
  color: var(--color-text-tertiary-new);
  font-weight: 500;
  min-width: 48px;
  flex-shrink: 0;
}

.meta-value {
  color: var(--color-text-primary-new);
  display: flex;
  align-items: center;
  gap: 6px;
}

.meta-value--bold {
  font-weight: 600;
}

.meta-divider {
  height: 1px;
  background: var(--color-border-new);
  margin: 4px 0;
}

.meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.meta-cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.meta-cell-label {
  font-size: var(--text-xs);
  color: var(--color-text-tertiary-new);
  font-weight: 500;
}

.meta-cell-value {
  font-size: var(--text-sm);
  color: var(--color-text-primary-new);
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.color-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 1px solid var(--color-border-new);
}

/* Action buttons */
.action-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: var(--spacing-lg);
}

.action-grid :deep(.ant-btn) {
  border-radius: var(--radius-pill) !important;
  font-weight: 500;
  height: 40px;
}
</style>
