## 架构概览

空间分析模块是雪屿协作云图库中最具视觉表现力的功能之一，它通过六种不同类型的 ECharts 图表，将空间使用数据、分类分布、标签聚合、图片大小分段、用户行为趋势和空间使用排行等维度以可视化方式呈现。整个实现基于 **vue-echarts**（7.0.3）作为 Vue 3 的 ECharts 封装层，配合 **echarts-wordcloud**（2.1.0）实现词云图表，底层依赖 **ECharts** 5.5.1 的核心渲染引擎。

```mermaid
flowchart TB
    subgraph Data["数据层"]
        API[spaceAnalyzeController.ts] -->|6 个 POST 接口| Backend[后端空间分析 API]
    end

    subgraph Composable["组件层"]
        Usage[SpaceUsageAnalyze.vue] -->|仪表盘| VChart
        Category[SpaceCategoryAnalyze.vue] -->|双轴柱状图| VChart
        Tag[SpaceTagAnalyze.vue] -->|词云图| VChart
        Size[SpaceSizeAnalyze.vue] -->|环形饼图| VChart
        User[SpaceUserAnalyze.vue] -->|面积折线图| VChart
        Rank[SpaceRankAnalyze.vue] -->|渐变柱状图| VChart
    end

    subgraph ECharts["ECharts 生态"]
        echarts_core[echarts ^5.5.1]
        vue_echarts[vue-echarts ^7.0.3]
        wordcloud[echarts-wordcloud ^2.1.0]
    end

    subgraph Page["页面编排"]
        SpaceAnalyzePage -->|2 列网格| Usage
        SpaceAnalyzePage --> Category
        SpaceAnalyzePage --> Tag
        SpaceAnalyzePage --> Size
        SpaceAnalyzePage --> User
        SpaceAnalyzePage -->|仅管理员| Rank
        SpaceAnalyzePage -->|路由 /space_analyze| Router[index.ts]
    end

    subgraph Build["构建优化"]
        ViteConfig[vite.config.ts] -->|manualChunks| Chunk[echarts 独立分包]
    end

    VChart --> vue_echarts
    vue_echarts --> echarts_core
    Tag --> wordcloud
    wordcloud --> echarts_core
```

