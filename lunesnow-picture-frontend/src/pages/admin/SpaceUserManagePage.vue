<template>
  <div id="spaceUserManagePage">
    <div class="page-header">
      <h2>空间成员管理</h2>
      <a-space>
        <a-button type="primary" @click="router.push('/add_space')">+ 创建空间</a-button>
        <a-button @click="router.push('/space_analyze?queryPublic=1')">分析公共图库</a-button>
        <a-button @click="router.push('/space_analyze?queryAll=1')">分析全部空间</a-button>
      </a-space>
    </div>
    <!-- 添加成员 -->
    <div class="search-bar">
      <a-form layout="inline" :model="formData" @finish="handleSubmit" class="search-form">
        <a-form-item name="userId" :rules="[{ required: true, message: '请输入用户 ID' }]">
          <a-input
            v-model:value="formData.userId"
            placeholder="输入用户 ID 添加成员"
            allow-clear
          />
        </a-form-item>
        <a-form-item>
          <a-button type="primary" html-type="submit" :loading="submitting" class="search-btn">添加用户</a-button>
        </a-form-item>
      </a-form>
    </div>
    <!-- 表格 -->
    <a-table :columns="columns" :data-source="dataList">
      <template #bodyCell="{ column, record }">
        <template v-if="column.dataIndex === 'userInfo'">
          <a-space>
            <a-avatar :src="record.user?.userAvatar" />
            {{ record.user?.userName }}
          </a-space>
        </template>
        <template v-if="column.dataIndex === 'spaceRole'">
          <a-select
            v-model:value="record.spaceRole"
            :options="SPACE_ROLE_OPTIONS"
            @change="(value) => editSpaceRole(value, record)"
          />
        </template>
        <template v-else-if="column.dataIndex === 'createTime'">
          {{ dayjs(record.createTime).format('YYYY-MM-DD HH:mm:ss') }}
        </template>
        <template v-else-if="column.key === 'action'">
          <a-space wrap>
            <a-button type="link" danger @click="doDelete(record.id)">删除</a-button>
          </a-space>
        </template>
      </template>
    </a-table>
  </div>
</template>
<script lang="ts" setup>
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { SPACE_ROLE_OPTIONS } from '../../constants/space.ts'
import {
  addSpaceUserUsingPost,
  deleteSpaceUserUsingPost,
  editSpaceUserUsingPost,
  listSpaceUserUsingPost,
} from '@/api/spaceUserController.ts'
import dayjs from 'dayjs'

interface Props {
  id: string
}

const router = useRouter()
const props = defineProps<Props>()

const columns = [
  {
    title: '用户',
    dataIndex: 'userInfo',
  },
  {
    title: '角色',
    dataIndex: 'spaceRole',
  },
  {
    title: '创建时间',
    dataIndex: 'createTime',
  },
  {
    title: '操作',
    key: 'action',
  },
]

// 定义数据
const dataList = ref<API.SpaceUserVO[]>([])

// 获取数据
const fetchData = async () => {
  const spaceId = props.id
  if (!spaceId) {
    return
  }
  try {
    const res = await listSpaceUserUsingPost({
      spaceId,
    })
    if (res.data.code === 0 && res.data.data) {
      dataList.value = res.data.data ?? []
    } else {
      message.error('获取数据失败，' + res.data.message)
    }
  } catch {
    // 网络错误由 request.ts 拦截器统一提示
  }
}

// 页面加载时获取数据，请求一次
onMounted(() => {
  fetchData()
})

// 添加成员表单
const formData = reactive<API.SpaceUserAddRequest>({})
const submitting = ref(false)

// 创建成员
const handleSubmit = async () => {
  const spaceId = props.id
  if (!spaceId) {
    return
  }
  submitting.value = true
  let res
  try {
    res = await addSpaceUserUsingPost({
      spaceId,
      ...formData,
    })
  } finally {
    submitting.value = false
  }
  if (res.data.code === 0) {
    message.success('添加成功')
    // 刷新数据
    fetchData()
  } else {
    message.error('添加失败，' + res.data.message)
  }
}

// 编辑成员角色
const editSpaceRole = async (value, record) => {
  const res = await editSpaceUserUsingPost({
    id: record.id,
    spaceRole: value,
  })
  if (res.data.code === 0) {
    message.success('修改成功')
  } else {
    message.error('修改失败，' + res.data.message)
  }
}

// 删除数据
const doDelete = async (id: string) => {
  if (!id) {
    return
  }
  const res = await deleteSpaceUserUsingPost({ id })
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
#spaceUserManagePage {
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

#spaceUserManagePage :deep(.ant-table-wrapper) {
  background: var(--color-bg-surface-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
  border-radius: var(--radius-lg, 18px);
  overflow: hidden;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}

#spaceUserManagePage :deep(.ant-table-thead > tr > th) {
  background: var(--color-bg-canvas, #f5f5f7);
  font-weight: 600;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-tertiary-new, #86868b);
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
}

#spaceUserManagePage :deep(.ant-table-tbody > tr > td) {
  vertical-align: middle;
  padding: 10px 16px;
}

#spaceUserManagePage :deep(.ant-table-tbody > tr:hover > td) {
  background: var(--color-bg-elevated-new, rgba(0, 0, 0, 0.02));
}

#spaceUserManagePage :deep(.ant-btn:active) {
  transform: scale(0.97);
}
</style>
