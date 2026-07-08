<template>
  <div class="picture-list">
    <!-- 加载中显示骨架屏 -->
    <template v-if="loading && dataList.length === 0">
      <div class="picture-list-grid picture-list-grid--skeleton">
        <div class="picture-card skeleton" v-for="i in 20" :key="'sk-' + i">
          <div class="picture-card-cover">
            <a-skeleton-image :style="{ width: '100%', height: '100%' }" active :loading="true" />
          </div>
          <div class="picture-card-body">
            <a-skeleton :paragraph="{ rows: 1 }" active :loading="true" />
          </div>
        </div>
      </div>
    </template>
    <a-empty v-else-if="!loading && dataList.length === 0" description="暂无图片" />

    <!-- 图片列表：按行虚拟化，仅渲染可视区 -->
    <div
      v-else
      ref="virtualListRef"
      class="picture-list-virtual"
      data-testid="picture-list-virtual"
      :style="{ height: `${totalSize}px` }"
    >
      <div class="picture-list-window" :style="windowStyle">
        <div
          v-for="virtualRow in virtualizer.getVirtualItems()"
          :key="String(virtualRow.key)"
          class="picture-list-row"
          :style="{ transform: `translateY(${virtualRow.start}px)` }"
        >
          <div
            v-for="picture in pictureRows[virtualRow.index]"
            :key="picture.id"
            class="picture-card"
            :data-picture-id="picture.id"
            @click="doClickPicture(picture)"
          >
            <div class="picture-card-cover">
              <img
                v-if="picture.thumbnailUrl || picture.url"
                decoding="async"
                :alt="picture.name"
                :src="picture.thumbnailUrl ?? picture.url"
                :width="picture.picWidth || 400"
                :height="picture.picHeight || 300"
                :class="{ 'img-loaded': picture.id && loadedImages.has(picture.id) }"
                @error="picture.id && handleImgError(picture.id)"
                @load="picture.id && handleImgLoad(picture.id)"
              />
              <div
                v-if="
                  (picture.id && imgErrors.has(picture.id)) ||
                  (!picture.thumbnailUrl && !picture.url)
                "
                class="picture-card-cover-fallback"
              >
                <FileImageOutlined style="font-size: 32px; color: #ccc" />
              </div>
            </div>
            <div class="picture-card-body">
              <div class="picture-card-name">{{ picture.name }}</div>
              <div class="picture-card-tags">
                <a-tag color="green" size="small">{{ picture.category ?? '默认' }}</a-tag>
                <a-tag v-for="tag in picture.tags ?? []" :key="tag" size="small">{{ tag }}</a-tag>
              </div>
            </div>
            <div v-if="showOp" class="picture-card-actions" @click.stop>
              <a-tooltip title="分享"
                ><ShareAltOutlined class="action-icon" @click="(e) => doShare(picture, e)"
              /></a-tooltip>
              <a-tooltip title="搜索"
                ><SearchOutlined class="action-icon" @click="(e) => doSearch(picture, e)"
              /></a-tooltip>
              <a-tooltip title="编辑"
                ><EditOutlined
                  v-if="canEdit"
                  class="action-icon"
                  @click="(e) => doEdit(picture, e)"
              /></a-tooltip>
              <a-tooltip title="删除"
                ><DeleteOutlined
                  v-if="canDelete"
                  class="action-icon action-icon--danger"
                  @click="(e) => doDelete(picture, e)"
              /></a-tooltip>
            </div>
          </div>
        </div>
      </div>
    </div>
    <ShareModal ref="shareModalRef" :link="shareLink" />
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import {
  DeleteOutlined,
  EditOutlined,
  FileImageOutlined,
  SearchOutlined,
  ShareAltOutlined,
} from '@ant-design/icons-vue'
import { deletePictureUsingPost } from '@/api/pictureController.ts'
import { message } from 'ant-design-vue'
import ShareModal from '@/components/ShareModal.vue'
import { computed, nextTick, onMounted, onUnmounted, ref, triggerRef, watch } from 'vue'
import { useWindowVirtualizer } from '@tanstack/vue-virtual'
import {
  estimatePictureRowHeight,
  groupPicturesByRow,
  resolvePictureListColumnCount,
  resolvePictureListGap,
} from '@/components/picture/pictureListVirtual'

interface Props {
  dataList?: API.PictureVO[]
  loading?: boolean
  showOp?: boolean
  canEdit?: boolean
  canDelete?: boolean
  onReload?: () => void
}

const DEFAULT_CONTAINER_WIDTH = 1280

