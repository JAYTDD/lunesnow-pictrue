团队空间的本质在于多人协作，而协作的前提是**精确的权限分层**。空间成员管理体系围绕三种角色（浏览者、编辑者、管理员）构建，通过前端路由守卫、权限校验函数与后端 API 的联动，实现对空间内成员的增删改查与角色动态调整。本文从前端视角拆解这一体系的实现架构。

## 角色枚举与权限模型

角色定义的源头位于 `src/constants/space.ts`，这里声明了三个核心枚举值：

```typescript
export const SPACE_ROLE_ENUM = {
  VIEWER: "viewer",
  EDITOR: "editor",
  ADMIN: "admin",
} as const;
```

与之对应的中文文本映射 `SPACE_ROLE_MAP` 将 `viewer`、`editor`、`admin` 分别映射为「浏览者」「编辑者」「管理员」。这个枚举被下游多处引用——成员管理页面的角色选择器依赖 `SPACE_ROLE_OPTIONS`（由 `SPACE_ROLE_MAP` 推导生成的 `{ label, value }[]` 结构），而权限校验则通过另一套枚举 `SPACE_PERMISSION_ENUM` 完成。

`SPACE_PERMISSION_ENUM` 定义了六个字符串常量，构成空间内操作的细粒度权限标记：

| 权限标记 | 含义 | 典型关联角色 |
|---|---|---|
| `spaceUser:manage` | 成员管理（添加/删除/改角色） | admin |
| `picture:view` | 查看图片 | viewer, editor, admin |
| `picture:upload` | 上传图片 | editor, admin |
| `picture:edit` | 编辑图片（修改分类/标签等） | editor, admin |
| `picture:delete` | 删除图片 | admin |

这些权限标记并不直接分配给用户，而是通过**后端服务根据用户的空间角色动态计算**，最终以 `permissionList: string[]` 数组的形式挂载在 `SpaceVO` 响应体中返回前端。前端不做权限判定，只做权限展示——这是整个体系的安全基石。

