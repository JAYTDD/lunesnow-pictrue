<template>
  <div id="pictureManagePage">
    <!-- Header -->
    <div class="page-header">
      <h2>图片管理</h2>
      <a-space>
        <a-button type="primary" @click="router.push('/add_picture')">+ 创建图片</a-button>
        <a-button @click="router.push('/add_picture/batch')">+ 批量创建</a-button>
      </a-space>
    </div>
    <!-- 搜索栏 -->
    <div class="search-bar">
      <a-form layout="inline" :model="searchParams" @finish="doSearch" class="search-form">
        <a-form-item>
          <a-input
            v-model:value="searchParams.searchText"
            placeholder="搜索名称或简介"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-input v-model:value="searchParams.category" placeholder="分类" allow-clear />
        </a-form-item>
        <a-form-item>
          <a-select
            v-model:value="searchParams.tags"
            mode="tags"
            placeholder="标签"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-select
            v-model:value="searchParams.reviewStatus"
            placeholder="审核状态"
            :options="PIC_REVIEW_STATUS_OPTIONS"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit" class="search-btn">搜索</a-button>
        </a-form-item>
      </a-form>
    </div>
    <!-- 表格 -->
    <a-table
      :columns="columns"
      :data-source="dataList"
      :pagination="pagination"
      :loading="loading"
      :scroll="{ x: 1000 }"
      size="middle"
      @change="doTableChange"
    >
      <template #bodyCell="{ column, record }">
        <!-- 图片缩略图 -->
        <template v-if="column.dataIndex === 'url'">
          <div class="thumb-cell">
            <a-image :src="record.url" :width="56" :height="56" :preview="true" />
          </div>
        </template>
        <!-- 名称 + 简介合并 -->
        <template v-if="column.dataIndex === 'name'">
          <div class="name-cell">
            <div class="name-cell-title">{{ record.name ?? '未命名' }}</div>
            <div class="name-cell-desc" v-if="record.introduction">{{ record.introduction }}</div>
          </div>
        </template>
        <!-- 标签 -->
        <template v-if="column.dataIndex === 'tags'">
          <template v-if="record.tags && JSON.parse(record.tags || '[]').length > 0">
            <a-space wrap :size="4">
              <a-tag v-for="tag in (JSON.parse(record.tags || '[]').slice(0, 3))" :key="tag" :bordered="false">
                {{ tag }}
              </a-tag>
              <a-tag v-if="JSON.parse(record.tags || '[]').length > 3" :bordered="false" color="default">
                +{{ JSON.parse(record.tags || '[]').length - 3 }}
              </a-tag>
            </a-space>
          </template>
          <span v-else class="empty-cell">-</span>
        </template>
        <!-- 审核状态 -->
        <template v-if="column.dataIndex === 'reviewStatus'">
          <template v-if="record.reviewStatus !== undefined && record.reviewStatus !== null">
            <a-tag
              :color="record.reviewStatus === PIC_REVIEW_STATUS_ENUM.PASS ? 'success' : record.reviewStatus === PIC_REVIEW_STATUS_ENUM.REJECT ? 'error' : 'processing'"
              :bordered="false"
            >
              {{ PIC_REVIEW_STATUS_MAP[record.reviewStatus] }}
            </a-tag>
          </template>
          <span v-else class="empty-cell">-</span>
        </template>
        <!-- 创建时间 -->
        <template v-if="column.dataIndex === 'createTime'">
          <span class="time-cell">{{ dayjs(record.createTime).format('MM-DD HH:mm') }}</span>
        </template>
        <!-- 操作 -->
        <template v-else-if="column.key === 'action'">
          <div class="action-cell">
            <a-button
              v-if="record.reviewStatus !== PIC_REVIEW_STATUS_ENUM.PASS"
              type="link"
              size="small"
              @click="handleReview(record, PIC_REVIEW_STATUS_ENUM.PASS)"
            >通过</a-button>
            <a-button
              v-if="record.reviewStatus !== PIC_REVIEW_STATUS_ENUM.REJECT"
              type="link"
              size="small"
              danger
              @click="handleReview(record, PIC_REVIEW_STATUS_ENUM.REJECT)"
            >拒绝</a-button>
            <a-button type="link" size="small" @click="router.push('/add_picture?id=' + record.id)">编辑</a-button>
            <a-button type="link" size="small" danger @click="doDelete(record.id)">删除</a-button>
          </div>
        </template>
      </template>
    </a-table>
  </div>
</template>
<script lang="ts" setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  deletePictureUsingPost,
  doPictureReviewUsingPost,
  listPictureByPageUsingPost,
} from '@/api/pictureController.ts'
import { message } from 'ant-design-vue'
import {
  PIC_REVIEW_STATUS_ENUM,
  PIC_REVIEW_STATUS_MAP,
  PIC_REVIEW_STATUS_OPTIONS,
} from '../../constants/picture.ts'
import dayjs from 'dayjs'

const router = useRouter()

const columns = [
  {
    title: 'ID',
    dataIndex: 'id',
    width: 64,
    fixed: 'left' as const,
    align: 'center' as const,
  },
  {
    title: '图片',
    dataIndex: 'url',
    width: 80,
    align: 'center' as const,
  },
  {
    title: '名称',
    dataIndex: 'name',
    width: 200,
    ellipsis: true,
  },
  {
    title: '标签',
    dataIndex: 'tags',
    width: 200,
  },
  {
    title: '审核',
    dataIndex: 'reviewStatus',
    width: 90,
    align: 'center' as const,
  },
  {
    title: '创建时间',
    dataIndex: 'createTime',
    width: 120,
    align: 'center' as const,
  },
  {
    title: '操作',
    key: 'action',
    width: 200,
    fixed: 'right' as const,
    align: 'center' as const,
  },
]

