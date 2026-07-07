本文将深入剖析雪屿协作云图库前端的权限体系：系统如何区分管理员与普通用户，在路由导航、UI 菜单和 HTTP 请求三个层面实施访问控制，以及登录认证的状态管理策略。理解这一模型是掌握后台管理面板（用户管理、图片审核、空间管控）和前端权限校验的基础。

## 权限模型的数据基础

系统的角色模型采用简洁的**二元结构**：`admin`（管理员）与普通用户（非 admin）。这一角色信息存储在服务端返回的 `LoginUserVO` 对象的 `userRole?: string` 字段中。

```typescript
// src/api/typings.d.ts#L243-L253
type LoginUserVO = {
  id?: number
  userAccount?: string
  userName?: string
  userAvatar?: string
  userProfile?: string
  userRole?: string   // "admin" 或 undefined（普通用户）
  createTime?: string
  editTime?: string
  updateTime?: string
}
```

管理员用户在 `userRole` 字段中携带字符串 `"admin"`，普通用户则该字段为 `undefined`。这一二元判断贯穿整个权限校验链路。在用户管理页面的表格中，角色列的渲染逻辑直接体现了这种判断：

```vue
<!-- src/pages/admin/UserManagePage.vue#L43-L48 -->
<a-tag :color="record.userRole === 'admin' ? 'success' : 'default'" :bordered="false">
  {{ record.userRole === 'admin' ? '管理员' : '用户' }}
</a-tag>
```

角色为 admin 时显示绿色标签"管理员"，否则显示灰色标签"用户"。

