雪屿协作云图库以**空间（Space）** 为组织单位，管理图片资源的归属、容量与协作权限。每个空间同时具备**类型维度**（决定协作模式）和**级别维度**（决定资源配额），二者正交组合构成了完整的空间治理模型。本文从前端架构视角，剖析空间类型与级别体系的设计原理、数据模型和交互实现。

## 一、核心模型：空间类型与空间级别的正交设计

空间类型和空间级别是两个独立的枚举维度，彼此正交组合。这意味着一个空间既是「某种类型」也是「某个级别」，类型决定谁能访问，级别决定能存多少。

### 1.1 空间类型：私有 vs 团队

空间类型定义了空间的归属与协作边界。前端常量位于 `src/constants/space.ts`：

| 枚举值 | 常量名 | 显示文本 | 核心特征 |
|--------|--------|----------|----------|
| `0` | `PRIVATE` | 私有空间 | 仅创建者本人可见，不可添加成员 |
| `1` | `TEAM` | 团队空间 | 可添加成员并分配角色，多人协作 |

```typescript
// src/constants/space.ts
export const SPACE_TYPE_ENUM = {
  PRIVATE: 0,
  TEAM: 1,
}

export const SPACE_TYPE_MAP: Record<number, string> = {
  0: '私有空间',
  1: '团队空间',
}
```

