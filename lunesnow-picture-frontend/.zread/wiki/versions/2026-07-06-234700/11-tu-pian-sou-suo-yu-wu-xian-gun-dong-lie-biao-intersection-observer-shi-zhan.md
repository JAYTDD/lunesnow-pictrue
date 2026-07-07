本项目实现了一套**搜索驱动 + 无限滚动 + 虚拟化渲染**的图片浏览体系，覆盖从首页全局浏览到空间内条件检索的全场景。核心由三层构成：底层的 `useInfiniteScroll` composable 封装 Intersection Observer 的自动加载逻辑，中层的 `PictureList` 组件通过 `@tanstack/vue-virtual` 实现窗口级虚拟滚动以保障大规模图片渲染性能，上层的页面（HomePage / SpaceDetailPage）组合搜索表单与列表完成完整的交互闭环。此外还提供以图搜图（`SearchPicturePage`）和按颜色搜索等特殊检索路径。

Sources: [useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L1-L117), [PictureList.vue](src/components/picture/PictureList.vue#L1-L516), [pictureListVirtual.ts](src/components/picture/pictureListVirtual.ts#L1-L50)

## 架构总览：三层响应式数据流

```mermaid
flowchart TD
    subgraph "Page Layer"
        HP[HomePage]
        SDP[SpaceDetailPage]
        SPP[SearchPicturePage]
    end
    
    subgraph "Component Layer"
        PSF[PictureSearchForm<br/>搜索表单 + 防抖]
        PL[PictureList<br/>虚拟滚动渲染]
        BEP[BatchEditPictureModal]
    end
    
    subgraph "Composable / Utility"
        IS[useInfiniteScroll<br/>Intersection Observer]
        PV[pictureListVirtual.ts<br/>列数计算 + 行高估算]
    end
    
    subgraph "API Layer"
        API_P[listPictureVoByPageUsingPost]
        API_Color[searchPictureByColorUsingPost]
        API_Search[searchPictureByPictureUsingPost]
        API_Tag[listPictureTagCategoryUsingGet]
    end
    
    HP --> PSF
    HP --> PL
    HP --> IS
    SDP --> PSF
    SDP --> PL
    SDP --> IS
    SDP --> API_Color
    
    IS --> PL
    PV --> PL
    
    PSF --> API_Tag
    PSF --> API_P
    
    SPP --> API_Search
    
    PL --> API_P
    PL --> BEP
```

数据流向遵循**搜索触发 → 参数构建 → 接口请求 → 数据追加 → 虚拟渲染**的单向链。搜索表单或分类标签变更时，重置分页索引后重新请求第一页，同时 `useInfiniteScroll` 的 `reset()` 方法将 finished 标志清空、重建 Observer；用户滚动至底部触发 `loadMore`，请求下一页数据追加到列表末尾。PictureList 内部通过 `@tanstack/vue-virtual` 的 `useWindowVirtualizer` 仅渲染可视区域内的行，每行为一网格行（多张图片），未进入可视区的行通过 `translateY` 定位留空，DOM 节点数始终与可视行数成正比，与总数据量解耦。

Sources: [HomePage.vue](src/pages/HomePage.vue#L38-L97), [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L97-L190)

## 核心组件一：useInfiniteScroll — 工业级 Intersection Observer 封装

`useInfiniteScroll` 是整个无限加载的**核心基础设施**，它不依赖任何第三方库，纯手写 Intersection Observer 并处理了多个真实边界场景。其接口设计反映了对生产环境的深度思考：

```typescript
export function useInfiniteScroll(
  loadMore: () => Promise<boolean>,   // 加载函数，返回 boolean 表示是否还有更多数据
  dataList: Ref<unknown[]>,           // 响应式数据列表，用于监听长度变化
  options?: InfiniteScrollOptions,    // 配置：threshold（提前量）和 cooldownMs（冷却时长）
)
```

### 冷却机制（Cooldown）的演化

初始版本的冷却在每次加载完成后固定时长拦截，导致快速滚动时用户明明有更多数据却被强制等待。修复后采用 **"仅数据实际增长才冷却"** 策略：记录加载前后的 `dataList.length`，只有当长度确实增加时才启动冷却计时器，否则允许连续触发。这一改动解决了"用户快速滚到底部 → 数据尚未追加 → 冷却却已激活 → 用户空转等待"的体验断层。

Sources: [useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L30-L47)

### 数据重置检测

当用户执行搜索时，搜索结果返回新列表，此时 `dataList` 长度可能从较大值骤变为较小值（如 200 → 0）。`useInfiniteScroll` 通过 `watch(dataList.value.length)` 监控长度变化：

- **长度归零**（newLen === 0）：说明执行了全新搜索，强制重置 `finished = false` 并重建 Observer。
- **长度大幅减少**（lastLen > 0 && newLen < lastLen）：说明执行了筛选或搜索，同样重置。
- **长度增长**：正常追加模式，仅更新 `lastLength` 记录。

这里有一个关键的异步时序处理：重置 Observer 必须在 DOM 更新后执行，因此使用 `setTimeout(() => createObserver(), 0)` 而非 `nextTick`，确保 `loadMoreRef` 引用元素已渲染到 DOM 中。

Sources: [useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L72-L88)

### Observer 生命周期

| 阶段 | 行为 |
|------|------|
| `onMounted` | 记录当前列表长度、创建 Observer 绑定到 `loadMoreRef` |
| `onUnmounted` | 断开 Observer、清除冷却计时器、标记 mounted = false |
| 每次交叉 | 检查 loadingMore / finished / inCooldown 三个屏障 → 执行 loadMore → 根据结果更新 finished |
| 数据重置 | watch 检测长度突变 → 重置 finished + 重建 Observer |
| 手动 reset | 暴露给外部页面（如搜索重置时），清空所有状态并重建 |

### 三个状态输出

```typescript
return { loadMoreRef, loadingMore, finished, reset }
```

- **loadMoreRef**：模板中绑定到触发元素的 `ref`，Observer 自动观察此元素是否进入可视区。
- **loadingMore**：加载中标志，模板可结合 `<a-spin>` 展示加载指示器。
- **finished**：所有数据加载完毕，模板显示"已加载全部"。
- **reset**：暴露给页面的手动重置函数，搜索或切换分类时调用。

Sources: [useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L99-L117)

## 核心组件二：PictureList — 窗口级虚拟滚动渲染

PictureList 是图片展示的**渲染引擎**，它解决了两个核心问题：**大规模列表的 DOM 性能** 和 **响应式网格布局**。

### 按行虚拟化的架构设计

不同于常见的"每个 item 一个虚拟节点"，PictureList 采用**按行分组虚拟化**：

```mermaid
flowchart LR
    subgraph "Data Flow"
        A["props.dataList<br/>(PictureVO[])"] 
        B["groupPicturesByRow()<br/>按列数分组成行"]
        C["useWindowVirtualizer<br/>仅渲染可视行"]
        D["CSS Grid 渲染每行内的图片"]
    end
    A --> B --> C --> D
    
    subgraph "Responsive Layout"
        E["ResizeObserver<br/>监听容器宽度"]
        F["resolvePictureListColumnCount()<br/>宽度→列数映射"]
        G["estimatePictureRowHeight()<br/>4:3封面+信息区+操作区"]
    end
    E --> F --> G
    G --> C
```

每行作为一个虚拟化单元，行内使用 CSS Grid 多列布局。这样做的优势：

1. **减少虚拟化节点数**：200 张图片 4 列布局只需 50 个虚拟行，大幅降低 `useWindowVirtualizer` 的坐标计算量。
2. **CSS Grid 原生响应**：通过 CSS 变量 `--picture-columns` 和 `--picture-gap` 控制每行内的列数和间距，无需 JavaScript 干预。
3. **图片加载后自动修正行高**：图片实际尺寸可能与估算的 4:3 比例不符，`handleImgLoad` 中调用 `scheduleMeasure()` 触发虚拟器重测。

Sources: [PictureList.vue](src/components/picture/PictureList.vue#L30-L95), [pictureListVirtual.ts](src/components/picture/pictureListVirtual.ts#L1-L50)

### 响应式断点映射

`resolvePictureListColumnCount` 函数定义了容器宽度到列数的映射：

```typescript
宽度 ≤ 480px  → 1 列
宽度 ≤ 768px  → 2 列
宽度 ≤ 1200px → 3 列
宽度 > 1200px → 4 列
```

卡片间距也区分移动端（12px）和桌面端（20px），移动端更紧凑。单行高度估算公式为 `(列宽 × 3/4) + 104px（信息区）+ 操作区高度（可选）`，最小值 220px。这一估算值传递给 `useWindowVirtualizer` 的 `estimateSize` 选项，用于确定滚动条的精确高度和可视区计算。

Sources: [pictureListVirtual.ts](src/components/picture/pictureListVirtual.ts#L1-L50)

### 图片加载状态管理

PictureList 内部维护了两个 `Set` 用于追踪每张图片的加载状态：

- **imgErrors**：图片加载失败的 ID 集合，失败时显示 fallback 图标。
- **loadedImages**：图片加载成功的 ID 集合，成功时为 `<img>` 添加 `img-loaded` 类触发淡入动画。

当 `dataList` 变化时，`pruneImageState()` 会清理已不在列表中图片的状态记录，避免内存泄漏。这里使用 `triggerRef` 强制触发 `ref<Set>` 的响应式更新（因为 `Set` 的增删操作不会触发 Vue 的响应式系统）。

Sources: [PictureList.vue](src/components/picture/PictureList.vue#L200-L220)

### 性能优化细节

| 优化措施 | 实现方式 | 效果 |
|----------|----------|------|
| 聚合 measure | `scheduleMeasure()` 使用 `pendingMeasure` 标志合并多次触发 | 批量图片加载时避免频繁重测布局 |
| 图片淡入 | `img-loaded` 类控制 `opacity: 0 → 1` | 避免图片逐个闪现造成的视觉抖动 |
| 图片加载后重测 | `handleImgLoad()` 调用 `scheduleMeasure()` | 修正估算行高与真实行高的偏差 |
| 骨架屏 | 首次加载时渲染 20 个 `<a-skeleton-image>` | 减少白屏时间，提升感知性能 |
| ResizeObserver | 监听容器宽度变化动态调整列数 | 浏览器窗口缩放时自动重排 |

Sources: [PictureList.vue](src/components/picture/PictureList.vue#L220-L280)

## 搜索集成：从关键词到颜色

### 文本搜索与防抖

`PictureSearchForm` 是一个独立的搜索表单组件，封装了关键词、分类、标签、日期范围、名称、简介、尺寸、格式等 10 个筛选条件。其中关键词输入框使用 300ms 防抖自动触发搜索，用户停止输入 300ms 后自动提交。其他条件变更时通过 `@finish` 事件手动触发。

搜索表单不直接发起 API 调用，而是通过 `onSearch` 回调将 `searchParams` 传递给父页面（HomePage 或 SpaceDetailPage），由父页面统一构建请求参数并调用 `listPictureVoByPageUsingPost`。

Sources: [PictureSearchForm.vue](src/components/picture/PictureSearchForm.vue#L1-L200)

### 按颜色搜索

SpaceDetailPage 集成了 `vue3-colorpicker` 的颜色选择器，选中颜色后调用 `searchPictureByColorUsingPost` 接口。这一搜索模式**不使用分页**，后端返回匹配该主色调的所有图片列表。因此 SpaceDetailPage 中的颜色搜索直接替换整个 `dataList`，并将 `total` 设为返回数组长度，同时调用 `resetInfinite()` 禁用无限滚动（因为一次性加载全部结果）。

Sources: [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L203-L220)

### 以图搜图

`SearchPicturePage` 实现了独立的"以图搜图"功能，通过 URL 参数 `pictureId` 获取源图片，调用 `searchPictureByPictureUsingPost` 接口进行内容相似度匹配。该页面不使用无限滚动，结果一次性渲染在 `<a-list>` 网格中。这种设计合理——以图搜图的结果通常较少（几十条），无需分页或虚拟化。

Sources: [SearchPicturePage.vue](src/pages/picture/SearchPicturePage.vue#L1-L144)

## 分类与标签筛选的交互模式

HomePage 在搜索栏下方提供分类 Tab 和标签多选功能，其交互模式值得关注：

1. **分类**：使用 `<a-tabs>` 实现单选的 Tab 切换，选中时触发 `doSearch()`。
2. **标签**：使用 `<a-checkable-tag>` 数组实现多选，每个标签独立开关。
3. **参数构建**：`buildParams()` 函数动态组合 `searchParams`、`selectedCategory` 和 `selectedTagList`，最终生成 `PictureQueryRequest`。
4. **选项预加载**：`getTagCategoryOptions()` 在 `onMounted` 时通过 `listPictureTagCategoryUsingGet` 获取全部可选的分类和标签列表。

这种模式保证了分类和标签的选项来自后端数据库的已有数据，避免用户搜索不存在的分类。

Sources: [HomePage.vue](src/pages/HomePage.vue#L30-L80)

## 测试策略：Mock 虚拟化与 ResizeObserver

PictureList 的单元测试展示了如何测试虚拟滚动组件：由于 `@tanstack/vue-virtual` 依赖 `window.innerHeight` 和 `scrollY` 等 jsdom 不提供的属性，测试采用完整 Mock 策略：

```typescript
vi.mock('@tanstack/vue-virtual', () => ({
  useWindowVirtualizer: vi.fn(() => ref({
    getTotalSize: () => 10000,
    getVirtualItems: () => mockVirtualItems.value,  // 返回 3 个虚拟行
    measure: vi.fn(),
  })),
}))
```

通过 `triggerResize` 模拟 ResizeObserver 的回调，改变容器宽度测试响应式列数切换。测试验证了两个核心行为：

1. **虚拟裁剪正确**：200 张图片仅渲染 12 个卡片（3 行 × 4 列），而非渲染全部 200 个 DOM 节点。
2. **响应式切换有效**：容器宽度 700px 时，CSS 变量 `--picture-columns` 自动切换为 2，卡片点击跳转交互正常。

Sources: [PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L1-L143)

## 实战要点总结

```mermaid
flowchart TD
    subgraph "常见陷阱与解决方案"
        A["快速滚动时加载被跳过"] --> A1["Cooldown 机制：<br/>仅数据增长时冷却，<br/>而非每次加载后固定冷却"]
        B["搜索后无限滚动失效"] --> B1["watch 检测长度归零/锐减<br/>→ 重置 finished + 重建 Observer"]
        C["图片加载后行高偏移"] --> C1["handleImgLoad 触发<br/>scheduleMeasure()<br/>虚拟器重算滚动高度"]
        D["容器宽度变化后布局错乱"] --> D1["ResizeObserver +<br/>scheduleMeasure<br/>列数与间距动态重算"]
        E["Set 响应式失效"] --> E1["使用 triggerRef 强制触发<br/>Set 的增删操作"]
    end
```

这套体系的关键设计哲学是**数据层与渲染层解耦**：`useInfiniteScroll` 只关心"何时触发加载"和"何时停止加载"，不关心数据如何渲染；`PictureList` 只关心"如何高效渲染图片"，不关心数据从何而来；页面层负责将两者组合，并通过搜索表单提供用户交互入口。三层各司其职，使得单独替换任意一层（如将列表替换为瀑布流布局）都不会影响其他层的逻辑。

建议读者继续阅读 [批量编辑图片：分类、标签与命名规则统一修改](12-pi-liang-bian-ji-tu-pian-fen-lei-biao-qian-yu-ming-ming-gui-ze-tong-xiu-gai) 了解图片列表选中后如何进行批量操作，或阅读 [图片上传三种模式：单文件、批量文件与 URL 上传](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan) 了解图片数据进入系统的完整链路。