## 概述

用户管理页面是后台管理面板的核心入口之一，面向**管理员角色**提供对全平台用户的检索、查看与删除能力。该页面遵循"搜索→列表→操作"的标准管理流程，通过 Ant Design Vue 的 Table 组件实现高效的分页展示，并结合路由守卫确保只有 `userRole === 'admin'` 的用户能够访问。

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L1-L291)

---

## 架构总览

```mermaid
graph TB
    subgraph "路由层 Router"
        A["/admin/userManage"] --> B[access.ts 守卫]
    end

    subgraph "权限校验"
        B --> C{userRole === 'admin'?}
        C -->|否| D["跳转 /user/login + 错误提示"]
        C -->|是| E["UserManagePage.vue"]
    end

    subgraph "组件层 Component"
        E --> F[搜索栏 Search Bar]
        E --> G[数据表格 a-table]
        F --> H["searchParams.userAccount"]
        F --> I["searchParams.userName"]
    end

    subgraph "API 层"
        H --> J["listUserVoByPageUsingPost"]
        I --> J
        G --> J
        G --> K["deleteUserUsingPost"]
    end

    subgraph "后端响应"
        J --> L["BaseResponsePageUserVO_"]
        L --> M["records: UserVO[]"]
        L --> N["total: number"]
        K --> O["BaseResponseBoolean_"]
    end
```

页面的核心工作流分为三个层次：**路由守卫层**在导航前拦截非管理员请求，**视图层**提供搜索栏与表格的交互界面，**API 层**通过 OpenAPI 自动生成的接口与后端进行数据交换。数据流为单向闭环：搜索参数变化→重置分页→请求列表→渲染表格→用户操作→刷新列表。

