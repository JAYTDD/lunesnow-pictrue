<template>
  <div class="analyze-chart-card space-tag-analyze">
    <a-card title="空间标签分析">
      <a-empty v-if="!loading && dataList.length === 0" description="暂无标签数据" :image-style="{ height: '60px' }" />
      <v-chart v-else :option="options" style="flex: 1; min-height: 0; width: 100%" autoresize :loading="loading" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import 'echarts'
import 'echarts-wordcloud'
import { computed, ref, watch } from 'vue'
import { getSpaceTagAnalyzeUsingPost } from '@/api/spaceAnalyzeController.ts'
import { message } from 'ant-design-vue'
import '@/styles/analyze-chart.css'

const FONTS = 'Geist, -apple-system, BlinkMacSystemFont, sans-serif'
const AMBER_PALETTE = ['#FEF3C7', '#FDE68A', '#FCD34D', '#FBBF24', '#F59E0B', '#D97706', '#B45309', '#92400E']

interface Props {
  queryAll?: boolean
  queryPublic?: boolean
  spaceId?: number
}

const props = withDefaults(defineProps<Props>(), {
  queryAll: false,
  queryPublic: false,
})

const dataList = ref<API.SpaceTagAnalyzeResponse[]>([])
const loading = ref(true)

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSpaceTagAnalyzeUsingPost({
      queryAll: props.queryAll,
      queryPublic: props.queryPublic,
      spaceId: props.spaceId,
    })
    if (res.data.code === 0 && res.data.data) {
      dataList.value = res.data.data ?? []
    } else {
      message.error('获取数据失败，' + res.data.message)
    }
  } catch (e) {
    // 请求异常已由 request.ts 拦截器处理
  } finally {
    loading.value = false
  }
}

watch(
  () => [props.queryAll, props.queryPublic, props.spaceId],
  () => fetchData(),
  { immediate: true },
)

const options = computed(() => {
  const tagData = dataList.value.map((item) => ({
    name: item.tag ?? '',
    value: item.count ?? 0,
  }))

  const maxCount = Math.max(...tagData.map((d) => d.value), 1)

  return {
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(255, 255, 255, 0.96)',
      borderColor: 'rgba(0, 0, 0, 0.06)',
      borderWidth: 1,
      borderRadius: 12,
      textStyle: { color: '#1A1714', fontFamily: FONTS, fontSize: 13 },
      extraCssText: 'backdrop-filter: blur(20px); box-shadow: 0 8px 32px rgba(0,0,0,0.08);',
      formatter: '{b}: {c}',
    },
    series: [
      {
        type: 'wordCloud',
        shape: 'circle',
        gridSize: 6,
        sizeRange: [14, 48],
        rotationRange: [-30, 30],
        rotationStep: 15,
        layoutAnimation: true,
        data: tagData,
        textStyle: {
          fontFamily: FONTS,
          fontWeight: 600,
          color: () => {
            const idx = Math.floor(Math.random() * AMBER_PALETTE.length)
            return AMBER_PALETTE[idx]
          },
        },
        emphasis: {
          textStyle: { shadowBlur: 10, shadowColor: 'rgba(0, 0, 0, 0.15)' },
        },
      },
    ],
  }
})
</script>
