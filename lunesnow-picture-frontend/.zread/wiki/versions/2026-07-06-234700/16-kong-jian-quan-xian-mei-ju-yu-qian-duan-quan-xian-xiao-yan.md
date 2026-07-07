空间权限系统是协作云图库中**团队空间**的核心基础设施。不同于全局角色（管理员/普通用户），空间权限在"空间"这个独立容器内定义了用户能做什么——能否上传图片、编辑图片、管理成员等。本文从前端视角剖析权限枚举的定义、权限校验的通用模式，以及如何在前端组件中利用后端下发的权限列表实现精准的 UI 控制。

## 从角色到权限：空间权限枚举的定义

### 空间角色：语义化的访问身份

在团队协作场景中，"角色"是对用户身份的语义化描述。本项目定义了三种空间角色，记录在 `src/constants/space.ts` 中：

- **浏览者（viewer）**：仅能查看空间内的图片，无编辑或上传能力
- **编辑者（editor）**：可以上传和编辑图片，但不能管理空间成员
- **管理员（admin）**：拥有全部权限，包括成员管理和空间设置

这三个角色通过枚举常量集中管理：

```typescript
// 空间角色枚举 — 语义化角色标识
export const SPACE_ROLE_ENUM = {
  VIEWER: "viewer",     // 浏览者：只读
  EDITOR: "editor",     // 编辑者：读写
  ADMIN: "admin",       // 管理员：完全控制
} as const;

// 空间角色文本映射 — 用于 UI 展示
export const SPACE_ROLE_MAP: Record<string, string> = {
  viewer: "浏览者",
  editor: "编辑者",
  admin: "管理员",
};
```

角色到中文文本的映射用于下拉选择器、表格列等场景。`SPACE_ROLE_OPTIONS` 则基于映射自动生成为 Ant Design Select 组件所需的 `{ label, value }` 格式选项数组。

