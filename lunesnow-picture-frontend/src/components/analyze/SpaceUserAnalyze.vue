<template>
  <div class="analyze-chart-card space-user-analyze">
    <a-card title="空间图片用户分析">
      <div class="user-analyze-toolbar">
        <a-segmented v-model:value="timeDimension" :options="timeDimensionOptions" size="small" />
        <a-input-search placeholder="用户ID" enter-button="搜索" size="small" style="width: 200px" @search="doSearch" />
      </div>
      <v-chart :option="options" style="flex: 1; min-height: 0; width: 100%" autoresize :loading="loading" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import * as echarts from 'echarts'
import { computed, ref, watch } from 'vue'
import { getSpaceUserAnalyzeUsingPost } from '@/api/spaceAnalyzeController.ts'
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

const timeDimension = ref<'day' | 'week' | 'month'>('day')
const timeDimensionOptions = [
  { label: '日', value: 'day' },
  { label: '周', value: 'week' },
  { label: '月', value: 'month' },
]
const userId = ref<number | undefined>()
const doSearch = (value: string) => {
  userId.value = value ? Number(value) : undefined
}

const dataList = ref<API.SpaceUserAnalyzeResponse[]>([])
const loading = ref(true)

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSpaceUserAnalyzeUsingPost({
      queryAll: props.queryAll,
      queryPublic: props.queryPublic,
      spaceId: props.spaceId,
      timeDimension: timeDimension.value,
      userId: userId.value,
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
  () => [props.queryAll, props.queryPublic, props.spaceId, timeDimension.value, userId.value],
  () => fetchData(),
  { immediate: true },
)

const options = computed(() => {
  const periods = dataList.value.map((item) => item.period ?? '')
  const counts = dataList.value.map((item) => item.count ?? 0)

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
    grid: { top: 24, right: 24, bottom: 32, left: 48 },
    xAxis: {
      type: 'category',
      data: periods,
      boundaryGap: false,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
    },
    yAxis: {
      type: 'value',
      name: '上传数量',
      nameTextStyle: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
      splitLine: { lineStyle: { color: 'rgba(0, 0, 0, 0.04)', type: 'dashed' } },
    },
    series: [
      {
        name: '上传数量',
        type: 'line',
        data: counts,
        smooth: true,
        symbol: 'circle',
        symbolSize: 6,
        lineStyle: { width: 2.5, color: '#F59E0B' },
        itemStyle: { color: '#F59E0B', borderColor: '#fff', borderWidth: 2 },
        emphasis: { focus: 'series', itemStyle: { shadowBlur: 8, shadowColor: 'rgba(245, 158, 11, 0.3)' } },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: 'rgba(245, 158, 11, 0.25)' },
            { offset: 1, color: 'rgba(245, 158, 11, 0.02)' },
          ]),
        },
      },
    ],
    animationDuration: 1200,
    animationEasing: 'cubicOut',
  }
})
</script>

<style scoped>
.user-analyze-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
</style>
