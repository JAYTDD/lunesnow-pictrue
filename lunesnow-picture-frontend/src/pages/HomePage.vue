<template>
  <div id="homePage">
    <!-- 搜索栏 -->
    <div class="search-bar">
      <a-input-search
        v-model:value="searchParams.searchText"
        placeholder="从海量图片中搜索"
        enter-button="搜索"
        size="large"
        @search="doSearch"
      />
    </div>
    <!-- 分类和标签筛选 -->
    <a-tabs v-model:active-key="selectedCategory" @change="doSearch">
      <a-tab-pane key="all" tab="全部"></a-tab-pane>
      <a-tab-pane v-for="category in categoryList" :tab="category" :key="category"></a-tab-pane>
    </a-tabs>
    <div class="tag-bar">
      <span style="margin-right: 8px; color: var(--color-text-secondary-new)">标签：</span>
      <a-space :size="[0, 8]" wrap>
        <a-checkable-tag
          v-for="(tag, index) in tagList"
          :key="tag"
          v-model:checked="selectedTagList[index]"
          @change="doSearch"
        >
          {{ tag }}
        </a-checkable-tag>
      </a-space>
    </div>
    <!-- 图片列表 -->
    <PictureList :dataList="dataList" :loading="loading" showOp />
    <!-- 无限滚动触发区域 -->
    <div ref="loadMoreRef" class="load-more">
      <a-spin v-if="loadingMore" />
      <span v-if="finished && dataList.length > 0" class="load-more-done">已加载全部</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import {
  listPictureTagCategoryUsingGet,
  listPictureVoByPageUsingPost,
} from '@/api/pictureController.ts'
import { message } from 'ant-design-vue'
import PictureList from '@/components/picture/PictureList.vue'
import { useInfiniteScroll } from '@/composables/useInfiniteScroll'

const dataList = ref<API.PictureVO[]>([])
const total = ref(0)
const loading = ref(true)

const searchParams = reactive<API.PictureQueryRequest>({
  current: 1,
  pageSize: 20,
  sortField: 'createTime',
  sortOrder: 'descend',
})

const buildParams = () => {
  const params = {
    ...searchParams,
    tags: [] as string[],
  }
  if (selectedCategory.value !== 'all') {
    params.category = selectedCategory.value
  }
  selectedTagList.value.forEach((useTag, index) => {
    if (useTag) {
      params.tags.push(tagList.value[index])
    }
  })
  return params
}

// 获取数据函数
const fetchData = async () => {
  loading.value = true
  searchParams.current = 1
  const params = buildParams()
  try {
    const res = await listPictureVoByPageUsingPost(params)
    if (res.data.code === 0 && res.data.data) {
      dataList.value = res.data.data.records ?? []
      total.value = res.data.data.total ?? 0
    } else {
      message.error('获取数据失败，' + res.data.message)
    }
  } catch {
    // 网络错误由 request.ts 拦截器统一提示
  }
  loading.value = false
  resetInfinite()
}

// 加载更多数据函数
const loadMore = async (): Promise<boolean> => {
  if (dataList.value.length >= total.value) return false
  searchParams.current = (searchParams.current ?? 1) + 1
  const params = buildParams()
  try {
    const res = await listPictureVoByPageUsingPost(params)
    if (res.data.code === 0 && res.data.data) {
      const records = res.data.data.records ?? []
      dataList.value = [...dataList.value, ...records]
      total.value = res.data.data.total ?? 0
      if (dataList.value.length >= total.value) return false
    } else {
      message.error('加载更多失败，' + res.data.message)
    }
  } catch {
    // 网络错误由 request.ts 拦截器统一提示
  }
  return true
}

const {
  loadMoreRef,
  loadingMore,
  finished,
  reset: resetInfinite,
} = useInfiniteScroll(loadMore, dataList)

const doSearch = () => {
  resetInfinite()
  fetchData()
}

const categoryList = ref<string[]>([]) // 分类列表
const selectedCategory = ref<string>('all') // 选中的分类
const tagList = ref<string[]>([]) // 标签列表
const selectedTagList = ref<boolean[]>([]) // 选中的标签

const getTagCategoryOptions = async () => {
  try {
    const res = await listPictureTagCategoryUsingGet()
    if (res.data.code === 0 && res.data.data) {
      tagList.value = res.data.data.tagList ?? []
      categoryList.value = res.data.data.categoryList ?? []
    } else {
      message.error('获取标签分类列表失败，' + res.data.message)
    }
  } catch {
    // 后端不可用，标签分类不显示，不阻塞页面
  }
}

onMounted(() => {
  fetchData()
  getTagCategoryOptions()
})
</script>

<style scoped>
#homePage :deep(.ant-input-search .ant-input-affix-wrapper) {
  border-radius: var(--radius-pill) !important;
  height: 52px !important;
  background: var(--color-bg-surface-new) !important;
  border: 1px solid var(--color-border-new) !important;
  box-shadow: var(--glass-shadow) !important;
}

#homePage :deep(.ant-input-search .ant-input-search-button) {
  border-radius: 0 var(--radius-pill) var(--radius-pill) 0 !important;
  height: 52px !important;
  padding: 0 28px !important;
}

#homePage :deep(.ant-tabs) {
  margin-bottom: var(--spacing-xl);
}

#homePage :deep(.ant-tabs-tab) {
  font-size: var(--text-lg);
  font-weight: 500;
  padding: 12px 0;
  transition: all var(--transition-normal);
  color: var(--color-text-tertiary-new);
}

#homePage :deep(.ant-tabs-tab:hover) {
  color: var(--color-accent);
}

#homePage :deep(.ant-tabs-tab-active .ant-tabs-tab-btn) {
  color: var(--color-accent) !important;
  font-weight: 600;
}

.load-more {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: var(--spacing-xl) 0;
  min-height: 60px;
}

.load-more-done {
  color: var(--color-text-tertiary-new);
  font-size: var(--text-sm);
  font-family: var(--font-sans);
}
</style>