Sources: [src/constants/space.ts](src/constants/space.ts#L30-L56)

### 空间权限枚举：细粒度的操作许可

与角色不同，"权限"是更细粒度的操作许可。后端根据用户的空间角色计算出该用户拥有的权限列表（`permissionList`），前端基于此列表做 UI 级别的控制。空间权限枚举定义了五种操作：

| 枚举常量 | 权限字符串 | 含义 | 对应后端端点 |
|---|---|---|---|
| `SPACE_USER_MANAGE` | `"spaceUser:manage"` | 管理空间成员 | `/api/spaceUser/*` |
| `PICTURE_VIEW` | `"picture:view"` | 查看空间图片 | `/api/picture/get/*` |
| `PICTURE_UPLOAD` | `"picture:upload"` | 上传图片到空间 | `/api/picture/upload` |
| `PICTURE_EDIT` | `"picture:edit"` | 编辑空间中的图片 | `/api/picture/edit` |
| `PICTURE_DELETE` | `"picture:delete"` | 删除空间中的图片 | `/api/picture/delete` |

在代码中，它们以 `as const` 断言定义，确保字符串字面量类型得以保留：

```typescript
export const SPACE_PERMISSION_ENUM = {
  SPACE_USER_MANAGE: "spaceUser:manage",
  PICTURE_VIEW: "picture:view",
  PICTURE_UPLOAD: "picture:upload",
  PICTURE_EDIT: "picture:edit",
  PICTURE_DELETE: "picture:delete",
} as const;
```

这种设计遵循 RBAC（基于角色的访问控制）的变体——后端维护"角色→权限"的映射表，前端只感知最终的"权限列表"，无需理解角色到权限的推导逻辑。

Sources: [src/constants/space.ts](src/constants/space.ts#L59-L77)

## 权限校验的通用模式：createPermissionChecker

在整个前端中，权限校验遵循统一的函数式工厂模式。这个模式在 `SpaceDetailPage.vue` 和 `PictureDetailPage.vue` 中均有体现：

```typescript
// 通用权限检查工厂函数
function createPermissionChecker(permission: string) {
  return computed(() => {
    return (space.value.permissionList ?? []).includes(permission)
  })
}

// 使用方式：定义具名计算属性
const canManageSpaceUser = createPermissionChecker(SPACE_PERMISSION_ENUM.SPACE_USER_MANAGE)
const canUploadPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_UPLOAD)
const canEditPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
const canDeletePicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE)
```

### 设计要点

`createPermissionChecker` 接受一个权限字符串，返回一个 `ComputedRef<boolean>`。其核心逻辑是：从响应式数据源（`space.value` 或 `picture.value`）中读取 `permissionList` 数组，检查目标权限是否存在于数组中。`?? []` 空值合并操作保证了当后端尚未返回数据或返回的 `permissionList` 为 `undefined` 时，权限判断默认为 `false`——即**默认拒绝**的安全原则。

权限校验的响应式数据源有两个层级：

1. **空间级别**（`SpaceVO.permissionList`）：描述当前用户在某个空间内拥有的权限，用于空间详情页的"创建图片"按钮、"成员管理"按钮等
2. **图片级别**（`PictureVO.permissionList`）：描述当前用户对某张具体图片的操作权限，用于图片详情页的"编辑"和"删除"按钮

这两种数据均在对应的 VO（View Object）中由后端组装并返回。

Sources: [src/pages/space/SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L69-L81) | [src/pages/picture/PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L118-L129)

## 前端权限校验的实战场景

### 场景一：空间详情页的按钮级控制

`SpaceDetailPage.vue` 是权限校验最集中的页面。用户进入一个空间后，页面会调用 `getSpaceVoByIdUsingGet` 获取空间详情，响应中包含 `permissionList`。随后，四个计算属性控制着顶部操作栏的按钮显隐：

```typescript
// 权限字符串 → 计算属性 → 模板 v-if
const canManageSpaceUser = createPermissionChecker(SPACE_PERMISSION_ENUM.SPACE_USER_MANAGE)
const canUploadPicture  = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_UPLOAD)
const canEditPicture     = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
const canDeletePicture   = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE)
```

在模板中，按钮通过 `v-if` 绑定这些计算属性：

```html
<!-- 仅拥有上传权限时显示"创建图片"按钮 -->
<a-button v-if="canUploadPicture" type="primary" @click="router.push('/add_picture?spaceId=' + id)">
  + 创建图片
</a-button>

<!-- 仅拥有成员管理权限时显示"成员管理"和"空间分析" -->
<a-button v-if="canManageSpaceUser" ghost :icon="h(TeamOutlined)" @click="...">
  成员管理
</a-button>
<a-button v-if="canManageSpaceUser" ghost :icon="h(BarChartOutlined)" @click="...">
  空间分析
</a-button>

<!-- 仅拥有编辑权限时显示"批量编辑" -->
<a-button v-if="canEditPicture" :icon="h(EditOutlined)" @click="doBatchEdit">
  批量编辑
</a-button>
```

此外，`canEditPicture` 和 `canDeletePicture` 还通过 props 传递给子组件 `PictureList`：

```html
<PictureList
  :dataList="dataList"
  :loading="loading"
  :showOp="true"
  :canEdit="canEditPicture"    <!-- 传递给子组件 -->
  :canDelete="canDeletePicture" <!-- 传递给子组件 -->
  :onReload="fetchData"
/>
```

`PictureList` 组件在渲染每张图片卡片时，会根据 `canEdit` 和 `canDelete` 的 props 值决定是否显示编辑和删除图标按钮。

Sources: [src/pages/space/SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L23-L47) | [src/components/picture/PictureList.vue](src/components/picture/PictureList.vue#L58-L60)

### 场景二：图片详情页的操作按钮控制

在 `PictureDetailPage.vue` 中，同样的 `createPermissionChecker` 模式被复用，但数据源换成了 `picture.value.permissionList`：

```typescript
const picture = ref<API.PictureVO>({})

// 从图片的 permissionList 中检查权限
const canEdit = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
const canDelete = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE)
```

模板中的"编辑"和"删除"按钮据此控制：

```html
<a-button v-if="canEdit" block @click="doEdit">
  <EditOutlined /> 编辑
</a-button>
<a-button v-if="canDelete" block danger @click="doDelete">
  <DeleteOutlined /> 删除
</a-button>
```

这种"每个 VO 自带权限列表"的设计使得权限判断不依赖全局状态或角色推导——后端已经替前端算好了"这个用户能不能做这件事"，前端只需做集合包含判断。

Sources: [src/pages/picture/PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L118-L129) | [src/pages/picture/PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L62-L66)

### 场景三：空间成员管理页面的角色分配

在 `SpaceUserManagePage.vue` 中，管理员可以查看、添加、修改和删除空间成员。每个成员（`SpaceUserVO`）的 `spaceRole` 字段标识了其在当前空间中的角色。

角色修改通过下拉选择器实现，选项来自 `SPACE_ROLE_OPTIONS`：

```html
<a-select
  v-model:value="record.spaceRole"
  :options="SPACE_ROLE_OPTIONS"
  @change="(value) => editSpaceRole(value, record)"
/>
```

页面本身需要 `SPACE_USER_MANAGE` 权限才能访问（由后端接口鉴权），前端通过路由参数 `/admin/spaceUserManage/:id` 由 `SpaceDetailPage` 中的"成员管理"按钮导航进入。

Sources: [src/pages/admin/SpaceUserManagePage.vue](src/pages/admin/SpaceUserManagePage.vue#L48-L53)

## 权限体系的三层架构

```mermaid
graph TD
    A[用户登录] --> B[获取 LoginUserVO]
    B --> C[路由守卫 access.ts]
    C --> D{是否为 /admin 路径?}
    D -->|否| E[通行]
    D -->|是| F{userRole === 'admin'?}
    F -->|是| E
    F -->|否| G[跳转登录页]

    H[进入空间页面] --> I[调用 getSpaceVoByIdUsingGet]
    I --> J[后端计算权限]
    J --> K[返回 SpaceVO.permissionList]
    K --> L[createPermissionChecker 生成计算属性]
    L --> M[模板 v-if 驱动 UI 显隐]

    N[进入图片详情页] --> O[调用 getPictureVoByIdUsingGet]
    O --> P[返回 PictureVO.permissionList]
    P --> Q[createPermissionChecker 生成计算属性]
    Q --> R[编辑/删除按钮 v-if 控制]
```

| 层级 | 职责 | 关键文件 |
|---|---|---|
| **枚举层** | 定义空间角色和权限的常量字符串 | `src/constants/space.ts` |
| **数据层** | 后端返回的 VO 中携带 `permissionList` | `src/api/typings.d.ts`（SpaceVO / PictureVO） |
| **校验层** | 基于 `createPermissionChecker` 工厂函数控制组件行为 | `src/pages/space/SpaceDetailPage.vue` / `src/pages/picture/PictureDetailPage.vue` |

## 路由守卫与空间权限的职责分离

值得注意的是，前端路由守卫（`access.ts`）**不处理空间级别的权限**。它的职责仅限于：

1. **登录状态检查**：所有非公开页面（非 `/user/login`、`/user/register`）都需要已登录用户
2. **管理员全局权限**：`/admin/*` 路径需要 `userRole === 'admin'` 的系统级管理员权限

```typescript
router.beforeEach(async (to, from, next) => {
  // 公开页面放行
  if (['/user/login', '/user/register'].includes(to.path)) { ... }
  // 未登录跳转
  if (!loginUser || !loginUser.id) { ... }
  // 管理员校验
  if (to.path.startsWith('/admin') && loginUser.userRole !== 'admin') { ... }
  next()
})
```

空间权限的校验完全由页面组件在运行时完成。这是因为空间权限依赖于具体的空间 ID 和用户在该空间中的角色，而这两个信息在路由配置阶段不可知——用户可能同时属于多个空间，每个空间拥有不同的角色。这种设计体现了 **"全局身份在路由层控制，空间权限在组件层控制"** 的原则。

Sources: [src/access.ts](src/access.ts#L5-L43)

## 设计范式总结

```mermaid
graph LR
    subgraph 后端
        A[用户空间角色] --> B[角色→权限映射]
        B --> C[permissionList: string[]]
    end
    subgraph 前端
        C --> D[createPermissionChecker]
        D --> E[canEdit, canDelete...]
        E --> F[模板 v-if 控制显隐]
    end
```

空间权限枚举与前端校验机制的设计遵循了几个关键原则：

- **声明式而非命令式**：权限通过 computed 计算属性声明，Vue 的响应式系统自动追踪变化，无需手动调用检查函数
- **默认拒绝**：`permissionList` 为 `undefined` 或空数组时，所有权限计算属性均为 `false`，符合最小权限原则
- **职责分离**：路由守卫管登录和全局角色，组件管空间权限，互不干扰
- **后端兜底**：前端权限控制仅作用于 UI 层（按钮显隐），真正的数据安全由后端接口鉴权保障

对于初学者而言，理解这个模式的关键在于记住：**前端不做权限推导，只做权限判断**。后端告诉你"这个用户有什么权限"，前端只需要检查"我想要的这个权限在不在列表里"即可。

---

**下一步阅读**：了解完空间权限的前端校验后，可以继续探索 [WebSocket 实时编辑架构：心跳保活与指数退避重连](17-websocket-shi-shi-bian-ji-jia-gou-xin-tiao-bao-huo-yu-zhi-shu-tui-bi-zhong-lian) 来理解空间内图片的协作编辑机制，或者查看 [空间成员管理：浏览者 / 编辑者 / 管理员角色分配](15-kong-jian-cheng-yuan-guan-li-liu-lan-zhe-bian-ji-zhe-guan-li-yuan-jiao-se-fen-pei) 了解角色在成员管理页面的具体操作。