Sources: [src/constants/space.ts](src/constants/space.ts#L34-L47)

**私有空间**是用户的个人领地。当用户通过 `MySpacePage.vue` 进入「我的空间」时，系统自动 `listSpaceVoByPageUsingPost({ userId, spaceType: SPACE_TYPE_ENUM.PRIVATE })` 查询该用户的私有空间，存在则跳转至 `/space/:id`，不存在则引导至创建页面。这意味着每个用户最多拥有一个私有空间（后端约束），前端通过 `pageSize: 1` 的查询策略来适配。

Sources: [src/pages/space/MySpacePage.vue](src/pages/space/MySpacePage.vue#L18-L45)

**团队空间**则面向多人协作场景。创建时通过 `addSpaceUsingPost({ spaceType: SPACE_TYPE_ENUM.TEAM })` 提交，创建者自动成为空间管理员。团队成员通过 `spaceUserController` 的接口进行增删改查，角色包括浏览者、编辑者和管理员三种。

Sources: [src/pages/space/AddSpacePage.vue](src/pages/space/AddSpacePage.vue#L90-L96)

### 1.2 空间级别：普通版 / 专业版 / 旗舰版

空间级别是资源配额的等级标识，从 `COMMON(0)` 到 `PROFESSIONAL(1)` 再到 `FLAGSHIP(2)`，配额的 `maxSize`（最大存储）和 `maxCount`（最大图片数）逐级递增。

```typescript
// src/constants/space.ts
export const SPACE_LEVEL_ENUM = {
  COMMON: 0,
  PROFESSIONAL: 1,
  FLAGSHIP: 2,
} as const

export const SPACE_LEVEL_MAP: Record<number, string> = {
  0: '普通版',
  1: '专业版',
  2: '旗舰版',
}
```

Sources: [src/constants/space.ts](src/constants/space.ts#L1-L14)

级别信息并不硬编码在前端，而是通过 API `/api/space/list/level` 从后端动态获取，保证服务端可以灵活调整配额策略而无需更新客户端：

```typescript
// API.SpaceLevel 类型定义
type SpaceLevel = {
  text?: string       // 显示文本，如 "普通版"
  value?: number      // 枚举值，如 0
  maxSize?: number    // 最大存储容量（字节）
  maxCount?: number   // 最大图片数量
}
```

Sources: [src/api/typings.d.ts](src/api/typings.d.ts#L472-L478)

在 `AddSpacePage.vue` 中，页面加载时立即调用 `listSpaceLevelUsingGet()` 获取级别列表，渲染在「空间级别介绍」卡片中供用户参考：

```vue
<a-typography-paragraph v-for="spaceLevel in spaceLevelList">
  {{ spaceLevel.text }}：大小 {{ formatSize(spaceLevel.maxSize) }}，数量 {{ spaceLevel.maxCount }}
</a-typography-paragraph>
```

Sources: [src/pages/space/AddSpacePage.vue](src/pages/space/AddSpacePage.vue#L41-L44)

### 1.3 正交矩阵

将类型与级别正交组合，得到完整的空间分类矩阵：

```mermaid
graph TB
    subgraph 空间类型维度
        PRIVATE[私有空间 0]
        TEAM[团队空间 1]
    end
    
    subgraph 空间级别维度
        COMMON[普通版 0]
        PRO[专业版 1]
        FLAGSHIP[旗舰版 2]
    end
    
    subgraph 组合空间
        P0[私有·普通版]
        P1[私有·专业版]
        P2[私有·旗舰版]
        T0[团队·普通版]
        T1[团队·专业版]
        T2[团队·旗舰版]
    end
    
    PRIVATE --> P0 & P1 & P2
    TEAM --> T0 & T1 & T2
    COMMON --> P0 & T0
    PRO --> P1 & T1
    FLAGSHIP --> P2 & T2
```

每种组合的语义：**类型决定「谁能用」，级别决定「能装多少」**。例如一个「团队·旗舰版」空间意味着该团队空间享有最高级别的存储配额。

## 二、数据模型与 API 设计

### 2.1 核心实体：Space

`Space` 实体是空间数据结构的核心，兼顾类型、级别与使用度量：

```typescript
type Space = {
  id?: number           // 唯一标识
  spaceName?: string    // 空间名称
  spaceType?: number    // 空间类型：0-私有，1-团队
  spaceLevel?: number   // 空间级别：0-普通版，1-专业版，2-旗舰版
  maxSize?: number      // 最大存储容量（由级别决定）
  maxCount?: number     // 最大图片数量（由级别决定）
  totalSize?: number    // 当前已用存储
  totalCount?: number   // 当前图片总数
  userId?: number       // 创建者 ID
  // ... 时间戳字段
}
```

Sources: [src/api/typings.d.ts](src/api/typings.d.ts#L456-L470)

`maxSize` 和 `maxCount` 由空间级别在服务端确定，但 `totalSize` 和 `totalCount` 是实时统计值，反映了空间的实际使用状况。

### 2.2 视图对象：SpaceVO

`SpaceVO` 在 `Space` 的基础上增加了前端权限校验所需的 `permissionList` 字段：

```typescript
type SpaceVO = {
  spaceLevel?: number
  spaceType?: number
  maxSize?: number
  maxCount?: number
  totalCount?: number
  totalSize?: number
  // ... 继承自 Space 的字段
  permissionList?: string[]  // 当前用户在该空间中的权限列表
  user?: UserVO              // 创建者信息
}
```

Sources: [src/api/typings.d.ts](src/api/typings.d.ts#L649-L664)

`permissionList` 是空间权限体系在前端落地的关键。服务端根据当前登录用户的身份（空间创建者、管理员、编辑者或浏览者），动态计算并返回该用户拥有的权限枚举值集合。前端据此决定 UI 元素的显示与隐藏。

### 2.3 空间相关 API 全景

| 接口路径 | 功能 | 请求体 / 参数 |
|----------|------|--------------|
| `POST /api/space/add` | 创建空间 | `SpaceAddRequest` |
| `POST /api/space/update` | 更新空间（限管理员） | `SpaceUpdateRequest` |
| `POST /api/space/edit` | 编辑空间（限创建者） | `SpaceEditRequest` |
| `POST /api/space/delete` | 删除空间 | `DeleteRequest` |
| `GET /api/space/get` | 获取 Space 实体 | `id` |
| `GET /api/space/get/vo` | 获取 SpaceVO（含权限列表） | `id` |
| `POST /api/space/list/page` | 分页查询 Space | `SpaceQueryRequest` |
| `POST /api/space/list/page/vo` | 分页查询 SpaceVO | `SpaceQueryRequest` |
| `GET /api/space/list/level` | 获取空间级别列表 | 无参数 |

Sources: [src/api/spaceController.ts](src/api/spaceController.ts#L1-L132)

其中 `SpaceQueryRequest` 支持按 `spaceType`、`spaceLevel`、`userId`、`spaceName` 等字段过滤，为管理后台的搜索筛选提供支撑：

```typescript
type SpaceQueryRequest = {
  spaceType?: number    // 按类型筛选
  spaceLevel?: number   // 按级别筛选
  userId?: number       // 按创建者筛选
  spaceName?: string    // 按名称模糊搜索
  current?: number
  pageSize?: number
  sortField?: string
  sortOrder?: string
}
```

Sources: [src/api/typings.d.ts](src/api/typings.d.ts#L479-L493)

## 三、前端交互流程

### 3.1 创建空间：从类型选择到级别配置

创建空间的完整流程如下：

```mermaid
sequenceDiagram
    actor User
    participant AddSpace as AddSpacePage.vue
    participant API as 后端API
    
    User->>AddSpace: 访问 /add_space?type=0（私有）或 /add_space?type=1（团队）
    AddSpace->>API: GET /api/space/list/level
    API-->>AddSpace: 返回级别列表 [{text, value, maxSize, maxCount}]
    AddSpace->>AddSpace: 渲染表单（名称 + 级别选择器）
    User->>AddSpace: 填写空间名称，选择级别，提交
    AddSpace->>API: POST /api/space/add {spaceName, spaceLevel, spaceType}
    API-->>AddSpace: 返回空间 ID
    AddSpace->>User: 跳转到 /space/{id}（空间详情页）
```

`AddSpacePage.vue` 通过路由参数 `type` 区分创建类型：`route.query.type` 未传入时默认为 `SPACE_TYPE_ENUM.PRIVATE`（私有空间）。页面标题动态渲染为「创建 私有空间」或「创建 团队空间」。

Sources: [src/pages/space/AddSpacePage.vue](src/pages/space/AddSpacePage.vue#L1-L158)

### 3.2 空间详情页：权限驱动的 UI 渲染

`SpaceDetailPage.vue` 是空间使用的核心界面，其 UI 元素的显示完全依赖于 `SpaceVO.permissionList` 中的权限标记：

```typescript
// 通过闭包创建权限检查器
function createPermissionChecker(permission: string) {
  return computed(() => {
    return (space.value.permissionList ?? []).includes(permission)
  })
}

const canManageSpaceUser = createPermissionChecker(SPACE_PERMISSION_ENUM.SPACE_USER_MANAGE)
const canUploadPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_UPLOAD)
const canEditPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
const canDeletePicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE)
```

Sources: [src/pages/space/SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L73-L82)

页面头部的进度条展示空间使用率——`(totalSize / maxSize) * 100`，配合 `formatSize` 提示文案「占用空间 xx MB / xx MB」，让用户随时感知配额消耗。

Sources: [src/pages/space/SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L28-L33)

### 3.3 我的空间：自动导航与兜底策略

`MySpacePage.vue` 作为用户空间入口，采用「查 → 转 → 创」三段式策略：

1. **查**：调用 `listSpaceVoByPageUsingPost` 查询当前用户的私有空间
2. **转**：若存在，直接 `router.replace(/space/${space.id})` 跳转至详情页
3. **创**：若不存在，`router.replace('/add_space')` 引导创建，并 `message.warning('请先创建空间')`

这一设计避免了用户每次需要手动选择空间，也防止了空状态下的白屏困惑。

Sources: [src/pages/space/MySpacePage.vue](src/pages/space/MySpacePage.vue#L18-L45)

## 四、管理后台：空间检索与批量操作

管理后台的 `SpaceManagePage.vue` 提供了面向管理员的空间治理面板，支持多维搜索与操作：

```mermaid
graph LR
    subgraph 搜索条件
        A[空间名称]
        B[空间级别]
        C[空间类别]
        D[用户ID]
    end
    
    subgraph 表格列
        E[ID]
        F[空间名称]
        G[级别标签]
        H[类别标签]
        I[使用情况]
        J[创建时间]
    end
    
    subgraph 操作
        K[分析]
        L[编辑]
        M[删除]
    end
    
    A & B & C & D --> 搜索
    搜索 --> E & F & G & H & I & J
    J --> K & L & M
```

搜索栏支持按 `spaceLevel` 和 `spaceType` 筛选，使用 `SPACE_LEVEL_OPTIONS` 和 `SPACE_TYPE_OPTIONS` 作为下拉选择源。表格中空间级别以无边框标签显示，空间类别以蓝色标签区分，使用情况同时展示存储与数量两个维度的占比。

Sources: [src/pages/admin/SpaceManagePage.vue](src/pages/admin/SpaceManagePage.vue#L1-L200)

## 五、路由体系：空间相关路径一览

空间相关路由集中在 `src/router/index.ts` 中，采用 `BasicLayout` 作为父布局：

| 路由路径 | 页面组件 | 功能 |
|----------|----------|------|
| `/add_space` | `AddSpacePage.vue` | 创建/修改空间 |
| `/my_space` | `MySpacePage.vue` | 我的空间（自动导航） |
| `/space/:id` | `SpaceDetailPage.vue` | 空间详情（图片列表与操作） |
| `/space_analyze` | `SpaceAnalyzePage.vue` | 空间数据分析 |
| `/admin/spaceManage` | `SpaceManagePage.vue` | 管理后台空间列表 |
| `/admin/spaceUserManage/:id` | `SpaceUserManagePage.vue` | 空间成员管理 |

Sources: [src/router/index.ts](src/router/index.ts#L27-L82)

所有 `/admin` 路径在 `access.ts` 的全局路由守卫中进行管理员角色校验，非 `admin` 角色的用户将被重定向至登录页。

Sources: [src/access.ts](src/access.ts#L31-L37)

## 六、设计要点与最佳实践

### 6.1 类型与级别的正交解耦

空间类型和空间级别是两条独立的枚举轴，互不依赖。这种正交设计的优势在于：

- **独立演进**：新增空间类型（如「共享空间」）无需修改级别体系，反之亦然
- **组合灵活**：6 种组合（2 类型 × 3 级别）覆盖了从个人免费使用到团队企业级需求的全部场景
- **前端简化**：两个枚举各自维护 `_MAP` 和 `_OPTIONS` 常量，UI 组件只需映射不需业务判断

### 6.2 动态级别配置

级别详情通过 API 动态获取而非前端硬编码。这意味着：
- 服务端可以调整各级别的 `maxSize` / `maxCount` 而无需前端发版
- 前端在创建页面中动态渲染级别介绍，始终保持与后端一致
- 后端可以按运营策略控制「目前仅支持开通普通版」的逻辑

### 6.3 空间使用度量

每个 `Space` 实体同时拥有配额字段（`maxSize` / `maxCount`）和已用字段（`totalSize` / `totalCount`），前端在详情页头部的进度条展示了 `(totalSize / maxSize) * 100` 的比率，在管理后台表格中则通过 `formatSize` 格式化后并排显示「已用 / 总量」。这种双向度量让用户和管理员都能一目了然地掌握空间健康度。

### 6.4 温馨提示

本节聚焦于空间类型与级别的定义与管理。关于团队空间中的**角色分配**（浏览者/编辑者/管理员）以及基于 `permissionList` 的**前端权限校验**，将在后续页面中详细展开：

- 空间成员管理：浏览者/编辑者/管理员角色分配 → [空间成员管理](15-kong-jian-cheng-yuan-guan-li-liu-lan-zhe-bian-ji-zhe-guan-li-yuan-jiao-se-fen-pei)
- 空间权限枚举与前端权限校验 → [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan)
- 空间分析六大维度 → [空间分析六大维度](20-kong-jian-fen-xi-liu-da-wei-du-shi-yong-liang-fen-lei-biao-qian-da-xiao-yong-hu-xing-wei-pai-xing)