Sources: [constants/space.ts](src/constants/space.ts#L42-L77), [typings.d.ts](src/api/typings.d.ts#L597-L620)

## 权限校验：从 SpaceVO 到 UI 开关

空间详情页 `SpaceDetailPage.vue` 是权限校验的典型消费者。每次进入页面时，`fetchSpaceDetail` 调用 `getSpaceVoByIdUsingGet` 获取 `SpaceVO`，响应体中包含 `permissionList` 数组。前端通过工厂函数 `createPermissionChecker` 生成响应式的计算属性：

```typescript
function createPermissionChecker(permission: string) {
  return computed(() => {
    return (space.value.permissionList ?? []).includes(permission)
  })
}
```

以此派生出四个权限开关：

```
canManageSpaceUser = createPermissionChecker("spaceUser:manage")
canUploadPicture   = createPermissionChecker("picture:upload")
canEditPicture     = createPermissionChecker("picture:edit")
canDeletePicture   = createPermissionChecker("picture:delete")
```

这些布尔值驱动着模板中条件渲染的按钮组：`v-if="canManageSpaceUser"` 控制「成员管理」和「空间分析」按钮的显隐；`v-if="canUploadPicture"` 控制「+ 创建图片」按钮；`canEditPicture` 和 `canDeletePicture` 则传递给 `PictureList` 子组件，控制每张图片的操作项。

这种模式的关键优势在于**声明式与响应式**——后端角色变更后，前端只需重新获取 `SpaceVO`，所有权限开关自动刷新，无需手动维护任何状态同步逻辑。

Sources: [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L74-L99)

## 成员管理页面：CRUD 全流程

`SpaceUserManagePage.vue` 是成员管理的核心界面，通过路由 `/admin/spaceUserManage/:id` 访问，`:id` 为空间 ID。路由配置中启用了 `props: true`，将路径参数直接注入组件 `Props`。

```mermaid
flowchart TB
    A[用户访问 /admin/spaceUserManage/:id] --> B{路由守卫检查}
    B -->|未登录| C[跳转 /user/login]
    B -->|非 admin 角色| C
    B -->|已登录且为 admin| D[加载 SpaceUserManagePage]
    D --> E[onMounted → fetchData]
    E --> F[listSpaceUserUsingPost { spaceId }]
    F --> G[渲染 Ant Design Table]
    
    H[输入用户 ID] --> I[handleSubmit]
    I --> J[addSpaceUserUsingPost]
    J --> K{code === 0?}
    K -->|是| L[message.success + 刷新列表]
    K -->|否| M[message.error]
    
    N[切换角色下拉] --> O[editSpaceRole]
    O --> P[editSpaceUserUsingPost { id, spaceRole }]
    
    Q[点击删除] --> R[doDelete]
    R --> S[deleteSpaceUserUsingPost { id }]
    S --> L

    subgraph 权限校验层
        B
    end
    subgraph 数据展示层
        E --> F --> G
    end
    subgraph 操作层
        H --> I --> J --> K
        N --> O --> P
        Q --> R --> S
    end
```

**添加成员**：页面顶部表单接收 `userId` 输入，提交时调用 `addSpaceUserUsingPost`。请求体包含 `spaceId`（从路由参数获取）和 `userId`（用户输入），`spaceRole` 字段可选——若未传入，后端通常会赋予默认角色（一般为 `viewer`）。

**角色修改**：表格中每行的「角色」列渲染为 `a-select` 下拉框，选项来源为 `SPACE_ROLE_OPTIONS`。选择变化时立即触发 `editSpaceRole`，调用 `editSpaceUserUsingPost` 提交 `{ id, spaceRole }`。这是一个「即时保存」而非「表单保存」的设计——选择即生效，减少了操作步骤，但也意味着没有二次确认，适合管理高频场景。

**删除成员**：操作列的「删除」按钮调用 `deleteSpaceUserUsingPost`，删除后自动刷新列表。删除操作不可逆，生产环境中可考虑补充二次确认弹窗（`Modal.confirm`）。

所有操作成功后均重新调用 `fetchData` 刷新列表，保证 UI 与后端数据一致。

Sources: [SpaceUserManagePage.vue](src/pages/admin/SpaceUserManagePage.vue#L1-L135), [router/index.ts](src/router/index.ts#L39-L44), [spaceUserController.ts](src/api/spaceUserController.ts#L1-L87)

## 前端路由守卫的双层保护

访问成员管理页面需要经过两层校验，定义在 `src/access.ts` 中：

1. **登录校验**：所有非公开页面（排除 `/user/login` 和 `/user/register`）均需登录。未登录时携带 `redirect` 参数跳转登录页，登录后自动回到目标页面。
2. **角色校验**：路径以 `/admin` 开头的页面要求当前用户 `userRole === 'admin'`。不满足时拦截并提示「没有权限」。

这意味着即使前端通过 URL 直接访问 `/admin/spaceUserManage/1`，非管理员用户也无法进入页面。但需注意：**前端路由守卫只是用户体验层的辅助手段**，真正的安全边界在后端——后端接口同样需要校验操作者的空间角色和权限。

Sources: [access.ts](src/access.ts#L1-L43)

## 数据模型与 API 契约

成员管理涉及的核心 TypeScript 类型在 `typings.d.ts` 中定义，构成完整的请求-响应契约：

| 类型 | 用途 | 关键字段 |
|---|---|---|
| `SpaceUser` | 数据库实体映射 | `id, spaceId, userId, spaceRole` |
| `SpaceUserVO` | 前端展示视图对象 | 继承自 SpaceUser，附加 `user: UserVO` 和 `space: SpaceVO` |
| `SpaceUserAddRequest` | 添加成员请求体 | `spaceId, userId, spaceRole?` |
| `SpaceUserEditRequest` | 修改角色请求体 | `id, spaceRole` |
| `SpaceUserQueryRequest` | 列表/查询请求体 | `spaceId, userId?, spaceRole?` |

`SpaceUserVO` 中的 `user` 字段携带了 `UserVO`（包含 `userName` 和 `userAvatar`），使表格可以直接渲染头像和用户名。`space` 字段携带 `SpaceVO`（包含 `permissionList`），后续可扩展为在成员页面中展示每个成员的实际权限列表。

Sources: [typings.d.ts](src/api/typings.d.ts#L531-L596)

## 架构洞察与演进方向

当前成员管理的前端实现遵循「后端驱动权限，前端声明渲染」的模式，这是正确的架构选择。有几个值得关注的演进方向：

**批量添加成员**：当前每次只能添加一个用户（输入单个 userId），对于团队空间初始化场景效率较低。可扩展为支持输入多个 userId（逗号分隔或批量导入），后端批量创建 `SpaceUser` 记录。

**角色初始值**：添加成员时未指定 `spaceRole`，完全依赖后端默认值。前端的 `formData` 可增加角色选择器，让管理员在添加时直接指定角色，减少后续修改步骤。

**操作确认与撤销**：删除成员和修改角色均为即时操作，无二次确认。可引入 `Modal.confirm` 或「撤销」通知（如 Ant Design 的 `notification` 配合 `undo` 按钮），降低误操作风险。

**权限可视化**：当前 `SpaceVO.permissionList` 仅以字符串数组存在，可扩展为在成员管理表格中增加「有效权限」列，将 `permissionList` 映射为可读标签，让管理员清晰了解每个成员的最终权限集。

Sources: [SpaceUserManagePage.vue](src/pages/admin/SpaceUserManagePage.vue#L68-L84), [constants/space.ts](src/constants/space.ts#L69-L77)

---

**继续阅读**：接下来建议阅读 [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan)，深入了解 `SPACE_PERMISSION_ENUM` 与 `SpaceVO.permissionList` 的完整校验机制。如想了解空间本身的管理功能，可参阅 [空间管理：空间列表、详情与成员管理](29-kong-jian-guan-li-kong-jian-lie-biao-xiang-qing-yu-cheng-yuan-guan-li)。