<template>
  <div class="picture-search-form">
    <a-form name="searchForm" :model="searchParams" @finish="doSearch" class="search-grid">
      <!-- Row 1: 关键词 / 分类 / 标签 -->
      <a-form-item label="关键词" name="searchText" class="col-span-full">
        <a-input
          v-model:value="searchParams.searchText"
          placeholder="从名称和简介搜索"
          allow-clear
          @input="debouncedSearch"
        />
      </a-form-item>
      <a-form-item name="category" label="分类">
        <a-auto-complete
          v-model:value="searchParams.category"
          placeholder="请输入分类"
          :options="categoryOptions"
          allow-clear
        />
      </a-form-item>
      <a-form-item name="tags" label="标签">
        <a-select
          v-model:value="searchParams.tags"
          mode="tags"
          placeholder="请输入标签"
          :options="tagOptions"
          allow-clear
        />
      </a-form-item>

      <!-- Row 2: 日期 / 名称 / 简介 -->
      <a-form-item label="日期" name="dateRange" class="col-span-2">
        <a-range-picker
          show-time
          v-model:value="dateRange"
          :placeholder="['编辑开始时间', '编辑结束时间']"
          format="YYYY/MM/DD HH:mm:ss"
          :presets="rangePresets"
          @change="onRangeChange"
        />
      </a-form-item>
      <a-form-item label="名称" name="name">
        <a-input v-model:value="searchParams.name" placeholder="请输入名称" allow-clear />
      </a-form-item>
      <a-form-item label="简介" name="introduction">
        <a-input v-model:value="searchParams.introduction" placeholder="请输入简介" allow-clear />
      </a-form-item>

      <!-- Row 3: 宽度 / 高度 / 格式 / 按钮 -->
      <a-form-item label="宽度" name="picWidth">
        <a-input-number v-model:value="searchParams.picWidth" placeholder="px" />
      </a-form-item>
      <a-form-item label="高度" name="picHeight">
        <a-input-number v-model:value="searchParams.picHeight" placeholder="px" />
      </a-form-item>
      <a-form-item label="格式" name="picFormat">
        <a-input v-model:value="searchParams.picFormat" placeholder="png / jpg" allow-clear />
      </a-form-item>
      <a-form-item class="col-span-2 actions">
        <a-button type="primary" html-type="submit" class="search-btn">搜索</a-button>
        <a-button html-type="reset" @click="doClear" class="reset-btn">重置</a-button>
      </a-form-item>
    </a-form>
  </div>
</template>
<script lang="ts" setup>
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import dayjs from 'dayjs'
import {listPictureTagCategoryUsingGet, listPictureVoByPageUsingPost} from '@/api/pictureController.ts'
import { message } from 'ant-design-vue'

interface Props {
  onSearch?: (searchParams: API.PictureQueryRequest) => void
}

const props = defineProps<Props>()

// 搜索条件
const searchParams = reactive<API.PictureQueryRequest>({})

// 搜索数据
const doSearch = () => {
  props.onSearch?.(searchParams)
}

// 防抖搜索
let debounceTimer: ReturnType<typeof setTimeout> | null = null
const DEBOUNCE_DELAY = 300

const debouncedSearch = () => {
  if (debounceTimer) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    doSearch()
  }, DEBOUNCE_DELAY)
}

onUnmounted(() => {
  if (debounceTimer) clearTimeout(debounceTimer)
})

// 标签和分类选项
const categoryOptions = ref<string[]>([])
const tagOptions = ref<string[]>([])

/**
 * 获取标签和分类选项
 * @param values
 */
const getTagCategoryOptions = async () => {
  const res = await listPictureTagCategoryUsingGet()
  if (res.data.code === 0 && res.data.data) {
    tagOptions.value = (res.data.data.tagList ?? []).map((data: string) => {
      return {
        value: data,
        label: data,
      }
    })
    categoryOptions.value = (res.data.data.categoryList ?? []).map((data: string) => {
      return {
        value: data,
        label: data,
      }
    })
  } else {
    message.error('获取标签分类列表失败，' + res.data.message)
  }
}

onMounted(() => {
  getTagCategoryOptions()
})

const dateRange = ref<[]>([])

/**
 * 日期范围更改时触发
 * @param dates
 * @param dateStrings
 */
const onRangeChange = (dates: any[], dateStrings: string[]) => {
  if (dates?.length >= 2) {
    searchParams.startEditTime = dates[0].toDate()
    searchParams.endEditTime = dates[1].toDate()
  } else {
    searchParams.startEditTime = undefined
    searchParams.endEditTime = undefined
  }
}

// 时间范围预设
const rangePresets = ref([
  { label: '过去 7 天', value: [dayjs().add(-7, 'd'), dayjs()] },
  { label: '过去 14 天', value: [dayjs().add(-14, 'd'), dayjs()] },
  { label: '过去 30 天', value: [dayjs().add(-30, 'd'), dayjs()] },
  { label: '过去 90 天', value: [dayjs().add(-90, 'd'), dayjs()] },
])

// 清理
const doClear = () => {
  // 取消所有对象的值
  Object.keys(searchParams).forEach((key) => {
    searchParams[key] = undefined
  })
  // 日期筛选项单独清空，必须定义为空数组
  dateRange.value = []
  // 清空后重新搜索
  props.onSearch?.(searchParams)
}
</script>

<style scoped>
.picture-search-form {
  background: var(--color-bg-elevated-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
  border-radius: var(--radius-lg, 18px);
  padding: 20px 24px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.search-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0 20px;
}

.picture-search-form :deep(.ant-form-item) {
  margin-bottom: 12px;
  margin-right: 0;
}

.picture-search-form :deep(.ant-form-item-label) {
  padding-right: 8px;
}

.picture-search-form :deep(.ant-form-item-label > label) {
  color: var(--color-text-secondary-new, #6e6e73);
  font-size: 13px;
  font-weight: 500;
}

.picture-search-form :deep(.ant-input),
.picture-search-form :deep(.ant-select-selector),
.picture-search-form :deep(.ant-input-number) {
  min-width: 0;
  width: 100%;
}

.col-span-2 {
  grid-column: span 2;
}

.col-span-full {
  grid-column: 1 / -1;
}

.actions {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding-bottom: 0;
}

.search-btn {
  min-width: 80px;
  border-radius: 8px;
  font-weight: 500;
  background: #1a1a1a;
  border-color: #1a1a1a;
  transition: all 0.2s ease;
}

.search-btn:hover {
  background: #333;
  border-color: #333;
}

.reset-btn {
  min-width: 64px;
  border-radius: 8px;
}

.picture-search-form :deep(.ant-btn:active) {
  transform: scale(0.97);
}
</style>
