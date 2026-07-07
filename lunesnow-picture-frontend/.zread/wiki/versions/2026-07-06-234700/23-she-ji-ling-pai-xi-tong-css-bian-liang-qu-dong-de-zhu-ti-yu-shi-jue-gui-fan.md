设计令牌（Design Tokens）是连接设计与工程的桥梁——它将视觉设计规范抽象为可编程的命名变量，确保整个前端应用的视觉一致性不再依赖"肉眼对齐"或"手动调色"。在本项目中，设计令牌系统以 **CSS 自定义属性（Custom Properties）** 的形式定义在 `:root` 上，覆盖色彩、字体、间距、圆角、阴影、动效等全部视觉维度，并结合 **Ant Design Vue 的 JS Token 主题系统**，形成一套"CSS 变量驱动 + 组件库适配"的双层架构。

Sources: [design-tokens.css](src/styles/design-tokens.css#L1-L108) | [antd-overrides.css](src/styles/antd-overrides.css#L1-L697)

---

## 系统架构：令牌定义层 → 组件覆盖层 → 页面消费层

```mermaid
flowchart LR
    A["design-tokens.css<br/>令牌定义层"] -->|":root 上的 CSS 变量"| B["antd-overrides.css<br/>组件覆盖层"]
    A -->|"消费 CSS 变量"| C["page-overrides.css<br/>页面布局层"]
    A -->|"消费 CSS 变量"| D["analyze-chart.css<br/>分析图表层"]
    
    E["App.vue<br/>Antd JS Token"] -->|"ant-design-vue 原生主题"| F["Ant Design 组件"]
    B -->|"!important 覆盖"| F
    
    G["main.ts<br/>导入顺序控制"] -->|"先 design-tokens → 后 antd-overrides"| A
    G --> B
```

**核心原则**：`design-tokens.css` 是唯一的真源（Single Source of Truth）。所有组件的视觉表现都通过引用这些变量来实现，而非硬编码值。当需要调整品牌色或圆角风格时，只需修改 `design-tokens.css` 中的变量值，即可全局生效。

Sources: [main.ts](src/main.ts#L1-L24) | [App.vue](src/App.vue#L1-L34)

---

## 令牌全景：十一大维度

设计令牌系统涵盖 11 个语义类别，每个类别服务于特定的视觉决策场景：

| 维度 | 变量前缀 | 典型数量 | 设计意图 |
|------|----------|----------|----------|
| 色彩画布与表面 | `--color-bg-*` | 4 层 | 构建视觉层级：画布 → 表面 → 浮层 → 弱化填充 |
| 色彩文本 | `--color-text-*` | 4 级 | 信息层级：主要 → 次要 → 辅助 → 反白 |
| 色彩强调与语义 | `--color-accent-*` | 6 个 | 交互反馈：强调色及其悬停/激活/背景状态 |
| 色彩状态 | `--color-error-*` 等 | 6 个 | 错误/成功/警告语义色及其背景 |
| 字体家族 | `--font-*` | 2 组 | Grotesk 风格无衬线体 + 等宽体 |
| 圆角 | `--radius-*` | 7 级 | 夸张方形圆角（Squircle），最大 9999px 为药丸形 |
| 阴影 | `--shadow-*` | 7 级 | 极淡漫反射阴影，配合内发光 |
| 双层边框架构 | `--bezel-*` | 6 个 | 独特的"内嵌卡片"视觉效果 |
| 动效节奏 | `--ease-*` / `--transition-*` | 7 个 | Spring 物理缓动曲线 |
| 间距 | `--spacing-*` | 8 级 | 宏白空间系统，最大 160px |
| 字号 | `--text-*` | 10 级 | 从 11px 到响应式 clamp(48px, 6vw, 72px) |

每一类都在 `design-tokens.css` 中有清晰的注释分区，用 `/* ── N. Category Name ── */` 分隔，便于快速定位和增删。

Sources: [design-tokens.css](src/styles/design-tokens.css#L1-L108)

---

## 色彩系统：暖调单色极简主义

项目采用**高对比单色调色板**，以 `#18181B`（Charcoal Ink）作为核心色彩锚点，搭配 `#FDFBF7`（Warm Cream）画布底色，营造出接近 Gallery White 的温暖质感。关键设计决策：

- **杜绝纯黑**：文本色 `--color-text-primary` 为 `#18181B`（Zinc-950），而非 `#000000`，在亮色背景下更柔和耐读。
- **强调色复用文本色**：`--color-accent: #18181B`，即强调色与主要文本色相同。这是一种高级视觉手法——用"黑色"本身作为品牌色，传递极简、自信的设计语言。
- **三层边框系统**：`--color-border` → `--color-border-subtle` → `--color-border-strong`，分别对应组件外框、装饰性分隔、强调边界。
- **语义色保留信号强度**：错误 `#EF4444`、成功 `#10B981`、警告 `#F59E0B`，均为高饱和度色，确保在单色基调中仍能传递明确的状态信息。

```css
/* 色彩层级的实际应用：左侧栏菜单项 */
#globalSider :deep(.ant-menu-item) {
  color: var(--color-text-secondary); /* Zinc-500: #71717A — 次要文本 */
}
#globalSider :deep(.ant-menu-item-selected) {
  background: var(--color-accent-bg);  /* 4% 透明度黑色填充 */
  color: var(--color-accent);          /* #18181B */
}
```

Sources: [design-tokens.css](src/styles/design-tokens.css#L8-L34) | [GlobalSider.vue](src/components/layout/GlobalSider.vue#L107-L115)

---

## 双层边框架构（Double-Bezel / Doppelrand）

这是本项目最独特的设计模式——一种**卡片嵌套结构**，在视觉上产生"画框中的画框"效果：

```css
/* design-tokens.css 中的定义 */
--bezel-outer-bg: rgba(24, 24, 27, 0.02);
--bezel-outer-border: rgba(24, 24, 27, 0.06);
--bezel-outer-radius: var(--radius-xl);     /* 32px */
--bezel-outer-padding: 8px;
--bezel-inner-radius: calc(var(--radius-xl) - 8px);  /* 24px */
--bezel-inner-bg: var(--color-bg-surface);  /* #FFFFFF */
--bezel-inner-shadow: inset 0 1px 1px rgba(255,255,255,0.6), 0 1px 2px rgba(24,24,27,0.02);
```

**工作原理**：外层容器（如 `ant-card`）被整体包裹在一个 8px 内边距的"外框"中，外框有微弱的背景色和边框；内层实际内容（`ant-card-head` + `ant-card-body`）则渲染在纯白表面上，并带有内阴影。这种结构模拟了实体卡片嵌入卡槽的物理质感。

```mermaid
flowchart LR
    subgraph "Double-Bezel Card"
        A["--bezel-outer-bg<br/>外框背景（2% 黑）"]
        B["--bezel-outer-border<br/>外框边框（6% 黑）"]
        C["--bezel-outer-padding: 8px"]
        D["--bezel-inner-bg: #FFFFFF<br/>内层纯白表面"]
        E["--bezel-inner-shadow<br/>内阴影营造嵌入感"]
    end
    
    A --> C --> D
    B --> C
    D --> E
```

这一架构在 `antd-overrides.css` 中被应用到 `.ant-card`、`.ant-modal-content` 和 `.ant-modal-header/body/footer` 中，同时在 `analyze-chart.css` 中被图表卡片复用。

Sources: [design-tokens.css](src/styles/design-tokens.css#L62-L72) | [antd-overrides.css](src/styles/antd-overrides.css#L273-L323) | [analyze-chart.css](src/styles/analyze-chart.css#L1-L59)

---

## 排版系统：Grotesk 几何感字体 + 响应式字阶

字体家族选择 `'Geist'`（Vercel 出品的几何无衬线体）作为首选，降级方案为 `'Outfit'` 和 `'Cabinet Grotesk'`，全程保持 Grotesk 风格的几何美感。等宽字体用于数字统计（如进度百分比、统计数值），确保 `tabular-nums` 对齐。

字号系统从 11px（辅助标注）到 `clamp(48px, 6vw, 72px)` 的大标题，中间包含 10 个阶梯。值得注意的是，字号没有使用传统的 `rem`/`em` 相对单位，而是采用了 **px 与 clamp() 混合策略**——10 级字号中仅有最大的 `--text-4xl` 使用了响应式 `clamp()`，其余均为固定 px 值。这意味着小字号到中字号在不同屏幕尺寸下保持绝对尺寸稳定，仅巨型标题做流式缩放。

排版在 Ant Design 组件中的体现：
```css
/* antd-overrides.css — 全局 h2 覆盖 */
h2 {
  font-size: clamp(24px, 4vw, 48px);
  font-weight: 800;
  letter-spacing: -0.05em;  /* 紧密字间距 */
  line-height: 1.05;
}
```

Sources: [design-tokens.css](src/styles/design-tokens.css#L36-L40) | [design-tokens.css](src/styles/design-tokens.css#L95-L106) | [antd-overrides.css](src/styles/antd-overrides.css#L37-L42)

---

## 动效系统：Spring 物理缓动

与传统 CSS 缓动函数不同，项目采用自定义 `cubic-bezier` 模拟 Spring 物理弹性：

```css
--ease-spring: cubic-bezier(0.32, 0.72, 0, 1);   /* 弹簧缓出 */
--ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);  /* 指数缓出 */

--transition-fast: 200ms var(--ease-spring);
--transition-normal: 400ms var(--ease-spring);
--transition-slow: 700ms var(--ease-spring);
--transition-float: 800ms var(--ease-spring);
```

`--ease-spring` 曲线的特征：起始稍慢（0.32 初始速度）、中间加速（0.72 控制点）、末尾快速减速至停（0→1）。相比标准 `ease-out`，它的"弹性感"更微妙——不会像真实物理弹簧那样过冲回弹，但保持了弹簧的前快后慢的加速节奏。所有过渡时间统一在 200ms–800ms 之间，对应从微交互（如标签悬停）到大幅面动画（如卡片浮起）的不同场景。

实际组件中的应用示例：
```css
/* 卡片的悬停动效 */
.ant-card {
  transition: transform var(--transition-slow), box-shadow var(--transition-slow);
}
.ant-card-hoverable:hover {
  transform: translateY(-4px);
  box-shadow: var(--shadow-float);
}
.ant-card-hoverable:active {
  transform: translateY(-1px) scale(0.98);
}
```

Sources: [design-tokens.css](src/styles/design-tokens.css#L78-L86) | [antd-overrides.css](src/styles/antd-overrides.css#L275-L281)

---

## 与 Ant Design Vue JS Token 的双层配合

项目在 `App.vue` 中另有一套 Ant Design Vue 的 JavaScript 主题配置：

```typescript
const antTheme = {
  token: {
    colorPrimary: '#D97706',     // 琥珀色 — 与 CSS 变量的黑灰调不同
    fontFamily: "'Geist', ...",
    borderRadius: 12,
    colorBgContainer: '#FFFFFF',
    colorBgLayout: '#F4F4F5',
    colorBorder: '#E4E4E7',
    controlHeight: 40,
  },
};
```

这套 JS Token 与 CSS 变量存在**有意的不一致**：`colorPrimary` 设为琥珀色 `#D97706`，而 CSS 强调色 `--color-accent` 为 `#18181B`。这是因为 JS Token 仅影响 Ant Design 组件内部（如 Button 的 primary 背景、Tabs 的激活色），而 CSS 变量控制的是整个覆盖层的全局视觉。这种**双层分离**的设计意图在于：

1. **JS Token 层**：保留 Ant Design 组件库的"原生色彩逻辑"，比如 Button 的 hover/active 状态会自动根据 `colorPrimary` 计算明暗变化。
2. **CSS 变量层**：通过 `!important` 覆盖将组件视觉拉回到项目的设计语言中——比如将所有按钮圆角强制设为 `--radius-pill`（9999px 药丸形），覆盖 Antd 默认的 `borderRadius: 12`。

```css
/* CSS 变量覆盖优先级高于 JS Token */
.ant-btn {
  border-radius: var(--radius-pill) !important;  /* 9999px 覆盖 12px */
}
```

这种"先由 JS Token 提供基础计算，再由 CSS 变量做视觉层强制覆盖"的双层策略，既利用了 Ant Design 的组件状态自动计算能力，又确保最终视觉符合项目规范。

Sources: [App.vue](src/App.vue#L11-L27) | [antd-overrides.css](src/styles/antd-overrides.css#L58-L72)

---

## CSS 导入顺序与层叠策略

`main.ts` 中样式文件的导入顺序经过精心编排：

```typescript
// 1. Ant Design 官方重置样式
import 'ant-design-vue/dist/reset.css'
// 2. 项目的设计令牌定义
import '@/styles/design-tokens.css'
// 3. 组件覆盖（依赖令牌已就绪）
import '@/styles/antd-overrides.css'
// 4. 页面级布局覆盖
import '@/styles/page-overrides.css'
```

**层叠优先级规则**：CSS 自定义属性本身不参与层叠优先级计算，但引用变量的选择器优先级由选择器本身决定。`antd-overrides.css` 大量使用 `.ant-btn` 类选择器配合 `!important`，确保覆盖 Ant Design 组件的内联样式（Ant Design Vue 通过 JS 注入的样式级别较高）。`page-overrides.css` 使用 ID 选择器（如 `#homePage`）限定作用域，配合 `:deep()` 穿透 Vue 组件的 scoped 样式隔离。

Sources: [main.ts](src/main.ts#L11-L14)

---

## 命名一致性说明：已迁移与待迁移变量

在代码库审查中发现，部分组件（特别是 `BasicLayout.vue`、`HomePage.vue`、`GlobalHeader.vue`、`GlobalSider.vue`）的 scoped 样式中引用了带 `-new` 后缀的变量名（如 `--color-text-secondary-new`、`--color-bg-canvas-new`、`--color-border-new`）以及 `--glass-*` 命名空间的变量（如 `--glass-bg`、`--glass-blur`），这些变量 **并未在当前的 `design-tokens.css` 中定义**。

这表明项目处于**命名迁移过渡阶段**：早期版本的令牌系统使用了 `-new` 后缀命名风格和 `--glass-*` 毛玻璃变量，而最新的 `design-tokens.css` 重新组织了命名体系（去除了 `-new` 后缀，将毛玻璃变量合并到 `--nav-*` 命名空间）。由于 scoped 样式在变量未定义时会 silently fail（回退到默认值），这些组件的部分视觉效果可能不符合最新设计规范。建议在后续迭代中将 `BasicLayout.vue` 和 `GlobalHeader.vue` 中的遗留变量引用统一为 `design-tokens.css` 中的标准变量名。

Sources: [design-tokens.css](src/styles/design-tokens.css#L1-L108) | [BasicLayout.vue](src/layouts/BasicLayout.vue#L30-L76) | [HomePage.vue](src/pages/HomePage.vue#L163-L195)

---

## 下一步阅读

令牌系统的价值体现在具体组件的视觉效果中。建议继续阅读：

- [HTTP 客户端封装：自动重试、请求防抖与 401 统一跳转](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) — 了解网络层如何与视觉层协同工作
- [生产构建优化：Vite 分包策略（Vue / Antd / ECharts 分离）](25-sheng-chan-gou-jian-you-hua-vite-fen-bao-ce-lue-vue-antd-echarts-fen-chi) — 了解样式文件的构建产物优化
- [单元测试：Vitest + @vue/test-utils 测试基础设施](26-dan-yuan-ce-shi-vitest-atvue-test-utils-ce-shi-ji-chu-she-shi) — 测试组件时如何验证令牌的正确应用