Sources: [access.ts](src/access.ts#L32-L37) | [router/index.ts](src/router/index.ts#L26-L30)

---

## 路由配置与权限守卫

### 路由注册

用户管理页面的路由注册在 `BasicLayout` 的子路由中，采用懒加载模式：

```typescript
{
  path: 'admin/userManage',
  name: '用户管理',
  component: () => import('@/pages/admin/UserManagePage.vue'),
},
```

路径 `admin/userManage` 是相对于根路径 `/` 的嵌套路径，完整访问地址为 `/admin/userManage`。

### 管理员守卫

在 `src/access.ts` 中，全局前置守卫对所有 `/admin` 开头的路径进行权限检查：

```typescript
// 管理员权限校验
if (to.path.startsWith('/admin') && loginUser.userRole !== 'admin') {
  message.error('没有权限')
  next(`/user/login?redirect=${to.fullPath}`)
  return
}
```

守卫的执行时机在首次获取登录用户信息之后。如果用户尚未登录，会先跳转到登录页（携带 `redirect` 参数）；若已登录但角色非 `admin`，则显示错误提示并重定向。这种两层拦截设计确保未登录用户和管理员之外的角色都无法进入。

Sources: [router/index.ts](src/router/index.ts#L26-L30) | [access.ts](src/access.ts#L32-L37)

---

## 搜索栏设计

搜索栏采用 `a-form` 的内联布局（`layout="inline"`），包含两个输入框和一个搜索按钮：

| 字段 | 类型 | 绑定属性 | 说明 |
|------|------|----------|------|
| 搜索账号 | `a-input` | `searchParams.userAccount` | 按用户账号模糊匹配 |
| 搜索用户名 | `a-input` | `searchParams.userName` | 按用户名称模糊匹配 |
| 搜索按钮 | `a-button` | — | `html-type="submit"`，触发表单提交 |

表单的 `@finish` 事件绑定到 `doSearch` 方法，其实现逻辑为：**重置 `searchParams.current = 1` 后重新请求数据**。这一设计的意图是：用户执行新搜索时，应从头开始查看结果，而非停留在当前页码。

```typescript
const doSearch = () => {
  searchParams.current = 1
  fetchData()
}
```

搜索参数的数据类型为 `UserQueryRequest`，其完整结构包含分页参数（`current`、`pageSize`）和排序参数（`sortField`、`sortOrder`），默认按 `createTime` 升序排列：

```typescript
const searchParams = reactive<API.UserQueryRequest>({
  current: 1,
  pageSize: 10,
  sortField: 'createTime',
  sortOrder: 'ascend',
})
```

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L9-L26) | [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L99-L105) | [typings.d.ts](src/api/typings.d.ts#L659-L670)

---

## 表格与列定义

### 列配置矩阵

表格共定义 7 列，采用**固定列宽**布局以保持视觉一致性：

| 列标题 | dataIndex / key | 宽度 | 对齐 | 渲染方式 |
|--------|----------------|------|------|---------|
| ID | `id` | 64px | center | 纯文本 |
| 头像 | `userAvatar` | 72px | center | `<a-avatar :size="36" />` |
| 账号 | `userAccount` | 160px | left | 纯文本 |
| 用户名 | `userName` | 140px | left | 纯文本 |
| 角色 | `userRole` | 90px | center | `<a-tag>` 标签，颜色区分 |
| 创建时间 | `createTime` | 140px | center | `dayjs().format('MM-DD HH:mm')` |
| 操作 | `action` (key) | 90px | center | `删除` 按钮（type="link" danger） |

### 特殊渲染逻辑

**角色列**是整个页面中唯一的状态标记点，通过 `a-tag` 组件实现视觉区分：

```vue
<template v-else-if="column.dataIndex === 'userRole'">
  <template v-if="record.userRole">
    <a-tag :color="record.userRole === 'admin' ? 'success' : 'default'" :bordered="false">
      {{ record.userRole === 'admin' ? '管理员' : '用户' }}
    </a-tag>
  </template>
  <span v-else class="empty-cell">-</span>
</template>
```

设计要点分析：
- **颜色语义**：管理员使用绿色（`success`），普通用户使用灰色（`default`），符合"管理员=成功/信任"的视觉隐喻
- **边框处理**：`bordered="false"` 保持标签简洁，与表格的干净风格统一
- **空值兜底**：当 `userRole` 为空或未定义时，显示占位符 `-`，避免空白单元格带来的困惑

**创建时间列**使用 `dayjs` 进行格式化，格式为 `MM-DD HH:mm`（省略年份以节省列宽），并应用 `tabular-nums` 字体特性使得数字宽度统一，提升时间数据的可对比性。

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L28-L80) | [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L255-L258)

---

## 数据获取与分页

### 请求流程

```mermaid
sequenceDiagram
    participant U as 用户操作
    participant F as fetchData()
    participant API as listUserVoByPageUsingPost
    participant S as 后端服务

    U->>F: 页面加载 / 搜索 / 翻页
    F->>F: loading = true
    F->>API: POST {...searchParams}
    API->>S: /api/user/list/page/vo
    S-->>API: BaseResponsePageUserVO_
    API-->>F: res.data
    F->>F: code === 0 ?
    alt 成功
        F->>F: dataList = records, total = total
    else 失败
        F->>U: message.error(错误信息)
    end
    F->>F: loading = false
```

`fetchData` 是客户端的数据获取核心函数，在三个时机被调用：
1. **组件挂载**：`onMounted(() => fetchData())`，页面初始加载
2. **搜索触发**：`doSearch()` 先重置页码再调用
3. **分页变化**：`doTableChange(page)` 更新 `current` 和 `pageSize` 后调用

### 分页参数

分页参数通过计算属性生成，与 `searchParams` 保持同步：

```typescript
const pagination = computed(() => ({
  current: searchParams.current,
  pageSize: searchParams.pageSize,
  total: total.value,
  showSizeChanger: true,           // 允许切换每页条数
  showTotal: (total) => `共 ${total} 条`,
}))
```

- `showSizeChanger`：用户可自由切换每页显示条数（默认 10/20/50/100）
- `showTotal`：表格底部展示总记录数，提升数据量感知

表格的 `@change` 事件绑定 `doTableChange`，当用户点击分页器或切换 pageSize 时，更新 `searchParams` 并重新请求——这是典型的服务端分页模式，所有分页逻辑由后端完成，前端仅同步当前页码和大小。

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L107-L144)

---

## 删除操作

删除操作是表格"操作"列的唯一功能，配置为 `type="link" danger` 风格的按钮，颜色为红色以暗示破坏性操作。

