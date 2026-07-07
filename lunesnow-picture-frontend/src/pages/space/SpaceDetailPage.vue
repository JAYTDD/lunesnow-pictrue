<template>
  <div id="spaceDetailPage">
    <a-flex justify="space-between">
      <h2>{{ space.spaceName }}（{{ SPACE_TYPE_MAP[space.spaceType] }}）</h2>
      <a-space size="middle">
        <a-button
          v-if="canUploadPicture"
          type="primary"
          @click="router.push('/add_picture?spaceId=' + id)"
        >
          + 创建图片
        </a-button>
        <a-button
          v-if="canManageSpaceUser"
          type="primary"
          ghost
          :icon="h(TeamOutlined)"
          @click="router.push('/admin/spaceUserManage/' + id)"
        >
          成员管理
        </a-button>
        <a-button
          v-if="canManageSpaceUser"
          type="primary"
          ghost
          :icon="h(BarChartOutlined)"
          @click="router.push('/space_analyze?spaceId=' + id)"
        >
          空间分析
        </a-button>
        <a-button v-if="canEditPicture" :icon="h(EditOutlined)" @click="doBatchEdit">
          批量编辑</a-button
        >
        <a-tooltip
          :title="`占用空间 ${formatSize(space.totalSize)} / ${formatSize(space.maxSize)}`"
        >
          <a-progress
            type="circle"
            :size="42"
            :percent="((space.totalSize * 100) / space.maxSize).toFixed(1)"
          />
        </a-tooltip>
      </a-space>
    </a-flex>
    <div style="margin-bottom: 16px" />
    <PictureSearchForm :onSearch="onSearch" />
    <div style="margin-bottom: 16px" />
    <a-form-item label="按颜色搜索">
      <color-picker format="hex" @pureColorChange="onColorChange" />
    </a-form-item>
    <PictureList
      :dataList="dataList"
      :loading="loading"
      :showOp="true"
      :canEdit="canEditPicture"
      :canDelete="canDeletePicture"
      :onReload="fetchData"
    />
    <div ref="loadMoreRef" class="load-more">
      <a-spin v-if="loadingMore" />
      <span v-if="finished && dataList.length > 0" class="load-more-done">已加载全部</span>
    </div>
    <BatchEditPictureModal
      ref="batchEditPictureModalRef"
      :spaceId="id"
      :pictureList="dataList"
      :onSuccess="onBatchEditPictureSuccess"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, h, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { getSpaceVoByIdUsingGet } from '@/api/spaceController.ts'
import { message } from 'ant-design-vue'
import {
  listPictureVoByPageUsingPost,
  searchPictureByColorUsingPost,
} from '@/api/pictureController.ts'
import { formatSize } from '@/utils'
import PictureList from '@/components/picture/PictureList.vue'
import PictureSearchForm from '@/components/picture/PictureSearchForm.vue'
import { ColorPicker } from 'vue3-colorpicker'
import 'vue3-colorpicker/style.css'
import BatchEditPictureModal from '@/components/picture/BatchEditPictureModal.vue'
import { BarChartOutlined, EditOutlined, TeamOutlined } from '@ant-design/icons-vue'
import { SPACE_PERMISSION_ENUM, SPACE_TYPE_MAP } from '@/constants/space.ts'
import { useInfiniteScroll } from '@/composables/useInfiniteScroll'

interface Props {
  id: number | undefined // 空间ID
}

const router = useRouter()
const props = defineProps<Props>()
const space = ref<API.SpaceVO>({})

// 权限检查函数
function createPermissionChecker(permission: string) {
  return computed(() => {
    // 检查空间权限列表是否包含指定权限
    return (space.value.permissionList ?? []).includes(permission)
  })
}
const canManageSpaceUser = createPermissionChecker(SPACE_PERMISSION_ENUM.SPACE_USER_MANAGE) // 成员管理权限
const canUploadPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_UPLOAD) // 上传图片权限
const canEditPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT) // 编辑图片权限
const canDeletePicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE) // 删除图片权限

const fetchSpaceDetail = async () => {
  try {
    // 获取空间详情
    const res = await getSpaceVoByIdUsingGet({
      id: props.id,
    })
    if (res.data.code === 0 && res.data.data) {
      space.value = res.data.data
    } else {
      message.error('获取空间详情失败，' + res.data.message)
    }
  } catch (e: any) {
    message.error('获取空间详情失败，' + e.message)
  }
}

onMounted(() => {
  fetchSpaceDetail()
  fetchData()
})

const dataList = ref<API.PictureVO[]>([]) // 图片列表
const total = ref(0) // 总记录数
const loading = ref(true)

const searchParams = ref<API.PictureQueryRequest>({
  current: 1,
  pageSize: 20,
  sortField: 'createTime',
  sortOrder: 'descend',
})

const buildParams = () => {
  return {
    spaceId: props.id,
    ...searchParams.value,
  }
}

// 获取空间下的图片列表
const fetchData = async () => {
  loading.value = true
  searchParams.value.current = 1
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

// 加载更多图片
const loadMore = async (): Promise<boolean> => {
  if (dataList.value.length >= total.value) return false
  searchParams.value.current = (searchParams.value.current ?? 1) + 1
  const params = buildParams()
  try {
    const res = await listPictureVoByPageUsingPost(params)
    if (res.data.code === 0 && res.data.data) {
      const records = res.data.data.records ?? []
      dataList.value.push(...records)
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

const onSearch = (newSearchParams: API.PictureQueryRequest) => {
  searchParams.value = {
    ...searchParams.value,
    ...newSearchParams,
    current: 1,
  }
  resetInfinite()
  fetchData()
}

const onColorChange = async (color: string) => {
  loading.value = true
  const res = await searchPictureByColorUsingPost({
    picColor: color,
    spaceId: props.id,
  })
  if (res.data.code === 0 && res.data.data) {
    const data = res.data.data ?? []
    dataList.value = data
    total.value = data.length
  } else {
    message.error('获取数据失败，' + res.data.message)
  }
  loading.value = false
  resetInfinite()
}

const batchEditPictureModalRef = ref()

const onBatchEditPictureSuccess = () => {
  resetInfinite()
  fetchData()
}

const doBatchEdit = () => {
  if (batchEditPictureModalRef.value) {
    batchEditPictureModalRef.value.openModal()
  }
}

watch(
  () => props.id,
  () => {
    fetchSpaceDetail()
    resetInfinite()
    fetchData()
  },
)
</script>

<style scoped>
#spaceDetailPage {
  max-width: 100%;
  padding: 0;
}

#spaceDetailPage h2 {
  font-family: var(--font-sans);
  font-size: clamp(24px, 3vw, 36px);
  font-weight: 800;
  letter-spacing: -0.04em;
  line-height: 1.1;
  color: var(--color-text-primary-new);
}

#spaceDetailPage :deep(.ant-progress) {
  margin-left: var(--spacing-sm);
}

#spaceDetailPage :deep(.ant-btn) {
  transition: all var(--transition-slow);
}

#spaceDetailPage :deep(.ant-btn:active) {
  transform: scale(0.97);
}

#spaceDetailPage :deep(.ant-form-item-label > label) {
  color: var(--color-text-secondary-new);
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
