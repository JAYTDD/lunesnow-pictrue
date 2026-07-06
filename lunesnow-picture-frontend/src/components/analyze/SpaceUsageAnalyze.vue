<template>
  <div class="analyze-chart-card space-usage-analyze">
    <a-card title="空间使用分析">
      <v-chart :option="options" style="flex: 1; min-height: 0; width: 100%" autoresize :loading="loading" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import 'echarts'
import { computed, ref, watch } from 'vue'
import { getSpaceUsageAnalyzeUsingPost } from '@/api/spaceAnalyzeController.ts'
import { message } from 'ant-design-vue'
import '@/styles/analyze-chart.css'

const FONTS = 'Geist, -apple-system, BlinkMacSystemFont, sans-serif'
const MONO = 'Geist Mono, monospace'

interface Props {
  queryAll?: boolean
  queryPublic?: boolean
  spaceId?: number
}

const props = withDefaults(defineProps<Props>(), {
  queryAll: false,
  queryPublic: false,
})

const data = ref<API.SpaceUsageAnalyzeResponse>()
const loading = ref(true)

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSpaceUsageAnalyzeUsingPost({
      queryAll: props.queryAll,
      queryPublic: props.queryPublic,
      spaceId: props.spaceId,
    })
    if (res.data.code === 0 && res.data.data) {
      data.value = res.data.data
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

function formatSize(bytes?: number): string {
  if (bytes == null || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(1024))
  return (bytes / Math.pow(1024, i)).toFixed(2) + ' ' + units[i]
}

const makeGauge = (
  name: string,
  value: number,
  label: string,
  center: string[],
  hasLimit: boolean,
) => ({
  name,
  type: 'gauge',
  center,
  radius: '85%',
  startAngle: 200,
  endAngle: -20,
  min: 0,
  max: 100,
  progress: {
    show: true,
    width: 18,
    itemStyle: { color: '#F59E0B' },
  },
  axisLine: { lineStyle: { width: 18, color: [[1, 'rgba(0, 0, 0, 0.04)']] } },
  axisTick: { show: false },
  splitLine: { show: false },
  axisLabel: { show: false },
  pointer: { show: false },
  anchor: { show: false },
  title: {
    show: true,
    offsetCenter: [0, '32%'],
    fontSize: 13,
    fontWeight: 500,
    fontFamily: FONTS,
    color: '#86868B',
  },
  detail: {
    valueAnimation: true,
    fontSize: 26,
    fontWeight: 800,
    fontFamily: MONO,
    offsetCenter: [0, '0%'],
    formatter: (v: number) => hasLimit ? `${v.toFixed(1)}%` : '∞',
    color: '#1A1714',
  },
  data: [{ value, name: label }],
  animationDuration: 1500,
  animationEasing: 'cubicOut',
})

const options = computed(() => {
  const sizeRatio = data.value?.sizeUsageRatio ?? 0
  const countRatio = data.value?.countUsageRatio ?? 0
  const usedSize = data.value?.usedSize ?? 0
  const maxSize = data.value?.maxSize ?? 0
  const usedCount = data.value?.usedCount ?? 0
  const maxCount = data.value?.maxCount ?? 0

  const hasSizeLimit = maxSize > 0
  const hasCountLimit = maxCount > 0

  const sizePercent = hasSizeLimit ? Number(sizeRatio.toFixed(1)) : 100
  const countPercent = hasCountLimit ? Number(countRatio.toFixed(1)) : 100

  const sizeName = hasSizeLimit ? `${formatSize(usedSize)} / ${formatSize(maxSize)}` : `${formatSize(usedSize)} / 无限制`
  const countName = hasCountLimit ? `${usedCount} / ${maxCount} 张` : `${usedCount} / 无限制`

  return {
    tooltip: { show: false },
    series: [
      makeGauge('容量使用率', sizePercent, sizeName, ['25%', '55%'], hasSizeLimit),
      makeGauge('数量使用率', countPercent, countName, ['75%', '55%'], hasCountLimit),
    ],
  }
})
</script>