```typescript
const doDelete = async (id: string) => {
  if (!id) return
  const res = await deleteUserUsingPost({ id })
  if (res.data.code === 0) {
    message.success('删除成功')
    fetchData()     // 刷新当前列表
  } else {
    message.error('删除失败')
  }
}
```

设计观察：
- **无确认弹窗**：当前实现直接调用删除接口，未使用 Modal 二次确认。这意味着误触风险存在于快速操作场景，但换来了操作效率的提升。若需增强安全性，可在 `doDelete` 中嵌入 `Modal.confirm`
- **删除后刷新**：成功后调用 `fetchData()` 刷新当前分页数据，用户保持在当前浏览位置
- **参数校验**：前置 `if (!id) return` 防止空 ID 请求，但当前 `id` 类型声明为 `string`，而从 `UserVO` 类型看 `id` 实际为 `number`，存在隐式类型转换

删除接口 `deleteUserUsingPost` 对应后端路由 `POST /api/user/delete`，请求体仅包含 `{ id }`（`DeleteRequest` 类型），返回 `BaseResponseBoolean_`。

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L146-L159) | [userController.ts](src/api/userController.ts#L13-L23) | [typings.d.ts](src/api/typings.d.ts#L224-L226)

---

## 表格 UI 与样式体系

用户管理页面的样式设计遵循**设计令牌**（Design Token）规范，通过 CSS 变量统一管理视觉属性：

### 容器层级

```
#userManagePage (max-width: 1400px, 居中)
  ├── .page-header (标题区域)
  ├── .search-bar (搜索栏卡片)
  │     └── 背景: var(--color-bg-elevated-new)
  │     └── 边框: var(--color-border-new)
  │     └── 圆角: var(--radius-lg, 18px)
  └── .ant-table-wrapper (表格卡片)
        └── 背景: var(--color-bg-surface-new)
        └── 边框: var(--color-border-new)
        └── 圆角: var(--radius-lg, 18px)
```

### 表格样式亮点

| 样式目标 | 实现方式 | 效果 |
|---------|---------|------|
| 表头 | `background: var(--color-bg-canvas)`，小号大写字母 | 信息层级分明，视觉降噪 |
| 行悬浮 | `background: var(--color-bg-elevated-new)` | 提供微妙的交互反馈 |
| 按钮点击 | `transform: scale(0.97)` | 模拟物理按压效果 |
| 搜索按钮 | 黑色背景 (`#1a1a1a`)，8px 圆角 | 与表格卡片圆角形成视觉呼应 |

值得注意的是，`search-bar` 和表格容器采用相同的 `18px` 圆角半径（通过 `var(--radius-lg)` 控制），保持了管理页面的视觉一致性。搜索按钮采用实心黑色与悬浮变浅的效果，在浅色背景上形成了明确的操作焦点。

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L162-L291)

---

## API 类型契约

### 请求类型：UserQueryRequest

```typescript
type UserQueryRequest = {
  current?: number         // 当前页码，默认 1
  id?: number              // 精确 ID 查询
  pageSize?: number        // 每页条数，默认 10
  sortField?: string       // 排序字段，如 'createTime'
  sortOrder?: string       // 排序方向，'ascend' | 'descend'
  userAccount?: string     // 账号模糊搜索
  userName?: string        // 用户名模糊搜索
  userProfile?: string     // 用户简介（当前页面未使用）
  userRole?: string        // 角色筛选（当前页面未使用）
}
```

### 响应类型：UserVO

```typescript
type UserVO = {
  id?: number
  userAccount?: string
  userName?: string
  userAvatar?: string
  userProfile?: string
  userRole?: string            // 'admin' | 'user'
  createTime?: string          // 用于表格展示
  vipCode?: string             // VIP 状态（当前页面未展示）
  vipExpireTime?: string       // VIP 到期时间（当前页面未展示）
  vipNumber?: number           // VIP 次数（当前页面未展示）
}
```

### 分页响应：PageUserVO_

```typescript
type PageUserVO_ = {
  current?: number
  pages?: number
  records?: UserVO[]           // 当前页数据
  size?: number
  total?: number               // 总记录数
}
```

