<template>
  <div id="spaceManagePage">
    <div class="page-header">
      <h2>空间管理</h2>
      <a-space>
        <a-button type="primary" @click="router.push('/add_space')">+ 创建空间</a-button>
        <a-button @click="router.push('/space_analyze?queryPublic=1')">分析公共图库</a-button>
        <a-button @click="router.push('/space_analyze?queryAll=1')">分析全部空间</a-button>
      </a-space>
    </div>
    <!-- 搜索栏 -->
    <div class="search-bar">
      <a-form layout="inline" :model="searchParams" @finish="doSearch" class="search-form">
        <a-form-item>
          <a-input
            v-model:value="searchParams.spaceName"
            placeholder="空间名称"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-select
            v-model:value="searchParams.spaceLevel"
            placeholder="空间级别"
            :options="SPACE_LEVEL_OPTIONS"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-select
            v-model:value="searchParams.spaceType"
            :options="SPACE_TYPE_OPTIONS"
            placeholder="空间类别"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-input
            v-model:value="searchParams.userId"
            placeholder="用户 ID"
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
      :scroll="{ x: 800 }"
      @change="doTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.dataIndex === 'spaceLevel'">
          <template v-if="record.spaceLevel !== undefined && record.spaceLevel !== null">
            <a-tag :bordered="false">{{ SPACE_LEVEL_MAP[record.spaceLevel] }}</a-tag>
          </template>
          <template v-else>
            <span style="color: var(--color-text-quaternary)">-</span>
          </template>
        </template>
        <template v-if="column.dataIndex === 'spaceType'">
          <template v-if="record.spaceType !== undefined && record.spaceType !== null">
            <a-tag color="blue" :bordered="false">{{ SPACE_TYPE_MAP[record.spaceType] }}</a-tag>
          </template>
          <template v-else>
            <span style="color: var(--color-text-quaternary)">-</span>
          </template>
        </template>
        <template v-if="column.dataIndex === 'spaceUseInfo'">
          <div style="font-size: 13px">
            <div>{{ formatSize(record.totalSize) }} / {{ formatSize(record.maxSize) }}</div>
            <div style="color: var(--color-text-tertiary-new)">
              {{ record.totalCount }} / {{ record.maxCount }} 张
            </div>
          </div>
        </template>
        <template v-if="column.dataIndex === 'createTime'">
          {{ dayjs(record.createTime).format('MM-DD HH:mm') }}
        </template>
        <template v-else-if="column.key === 'action'">
          <a-space :size="4">
            <a-button
              type="link"
              size="small"
              @click="router.push('/space_analyze?spaceId=' + record.id)"
              >分析</a-button
            >
            <a-button type="link" size="small" @click="router.push('/add_space?id=' + record.id)"
              >编辑</a-button
            >
            <a-button type="link" size="small" danger @click="doDelete(record.id)">删除</a-button>
          </a-space>
        </template>
      </template>
    </a-table>
  </div>
</template>
<script lang="ts" setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { deleteSpaceUsingPost, listSpaceByPageUsingPost } from '@/api/spaceController.ts'
import { message } from 'ant-design-vue'
import dayjs from 'dayjs'

const router = useRouter()
import {
  SPACE_LEVEL_MAP,
  SPACE_LEVEL_OPTIONS,
  SPACE_TYPE_MAP,
  SPACE_TYPE_OPTIONS,
} from '../../constants/space.ts'
import { formatSize } from '../../utils'

const columns = [
  {
    title: 'ID',
    dataIndex: 'id',
    width: 60,
  },
  {
    title: '空间名称',
    dataIndex: 'spaceName',
    width: 150,
  },
  {
    title: '级别',
    dataIndex: 'spaceLevel',
    width: 80,
  },
  {
    title: '类别',
    dataIndex: 'spaceType',
    width: 80,
  },
  {
    title: '使用情况',
    dataIndex: 'spaceUseInfo',
    width: 160,
  },
  {
    title: '创建时间',
    dataIndex: 'createTime',
    width: 140,
  },
  {
    title: '操作',
    key: 'action',
    width: 180,
  },
]

// 定义数据
const dataList = ref<API.Space[]>([])
const total = ref(0)
const loading = ref(true)

// 搜索条件
const searchParams = reactive<API.SpaceQueryRequest>({
  current: 1,
  pageSize: 10,
  sortField: 'createTime',
  sortOrder: 'descend',
})

// 获取数据
const fetchData = async () => {
  loading.value = true
  try {
    const res = await listSpaceByPageUsingPost({
      ...searchParams,
    })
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
  const res = await deleteSpaceUsingPost({ id })
  if (res.data.code === 0) {
    message.success('删除成功')
    // 刷新数据
    fetchData()
  } else {
    message.error('删除失败')
  }
}
</script>

<style scoped>
#spaceManagePage {
  max-width: 1400px;
  margin: 0 auto;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--spacing-lg, 24px);
}

.page-header h2 {
  margin: 0;
}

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

#spaceManagePage :deep(.ant-table-wrapper) {
  background: var(--color-bg-surface-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
  border-radius: var(--radius-lg, 18px);
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

#spaceManagePage :deep(.ant-table-thead > tr > th) {
  background: var(--color-bg-canvas, #f5f5f7);
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-tertiary-new, #86868b);
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
}

#spaceManagePage :deep(.ant-table-tbody > tr > td) {
  vertical-align: middle;
  padding: 10px 16px;
}

#spaceManagePage :deep(.ant-table-tbody > tr:hover > td) {
  background: var(--color-bg-elevated-new, rgba(0, 0, 0, 0.02));
}

#spaceManagePage :deep(.ant-btn:active) {
  transform: scale(0.97);
}
</style>
