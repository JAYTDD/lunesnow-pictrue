<template>
  <div class="analyze-chart-card space-rank-analyze">
    <a-card title="空间使用排行分析">
      <a-empty v-if="!loading && dataList.length === 0" description="暂无排行数据" :image-style="{ height: '60px' }" />
      <v-chart v-else :option="options" style="flex: 1; min-height: 0; width: 100%" autoresize :loading="loading" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import * as echarts from 'echarts'
import { computed, ref, watch } from 'vue'
import { getSpaceRankAnalyzeUsingPost } from '@/api/spaceAnalyzeController.ts'
import { message } from 'ant-design-vue'
import '@/styles/analyze-chart.css'

const FONTS = 'Geist, -apple-system, BlinkMacSystemFont, sans-serif'

interface Props {
  queryAll?: boolean
  queryPublic?: boolean
  spaceId?: number
}

const props = withDefaults(defineProps<Props>(), {
  queryAll: false,
  queryPublic: false,
})

const dataList = ref<API.Space[]>([])
const loading = ref(true)

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSpaceRankAnalyzeUsingPost({
      topN: 10,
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
  const spaceNames = dataList.value.map((item) => item.spaceName ?? '')
  const usageData = dataList.value.map((item) => Number(((item.totalSize ?? 0) / (1024 * 1024)).toFixed(2)))

  return {
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(255, 255, 255, 0.96)',
      borderColor: 'rgba(0, 0, 0, 0.06)',
      borderWidth: 1,
      borderRadius: 12,
      textStyle: { color: '#1A1714', fontFamily: FONTS, fontSize: 13 },
      extraCssText: 'backdrop-filter: blur(20px); box-shadow: 0 8px 32px rgba(0,0,0,0.08);',
    },
    grid: { top: 24, right: 24, bottom: 32, left: 60 },
    xAxis: {
      type: 'category',
      data: spaceNames,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12, rotate: spaceNames.length > 5 ? 20 : 0 },
    },
    yAxis: {
      type: 'value',
      name: '空间使用量 (MB)',
      nameTextStyle: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
      splitLine: { lineStyle: { color: 'rgba(0, 0, 0, 0.04)', type: 'dashed' } },
    },
    series: [
      {
        name: '空间使用量 (MB)',
        type: 'bar',
        data: usageData,
        barWidth: '50%',
        itemStyle: {
          borderRadius: [6, 6, 0, 0],
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: '#F59E0B' },
            { offset: 1, color: '#D97706' },
          ]),
        },
      },
    ],
    animationDuration: 1200,
    animationEasing: 'cubicOut',
  }
})
</script>
