## 前言：审核体系的定位

在雪屿协作云图库中，图片上传后并不会立即对所有用户可见——系统引入了**三级审核状态**（待审核 → 通过 / 拒绝）作为内容安全阀。该机制确保所有公共空间的图片在展示前经过管理员审查，防止违规内容扩散。图片审核管理页面（`/admin/pictureManage`）正是管理员执行这一审查任务的核心控制台。

Sources: [PictureManagePage.vue](src/pages/admin/PictureManagePage.vue#L32-L38)

---

## 一、核心概念：审核状态枚举

审核状态由三个离散值构成，定义在全局常量文件中，是整个审核流转的数学基础：

| 枚举键 | 数值 | 中文文案 | 语义 |
|--------|------|----------|------|
| `REVIEWING` | `0` | 待审核 | 图片刚上传，等待管理员审查 |
| `PASS` | `1` | 通过 | 管理员确认内容合规，允许公开可见 |
| `REJECT` | `2` | 拒绝 | 管理员判定内容不合规，拒绝展示 |

代码实现采用**常量-映射-选项**三层结构：

```typescript
// 枚举常量 — 类型安全的数值定义
export const PIC_REVIEW_STATUS_ENUM = {
  REVIEWING: 0,
  PASS: 1,
  REJECT: 2,
}

// 文案映射 — 数值到中文显示的转换字典
export const PIC_REVIEW_STATUS_MAP = {
  0: '待审核',
  1: '通过',
  2: '拒绝',
}

// 下拉选项 — 动态生成 Ant Design Select 的 options 数组
export const PIC_REVIEW_STATUS_OPTIONS = Object.keys(PIC_REVIEW_STATUS_MAP).map((key) => {
  return {
    label: PIC_REVIEW_STATUS_MAP[key],
    value: key,
  }
})
```

这种三层设计模式的优势在于：枚举层保证类型安全，映射层解耦显示文案，选项层直接对接 UI 组件，任一层的修改都不会级联影响其他层。

Sources: [picture.ts](src/constants/picture.ts#L1-L27)

---

## 二、页面架构：搜索 + 表格的管理模式

审核管理页面遵循后台管理页面的经典「搜索栏 + 数据表格」双区布局，由 `PictureManagePage.vue` 单文件组件承载。

```mermaid
flowchart TD
    A[管理员访问 /admin/pictureManage] --> B{路由守卫校验}
    B -->|未登录| C[跳转登录页]
    B -->|userRole !== 'admin'| D[拒绝: "没有权限"]
    B -->|已登录 + admin角色| E[渲染审核管理页面]
    
    E --> F[搜索栏区]
    E --> G[数据表格区]
    
    F --> F1[名称/简介搜索]
    F --> F2[分类过滤]
    F --> F3[标签过滤]
    F --> F4[审核状态下拉选择]
    F --> F5[搜索按钮]
    
    G --> G1[图片缩略图列]
    G --> G2[名称+简介列]
    G --> G3[标签列]
    G --> G4[审核状态标签列]
    G --> G5[创建时间列]
    G --> G6[操作列: 通过/拒绝/编辑/删除]
```

### 2.1 搜索栏的精巧设计

搜索栏使用 `a-form` 内联布局，包含**四个筛选项**和**一个搜索按钮**：

- **searchText**（`a-input`）：模糊匹配图片名称或简介
- **category**（`a-input`）：按分类精确过滤
- **tags**（`a-select mode="tags"`）：多选标签，支持组合筛选
- **reviewStatus**（`a-select`）：使用 `PIC_REVIEW_STATUS_OPTIONS` 生成下拉选项，支持按审核状态筛选

搜索操作触发时，先将分页页码重置为 `1`，再调用 `fetchData()` 重新请求：

```typescript
const doSearch = () => {
  searchParams.current = 1  // 重置到第一页
  fetchData()
}
```

Sources: [PictureManagePage.vue](src/pages/admin/PictureManagePage.vue#L12-L44), [PictureManagePage.vue](src/pages/admin/PictureManagePage.vue#L240-L244)

### 2.2 表格列的渲染策略

表格共定义 **7 列**，其中审核状态列和操作列是本文的核心关注点：

**审核状态列（第84-94行）**：
```vue
<template v-if="column.dataIndex === 'reviewStatus'">
  <a-tag
    :color="record.reviewStatus === PIC_REVIEW_STATUS_ENUM.PASS ? 'success' 
      : record.reviewStatus === PIC_REVIEW_STATUS_ENUM.REJECT ? 'error' 
      : 'processing'"
    :bordered="false"
  >
    {{ PIC_REVIEW_STATUS_MAP[record.reviewStatus] }}
  </a-tag>
</template>
```

状态标签采用**三色视觉编码**：
- **待审核（REVIEWING=0）** → `processing` 蓝色标签 → 表示等待处理
- **通过（PASS=1）** → `success` 绿色标签 → 表示已批准
- **拒绝（REJECT=2）** → `error` 红色标签 → 表示被驳回

这种色彩映射直接对应 Ant Design 的 Tag 语义色系，用户无需阅读文字即可通过颜色快速感知状态。

**操作列（第100-118行）**的审核按钮带有**状态互斥逻辑**：
- 如果当前状态是`通过`，则「通过」按钮**不显示**（`v-if="record.reviewStatus !== PIC_REVIEW_STATUS_ENUM.PASS"`）
- 如果当前状态是`拒绝`，则「拒绝」按钮**不显示**
- 换言之，**同一张图片同一时间只能执行一种审核操作**，无法对已通过的图片再次点击「通过」

这种设计防止了状态冗余操作，也暗示了后端处理审核的幂等性设计——重复提交相同状态不会有副作用。

Sources: [PictureManagePage.vue](src/pages/admin/PictureManagePage.vue#L84-L117)

---

## 三、审核操作流程：从点击到生效的完整链路

当管理员点击「通过」或「拒绝」按钮时，执行以下完整链路：

```mermaid
sequenceDiagram
    participant A as 管理员
    participant UI as 审核页面
    participant API as doPictureReviewUsingPost
    participant Backend as 后端
    
    A->>UI: 点击「通过」或「拒绝」
    UI->>UI: 构造审核消息文案
    Note over UI: PASS → "管理员操作通过"<br/>REJECT → "管理员操作拒绝"
    UI->>API: POST /api/picture/review
    Note over API: Body: { id, reviewStatus, reviewMessage }
    API->>Backend: 发送HTTP请求
    Backend->>Backend: 校验管理员身份<br/>更新数据库状态
    Backend->>API: 返回 { code: 0 }
    API->>UI: 解析响应数据
    UI->>UI: message.success('审核操作成功')
    UI->>UI: fetchData() 刷新列表
    UI->>A: 看到更新后的状态标签
```

审核函数的完整实现：

```typescript
const handleReview = async (record: API.Picture, reviewStatus: number) => {
  const reviewMessage =
    reviewStatus === PIC_REVIEW_STATUS_ENUM.PASS ? '管理员操作通过' : '管理员操作拒绝'
  const res = await doPictureReviewUsingPost({
    id: record.id,
    reviewStatus,
    reviewMessage,
  })
  if (res.data.code === 0) {
    message.success('审核操作成功')
    fetchData()  // 刷新列表
  } else {
    message.error('审核操作失败，' + res.data.message)
  }
}
```

需要注意的设计细节：
- **reviewMessage 是硬编码的**，当前版本未提供自定义审核意见输入框，统一使用固定文案。这是可扩展的点——后续可以增加弹窗让管理员输入具体拒绝原因
- **审核后自动刷新列表**：`fetchData()` 调用会重新请求分页数据，表格即时反映状态变更，无需手动刷新页面
- **请求对象类型**：`PictureReviewRequest` 包含 `id`、`reviewStatus`、`reviewMessage` 三个字段，全部可选（`?`），但实际发送时 id 和 reviewStatus 为必填

Sources: [PictureManagePage.vue](src/pages/admin/PictureManagePage.vue#L262-L277), [pictureController.ts](src/api/pictureController.ts#L161-L174), [typings.d.ts](src/api/typings.d.ts#L396-L400)

---

## 四、数据模型与 API 映射

审核相关的数据流动涉及三个关键数据结构：

**`Picture` 实体**中的审核字段：
| 字段名 | 类型 | 说明 |
|--------|------|------|
| `reviewStatus` | `number` | 审核状态值（0/1/2） |
| `reviewMessage` | `string` | 审核意见/备注信息 |
| `reviewTime` | `string` | 审核操作的时间戳 |
| `reviewerId` | `number` | 执行审核的管理员用户 ID |

**`PictureQueryRequest` 搜索请求**中的审核过滤：
```typescript
type PictureQueryRequest = {
  // ... 其他字段
  reviewStatus?: number  // 按审核状态筛选
  reviewMessage?: string // 按审核意见搜索
  reviewerId?: number    // 按审核人搜索
  nullSpaceId?: boolean  // 标记为 true 时查询公共空间的图片（非空间图片）
}
```

**`PictureReviewRequest` 审核请求**：
```typescript
type PictureReviewRequest = {
  id?: number           // 图片 ID
  reviewMessage?: string // 审核意见
  reviewStatus?: number  // 目标审核状态
}
```

API 接口通过 OpenAPI 自动生成，实际调用路径为 `POST /api/picture/review`，最终由后端的 `doPictureReviewUsingPost` 函数处理。

Sources: [typings.d.ts](src/api/typings.d.ts#L326-L350), [typings.d.ts](src/api/typings.d.ts#L369-L394), [typings.d.ts](src/api/typings.d.ts#L396-L400)

---

## 五、权限防线：路由守卫与后端双重校验

审核管理页面的访问受**两层安全防护**：

### 5.1 前端路由守卫

在 `access.ts` 中，全局路由守卫对以 `/admin` 开头的路径进行严格校验：

```typescript
router.beforeEach(async (to, from, next) => {
  // ... 登录状态校验
  if (to.path.startsWith('/admin') && loginUser.userRole !== 'admin') {
    message.error('没有权限')
    next(`/user/login?redirect=${to.fullPath}`)
    return
  }
  next()
})
```

管理员身份的判定依据是 `loginUser.userRole !== 'admin'`，这意味着只有用户角色为 `admin` 才可访问审核管理页面。非管理员用户会被直接重定向到登录页，并附带原始目标路径作为 `redirect` 参数。

### 5.2 后端点保护

即使前端路由被绕过，后端也会在 `POST /api/picture/review` 接口中再次校验当前登录用户的角色。如果用户不是管理员，后端会拒绝请求并返回业务错误码。这种双重校验机制符合最小权限原则，确保审核操作的安全边界。

Sources: [access.ts](src/access.ts#L36-L40)

---

## 六、HTTP 层的错误处理兜底

审核操作依赖网络请求，一旦发生异常，`request.ts` 中的响应拦截器会进行分级处理：

| HTTP 状态码 | 用户看到的提示 | 处理策略 |
|------------|---------------|---------|
| 401 | 「登录已过期，请重新登录」 | 3 秒防抖重定向到登录页 |
| 403 | 「没有权限访问该资源」 | 显示错误提示 |
| 5xx | 自动重试（最多 2 次，延迟递增） | 透传后端错误信息 |
| 网络超时 | 「请求超时（15s），请检查网络后重试」 | 显示友好提示 |
| 业务码非0 | 透传 `res.data.message` | Promise.reject 交由组件处理 |

这意味着如果审核操作因网络波动失败，用户会看到审核页面的 `message.error('审核操作失败，' + res.data.message)`，而不会收到框架层面的原始错误堆栈。

Sources: [request.ts](src/request.ts#L59-L70), [request.ts](src/request.ts#L106-L117)

---

## 七、样式体系：设计令牌驱动的视觉呈现

审核管理页面并非简单的 Ant Design 默认样式——它深度集成了项目的设计令牌系统（design-tokens.css），通过 CSS 变量实现了高度定制的视觉语言：

```css
.search-bar {
  background: var(--color-bg-elevated-new, #fff);
  border: 1px solid var(--color-border-new, rgba(0, 0, 0, 0.06));
  border-radius: var(--radius-lg, 18px);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.03);
}
```

页面的整体布局采用**最大宽度 1400px 居中**，搜索栏和表格均具有圆角（18px）、柔和阴影和浅色边框，与设计令牌系统的「Soft Structuralism」风格保持一致。表格的表头使用大写字母、60% 字重和字母间距 0.04em 的排版细节，营造专业后台工具的质感。

Sources: [design-tokens.css](src/styles/design-tokens.css#L1-L107), [PictureManagePage.vue](src/pages/admin/PictureManagePage.vue#L280-L446)

---

## 八、总结与延伸

图片审核管理页面实现了从「待审核」到「通过/拒绝」的**单向状态流转**，其架构可归纳为四个层次：

1. **常量层**：`PIC_REVIEW_STATUS_ENUM` + `MAP` + `OPTIONS` 三层定义
2. **视图层**：搜索栏 + 数据表格，状态标签三色编码，操作按钮互斥逻辑
3. **服务层**：`doPictureReviewUsingPost` API 调用，审核后自动刷新
4. **安全层**：前端路由守卫 + 后端角色校验双重保障

这套审核体系还可以从以下方向延伸：
- **多级审核**：引入初审/复审两阶段流程，增加 `PASS_SECONDARY` 等状态
- **批量审核**：支持多选图片后一键通过/拒绝
- **审核历史**：记录每次审核的操作日志，追溯审核人
- **自定义审核意见**：让管理员输入具体的拒绝原因，反馈给上传者

如需进一步了解相关内容，推荐阅读：
- [路由守卫与访问控制：基于 Pinia 的登录状态管理](4-lu-you-shou-wei-yu-fang-wen-kong-zhi-ji-yu-pinia-de-deng-lu-zhuang-tai-guan-li) — 理解 `/admin` 路由的保护机制
- [HTTP 客户端封装：自动重试、请求防抖与 401 统一跳转](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) — 了解审核请求的异常处理链路
- [角色权限模型：管理员与普通用户的权限分层](5-jiao-se-quan-xian-mo-xing-guan-li-yuan-yu-pu-tong-yong-hu-de-quan-xian-fen-ceng) — 深入理解 admin 角色的定义与权限边界