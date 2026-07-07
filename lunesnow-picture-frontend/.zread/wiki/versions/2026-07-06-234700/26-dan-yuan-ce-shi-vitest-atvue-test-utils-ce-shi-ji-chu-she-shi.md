本项目以 **Vitest** 为测试运行器、**@vue/test-utils** 为组件挂载工具、**jsdom** 为浏览器环境模拟，构建了一套完整的单元测试基础设施。这套体系覆盖了纯工具函数的逻辑验证、Vue 组合式函数的交互测试、Pinia store 的状态断言，以及 Vue 组件在虚拟滚动、响应式布局等场景下的集成验证。本文将系统拆解从配置到实战的完整链路，并基于现有测试文件分析可复用的测试模式。

Sources: [package.json](package.json#L7-L17), [vitest.config.ts](vitest.config.ts), [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts)

---

## 工具链全景

测试基础设施由四个层次构成，每层各司其职：

```mermaid
flowchart TD
    A["Vitest（测试运行器）"] --> B["jsdom（浏览器 API 模拟）"]
    A --> C["@vue/test-utils（组件挂载与断言）"]
    B --> D["src/test/setup.ts（ResizeObserver / IntersectionObserver mock）"]
    C --> E["shallowMount / mount"]
    A --> F["vi.mock / vi.spyOn（模块与函数 Mock）"]
    F --> G["vue-router / API / 第三方库"]
    E --> H["组件实例 + DOM 断言"]
```

**第一层 — Vitest 运行器**：基于 Vite 生态，与项目构建配置天然兼容。通过 `vitest.config.ts` 独立配置测试环境，不侵入 `vite.config.ts`。使用 `vitest run` 执行一次性测试（CI 场景），`vitest` 启动 watch 模式（开发场景）。

Sources: [package.json](package.json#L10-L11), [vitest.config.ts](vitest.config.ts#L1-L17)

**第二层 — jsdom 环境**：模拟浏览器 DOM API，使组件渲染和 DOM 操作在不依赖真实浏览器的情况下正常工作。`vitest.config.ts` 中通过 `environment: 'jsdom'` 启用。

Sources: [vitest.config.ts](vitest.config.ts#L13)

**第三层 — @vue/test-utils**：提供 `mount` 和 `shallowMount` 两个核心挂载方法。`shallowMount` 将子组件存根化，适合测试当前组件的逻辑；`mount` 递归渲染全部子组件，适合端到端集成验证。

Sources: [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L1-L2)

**第四层 — 浏览器 API Mock**：jsdom 不实现的 API（如 ResizeObserver、IntersectionObserver）由 `src/test/setup.ts` 提供桩实现，确保组件在测试环境中不因此报错。

Sources: [src/test/setup.ts](src/test/setup.ts#L1-L32)

---

## Vitest 配置详解

`vitest.config.ts` 是测试入口的所有配置集中点：

```typescript
// vitest.config.ts
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],                              // Vue SFC 编译支持
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),  // 路径别名
    },
  },
  test: {
    environment: 'jsdom',                        // DOM 环境
    setupFiles: ['./src/test/setup.ts'],          // 全局初始化
  },
})
```

Sources: [vitest.config.ts](vitest.config.ts#L1-L17)

| 配置项 | 值 | 作用 |
|--------|-----|------|
| `plugins` | `[vue()]` | 支持 `.vue` 单文件组件的编译 |
| `resolve.alias['@']` | `./src` | 使 `@/component` 路径在测试中可解析 |
| `test.environment` | `'jsdom'` | 提供 `window`、`document`、`HTMLElement` 等 DOM API |
| `test.setupFiles` | `['./src/test/setup.ts']` | 在每个测试文件运行前执行的初始化 |

值得注意的是，Vitest 配置与 Vite 构建配置（`vite.config.ts`）是**相互独立的**。虽然两者都使用相同的 `defineConfig` 和插件体系，但 `test` 字段仅在 Vitest 上下文中生效，不会污染构建流程。

---

## 浏览器 API Mock 策略

jsdom 实现了 W3C DOM 规范的大部分 API，但**不包含** `ResizeObserver` 和 `IntersectionObserver` —— 这两个 API 属于浏览器渲染引擎的私有实现。本项目中，`pictureListVirtual.ts` 依赖容器宽度计算列数和卡片高度，`useInfiniteScroll.ts` 依赖 IntersectionObserver 触发加载。若无 mock，任何涉及这些组件的测试都会因 `ResizeObserver is not defined` 或 `IntersectionObserver is not defined` 而崩溃。

Sources: [src/components/picture/pictureListVirtual.ts](src/components/picture/pictureListVirtual.ts), [src/composables/useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L46-L57)

### 双 Mock 实现

`src/test/setup.ts` 提供了两个桩实现：

```typescript
// 为组件测试提供可触发的 ResizeObserver mock
class ResizeObserverMock {
  static instances: Array<{ callback: ResizeObserverCallback }> = []
  callback: ResizeObserverCallback

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    ResizeObserverMock.instances.push(this)
  }

  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverMock as unknown as typeof ResizeObserver

// 补充 IntersectionObserver mock，供 useInfiniteScroll 测试使用
class IntersectionObserverMock {
  callback: IntersectionObserverCallback

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
  }

  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.IntersectionObserver = IntersectionObserverMock as unknown as typeof IntersectionObserver
```

Sources: [src/test/setup.ts](src/test/setup.ts#L1-L32)

**设计要点**：

**ResizeObserverMock** 的设计尤为巧妙 —— 它利用 `static instances` 数组收集所有已创建的实例，使得测试代码可以**直接获取并触发**特定的回调。在 `PictureList.spec.ts` 中，测试就是通过这种方式模拟容器尺寸变化的：

```typescript
function triggerResize(target: Element, width: number, height = 1200) {
  const ResizeObserverMock = globalThis.ResizeObserver as unknown as {
    instances: Array<{ callback: ResizeObserverCallback }>
  }

  ResizeObserverMock.instances.forEach((instance) => {
    instance.callback(
      [
        {
          target,
          contentRect: { width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) },
        } as ResizeObserverEntry,
      ],
      {} as ResizeObserver,
    )
  })
}
```

这个 `triggerResize` 工具函数**不依赖任何第三方库**，完全基于 `src/test/setup.ts` 提供的 `static instances` 机制。它遍历所有注册的 ResizeObserver 实例，构造一个符合 `ResizeObserverEntry` 接口的 mock 对象，并手动触发回调。测试中调用 `triggerResize(listElement, 1400)` 即模拟容器宽度变为 1400px，随后验证组件是否据此重新计算列数。

Sources: [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L61-L79)

---

## 现有测试实战分析

`src/components/picture/__tests__/PictureList.spec.ts` 是当前项目中唯一的测试文件，但它展示了完整的测试模式体系，可作为后续测试编写的范本。

Sources: [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L1-L143)

### 模块 Mock 三层结构

| 层级 | Mock 目标 | 实现方式 | 目的 |
|------|-----------|----------|------|
| 路由 | `vue-router` | `vi.mock('vue-router', ...)` 返回 `useRouter` 的 mock | 避免真实路由创建，拦截 `router.push` 断言跳转 |
| API | `@/api/pictureController` | `vi.mock('@/api/pictureController.ts', ...)` 返回空函数 | 阻止测试触发真实的 HTTP 请求 |
| 第三方库 | `@tanstack/vue-virtual` | `vi.mock('@tanstack/vue-virtual', ...)` 返回可控的虚拟滚动器 | 避免依赖真实 DOM 尺寸计算，用固定数据模拟虚拟行 |

### 核心测试模式

**模式一：可控虚拟滚动**

```typescript
const mockVirtualItems = ref([
  { key: '0', index: 0, start: 0, end: 300, size: 300 },
  { key: '1', index: 1, start: 320, end: 620, size: 300 },
  { key: '2', index: 2, start: 640, end: 940, size: 300 },
])

vi.mock('@tanstack/vue-virtual', () => ({
  useWindowVirtualizer: vi.fn(() =>
    ref({
      getTotalSize: () => 10000,
      getVirtualItems: () => mockVirtualItems.value,
      measure: vi.fn(),
    }),
  ),
}))
```

通过 mock `useWindowVirtualizer` 返回固定 3 行虚拟数据，使得测试可以精确断言渲染的卡片数量（3 行 × 4 列 = 12 个），而不受真实滚动位置影响。这是测试虚拟化组件时的标准做法。

Sources: [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L26-L44)

**模式二：响应式布局验证**

```typescript
it('按虚拟器返回的可视行渲染，不渲染全部数据', async () => {
  const wrapper = shallowMount(PictureList, {
    props: { dataList: Array.from({ length: 200 }, (_, index) => createPicture(index + 1)) },
    global: { stubs: { ShareModal: true } },
    attachTo: document.body,
  })

  const listElement = wrapper.get('[data-testid="picture-list-virtual"]').element as HTMLElement
  Object.defineProperty(listElement, 'clientWidth', { configurable: true, value: 1400 })

  triggerResize(listElement, 1400, 2400)
  await flushPromises()

  const cards = wrapper.findAll('.picture-card')
  expect(cards.length).toBe(12)  // 3行 × 4列，而非200
})
```

关键点：
- `attachTo: document.body` 确保组件挂载到真实 DOM 中，否则 `clientWidth` 始终为 0
- `Object.defineProperty` 覆盖元素的 `clientWidth`，配合 `triggerResize` 模拟容器宽度变化
- `flushPromises()` 等待 Vue 响应式系统更新和虚拟器重测完成

Sources: [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L83-L110)

**模式三：交互事件断言**

```typescript
it('缩放后重算列数并保留卡片点击交互', async () => {
  // ...设置与渲染...

  const row = wrapper.find('.picture-list-row')
  expect(row.attributes('style')).toContain('--picture-columns: 2')

  await wrapper.find('.picture-card').trigger('click')
  expect(pushSpy).toHaveBeenCalledWith({ path: '/picture/1' })
})
```

通过 `wrapper.find().trigger('click')` 模拟用户点击，然后断言 `router.push` 是否携带了正确的参数。`pushSpy` 是在 `vi.mock('vue-router')` 中创建的 `vi.fn()`，每次测试前通过 `pushSpy.mockReset()` 重置。

Sources: [src/components/picture/__tests__/PictureList.spec.ts](src/components/picture/__tests__/PictureList.spec.ts#L112-L143)

---

## TypeScript 集成与类型安全

测试文件使用 TypeScript 编写，但针对测试场景，tsconfig 做了特殊处理：

```json
// tsconfig.app.json
{
  "exclude": ["src/**/__tests__/*"]
}
```

这意味着 `vue-tsc --build`（类型检查）会跳过测试目录，避免测试文件中使用的 `vi`、`describe`、`it` 等测试专用类型被误判为未解析的全局变量。同时，测试文件仍然可以引用项目中的 `API.PictureVO` 等类型声明，`@vue/test-utils` 的类型定义也能正常生效。

Sources: [tsconfig.app.json](tsconfig.app.json#L5)

依赖版本对应关系：

| 包 | 版本 | 职责 |
|----|------|------|
| `vitest` | ^4.1.9 | 测试运行器，提供 `vi` 全局 API |
| `@vue/test-utils` | ^2.4.11 | Vue 3 组件挂载与断言工具 |
| `jsdom` | ^29.1.1 | 浏览器 DOM 环境模拟 |
| `@vue/tsconfig` | ^0.7.0 | Vue TypeScript 配置基座 |

Sources: [package.json](package.json#L54-L55)

---

## 测试编写策略建议

基于当前代码库的结构和已建立的测试基础设施，推荐按以下优先级分层推进测试覆盖：

### 第一层：纯工具函数（无 DOM 依赖）

`src/utils/` 下的工具类是最理想的测试目标 —— 它们没有 DOM 依赖，不需要 mock，只需验证输入输出即可。

| 文件 | 测试重点 | 示例用例 |
|------|----------|----------|
| `uploadQueue.ts` | 并发控制、暂停/恢复、取消/重置 | 入队 5 个任务，验证最大并发数 ≤ 3；暂停后验证不执行新任务；取消后验证所有 Promise 被 reject |
| `DeltaEncoder.ts` | 操作合并、定时刷新、防抖窗口 | 连续 10 次 `pushAction('ZOOM_IN')`，预期回调仅收到 `{ action: 'ZOOM_IN', count: 10 }` |
| `utils/index.ts` | `formatSize`、`toHexColor`、`downloadImage` | 1024 → "1.00 KB"；`0xFFAABB` → `"#ffaabb"` |

Sources: [src/utils/uploadQueue.ts](src/utils/uploadQueue.ts#L1-L116), [src/utils/DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L85), [src/utils/index.ts](src/utils/index.ts#L6-L15)

### 第二层：组合式函数（有限 DOM 依赖）

`src/composables/useInfiniteScroll.ts` 依赖 IntersectionObserver（已在 setup 中 mock）和 Vue 生命周期钩子。测试需要挂载到组件环境中执行。

Sources: [src/composables/useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L1-L117)

### 第三层：Pinia Store（模拟 API 调用）

`src/stores/useLoginUserStore.ts` 依赖 `getLoginUserUsingGet` 远程调用。测试时通过 `vi.mock('@/api/userController.ts')` 拦截 API 请求，只验证 store 内部的 setter/getter 和 localStorage 读写逻辑。

Sources: [src/stores/useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L1-L53)

### 第四层：Vue 组件（完整的集成测试）

参考 `PictureList.spec.ts` 的模式，任何涉及 Ant Design Vue 组件的测试都需要使用 `global.stubs` 将第三方组件存根化，减少渲染深度和外部依赖。

```typescript
// 典型的组件测试模板
import { shallowMount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'

// Mock 依赖
vi.mock('@/api/someController.ts', () => ({
  someApi: vi.fn(),
}))

describe('SomeComponent', () => {
  it('应正确渲染数据', () => {
    const wrapper = shallowMount(SomeComponent, {
      props: { /* ... */ },
      global: {
        stubs: { 'a-button': true, 'a-modal': true },
      },
    })
    expect(wrapper.text()).toContain('预期文本')
  })
})
```

---

## 运行与调试

项目提供了两个 npm script：

| 命令 | 执行方式 | 场景 |
|------|----------|------|
| `npm run test` | `vitest run`（单次执行） | CI 流水线、提交前检查 |
| `npm run test:watch` | `vitest`（监听模式） | 开发中持续验证 |

Vitest 在监听模式下只重跑受影响的测试文件，配合 Vite 的 HMR 机制，修改源码后通常能在 100ms 内完成测试反馈。调试时可以通过 `test.include` 配置只运行特定文件，或在测试文件中使用 `test.only` / `describe.only` 聚焦单个用例。

Sources: [package.json](package.json#L10-L11), [vitest.config.ts](vitest.config.ts)

---

## 后续探索

掌握单元测试基础设施后，推荐按以下路径深入：

- 深入理解纯工具函数的测试：查看 [UploadQueue](9-bing-fa-shang-chuan-dui-lie-ji-yu-xin-hao-liang-de-xian-liu-kong-zhi-qi-uploadqueue) 和 [DeltaEncoder](18-cao-zuo-fang-dou-he-bing-bian-ma-qi-deltaencoder-jiang-di-dai-kuan-xiao-hao) 的源码实现，它们是最适合编写第一轮测试的目标
- 熟悉组件交互测试模式后，可配合 [HTTP 客户端封装](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) 中的 API 层次关系，设计 mock 策略
- 了解项目整体的 [技术栈全景](3-ji-zhu-zhan-quan-jing-vue-3-typescript-vite-ant-design-vue-jia-gou-jie-xi)，理解测试在工程化体系中的定位