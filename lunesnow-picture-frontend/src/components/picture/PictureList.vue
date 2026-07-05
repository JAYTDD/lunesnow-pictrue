<template>
  <div class="picture-list">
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
    <div
      v-else
      ref="virtualListRef"
      class="picture-list-virtual"
      data-testid="picture-list-virtual"
      :style="{ height: `${totalHeight}px` }"
    >
      <div
        ref="virtualWindowRef"
        class="picture-list-grid picture-list-grid--virtual"
        data-testid="picture-list-window"
        :style="virtualWindowStyle"
      >
        <div
          v-for="picture in visiblePictures"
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
                (picture.id && imgErrors.has(picture.id)) || (!picture.thumbnailUrl && !picture.url)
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
              ><EditOutlined v-if="canEdit" class="action-icon" @click="(e) => doEdit(picture, e)"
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
import {
  MAX_RENDERED_ITEMS,
  computePictureListStartRow,
  estimatePictureCardHeight,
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

const DEFAULT_VIEWPORT_HEIGHT = 900
const DEFAULT_CONTAINER_WIDTH = 1280

const props = withDefaults(defineProps<Props>(), {
  dataList: () => [],
  loading: false,
  showOp: false,
  canEdit: false,
  canDelete: false,
})

const router = useRouter()

const imgErrors = ref(new Set<number>())
const loadedImages = ref(new Set<number>())
const virtualListRef = ref<HTMLElement>()
const virtualWindowRef = ref<HTMLElement>()
const containerWidth = ref(DEFAULT_CONTAINER_WIDTH)
const viewportHeight = ref(DEFAULT_VIEWPORT_HEIGHT)
const measuredCardHeight = ref(0)
const startRow = ref(0)
let resizeObserver: ResizeObserver | null = null
let animationFrameId: number | null = null

const pictureIdsSignature = computed(() =>
  props.dataList
    .map((picture) => picture.id)
    .filter((id): id is number => typeof id === 'number')
    .join(','),
)

const columnCount = computed(() => resolvePictureListColumnCount(containerWidth.value))
const gridGap = computed(() => resolvePictureListGap(containerWidth.value))
const totalRows = computed(() => Math.ceil(props.dataList.length / columnCount.value))
const maxWindowRows = computed(() =>
  Math.max(1, Math.floor(MAX_RENDERED_ITEMS / columnCount.value)),
)

const estimatedCardHeight = computed(() =>
  estimatePictureCardHeight({
    containerWidth: containerWidth.value,
    columnCount: columnCount.value,
    gridGap: gridGap.value,
    showOp: props.showOp,
  }),
)

const rowHeight = computed(() => measuredCardHeight.value || estimatedCardHeight.value)
const rowStride = computed(() => rowHeight.value + gridGap.value)

const maxStartRow = computed(() => Math.max(0, totalRows.value - maxWindowRows.value))
const startIndex = computed(() => startRow.value * columnCount.value)
const endIndex = computed(() =>
  Math.min(props.dataList.length, (startRow.value + maxWindowRows.value) * columnCount.value),
)
const visiblePictures = computed(() => props.dataList.slice(startIndex.value, endIndex.value))

const totalHeight = computed(() => {
  if (totalRows.value === 0) return 0
  return totalRows.value * rowHeight.value + Math.max(0, totalRows.value - 1) * gridGap.value
})

const virtualWindowOffset = computed(() => startRow.value * rowStride.value)

const virtualWindowStyle = computed(() => ({
  '--picture-columns': `${columnCount.value}`,
  '--picture-gap': `${gridGap.value}px`,
  transform: `translateY(${virtualWindowOffset.value}px)`,
}))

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

const measureCardHeight = () => {
  const firstCard = virtualWindowRef.value?.querySelector<HTMLElement>('.picture-card')
  if (!firstCard) return
  const nextHeight = firstCard.offsetHeight
  if (nextHeight > 0 && nextHeight !== measuredCardHeight.value) {
    measuredCardHeight.value = nextHeight
  }
}

const syncVirtualWindow = () => {
  const t0 = performance.now()

  if (!props.dataList.length) {
    startRow.value = 0
    return
  }

  const prevStartRow = startRow.value

  viewportHeight.value = window.innerHeight || DEFAULT_VIEWPORT_HEIGHT
  if (virtualListRef.value) {
    containerWidth.value = virtualListRef.value.clientWidth || DEFAULT_CONTAINER_WIDTH
    const rect = virtualListRef.value.getBoundingClientRect()
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0
    const listTop = rect.top + scrollTop
    startRow.value = computePictureListStartRow({
      scrollTop,
      viewportHeight: viewportHeight.value,
      listTop,
      rowStride: rowStride.value,
      totalRows: totalRows.value,
      maxWindowRows: maxWindowRows.value,
    })
  }

  const changed = startRow.value !== prevStartRow
  const t1 = performance.now()

  nextTick(() => {
    measureCardHeight()

    if (!changed) return  // 没变化不打印

    const t2 = performance.now()
    const rendered = virtualWindowRef.value?.querySelectorAll('.picture-card:not(.skeleton)').length ?? 0
    console.log(
      `🎯 数据 ${props.dataList.length} 张 | 渲染 ${rendered} 张 | 计算 ${(t1 - t0).toFixed(1)}ms | DOM更新 ${(t2 - t1).toFixed(1)}ms | 总计 ${(t2 - t0).toFixed(1)}ms`,
    )
  })
}

const scheduleVirtualWindowSync = () => {
  if (animationFrameId !== null) return
  animationFrameId = window.requestAnimationFrame(() => {
    animationFrameId = null
    syncVirtualWindow()
  })
}

const handleImgError = (id: number) => {
  if (!id) return
  imgErrors.value.add(id)
  triggerRef(imgErrors)
}

const handleImgLoad = (id: number) => {
  if (!id) return
  loadedImages.value.add(id)
  triggerRef(loadedImages)
  scheduleVirtualWindowSync()
}

const doClickPicture = (picture: API.PictureVO) => {
  router.push({
    path: `/picture/${picture.id}`,
  })
}

const doSearch = (picture: API.PictureVO, e: MouseEvent) => {
  e.stopPropagation()
  router.push(`/search_picture?pictureId=${picture.id}`)
}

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

const shareModalRef = ref()
const shareLink = ref('')

const doShare = (picture: API.PictureVO, e: MouseEvent) => {
  e.stopPropagation()
  shareLink.value = `${window.location.protocol}//${window.location.host}/picture/${picture.id}`
  if (shareModalRef.value) {
    shareModalRef.value.openModal()
  }
}

watch(
  [pictureIdsSignature, () => props.showOp],
  () => {
    pruneImageState()
    measuredCardHeight.value = 0
    nextTick(() => {
      scheduleVirtualWindowSync()
    })
  },
  { flush: 'post' },
)

watch([rowHeight, columnCount], () => {
  nextTick(() => {
    scheduleVirtualWindowSync()
  })
})

onMounted(() => {
  scheduleVirtualWindowSync()
  window.addEventListener('scroll', scheduleVirtualWindowSync, { passive: true })
  window.addEventListener('resize', scheduleVirtualWindowSync, { passive: true })

  if (typeof ResizeObserver !== 'undefined' && virtualListRef.value) {
    resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      containerWidth.value = entry.contentRect.width || DEFAULT_CONTAINER_WIDTH
      measuredCardHeight.value = 0
      scheduleVirtualWindowSync()
    })
    resizeObserver.observe(virtualListRef.value)
  }
})

onUnmounted(() => {
  window.removeEventListener('scroll', scheduleVirtualWindowSync)
  window.removeEventListener('resize', scheduleVirtualWindowSync)
  resizeObserver?.disconnect()
  if (animationFrameId !== null) {
    window.cancelAnimationFrame(animationFrameId)
  }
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

.picture-list-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
}

.picture-list-grid--virtual {
  position: absolute;
  inset: 0 auto auto 0;
  width: 100%;
  grid-template-columns: repeat(var(--picture-columns), minmax(0, 1fr));
  gap: var(--picture-gap);
  will-change: transform;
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
