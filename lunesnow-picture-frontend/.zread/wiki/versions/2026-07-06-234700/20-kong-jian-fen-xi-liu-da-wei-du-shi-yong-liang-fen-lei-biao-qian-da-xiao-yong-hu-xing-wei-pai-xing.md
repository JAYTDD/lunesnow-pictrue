空间分析模块是雪屿协作云图库的数据可视化核心，提供六个维度的量化洞察，帮助用户和管理者直观掌握空间中图片资源的分布状态与使用趋势。整个模块以 **SpaceAnalyzePage** 作为编排容器，通过统一的属性传递 (`spaceId`、`queryAll`、`queryPublic`) 驱动六个独立分析组件并行加载，形成一张"2 列 x 3 行"的数据仪表盘。

```mermaid
graph TB
    A[SpaceAnalyzePage] --> B[路由参数解析]
    B --> C1[spaceId]
    B --> C2[queryAll]
    B --> C3[queryPublic]

    A --> D1[SpaceUsageAnalyze]
    A --> D2[SpaceCategoryAnalyze]
    A --> D3[SpaceTagAnalyze]
    A --> D4[SpaceSizeAnalyze]
    A --> D5[SpaceUserAnalyze]
    A --> D6[SpaceRankAnalyze]

    D6 --> E{isAdmin?}
    E -->|是| F[渲染排行图表]
    E -->|否| G[隐藏]

    D1 --> H1[仪表盘组图]
    D2 --> H2[双轴柱状图]
    D3 --> H3[词云图]
    D4 --> H4[环形饼图]
    D5 --> H5[面积折线图]
    D6 --> H6[排行柱状图]
```

