<template>
  <div class="analyze-chart-card space-size-analyze">
    <a-card title="空间图片大小分析">
      <a-empty v-if="!loading && dataList.length === 0" description="暂无图片数据" :image-style="{ height: '60px' }" />
      <v-chart v-else :option="options" style="flex: 1; min-height: 0; width: 100%" autoresize :loading="loading" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import 'echarts'
import { computed, ref, watch } from 'vue'
import { getSpaceSizeAnalyzeUsingPost } from '@/api/spaceAnalyzeController.ts'
import { message } from 'ant-design-vue'
import '@/styles/analyze-chart.css'

const FONTS = 'Geist, -apple-system, BlinkMacSystemFont, sans-serif'
const MONO = 'Geist Mono, monospace'
const AMBER_PALETTE = ['#F59E0B', '#D97706', '#B45309', '#92400E', '#78350F']

interface Props {
  queryAll?: boolean
  queryPublic?: boolean
  spaceId?: number
}

const props = withDefaults(defineProps<Props>(), {
  queryAll: false,
  queryPublic: false,
})

const dataList = ref<API.SpaceSizeAnalyzeResponse[]>([])
const loading = ref(true)

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSpaceSizeAnalyzeUsingPost({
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
  const pieData = dataList.value.map((item) => ({
    name: item.sizeRange ?? '',
    value: item.count ?? 0,
  }))

  const total = pieData.reduce((sum, d) => sum + d.value, 0)

  return {
    tooltip: {
      trigger: 'item',
      backgroundColor: 'rgba(255, 255, 255, 0.96)',
      borderColor: 'rgba(0, 0, 0, 0.06)',
      borderWidth: 1,
      borderRadius: 12,
      textStyle: { color: '#1A1714', fontFamily: FONTS, fontSize: 13 },
      extraCssText: 'backdrop-filter: blur(20px); box-shadow: 0 8px 32px rgba(0,0,0,0.08);',
      formatter: '{b}: {c} ({d}%)',
    },
    legend: {
      bottom: 0,
      textStyle: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
      itemWidth: 12,
      itemHeight: 8,
      itemGap: 16,
      icon: 'roundRect',
    },
    graphic: [
      {
        type: 'text',
        left: 'center',
        top: '38%',
        style: { text: total.toString(), fill: '#1A1714', fontSize: 28, fontWeight: 800, fontFamily: MONO, textAlign: 'center' },
      },
      {
        type: 'text',
        left: 'center',
        top: '50%',
        style: { text: '张图片', fill: '#86868B', fontSize: 13, fontFamily: FONTS, textAlign: 'center' },
      },
    ],
    series: [
      {
        name: '图片大小',
        type: 'pie',
        radius: ['45%', '70%'],
        center: ['50%', '45%'],
        avoidLabelOverlap: true,
        padAngle: 2,
        itemStyle: { borderColor: '#fff', borderWidth: 2 },
        label: { show: false },
        emphasis: {
          itemStyle: { shadowBlur: 12, shadowColor: 'rgba(0, 0, 0, 0.15)' },
        },
        data: pieData,
        color: AMBER_PALETTE,
      },
    ],
    animationDuration: 1200,
    animationEasing: 'cubicOut',
  }
})
</script>