Sources: [typings.d.ts](src/api/typings.d.ts#L243-L253), [UserManagePage.vue](src/pages/admin/UserManagePage.vue#L43-L48)

## 三层访问控制架构

整个前端的权限控制不是单点防御，而是构建在路由层、UI 层和 HTTP 层的三层体系之上。每一层解决不同的问题：路由层防止未授权页面的直接访问，UI 层隐藏不可用的导航入口，HTTP 层作为后端校验的兜底防线。

```mermaid
flowchart TB
    subgraph Layer1["第一层：路由守卫（access.ts）"]
        A[用户发起导航] --> B{路径是否公开？}
        B -->|/user/login, /user/register| C[放行]
        B -->|其他路径| D{登录状态检查}
        D -->|未登录| E[重定向到登录页<br>携带 redirect 参数]
        D -->|已登录| F{路径以 /admin 开头？}
        F -->|否| C
        F -->|是| G{userRole === 'admin'？}
        G -->|否| H[提示"没有权限"<br>重定向到登录页]
        G -->|是| C
    end

    subgraph Layer2["第二层：UI 菜单过滤（GlobalHeader.vue）"]
        I[originItems 含 admin 菜单项] --> J[filterMenus 函数]
        J --> K{菜单 key 以 /admin 开头？}
        K -->|是| L{loginUser.userRole !== 'admin'？}
        L -->|是| M[过滤掉该菜单项]
        L -->|否| N[保留菜单项]
        K -->|否| N
    end

    subgraph Layer3["第三层：HTTP 响应处理（request.ts）"]
        O[后端返回 401] --> P{是否在登录/注册页？}
        P -->|否| Q[重定向到登录页]
        O --> R[后端返回 403]
        R --> S[提示"没有权限访问该资源"]
    end
```

Sources: [access.ts](src/access.ts#L1-L42), [GlobalHeader.vue](src/components/layout/GlobalHeader.vue#L64-L106), [request.ts](src/request.ts#L157-L167)

### 第一层：路由守卫（Route Guard）

路由守卫是整个权限体系的入口闸门，定义在 `src/access.ts` 中。它使用 `router.beforeEach` 全局前置守卫拦截每一次路由跳转：

**公开页面放行规则**：`/user/login` 和 `/user/register` 两个路径无条件放行。对于登录页，还额外保留了 `redirect` 查询参数，以便登录后跳转回原目标页面。Sources: [access.ts](src/access.ts#L9-L17)

**首次请求获取用户信息**：守卫中通过 `firstFetchLoginUser` 布尔标志控制——仅在应用启动后的第一次路由跳转时调用 `loginUserStore.fetchLoginUser()` 从后端获取最新的用户信息。后端不可用时，静默降级，保持本地缓存状态，不阻塞路由。这是一个**优雅降级**的设计：不将后端可用性作为前端可用的前提条件。Sources: [access.ts](src/access.ts#L21-L29)

**未登录状态拦截**：如果用户未登录（`loginUser.id` 不存在），直接重定向到 `/user/login?redirect=${to.fullPath}`。`redirect` 参数保留了用户试图访问的原始路径，登录成功后可以精确回跳。Sources: [access.ts](src/access.ts#L31-L34)

**管理员路径校验**：当目标路径以 `/admin` 开头时（如 `/admin/userManage`、`/admin/pictureManage`、`/admin/spaceManage`），守卫检查 `loginUser.userRole !== 'admin'`。若非管理员，弹出"没有权限"的错误提示并重定向到登录页。这里有一个值得注意的细节：普通用户访问 admin 页面被重定向到登录页而非首页，体现了较为严格的安全策略。Sources: [access.ts](src/access.ts#L36-L40)

路由注册表中有四条 admin 路径：

```typescript
// src/router/index.ts#L27-L46
{ path: 'admin/userManage',        name: '用户管理',     component: () => import('@/pages/admin/UserManagePage.vue') }
{ path: 'admin/pictureManage',     name: '图片管理',     component: () => import('@/pages/admin/PictureManagePage.vue') }
{ path: 'admin/spaceManage',       name: '空间管理',     component: () => import('@/pages/admin/SpaceManagePage.vue') }
{ path: 'admin/spaceUserManage/:id', name: '空间成员管理', component: () => import('@/pages/admin/SpaceUserManagePage.vue'), props: true }
```

Sources: [router/index.ts](src/router/index.ts#L27-L46)

### 第二层：UI 菜单过滤（Menu Filtering）

路由守卫解决了"不能访问"的问题，但管理员与普通用户共用一个导航菜单会导致：普通用户能看到管理员入口却无法访问，体验不佳。`GlobalHeader.vue` 中的 `filterMenus` 函数负责根据用户角色**动态过滤导航菜单项**。

```typescript
// src/components/layout/GlobalHeader.vue#L95-L106
const filterMenus = (menus = [] as MenuProps['items']) => {
  return menus?.filter((menu) => {
    // 管理员才能看到 /admin 开头的菜单
    if (menu?.key?.startsWith('/admin')) {
      const loginUser = loginUserStore.loginUser
      if (!loginUser || loginUser.userRole !== 'admin') {
        return false
      }
    }
    return true
  })
}
```

菜单列表通过 `computed` 计算属性动态生成，当 `loginUserStore` 中的用户状态变化时自动重新计算：

```typescript
const items = computed(() => filterMenus(originItems))
```

这意味着：如果用户在页面打开期间角色发生了变化（例如管理员降级为普通用户），导航菜单会**即时响应**，隐藏管理员入口。Sidebar 组件（`GlobalSider.vue`）没有包含 admin 相关的菜单项，管理功能仅出现在顶部导航栏中，体现了功能模块的清晰分离。

Sources: [GlobalHeader.vue](src/components/layout/GlobalHeader.vue#L94-L109)

### 第三层：HTTP 响应层（401 / 403 处理）

前两层防御的是**合法用户越权访问未授权页面**。当遇到**会话过期**或**后端 API 级别权限校验拒绝**时，由 `request.ts` 中的 HTTP 响应拦截器提供兜底保护：

**401 自动重定向**：当后端返回 401 状态码时，拦截器检查当前是否在登录/注册页面（白名单 `LOGIN_WHITE_LIST`），若不在则自动跳转到登录页并附带当前页面 URL 作为 `redirect` 参数。为了防止重复弹窗和跳转风暴，使用 `isRedirecting401` 标志和 3 秒冷却窗口进行防抖。Sources: [request.ts](src/request.ts#L81-L103)

**403 权限提示**：后端返回 403 时，触发统一的"没有权限访问该资源"提示，但**不跳转页面**。这与路由守卫的行为不同：路由守卫将非管理员重定向到登录页，而 HTTP 403 停留在当前页面仅显示错误提示。两者的区别在于——路由守卫拦截的是页面级导航，HTTP 防御是 API 级调用。Sources: [request.ts](src/request.ts#L162-L164)

**三层体系对比**：

| 防御层级 | 位置 | 触发时机 | 失败处理 |
|---------|------|---------|---------|
| 路由守卫 | `access.ts` | 页面导航前 | 重定向到登录页 + 提示"没有权限" |
| UI 菜单过滤 | `GlobalHeader.vue` | 菜单渲染时 | 隐藏 admin 菜单项 |
| HTTP 响应拦截 | `request.ts` | API 响应后 | 401 重定向 / 403 提示 |

## 登录认证的状态管理

权限校验的前提是"知道当前用户是谁"。`useLoginUserStore`（Pinia Store）管理登录用户的状态，其设计体现了**离线优先**和**优雅降级**的工程哲学。

### 状态初始化与本地持久化

Store 初始化时，优先从 `localStorage` 读取缓存的用户信息（`loadFromStorage` 函数），读取失败或数据不完整时返回 `null`，此时使用默认值 `{ userName: '未登录' }`。这意味着：

- 即使后端不可用，前端仍然能展示用户名（虽然可能不是最新数据）
- 页面刷新后，用户不会瞬间看到"未登录"状态再跳转到登录页，因为 `localStorage` 的读取是同步且毫秒级的

```typescript
// src/stores/useLoginUserStore.ts#L7-L23
const STORAGE_KEY = 'loginUser'

function loadFromStorage(): API.LoginUserVO | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const user = JSON.parse(raw) as API.LoginUserVO
      if (user?.id) return user
    }
  } catch {}
  return null
}

const loginUser = ref<API.LoginUserVO>(loadFromStorage() || { userName: '未登录' })
```

Sources: [useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L1-L24)

### 远程获取与同步

`fetchLoginUser` 方法调用后端 `GET /api/user/get/login` 接口获取当前登录用户信息（基于 Cookie 会话）。请求成功后，同时更新 Pinia 的响应式状态和 `localStorage`。请求失败时静默处理，不抛出异常，确保不阻塞页面渲染。这正是路由守卫中首次导航时调用的方法。Sources: [useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L28-L39)

### 登录流程的完整链条

用户从登录页提交凭证到最终看到目标页面的完整链路如下：

```
用户提交账号密码
       ↓
POST /api/user/login → 后端校验凭证 → 设置 Cookie（Set-Cookie）
       ↓
响应成功 → loginUserStore.fetchLoginUser()
       ↓
GET /api/user/get/login → 获取完整用户信息（含 userRole）
       ↓
写入 Pinia + localStorage
       ↓
router.push(redirect || '/')  →  触发 router.beforeEach
       ↓
路由守卫通过 → 渲染目标页面
       ↓
GlobalHeader 根据 userRole 过滤菜单
```

登录页的 `handleSubmit` 函数先调用 `userLoginUsingPost` 完成认证，再调用 `fetchLoginUser` 获取用户详情，最后根据 `redirect` 查询参数决定跳转目标：

```typescript
// src/pages/user/UserLoginPage.vue#L49-L72
const handleSubmit = async (values: API.UserLoginRequest) => {
  res = await userLoginUsingPost(values)
  if (res.data.code === 0 && res.data.data) {
    await loginUserStore.fetchLoginUser()
    message.success('登录成功')
    const redirect = route.query.redirect as string
    router.push({ path: redirect || '/', replace: true })
  }
}
```

退出登录时，调用 `POST /api/user/logout` 清除服务端会话，然后将 Store 中的用户信息重置为 `{ userName: '未登录' }`——注意这里**没有主动删除 `localStorage` 中的缓存**，而是通过覆盖写入的方式更新。这意味着下次 `loadFromStorage` 读取到的是重置后的（不含 id 的）用户对象，`loginUser.id` 为 `undefined`，从而触发未登录判断。Sources: [UserLoginPage.vue](src/pages/user/UserLoginPage.vue#L49-L72), [GlobalHeader.vue](src/components/layout/GlobalHeader.vue#L127-L138)

## 权限体系的关键设计决策

**为什么路由守卫中将非管理员重定向到登录页而非首页？** 这可能是为了强制用户重新认证：一个非管理员用户试图访问管理页面，可能意味着会话污染或 Cookie 异常，重定向到登录页可以触发完整的认证流程刷新用户信息。HTTP 层的 403 处理则选择了更温和的方式（仅提示），因为 API 调用被拒绝不一定是用户的身份问题，也可能是操作权限不足（例如在无权修改的空间中编辑图片）。

**本地存储与远程获取的双重策略**：`localStorage` 提供了"闪速启动"的能力，避免了每次页面刷新都需要等待后端接口返回用户信息。但本地数据可能过期（例如管理员被降级后，本地仍缓存着 `admin` 角色）。为了解决这个问题，路由守卫通过 `firstFetchLoginUser` 标志确保**应用启动后的第一次路由跳转必定请求后端**，拉取最新数据覆盖本地缓存。

**三层防御不是冗余而是互补**：路由守卫拦截"试图访问"（页面级别），菜单过滤拦截"试图看到"（UI 级别），HTTP 拦截拦截"试图调用"（API 级别）。没有路由守卫，用户可以通过直接输入 URL 访问 admin 页面；没有菜单过滤，用户能看到但不能访问的入口会造成困惑；没有 HTTP 拦截，后端接口变更时前端缺乏兜底保护。

Sources: [access.ts](src/access.ts#L36-L40), [request.ts](src/request.ts#L157-L167), [useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L22-L34)

---

**下一步阅读建议**：理解用户角色与全局权限后，可以进一步探索空间层面的权限隔离——[空间成员管理：浏览者 / 编辑者 / 管理员角色分配](15-kong-jian-cheng-yuan-guan-li-liu-lan-zhe-bian-ji-zhe-guan-li-yuan-jiao-se-fen-pei) 和 [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan)，它们在同一角色模型基础上增加了空间维度的细粒度控制。如果对路由守卫的完整实现感兴趣，可参考 [路由守卫与访问控制：基于 Pinia 的登录状态管理](4-lu-you-shou-wei-yu-fang-wen-kong-zhi-ji-yu-pinia-de-deng-lu-zhuang-tai-guan-li)。