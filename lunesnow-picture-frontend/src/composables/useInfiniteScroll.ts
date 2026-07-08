import { ref, onMounted, onUnmounted, watch, type Ref } from 'vue'

interface InfiniteScrollOptions {
  /** 距离底部多少 px 时触发加载（rootMargin），默认 200 */
  threshold?: number
  /** 加载完成后冷却时间（ms），仅在数据量实际增加时启用，默认 300 */
  cooldownMs?: number
}

/**
 * 无限滚动 composable
 */
export function useInfiniteScroll(
  loadMore: () => Promise<boolean>, // 加载更多数据函数，返回是否还有更多数据
  dataList: Ref<unknown[]>, // 数据列表 ref，用于监听长度变化
  options?: InfiniteScrollOptions, // 无限滚动选项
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

  // 启动冷却定时器，避免快速滚动时被强制拦截
  const armCooldown = (ms: number) => {
    inCooldown = true
    if (cooldownTimer) clearTimeout(cooldownTimer)
    cooldownTimer = setTimeout(() => {
      inCooldown = false
    }, ms)
  }

  const createObserver = () => {
    observer?.disconnect() // 先断开旧的 observer，避免重复监听
    if (!loadMoreRef.value) return

    // 创建新的 observer，监听 loadMoreRef.value 元素是否进入视口
    observer = new IntersectionObserver(
      async (entries) => {
        if (!entries[0].isIntersecting || loadingMore.value || finished.value || inCooldown) {
          return
        }
        const lengthBefore = dataList.value.length // 记录加载前的 dataList 长度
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
        lastLength = dataList.value.length // 更新 lastLength 为加载后的 dataList 长度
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

  // 组件挂载时，初始化 lastLength 为当前 dataList 长度，并创建 observer
  onMounted(() => {
    mounted = true
    lastLength = dataList.value.length // 初始化 lastLength 为当前 dataList 长度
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