const props = withDefaults(defineProps<Props>(), {
  dataList: () => [],
  loading: false,
  showOp: false,
  canEdit: false,
  canDelete: false,
})

const router = useRouter()

// 图片加载状态缓存
const imgErrors = ref(new Set<number>())
const loadedImages = ref(new Set<number>())
const virtualListRef = ref<HTMLElement>()
const containerWidth = ref(DEFAULT_CONTAINER_WIDTH)
let resizeObserver: ResizeObserver | null = null
let pendingMeasure = false
let isUnmounted = false

// 聚合多次触发，避免批量图片加载时频繁重测
const scheduleMeasure = () => {
  if (pendingMeasure) return
  pendingMeasure = true
  nextTick(() => {
    pendingMeasure = false
    if (isUnmounted) return
    virtualizer.value.measure()
  })
}

// 根据容器宽度计算响应式列数与间距
const columnCount = computed(() => resolvePictureListColumnCount(containerWidth.value))
const gridGap = computed(() => resolvePictureListGap(containerWidth.value))

// 按当前列数把图片分组成行，每行作为虚拟化单元
const pictureRows = computed(() => groupPicturesByRow(props.dataList, columnCount.value))

// 估算单行高度，作为虚拟器测量依据
const estimateRowHeight = computed(() =>
  estimatePictureRowHeight({
    containerWidth: containerWidth.value,
    columnCount: columnCount.value,
    gridGap: gridGap.value,
    showOp: props.showOp,
  }),
)

// 容器总高度（与虚拟器的 getTotalSize 一致，确保 scroll 范围匹配）
const totalSize = computed(() => {
  const n = pictureRows.value.length
  if (n === 0) return 0
  return n * estimateRowHeight.value
})

// 使用窗口级虚拟滚动，仅渲染可视区内的行
const virtualizer = useWindowVirtualizer({
  count: pictureRows.value.length,
  estimateSize: () => estimateRowHeight.value,
  overscan: 1,
})

// 通过 CSS 变量把列数、间距注入到每行
const windowStyle = computed(() => ({
  '--picture-columns': `${columnCount.value}`,
  '--picture-gap': `${gridGap.value}px`,
}))

// 数据变化后清理已失效的图片状态
const pictureIdsSignature = computed(() =>
  props.dataList
    .map((picture) => picture.id)
    .filter((id): id is number => typeof id === 'number')
    .join(','),
)

// 清理已失效的图片状态
const pruneImageState = () => {
  const validIds = new Set(
    props.dataList
      .map((picture) => picture.id)
      .filter((id): id is number => typeof id === 'number'),
  )

  let imgErrorChanged = false
  imgErrors.value.forEach((id) => {
    if (!validIds.has(id)) {
      imgErrors.value.delete(id)
      imgErrorChanged = true
    }
  })
  if (imgErrorChanged) triggerRef(imgErrors)

  let loadedImageChanged = false
  loadedImages.value.forEach((id) => {
    if (!validIds.has(id)) {
      loadedImages.value.delete(id)
      loadedImageChanged = true
    }
  })
  if (loadedImageChanged) triggerRef(loadedImages)
}

// 图片加载错误处理
const handleImgError = (id: number) => {
  if (!id) return
  imgErrors.value.add(id)
  triggerRef(imgErrors)
}

// 图片加载成功处理
const handleImgLoad = (id: number) => {
  if (!id) return
  loadedImages.value.add(id)
  triggerRef(loadedImages)
  // 图片实际加载后行高可能偏离估算值，重新测量修正
  scheduleMeasure()
}

// 点击图片跳转详情页
const doClickPicture = (picture: API.PictureVO) => {
  router.push({
    path: `/picture/${picture.id}`,
  })
}

// 搜索图片
const doSearch = (picture: API.PictureVO, e: MouseEvent) => {
  e.stopPropagation()
  router.push(`/search_picture?pictureId=${picture.id}`)
}

// 编辑图片
const doEdit = (picture: API.PictureVO, e: MouseEvent) => {
  e.stopPropagation()
  router.push({
    path: '/add_picture',
    query: {
      id: picture.id,
      spaceId: picture.spaceId,
    },
  })
}

// 删除图片
const doDelete = async (picture: API.PictureVO, e: MouseEvent) => {
  e.stopPropagation()
  const id = picture.id
  if (!id) {
    return
  }
  const res = await deletePictureUsingPost({ id })
  if (res.data.code === 0) {
    message.success('删除成功')
    props.onReload?.()
  } else {
    message.error('删除失败')
  }
}

const shareModalRef = ref() // 分享弹窗引用
const shareLink = ref('') // 分享链接

