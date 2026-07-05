import { ref, onMounted, onUnmounted, watch, type Ref } from 'vue'

interface InfiniteScrollOptions {
  /** 距离底部多少 px 时触发加载（rootMargin），默认 200 */
  threshold?: number
  /** 加载完成后冷却时间（ms），仅在数据量实际增加时启用，默认 300 */
  cooldownMs?: number
}

/**
 * 无限滚动 composable
 *
 * 修复记录：
 * - cooldown 仅在 dataList 长度实际增加时启用，避免快速滚动时被强制拦截
 * - 使用 watch 监听 dataList 长度变化，外部 reset 不再误触发冷却
 * - rootMargin 命名改为更直观的 `threshold`（距离底部提前量）
 */
export function useInfiniteScroll(
  loadMore: () => Promise<boolean>,
  dataList: Ref<unknown[]>,
  options?: InfiniteScrollOptions,
) {
  const loadMoreRef = ref<HTMLElement>()
  const loadingMore = ref(false)
  const finished = ref(false)
  let observer: IntersectionObserver | null = null
  let cooldownTimer: ReturnType<typeof setTimeout> | null = null
  let inCooldown = false
  let mounted = false
  // 记录上一次 dataList 长度，用于判断是否真正"加载到了新数据"
  let lastLength = 0

  const armCooldown = (ms: number) => {
    inCooldown = true
    if (cooldownTimer) clearTimeout(cooldownTimer)
    cooldownTimer = setTimeout(() => {
      inCooldown = false
    }, ms)
  }

  const createObserver = () => {
    observer?.disconnect()
    if (!loadMoreRef.value) return

    observer = new IntersectionObserver(
      async (entries) => {
        if (
          !entries[0].isIntersecting ||
          loadingMore.value ||
          finished.value ||
          inCooldown
        ) {
          return
        }
        const lengthBefore = dataList.value.length
        loadingMore.value = true
        const hasMore = await loadMore()
        if (!hasMore) {
          finished.value = true
          observer?.disconnect()
        }
        loadingMore.value = false
        // 仅当 dataList 长度实际增加时才冷却，避免快速滚动时被强制拦截
        if (dataList.value.length > lengthBefore) {
          armCooldown(options?.cooldownMs ?? 300)
        }
        lastLength = dataList.value.length
      },
      { rootMargin: `${options?.threshold ?? 200}px` },
    )

    observer.observe(loadMoreRef.value)
  }

  // 外部 dataList 被整体替换（如搜索重置）时，重新激活 observer
  watch(
    () => dataList.value.length,
    (newLen) => {
      if (!mounted) return
      // 数量从 0 变为 >0，或数量大幅减少（搜索重置）时，强制重置 finished 并重建 observer
      if (newLen === 0 || (lastLength > 0 && newLen < lastLength)) {
        finished.value = false
        lastLength = newLen
        // 等待 DOM 更新后再重建 observer
        setTimeout(() => createObserver(), 0)
      } else {
        lastLength = newLen
      }
    },
  )

  onMounted(() => {
    mounted = true
    lastLength = dataList.value.length
    createObserver()
  })

  onUnmounted(() => {
    mounted = false
    observer?.disconnect()
    if (cooldownTimer) clearTimeout(cooldownTimer)
  })

  const reset = () => {
    finished.value = false
    loadingMore.value = false
    inCooldown = false
    lastLength = 0
    if (cooldownTimer) clearTimeout(cooldownTimer)
    if (mounted) {
      setTimeout(() => createObserver(), 0)
    }
  }

  return { loadMoreRef, loadingMore, finished, reset }
}