从上表可以看出，`UserVO` 中包含 `vipCode`、`vipExpireTime`、`vipNumber` 等 VIP 相关字段，但当前页面并未展示。这是有意为之的简化——用户管理页面聚焦于账号与角色的基础管理，VIP 状态属于用户详情或个人中心的范畴，在此页面展示会引入不必要的列复杂度。

Sources: [typings.d.ts](src/api/typings.d.ts#L659-L670) | [typings.d.ts](src/api/typings.d.ts#L696-L708) | [typings.d.ts](src/api/typings.d.ts#L303-L310)

---

## 设计决策与模式分析

### 模式 1：服务端分页 vs 客户端分页

用户管理页面选择**服务端分页**模式，所有分页和排序逻辑由后端处理，前端仅维护 `current` 和 `pageSize` 两个参数。这一决策符合管理后台的特性：用户数据量可能随时间增长到数千甚至数万条，客户端一次性加载所有数据既不现实也浪费带宽。对比图片管理页面（也属于 admin 模块），两者采用相同的分页模式，保持了管理面板的架构一致性。

### 模式 2：搜索与分页的状态联动

`searchParams` 是一个 `reactive` 对象，同时承载搜索条件和分页信息。这种设计的精妙之处在于：`doSearch` 和 `doTableChange` 都调用同一个 `fetchData` 函数，避免了重复逻辑。搜索时重置页码、翻页时保持搜索条件的配合，确保了用户体验的连贯性。

### 模式 3：二次确认的取舍

当前删除操作未使用确认弹窗，这是一个明确的**效率优先**设计决策。在后台管理场景中，管理员通常需要批量、快速地处理多个用户，每次删除都弹窗确认会显著降低操作效率。代价是存在误删风险，但考虑到后台操作通常有操作日志与回收站机制兜底，这一取舍是合理的。

### 可扩展点

1. **角色筛选下拉**：`UserQueryRequest.userRole` 字段已存在但未被利用，可添加 `a-select` 下拉框实现按角色快速过滤
2. **批量操作**：可在表格首列添加 `a-checkbox` 选择框，配合顶部操作栏实现批量删除
3. **用户详情侧面板**：可在表格行添加点击事件，弹出详情抽屉展示 `vipCode` 等完整信息
4. **删除确认保护**：可为 `doDelete` 添加 `Modal.confirm` 选项，根据管理员偏好动态决定是否跳过确认

Sources: [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L99-L159)

---

## 关联页面导航

如果你正在阅读这一篇章，以下页面与当前内容紧密相关：

- [路由守卫与访问控制：基于 Pinia 的登录状态管理](4-lu-you-shou-wei-yu-fang-wen-kong-zhi-ji-yu-pinia-de-deng-lu-zhuang-tai-guan-li) — 了解路由守卫的底层实现和 Pinia store 的作用
- [角色权限模型：管理员与普通用户的权限分层](5-jiao-se-quan-xian-mo-xing-guan-li-yuan-yu-pu-tong-yong-hu-de-quan-xian-fen-ceng) — 深入理解 `admin` 角色的权限体系
- [图片审核管理：待审核 / 通过 / 拒绝状态流转](28-tu-pian-shen-he-guan-li-dai-shen-he-tong-guo-ju-jue-zhuang-tai-liu-zhuan) — 管理面板中的另一核心页面
- [空间管理：空间列表、详情与成员管理](29-kong-jian-guan-li-kong-jian-lie-biao-xiang-qing-yu-cheng-yuan-guan-li) — 管理面板第三大模块的完整实现
- [设计令牌系统：CSS 变量驱动的主题与视觉规范](23-she-ji-ling-pai-xi-tong-css-bian-liang-qu-dong-de-zhu-ti-yu-shi-jue-gui-fan) — 解释页面中 CSS 变量的来源与设计理念

---

> **总结**：用户管理页面是一个"小而精"的管理模块，整体代码约 290 行，涵盖搜索、列表、分页、删除四个核心功能。它不做太多花哨的扩展，而是将每个基础功能做到极致——搜索栏简洁高效、表格列信息层级清晰、分页参数与服务端对齐、删除操作直截了当。这种"克制"的设计哲学，恰恰是后台管理页面应有的品质。