// 分享图片
const doShare = (picture: API.PictureVO, e: MouseEvent) => {
  e.stopPropagation()
  shareLink.value = `${window.location.protocol}//${window.location.host}/picture/${picture.id}`
  if (shareModalRef.value) {
    shareModalRef.value.openModal()
  }
}

// 数据源或操作栏变化时清理状态并重测布局
watch(
  [pictureIdsSignature, () => props.showOp],
  () => {
    pruneImageState() // 清理已失效的图片状态
    scheduleMeasure() // 重测布局
  },
  { flush: 'post' },
)

// 监听容器宽度变化，动态调整列数并重算虚拟滚动
onMounted(() => {
  if (virtualListRef.value) {
    containerWidth.value = virtualListRef.value.clientWidth || DEFAULT_CONTAINER_WIDTH
    scheduleMeasure()
  }
  // 监听容器宽度变化，动态调整列数并重算虚拟滚动
  if (typeof ResizeObserver !== 'undefined' && virtualListRef.value) {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0] // 取第一个条目，即容器宽度变化的条目
      if (!entry) return
      containerWidth.value = entry.contentRect.width || DEFAULT_CONTAINER_WIDTH
      scheduleMeasure()
    })
    resizeObserver.observe(virtualListRef.value)
  }
})

onUnmounted(() => {
  isUnmounted = true
  resizeObserver?.disconnect()
})
</script>

<style scoped>
.picture-list {
  width: 100%;
}

.picture-list-virtual {
  position: relative;
  width: 100%;
}

.picture-list-window {
  position: absolute;
  inset: 0 auto auto 0;
  width: 100%;
}

.picture-list-row {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  display: grid;
  grid-template-columns: repeat(var(--picture-columns), minmax(0, 1fr));
  gap: var(--picture-gap);
  will-change: transform;
}

.picture-list-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
}

@media (max-width: 1200px) {
  .picture-list-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .picture-list-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
}

@media (max-width: 480px) {
  .picture-list-grid {
    grid-template-columns: 1fr;
  }
}

.picture-card {
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 1px solid rgba(0, 0, 0, 0.04);
  background: #fff;
  overflow: hidden;
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.32, 0.72, 0, 1);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.03);
  will-change: transform;
}

.picture-card:hover {
  transform: translateY(-6px);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.12);
  border-color: rgba(0, 0, 0, 0.08);
}

.picture-card-cover {
  position: relative;
  overflow: hidden;
  aspect-ratio: 4 / 3;
  flex-shrink: 0;
}

.picture-card-cover-fallback {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f5f5f5;
}

.picture-card-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  opacity: 0;
  transition:
    opacity 0.3s ease,
    transform 0.5s cubic-bezier(0.32, 0.72, 0, 1);
}

.picture-card-cover img.img-loaded {
  opacity: 1;
}

.picture-card:hover .picture-card-cover img {
  transform: scale(1.08);
}

.picture-card-body {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  min-height: 104px;
  max-height: 104px;
  padding: 16px 18px 12px;
}

.picture-card-name {
  font-family: var(--font-sans);
  font-weight: 600;
  font-size: 15px;
  color: #1a1a1a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-bottom: 8px;
  line-height: 1.3;
}

.picture-card-tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-content: flex-start;
  min-height: 46px;
  max-height: 46px;
  overflow: hidden;
}

.picture-card-tags :deep(.ant-tag) {
  margin-bottom: 0;
  border-radius: 8px;
  font-size: 12px;
  padding: 2px 10px;
  line-height: 20px;
  background: rgba(0, 0, 0, 0.04);
  border: none;
  color: #666;
}

.picture-card-actions {
  display: flex;
  justify-content: center;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid rgba(0, 0, 0, 0.04);
  background: rgba(0, 0, 0, 0.015);
}

.action-icon {
  font-size: 15px;
  color: #999;
  cursor: pointer;
  padding: 8px 12px;
  border-radius: 10px;
  transition: all 0.2s ease;
}

.action-icon:hover {
  color: var(--color-accent, #d97706);
  background: rgba(217, 119, 6, 0.1);
  transform: scale(1.1);
}

.action-icon--danger:hover {
  color: #dc2626;
  background: rgba(220, 38, 38, 0.1);
}

.picture-card.skeleton {
  pointer-events: none;
}

.picture-card.skeleton :deep(.ant-skeleton-image) {
  border-radius: 12px;
}

.picture-card.skeleton :deep(.ant-skeleton-content .ant-skeleton-title) {
  border-radius: 6px;
}

.picture-card.skeleton :deep(.ant-skeleton-content .ant-skeleton-paragraph li) {
  border-radius: 4px;
}
</style>