// 定义数据
const dataList = ref<API.Picture[]>([])
const total = ref(0)
const loading = ref(true)

// 搜索条件
const searchParams = reactive<API.PictureQueryRequest>({
  current: 1,
  pageSize: 10,
  sortField: 'createTime',
  sortOrder: 'descend',
})

// 获取数据
const fetchData = async () => {
  loading.value = true
  const res = await listPictureByPageUsingPost({
    ...searchParams,
    nullSpaceId: true,
  })
  if (res.data.code === 0 && res.data.data) {
    dataList.value = res.data.data.records ?? []
    total.value = res.data.data.total ?? 0
  } else {
    message.error('获取数据失败，' + res.data.message)
  }
  loading.value = false
}

// 页面加载时获取数据，请求一次
onMounted(() => {
  fetchData()
})

// 分页参数
const pagination = computed(() => {
  return {
    current: searchParams.current,
    pageSize: searchParams.pageSize,
    total: total.value,
    showSizeChanger: true,
    showTotal: (total) => `共 ${total} 条`,
  }
})

// 表格变化之后，重新获取数据
const doTableChange = (page: any) => {
  searchParams.current = page.current
  searchParams.pageSize = page.pageSize
  fetchData()
}

// 搜索数据
const doSearch = () => {
  // 重置页码
  searchParams.current = 1
  fetchData()
}

// 删除数据
const doDelete = async (id: string) => {
  if (!id) {
    return
  }
  const res = await deletePictureUsingPost({ id })
  if (res.data.code === 0) {
    message.success('删除成功')
    // 刷新数据
    fetchData()
  } else {
    message.error('删除失败')
  }
}

// 审核图片
const handleReview = async (record: API.Picture, reviewStatus: number) => {
  const reviewMessage =
    reviewStatus === PIC_REVIEW_STATUS_ENUM.PASS ? '管理员操作通过' : '管理员操作拒绝'
  const res = await doPictureReviewUsingPost({
    id: record.id,
    reviewStatus,
    reviewMessage,
  })
  if (res.data.code === 0) {
    message.success('审核操作成功')
    // 重新获取列表数据
    fetchData()
  } else {
    message.error('审核操作失败，' + res.data.message)
  }
}
</script>

<style scoped>
/* ── Page Layout ── */
#pictureManagePage {
  max-width: 1400px;
  margin: 0 auto;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--spacing-lg);
}

.page-header h2 {
  margin: 0;
}

/* ── Search Bar ── */
.search-bar {
  background: var(--color-bg-elevated-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
  border-radius: var(--radius-lg, 18px);
  padding: 16px 24px;
  margin-bottom: var(--spacing-lg, 24px);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}

.search-form {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0;
}

.search-bar :deep(.ant-form-item) {
  margin-bottom: 0;
  margin-right: 16px;
}

.search-bar :deep(.ant-form-item:last-child) {
  margin-right: 0;
}

.search-bar :deep(.ant-input),
.search-bar :deep(.ant-select) {
  min-width: 150px;
}

.search-btn {
  min-width: 72px;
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

/* ── Table ── */
#pictureManagePage :deep(.ant-table-wrapper) {
  background: var(--color-bg-surface-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0,0,0,0.06));
  border-radius: var(--radius-lg, 18px);
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

#pictureManagePage :deep(.ant-table) {
  font-size: 14px;
}

#pictureManagePage :deep(.ant-table-thead > tr > th) {
  background: var(--color-bg-canvas, #f5f5f7);
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-tertiary-new, #86868B);
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-new, rgba(0,0,0,0.06));
}

#pictureManagePage :deep(.ant-table-tbody > tr > td) {
  vertical-align: middle;
  padding: 10px 16px;
}

#pictureManagePage :deep(.ant-table-tbody > tr:hover > td) {
  background: var(--color-bg-elevated-new, rgba(0,0,0,0.02));
}

/* ── Cell Styles ── */
.thumb-cell {
  display: flex;
  align-items: center;
  justify-content: center;
}

.thumb-cell :deep(.ant-image) {
  border-radius: var(--radius-sm, 8px);
  overflow: hidden;
}

.thumb-cell :deep(.ant-image-img) {
  border-radius: var(--radius-sm, 8px) !important;
  object-fit: cover;
}

.name-cell {
  min-width: 0;
}

.name-cell-title {
  font-weight: 500;
  color: var(--color-text-primary-new, #0A0A0B);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.4;
}

.name-cell-desc {
  font-size: 12px;
  color: var(--color-text-tertiary-new, #86868B);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
  line-height: 1.3;
}

.time-cell {
  font-family: var(--font-mono, monospace);
  font-size: 13px;
  color: var(--color-text-secondary-new, #6E6E73);
  font-variant-numeric: tabular-nums;
}

.empty-cell {
  color: var(--color-text-tertiary-new, #86868B);
}

.action-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  flex-wrap: nowrap;
  white-space: nowrap;
}

.action-cell :deep(.ant-btn) {
  padding: 0 6px;
  height: 28px;
  font-size: 13px;
}

/* ── Active Feedback ── */
#pictureManagePage :deep(.ant-btn:active) {
  transform: scale(0.97);
}
</style>
