<template>
  <div class="analyze-chart-card space-category-analyze">
    <a-card title="空间分类分析">
      <a-empty v-if="!loading && dataList.length === 0" description="暂无分类数据" :image-style="{ height: '60px' }" />
      <v-chart v-else :option="options" style="flex: 1; min-height: 0; width: 100%" autoresize :loading="loading" />
    </a-card>
  </div>
</template>

<script setup lang="ts">
import VChart from 'vue-echarts'
import 'echarts'
import { computed, ref, watch } from 'vue'
import { getSpaceCategoryAnalyzeUsingPost } from '@/api/spaceAnalyzeController.ts'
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

const dataList = ref<API.SpaceCategoryAnalyzeResponse[]>([])
const loading = ref(true)

const fetchData = async () => {
  loading.value = true
  try {
    const res = await getSpaceCategoryAnalyzeUsingPost({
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
  const categories = dataList.value.map((item) => item.category ?? '')
  const countData = dataList.value.map((item) => item.count ?? 0)
  const sizeData = dataList.value.map((item) => Number(((item.totalSize ?? 0) / (1024 * 1024)).toFixed(2)))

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
    legend: {
      data: ['图片数量', '图片总大小'],
      bottom: 0,
      textStyle: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
      itemWidth: 12,
      itemHeight: 8,
      itemGap: 20,
      icon: 'roundRect',
    },
    grid: { top: 36, right: 60, bottom: 40, left: 60 },
    xAxis: {
      type: 'category',
      data: categories,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
    },
    yAxis: [
      {
        type: 'value',
        name: '数量',
        nameTextStyle: { color: '#86868B', fontFamily: FONTS, fontSize: 12, padding: [0, 0, 0, -20] },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
        splitLine: { lineStyle: { color: 'rgba(0, 0, 0, 0.04)', type: 'dashed' } },
      },
      {
        type: 'value',
        name: '大小 (MB)',
        nameTextStyle: { color: '#86868B', fontFamily: FONTS, fontSize: 12, padding: [0, -20, 0, 0] },
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: '#86868B', fontFamily: FONTS, fontSize: 12 },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: '图片数量',
        type: 'bar',
        data: countData,
        yAxisIndex: 0,
        barWidth: '35%',
        itemStyle: { borderRadius: [6, 6, 0, 0], color: '#F59E0B' },
      },
      {
        name: '图片总大小',
        type: 'bar',
        data: sizeData,
        yAxisIndex: 1,
        barWidth: '35%',
        itemStyle: { borderRadius: [6, 6, 0, 0], color: '#92400E' },
      },
    ],
    animationDuration: 1200,
    animationEasing: 'cubicOut',
  }
})
</script>