每个组件遵循相同的 **Props → Watch → Fetch → Render** 生命周期：接收三个布尔/数值型 props，通过 `watch` 监听 prop 变化自动触发 API 请求，数据到达后计算 ECharts 配置项（`computed`），最后渲染 `vue-echarts` 组件。Sources: [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue#L1-L95), [空间分析 API 层](src/api/spaceAnalyzeController.ts#L1-L94)

## 路由驱动的数据范围控制

分析范围由三个路由查询参数决定，它们定义了后端查询的 SQL 作用域：

| 参数 | 类型 | 含义 |
|------|------|------|
| `spaceId` | `number` | 指定单个空间的分析范围 |
| `queryAll` | `boolean` | 查询全部空间（超级管理员） |
| `queryPublic` | `boolean` | 查询公共图库 |

这三个参数从 `useRoute().query` 中解析，以计算属性形式注入每个子组件。组件的标题栏会根据参数动态切换显示为"全部空间"、"公共图库"或"空间 id：xxx"。值得注意的是，**排行分析组件（SpaceRankAnalyze）额外受权限控制**——只有 `userRole === 'admin'` 的用户才能看到，其余五个维度对所有已登录用户开放。Sources: [SpaceAnalyzePage.vue 模板](src/pages/space/SpaceAnalyzePage.vue#L3-L28), [SpaceAnalyzePage.vue 脚本](src/pages/space/SpaceAnalyzePage.vue#L46-L86)

## 维度一：空间使用分析（SpaceUsageAnalyze）

该维度回答最核心的问题：**"空间还能存多少？还剩多少配额？"** 后端返回的 `SpaceUsageAnalyzeResponse` 包含六个关键度量字段：

| 字段 | 类型 | 含义 |
|------|------|------|
| `usedSize` | `number` | 已使用存储容量（字节） |
| `maxSize` | `number` | 总存储容量上限（0 表示无限制） |
| `sizeUsageRatio` | `number` | 容量使用率（0~1） |
| `usedCount` | `number` | 已上传图片数量 |
| `maxCount` | `number` | 图片数量上限（0 表示无限制） |
| `countUsageRatio` | `number` | 数量使用率（0~1） |

前端用两个 **ECharts 仪表盘（Gauge）** 并排展示：左侧显示"容量使用率"，右侧显示"数量使用率"。关键设计细节是**无限制场景的处理**——当 `maxSize === 0` 或 `maxCount === 0` 时，仪表盘指针固定显示 "∞" 符号，数值区域定格在 100% 但不显示百分比，副标题标注 "xxx / 无限制" 的文案。仪表盘的视觉参数经过细致调校：起始角 200°、结束角 -20°，进度条宽度 18px，颜色使用琥珀色 `#F59E0B`，动画时长 1500ms 并启用 `valueAnimation` 让数字递增变化。Sources: [SpaceUsageAnalyze.vue](src/components/analyze/SpaceUsageAnalyze.vue#L1-L141), [SpaceUsageAnalyzeResponse 类型定义](src/api/typings.d.ts#L562-L568)

## 维度二：空间分类分析（SpaceCategoryAnalyze）

分类分析揭示图片在不同类别下的分布情况。后端返回 `SpaceCategoryAnalyzeResponse[]`，每条记录包含 `category`（分类名称）、`count`（该分类图片数量）、`totalSize`（该分类图片总字节数）。前端采用**双 Y 轴柱状图**——左轴表示图片数量，右轴表示图片总大小（单位 MB），两套柱状数据共享同一个分类 X 轴。颜色使用琥珀色系区分：数量柱为 `#F59E0B`，大小柱为 `#92400E`，柱状图顶部采用 6px 圆角处理。当无分类数据时，展示 Ant Design 的 `a-empty` 空状态组件。Sources: [SpaceCategoryAnalyze.vue](src/components/analyze/SpaceCategoryAnalyze.vue#L1-L135), [SpaceCategoryAnalyzeResponse 类型定义](src/api/typings.d.ts#L484-L488)

## 维度三：空间标签分析（SpaceTagAnalyze）

标签分析使用 **echarts-wordcloud** 插件实现词云可视化。后端返回 `SpaceTagAnalyzeResponse[]`，每条记录包含 `tag`（标签名）和 `count`（该标签出现次数）。数据处理流程：

1. 将后端数组映射为词云所需的 `{name, value}` 格式
2. 根据最大 count 值计算词云的字体大小范围（14px ~ 48px）
3. 随机从 8 色调色板 `AMBER_PALETTE` 中为每个标签分配颜色
4. 配置 `shape: 'circle'` 使词云呈圆形排列

词云的交互增强包括：`rotationRange: [-30, 30]` 允许标签轻微旋转增强视觉动感，`emphasis` 配置阴影效果提升悬停时的层次感，`gridSize: 6` 控制标签间距避免过度重叠。Sources: [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue#L1-L107), [SpaceTagAnalyzeResponse 类型定义](src/api/typings.d.ts#L533-L536)

## 维度四：图片大小分段分析（SpaceSizeAnalyze）

大小分析采用**环形饼图（Donut Chart）**，将图片按文件大小范围分段统计。后端返回 `SpaceSizeAnalyzeResponse[]`，每条记录包含 `sizeRange`（大小范围描述，如 "0~100KB"、"100KB~1MB" 等）和 `count`（该范围内的图片数）。前端将数据直接映射为饼图的 `{name, value}` 数据项，使用 5 色调色板梯度渐变。

环形饼图的中心区域添加了两层文本图形（`graphic` 配置）：上层以 28px 粗体显示图片总数，下层以 13px 灰色标注"张图片"字样。饼图采用 `padAngle: 2` 在每个扇区之间保留 2px 间距，`borderColor: '#fff'` 白色描边增强扇区分离感。百分比的显示通过 tooltip 的 `{d}%` 格式化实现。Sources: [SpaceSizeAnalyze.vue](src/components/analyze/SpaceSizeAnalyze.vue#L1-L125), [SpaceSizeAnalyzeResponse 类型定义](src/api/typings.d.ts#L528-L531)

## 维度五：用户上传行为分析（SpaceUserAnalyze）

用户行为分析追踪特定用户在特定时间维度上的上传趋势。该维度最独特之处在于**交互式工具栏**——组件顶部提供了两个控制元素：

- **时间粒度选择器**：使用 Ant Design 的 `a-segmented` 分段控件，支持"日"、"周"、"月"三种粒度切换
- **用户搜索框**：允许按用户 ID 精确过滤，搜索后重新发起查询

后端请求 `SpaceUserAnalyzeRequest` 额外包含 `timeDimension`（时间维度）和 `userId`（用户 ID）两个字段。前端使用**带有渐变填充的面积折线图**：X 轴为时间周期，Y 轴为上传数量。折线图采用 `smooth: true` 平滑曲线，`symbol: 'circle'` 圆形标记点，`symbolSize: 6` 适度大小。面积填充使用 `echarts.graphic.LinearGradient` 实现从琥珀色 25% 不透明度到底部 2% 的渐变，营造轻盈的呼吸感。

`watch` 监听器同时跟踪 `timeDimension.value` 和 `userId.value` 的变化，确保任何交互操作都即时触发数据刷新。Sources: [SpaceUserAnalyze.vue](src/components/analyze/SpaceUserAnalyze.vue#L1-L141), [SpaceUserAnalyzeRequest 类型定义](src/api/typings.d.ts#L587-L592)

## 维度六：空间使用排行分析（SpaceRankAnalyze）

排行分析展示**存储用量最高的 Top N 空间**。区别于其他五个维度使用 props 透传的范围参数，排行组件固定请求 `topN: 10`，且**仅在管理员角色下可见**。后端返回 `Space[]` 对象列表（而非专门的排行响应类型），前端提取 `spaceName` 和 `totalSize` 字段，将 `totalSize` 转换为 MB 单位后绘制柱状图。

柱状图的视觉亮点是**渐变色柱身**——使用 `LinearGradient` 从上到下由 `#F59E0B` 渐变至 `#D97706`。当空间名称超过 5 个时，X 轴标签自动旋转 20° 避免文字重叠。排行分析不需要 `queryAll` / `queryPublic` / `spaceId` 参数，因为它本身就是全局维度——但组件仍然接收这些 props 仅用于触发 `watch` 更新。Sources: [SpaceRankAnalyze.vue](src/components/analyze/SpaceRankAnalyze.vue#L1-L109), [SpaceRankAnalyzeRequest 类型定义](src/api/typings.d.ts#L516-L518)

## 统一的设计系统

六个分析组件共享一套设计规范，通过 `analyze-chart.css` 全局样式文件实现一致性：

| 设计维度 | 规范 |
|---------|------|
| 卡片容器 | `height: 100%` 撑满网格单元格，使用设计令牌变量控制背景、边框、圆角 |
| 卡片头部 | 独立背景色与内阴影（`bezel-inner-shadow`），底部边框分隔 |
| 卡片正文 | flex 布局 `flex: 1; min-height: 0` 确保图表自适应高度 |
| 空状态 | 居中 `flex` 布局，垂直水平居中 |
| 字体 | 图表统一使用 `Geist` 字体族，数字使用 `Geist Mono` 等宽字体 |

所有组件的 tooltip 样式完全一致：白色半透明背景带 `backdrop-filter: blur(20px)` 毛玻璃效果，12px 圆角，深色文字。这种一致性降低了用户的认知负担——无论切换到哪个维度，交互反馈的视觉语言始终如一。Sources: [analyze-chart.css](src/styles/analyze-chart.css#L1-L59), [SpaceAnalyzePage.vue 样式](src/pages/space/SpaceAnalyzePage.vue#L87-L95)

## 架构模式总结

从更宏观的视角审视，空间分析模块体现了三种可复用的架构模式：

**模式一：容器-组件分离。** `SpaceAnalyzePage` 作为容器层负责路由解析和权限判断，六个分析组件作为纯展示层只接收 props 并渲染。这种分离让每个组件可以在其他页面独立复用，例如在后台管理中嵌入特定维度的分析卡片。

**模式二：声明式数据流。** 组件通过 watch + computed 的组合实现响应式数据流——`watch` 监听 prop 变化异步获取数据，`computed` 将原始数据同步转化为 ECharts 配置项。这种模式避免了手动管理 loading / error / data 状态的复杂性。

**模式三：图表类型与维度的最优匹配。** 每个维度选择了最适合其数据特征的图表类型——用量用仪表盘（比例感最强），分类用柱状图（类别对比清晰），标签用词云（分布感知直观），大小用饼图（构成关系明了），行为用折线图（趋势一目了然），排行用柱状图（排序对比明确）。

## 进阶阅读

下一篇文章 [ECharts 集成与词云图表：vue-echarts + echarts-wordcloud 应用](21-echarts-ji-cheng-yu-ci-yun-tu-biao-vue-echarts-echarts-wordcloud-ying-yong) 将深入词云图的技术细节与 vue-echarts 的集成方案。如果您对空间系统的整体架构感兴趣，推荐先阅读 [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan) 了解排行组件仅对管理员可见的权限机制。