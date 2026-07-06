<template>
  <div id="userManagePage">
    <div class="page-header">
      <h2>用户管理</h2>
    </div>
    <!-- 搜索栏 -->
    <div class="search-bar">
      <a-form layout="inline" :model="searchParams" @finish="doSearch" class="search-form">
        <a-form-item>
          <a-input
            v-model:value="searchParams.userAccount"
            placeholder="搜索账号"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-input
            v-model:value="searchParams.userName"
            placeholder="搜索用户名"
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
      :scroll="{ x: 700 }"
      size="middle"
      @change="doTableChange"
    >
      <template #bodyCell="{ column, record }">
        <template v-if="column.dataIndex === 'userAvatar'">
          <a-avatar :src="record.userAvatar" :size="36" />
        </template>
        <template v-else-if="column.dataIndex === 'userRole'">
          <template v-if="record.userRole">
            <a-tag :color="record.userRole === 'admin' ? 'success' : 'default'" :bordered="false">
              {{ record.userRole === 'admin' ? '管理员' : '用户' }}
            </a-tag>
          </template>
          <span v-else class="empty-cell">-</span>
        </template>
        <template v-if="column.dataIndex === 'createTime'">
          <span class="time-cell">{{ dayjs(record.createTime).format('MM-DD HH:mm') }}</span>
        </template>
        <template v-else-if="column.key === 'action'">
          <a-button type="link" danger size="small" @click="doDelete(record.id)">删除</a-button>
        </template>
      </template>
    </a-table>
  </div>
</template>
<script lang="ts" setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { deleteUserUsingPost, listUserVoByPageUsingPost } from '@/api/userController.ts'
import { message } from 'ant-design-vue'
import dayjs from 'dayjs'

const columns = [
  {
    title: 'ID',
    dataIndex: 'id',
    width: 64,
    align: 'center' as const,
  },
  {
    title: '头像',
    dataIndex: 'userAvatar',
    width: 72,
    align: 'center' as const,
  },
  {
    title: '账号',
    dataIndex: 'userAccount',
    width: 160,
  },
  {
    title: '用户名',
    dataIndex: 'userName',
    width: 140,
  },
  {
    title: '角色',
    dataIndex: 'userRole',
    width: 90,
    align: 'center' as const,
  },
  {
    title: '创建时间',
    dataIndex: 'createTime',
    width: 140,
    align: 'center' as const,
  },
  {
    title: '操作',
    key: 'action',
    width: 90,
    align: 'center' as const,
  },
]

// 定义数据
const dataList = ref<API.UserVO[]>([])
const total = ref(0)
const loading = ref(true)

// 搜索条件
const searchParams = reactive<API.UserQueryRequest>({
  current: 1,
  pageSize: 10,
  sortField: 'createTime',
  sortOrder: 'ascend',
})

// 获取数据
const fetchData = async () => {
  loading.value = true
  try {
    const res = await listUserVoByPageUsingPost({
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
  const res = await deleteUserUsingPost({ id })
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
#userManagePage {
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

#userManagePage :deep(.ant-table-wrapper) {
  background: var(--color-bg-surface-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
  border-radius: var(--radius-lg, 18px);
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

#userManagePage :deep(.ant-table-thead > tr > th) {
  background: var(--color-bg-canvas, #f5f5f7);
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-tertiary-new, #86868b);
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
}

#userManagePage :deep(.ant-table-tbody > tr > td) {
  vertical-align: middle;
  padding: 10px 16px;
}

#userManagePage :deep(.ant-table-tbody > tr:hover > td) {
  background: var(--color-bg-elevated-new, rgba(0, 0, 0, 0.02));
}

.time-cell {
  font-family: var(--font-mono, monospace);
  font-size: 13px;
  color: var(--color-text-secondary-new, #6e6e73);
  font-variant-numeric: tabular-nums;
}

.empty-cell {
  color: var(--color-text-tertiary-new, #86868b);
}

#userManagePage :deep(.ant-btn:active) {
  transform: scale(0.97);
}
</style>