Sources: [package.json](package.json#L24-L30), [vite.config.ts](vite.config.ts#L18-L29), [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue#L28-L57), [router/index.ts](src/router/index.ts#L79-L83)

## 技术选型：为什么是 vue-echarts？

在 Vue 3 生态中集成 ECharts 有多种方案，本项目选择了 **vue-echarts** 这一官方维护的封装库，其核心优势在于：

| 维度 | vue-echarts | 手动管理（ref + onMounted） |
|---|---|---|
| 响应式绑定 | `:option="computed"` 自动响应 | 需手动 watch + setOption |
| 生命周期 | 组件卸载自动销毁实例 | 需在 onUnmounted 中手动 dispose |
| 自适应 | `autoresize` prop 内置 ResizeObserver | 需手动监听 window.resize |
| TypeScript | 完整的类型声明 | 需自行封装类型 |
| 加载状态 | `loading` prop 原生支持 | 需手动实现 loading 遮罩 |

在 `SpaceTagAnalyze.vue` 的模板中，一个完整的 ECharts 组件仅需三行代码：

```vue
<v-chart
  :option="options"
  style="flex: 1; min-height: 0; width: 100%"
  autoresize
  :loading="loading"
/>
```

其中 `autoresize` 属性尤为关键——它使图表在网格布局（`grid-template-columns: repeat(2, 1fr)`）中能随父容器尺寸变化自动调整，无需手动绑定 ResizeObserver。

Sources: [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue#L1-L8), [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue#L82-L94)

## 词云图表的深度解析：echarts-wordcloud

**词云图表**是空间标签分析的核心可视化手段，通过 `echarts-wordcloud` 插件将图片标签以字体大小反映其出现频次。这个插件的特殊之处在于它不是 ECharts 的内置系列类型，而是一个自定义系列注册插件。

### 注册机制

`echarts-wordcloud` 在 `import` 时自动调用 `echarts.registerLayout` 和 `echarts.registerVisual`，向 ECharts 注册 `wordCloud` 系列类型。因此只需一行导入即可激活：

```typescript
import 'echarts-wordcloud' // 自动注册 wordCloud series
```

这与 `import 'echarts'` 的注册机制一致——ECharts 的核心模块也是通过导入时的副作用完成组件注册。

### 词云配置参数详解

`SpaceTagAnalyze.vue` 中的词云配置展示了该插件的核心参数体系：

```typescript
series: [{
  type: 'wordCloud',
  shape: 'circle',        // 词云整体形状：circle | diamond | square | star | 自定义函数
  gridSize: 6,            // 网格大小，控制词间距（像素）
  sizeRange: [14, 48],    // 字体大小范围 [最小值, 最大值]
  rotationRange: [-30, 30], // 旋转角度范围（度）
  rotationStep: 15,       // 旋转步进角度
  layoutAnimation: true,  // 布局动画（词云特有的渐入效果）
  data: tagData,          // 数据源 [{name, value}]
  textStyle: {
    fontFamily: FONTS,    // 字体
    fontWeight: 600,      // 字重
    color: () => AMBER_PALETTE[Math.floor(Math.random() * AMBER_PALETTE.length)],
  },
  emphasis: {
    textStyle: { shadowBlur: 10, shadowColor: 'rgba(0, 0, 0, 0.15)' },
  },
}]
```

各参数的作用域：

| 参数 | 作用 | 本项目的选择依据 |
|---|---|---|
| `shape` | 词云排布的整体轮廓 | `circle` 圆形布局视觉最均衡 |
| `gridSize` | 词与词之间的间距 | `6px` 在紧凑与可读性之间取得平衡 |
| `sizeRange` | 词频映射到字号的范围 | `[14, 48]` 最大/最小词的比例约 3.4:1 |
| `rotationRange` | 允许的旋转角度 | `[-30°, 30°]` 倾斜但不倒置，保持可读 |
| `rotationStep` | 旋转角度增量 | `15°` 步进，避免过多角度导致视觉杂乱 |
| `layoutAnimation` | 布局过程的动画 | 启用后词条会从中心渐入排布 |

### 调色板策略

词云使用 **8 色调琥珀色渐变调色板**，每个词的色彩随机抽取：

```typescript
const AMBER_PALETTE = [
  '#FEF3C7', '#FDE68A', '#FCD34D', '#FBBF24',
  '#F59E0B', '#D97706', '#B45309', '#92400E'
]
```

这 8 个色值从浅杏色（`#FEF3C7`）到深棕色（`#92400E`）递进，既保持了与品牌色的一致性，又通过明度变化确保了词条之间的视觉层次。随机分配的策略避免了频繁词与特定颜色的固定关联，使每次渲染都有细微的视觉差异。

Sources: [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue#L11-L20)

## 六大图表组件的统一架构模式

所有六个分析组件遵循高度一致的架构模式，这是该模块设计精良的核心体现。

### 1. 组件接口统一

每个组件都接受相同的 props 接口，便于在 `SpaceAnalyzePage` 中统一传递：

```typescript
interface Props {
  queryAll?: boolean    // 查询全部空间
  queryPublic?: boolean // 查询公共图库
  spaceId?: number      // 指定空间 ID
}
const props = withDefaults(defineProps<Props>(), {
  queryAll: false,
  queryPublic: false,
})
```

### 2. 数据获取模式一致

六个组件的数据获取逻辑完全同构，差异仅在于调用的 API 函数和响应的类型：

```typescript
const fetchData = async () => {
  loading.value = true
  const res = await getXxxAnalyzeUsingPost({ ...props })
  if (res.data.code === 0 && res.data.data) {
    dataList.value = res.data.data ?? []
  } else {
    message.error('获取数据失败，' + res.data.message)
  }
  loading.value = false
}

watch(
  () => [props.queryAll, props.queryPublic, props.spaceId],
  () => fetchData(),
  { immediate: true },
)
```

这里 `watch` 的 `{ immediate: true }` 确保组件在挂载时立即发起请求，而依赖数组的监听则保证了当父组件的查询条件变化时自动重新拉取数据。

### 3. 图表配置响应式

所有 ECharts option 都通过 `computed` 计算属性生成，确保 Vue 的响应式系统能够自动追踪依赖并触发图表更新：

```typescript
const options = computed(() => ({
  // ... 根据 dataList.value 动态构建
}))
```

### 4. 空数据降级处理

对于可能返回空数组的分析维度（标签分析、分类分析、大小分析、排行分析），组件提供了降级显示：

```vue
<a-empty v-if="!loading && dataList.length === 0" description="暂无标签数据" />
<v-chart v-else :option="options" ... />
```

这确保在分析初期或数据空白时不会渲染空白图表。

Sources: [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue#L10-L60), [SpaceCategoryAnalyze.vue](src/components/analyze/SpaceCategoryAnalyze.vue#L10-L58), [SpaceSizeAnalyze.vue](src/components/analyze/SpaceSizeAnalyze.vue#L10-L58), [SpaceUserAnalyze.vue](src/components/analyze/SpaceUserAnalyze.vue#L13-L74)

## 五种 ECharts 图表类型的实现差异

虽然架构模式一致，但六个组件各自使用了不同的 ECharts 图表类型和视觉策略。

### 仪表盘 (Gauge) — SpaceUsageAnalyze

使用两个仪表盘并排展示空间容量使用率和图片数量使用率：

```typescript
const makeGauge = (name, value, label, center, hasLimit) => ({
  type: 'gauge',
  center,               // ['25%', '55%'] 左表 / ['75%', '55%'] 右表
  radius: '85%',
  startAngle: 200,      // 起始角度，形成约 220° 的弧形
  endAngle: -20,
  progress: { show: true, width: 18 },  // 进度条模式
  detail: {
    formatter: (v) => hasLimit ? `${v.toFixed(1)}%` : '∞',  // 无限制时显示 ∞
  },
})
```

**实现要点**：
- 当 `maxSize` 或 `maxCount` 为零（即无限制）时，进度条固定 100% 但标签显示 `∞`
- 底部文字显示实际用量与配额的对比，如 `"12.50 MB / 100.00 MB"` 或 `"12.50 MB / 无限制"`
- 使用 `valueAnimation: true` 使数字在加载时有递增动画效果

### 双轴柱状图 (Bar) — SpaceCategoryAnalyze

在同一坐标系中使用左右双 Y 轴，分别表示图片数量和图片总大小：

```typescript
yAxis: [
  { type: 'value', name: '数量' },           // 左轴
  { type: 'value', name: '大小 (MB)' },      // 右轴
],
series: [
  { type: 'bar', name: '图片数量', yAxisIndex: 0, itemStyle: { color: '#F59E0B' } },
  { type: 'bar', name: '图片总大小', yAxisIndex: 1, itemStyle: { color: '#92400E' } },
]
```

**设计考量**：数量和大小单位不同（张 vs MB）、量级也可能差异巨大，使用双 Y 轴避免了单轴时较小量级被压扁不可见的问题。柱状圆角 `borderRadius: [6, 6, 0, 0]` 营造现代感。

### 环形饼图 (Pie) — SpaceSizeAnalyze

将图片按大小范围分段后以环形饼图展示，并在圆心叠加文字统计：

```typescript
graphic: [
  { type: 'text', style: { text: total.toString(), fontSize: 28 } },
  { type: 'text', style: { text: '张图片', fontSize: 13 } },
],
series: [{
  type: 'pie',
  radius: ['45%', '70%'],   // 内径 45%，外径 70% → 环形
  padAngle: 2,              // 扇区间距 2°
  label: { show: false },   // 隐藏标签，由图例替代
}]
```

**设计考量**：环形饼图（Donut）相比传统饼图，留白的中心区域可用于叠加总量统计，信息密度更高。`padAngle: 2` 让扇区之间有细微间隙，增强视觉层次。

### 面积折线图 (Line) — SpaceUserAnalyze

展示用户在不同时间维度的上传行为趋势，支持日/周/月三种粒度切换：

```typescript
series: [{
  type: 'line',
  smooth: true,             // 平滑曲线
  symbol: 'circle',
  symbolSize: 6,
  areaStyle: {
    color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
      { offset: 0, color: 'rgba(245, 158, 11, 0.25)' },
      { offset: 1, color: 'rgba(245, 158, 11, 0.02)' },
    ]),
  },
}]
```

**独特功能**：该组件是唯一带有交互控件的分析组件——通过 `a-segmented` 切换时间维度（日/周/月），并通过 `a-input-search` 支持按用户 ID 筛选。控制变量 `timeDimension` 和 `userId` 也加入 watch 依赖数组中，实现了搜索即自动刷新的效果。

### 渐变柱状图 (Bar) — SpaceRankAnalyze

展示 Top N 空间的使用量排行，使用 ECharts 的 `LinearGradient` 创建渐变柱体：

```typescript
itemStyle: {
  color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: '#F59E0B' },
    { offset: 1, color: '#D97706' },
  ]),
}
```

**权限控制**：该组件通过 `v-if="isAdmin"` 仅在当前用户角色为 `admin` 时渲染，因为空间使用排行涉及全局数据，属于管理功能。

Sources: [SpaceUsageAnalyze.vue](src/components/analyze/SpaceUsageAnalyze.vue#L67-L113), [SpaceCategoryAnalyze.vue](src/components/analyze/SpaceCategoryAnalyze.vue#L60-L133), [SpaceSizeAnalyze.vue](src/components/analyze/SpaceSizeAnalyze.vue#L62-L123), [SpaceUserAnalyze.vue](src/components/analyze/SpaceUserAnalyze.vue#L34-L131), [SpaceRankAnalyze.vue](src/components/analyze/SpaceRankAnalyze.vue#L58-L107)

## 统一的视觉语言系统

所有图表组件共享一套精心设计的视觉规范，确保整体风格的一致性。

### 一致的 Tooltip 样式

六个组件使用完全一致的 tooltip 配置：

```typescript
tooltip: {
  backgroundColor: 'rgba(255, 255, 255, 0.96)',
  borderColor: 'rgba(0, 0, 0, 0.06)',
  borderWidth: 1,
  borderRadius: 12,
  textStyle: { color: '#1A1714', fontFamily: FONTS, fontSize: 13 },
  extraCssText: 'backdrop-filter: blur(20px); box-shadow: 0 8px 32px rgba(0,0,0,0.08);',
}
```

其中 `extraCssText` 中的 `backdrop-filter: blur(20px)` 实现了毛玻璃效果，让 tooltip 浮在图表上方时仍能隐约透出底层内容。

### 统一的字体体系

```typescript
const FONTS = 'Geist, -apple-system, BlinkMacSystemFont, sans-serif'
const MONO = 'Geist Mono, monospace'  // 用于数字和统计
```

`FONTS` 用于所有文字元素（轴标签、图例、标题），`MONO` 用于数字显示（仪表盘数值、饼图中心总计），确保数字对齐整齐。

### 统一的动画效果

```typescript
animationDuration: 1200,    // 1.2 秒动画时长
animationEasing: 'cubicOut' // 缓出函数，视觉自然
```

`cubicOut` 缓动函数使动画在结束时逐渐减速，视觉上更加自然。

Sources: [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue#L19-L20), [SpaceUsageAnalyze.vue](src/components/analyze/SpaceUsageAnalyze.vue#L17-L18), [SpaceCategoryAnalyze.vue](src/components/analyze/SpaceCategoryAnalyze.vue#L18)

## 构建优化：ECharts 独立分包

在生产构建中，ECharts 及其插件被单独打包为一个独立的 chunk，这是通过 Vite 的 `manualChunks` 配置实现的：

```typescript
// vite.config.ts
build: {
  rollupOptions: {
    output: {
      manualChunks: {
        'echarts': ['echarts', 'echarts-wordcloud'],  // ECharts 独立分包
        'vue-vendor': ['vue', 'vue-router', 'pinia'],
        'antd': ['ant-design-vue', '@ant-design/icons-vue'],
      },
    },
  },
}
```

### 分包策略的分析

ECharts 核心库（~1MB min）和 `echarts-wordcloud` 的包体较大，如果与应用代码打包在一起会导致首屏 JS 体积过大。独立分包后：

- **缓存效率提升**：ECharts 包更新频率远低于业务代码，独立后可长期利用浏览器缓存
- **并行加载**：分包后可以与其他 chunk 并行下载
- **按需加载**：虽然目前是直接 import，但分包策略为未来的懒加载铺平了道路

### 注意事项

当前所有分析组件都在 script setup 中通过 `import 'echarts'` 导入 ECharts 核心，其中 `SpaceRankAnalyze` 和 `SpaceUserAnalyze` 更进一步使用了 `import * as echarts from 'echarts'`（为了使用 `echarts.graphic.LinearGradient`）。这意味着 ECharts 包会在页面初始化时同步加载，而不是在进入分析页面时按需加载。如果分析页面不是所有用户都会访问的入口页面，可以考虑将分析相关的路由配置为懒加载——实际上 `router/index.ts` 中已经做到了：

```typescript
component: () => import('@/pages/space/SpaceAnalyzePage.vue'),
```

路由级别的懒加载确保了 ECharts 代码仅在用户导航到 `/space_analyze` 时才开始加载。

Sources: [vite.config.ts](vite.config.ts#L18-L29), [router/index.ts](src/router/index.ts#L79-L83)

## 样式系统：CSS 变量驱动的卡片布局

分析图表共用的样式定义在 `analyze-chart.css` 中，完全基于 CSS 自定义属性（设计令牌）构建：

```css
.analyze-chart-card {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.analyze-chart-card .ant-card {
  background: var(--bezel-outer-bg) !important;
  border: 1px solid var(--bezel-outer-border) !important;
  border-radius: var(--bezel-outer-radius) !important;
  padding: var(--bezel-outer-padding) !important;
}
```

这种设计实现了 **bezel（边框）** 嵌套的视觉层次：外部 `ant-card` 使用 `--bezel-outer-*` 令牌，内部 `ant-card-head` 和 `ant-card-body` 使用 `--bezel-inner-*` 令牌，形成类似 macOS 控制中心的多层嵌套毛玻璃效果。

关键的弹性布局模式是让图表始终填满剩余空间：

```css
.analyze-chart-card .ant-card-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.analyze-chart-card .ant-card-body > div:not(.ant-empty) {
  flex: 1;
  min-height: 0;
}
```

这里的 `min-height: 0` 至关重要——在 flex 布局中，子项的默认 `min-height` 是 `auto`，这会导致内容溢出父容器。显式设置为 0 后，VChart 才能正确收缩到分配的空间内。

Sources: [analyze-chart.css](src/styles/analyze-chart.css#L1-L59), [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue#L82-L94)

## API 接口层分析

所有的空间分析 API 都定义在 `src/api/spaceAnalyzeController.ts` 中，这是通过 OpenAPI 自动生成的代码。六个接口遵循统一的模式：

| 接口函数 | HTTP 路径 | 请求体类型 | 响应体类型 |
|---|---|---|---|
| `getSpaceUsageAnalyzeUsingPost` | `/api/space/analyze/usage` | `SpaceUsageAnalyzeRequest` | `BaseResponseSpaceUsageAnalyzeResponse_` |
| `getSpaceCategoryAnalyzeUsingPost` | `/api/space/analyze/category` | `SpaceCategoryAnalyzeRequest` | `BaseResponseListSpaceCategoryAnalyzeResponse_` |
| `getSpaceTagAnalyzeUsingPost` | `/api/space/analyze/tag` | `SpaceTagAnalyzeRequest` | `BaseResponseListSpaceTagAnalyzeResponse_` |
| `getSpaceSizeAnalyzeUsingPost` | `/api/space/analyze/size` | `SpaceSizeAnalyzeRequest` | `BaseResponseListSpaceSizeAnalyzeResponse_` |
| `getSpaceUserAnalyzeUsingPost` | `/api/space/analyze/user` | `SpaceUserAnalyzeRequest` | `BaseResponseListSpaceUserAnalyzeResponse_` |
| `getSpaceRankAnalyzeUsingPost` | `/api/space/analyze/rank` | `SpaceRankAnalyzeRequest` | `BaseResponseListSpace_` |

只有 `getSpaceUsageAnalyzeUsingPost` 返回单一对象（`SpaceUsageAnalyzeResponse`），其他均为数组响应。而 `getSpaceRankAnalyzeUsingPost` 直接返回 `Space[]` 类型，复用空间实体而非定义独立的分析响应类型。

Sources: [spaceAnalyzeController.ts](src/api/spaceAnalyzeController.ts#L1-L94), [typings.d.ts](src/api/typings.d.ts#L482-L593)

## 组件数据流全景

以下是整个分析模块的数据流，从用户导航到 `/space_analyze` 开始，到图表渲染完成的完整链路：

```mermaid
sequenceDiagram
    participant User as 用户
    participant Router as Vue Router
    participant Page as SpaceAnalyzePage
    participant Tag as SpaceTagAnalyze
    participant API as spaceAnalyzeController
    participant Backend as 后端 API
    participant ECharts as ECharts 引擎

    User->>Router: 导航 /space_analyze?spaceId=1
    Router->>Page: 懒加载 SpaceAnalyzePage
    Page->>Tag: 传入 props { spaceId, queryAll, queryPublic }
    Tag->>Tag: watch 触发 fetchData (immediate)
    Tag->>API: getSpaceTagAnalyzeUsingPost({ spaceId, queryAll, queryPublic })
    API->>Backend: POST /api/space/analyze/tag
    Backend-->>API: { code:0, data: [{ tag:"风景", count:42 }, ...] }
    API-->>Tag: response
    Tag->>Tag: dataList.value = response.data
    Tag->>Tag: computed options 重新计算
    Tag->>ECharts: VChart 检测到 option 变化
    ECharts-->>User: 渲染词云图表
```

Sources: [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue#L1-L95), [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue#L33-L105)

## 最佳实践与注意事项

### echarts 导入方式的差异

项目中出现了两种 ECharts 导入方式，需要理解其差异：

| 导入方式 | 用途 | 影响 |
|---|---|---|
| `import 'echarts'` | 注册所有标准组件 | tree-shaking 后约 1MB，全量加载 |
| `import * as echarts from 'echarts'` | 访问 `echarts.graphic` API | 同上，额外可访问命名导出 |

`SpaceTagAnalyze`、`SpaceCategoryAnalyze`、`SpaceSizeAnalyze` 使用 `import 'echarts'`（仅注册副作用），而 `SpaceRankAnalyze` 和 `SpaceUserAnalyze` 使用 `import * as echarts from 'echarts'`（为了使用 `LinearGradient`）。如果未来需要缩减包体积，可以考虑从 `echarts` 中按需导入 `graphic` 模块而不是全量导入。

### 词云字体加载的注意事项

词云图表依赖客户端字体来渲染文字。如果使用了自定义字体（如项目中的 `Geist`），需要确保该字体已在应用中加载（通过 CSS `@font-face` 或系统字体回退）。如果字体未加载，词云中的文字可能显示为默认字体，影响视觉效果。

### 响应式布局的断点处理

`SpaceAnalyzePage` 的网格布局在移动端改为单列：

```css
.analyze-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
}

@media (max-width: 768px) {
  .analyze-grid {
    grid-template-columns: 1fr;
  }
}
```

配合 `VChart` 的 `autoresize` 属性，图表在切换列数时会自动适配，无需额外处理。

Sources: [SpaceRankAnalyze.vue](src/components/analyze/SpaceRankAnalyze.vue#L12), [SpaceUserAnalyze.vue](src/components/analyze/SpaceUserAnalyze.vue#L15), [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue#L88-L93)

## 在项目中的定位与延伸阅读

本页面涉及的内容与以下主题紧密相关：

- **数据获取**：图表组件使用的 API 层由 [OpenAPI 自动生成](24-openapi-zi-dong-sheng-cheng-ji-yu-atumijs-openapi-de-jie-kou-ceng-dai-ma-sheng-cheng) 提供，保证了接口类型与后端同步
- **HTTP 客户端**：请求重试、401 跳转等机制由 [HTTP 客户端封装](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) 统一处理
- **设计系统**：图表卡片使用的 CSS 变量（`--bezel-outer-*`、`--shadow-sm` 等）定义在 [设计令牌系统](23-she-ji-ling-pai-xi-tong-css-bian-liang-qu-dong-de-zhu-ti-yu-shi-jue-gui-fan) 中
- **构建优化**：ECharts 的独立分包策略在 [生产构建优化](25-sheng-chan-jian-zhu-you-hua-vite-fen-bao-ce-lue-vue-antd-echarts-fen-chi) 中有更详细的论述
- **分析维度概述**：本页聚焦于实现细节，而 [空间分析六大维度](20-kong-jian-fen-xi-liu-da-wei-du-shi-yong-liang-fen-lei-biao-qian-da-xiao-yong-hu-xing-wei-pai-xing) 从产品功能角度介绍了各维度的业务含义