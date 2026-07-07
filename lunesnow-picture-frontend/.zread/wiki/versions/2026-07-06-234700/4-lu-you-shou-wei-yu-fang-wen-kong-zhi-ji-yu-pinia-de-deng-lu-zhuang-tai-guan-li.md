在前端应用中，路由守卫（Navigation Guard）与登录状态管理是安全体系的"第一道门"。雪屿协作云图库采用 **Pinia 驱动的集中式状态管理 + 全局前置守卫 + 本地存储持久化** 的三层架构，实现了从路由拦截、用户信息获取到权限校验的完整闭环。本文档深入剖析这套机制的设计思路、实现细节和数据流向。

## 架构总览：从路由导航到权限校验的闭环

整套机制的核心流程可概括为：用户每次导航到受保护路由时，全局 `beforeEach` 守卫拦截请求，检查 Pinia Store 中的登录状态；若状态缺失或过期，通过调用后端 `/api/user/get/login` 接口获取最新用户信息；若仍未登录，则将用户重定向至登录页并携带原路径作为 `redirect` 参数；登录成功后，利用该 `redirect` 参数完成"从哪里来，回哪里去"的平滑回跳。

```mermaid
flowchart TD
    A[用户触发导航] --> B{目标路径是否公开？}
    B -->|是：/user/login, /user/register| C[放行，渲染目标页]
    B -->|否| D{firstFetchLoginUser 标记？}
    D -->|首次导航| E[调用 fetchLoginUser 获取后端用户信息]
    D -->|非首次| F[读取 Pinia Store 缓存]
    E --> G{后端返回有效用户？}
    G -->|是| H[更新 store 并持久化到 localStorage]
    G -->|否| I[保持本地缓存/默认值]
    F --> J{loginUser.id 存在？}
    H --> J
    I --> J
    J -->|不存在| K[重定向到 /user/login?redirect=原路径]
    J -->|存在| L{目标路径以 /admin 开头？}
    L -->|是| M{userRole === 'admin'？}
    M -->|否| N[提示'没有权限'，重定向登录页]
    M -->|是| C
    L -->|否| C
```

Sources: [access.ts](src/access.ts#L1-L43), [router/index.ts](src/router/index.ts#L1-L100)

## 第一层：路由定义中的"公/私"边界

路由配置是访问控制的起点。在 `src/router/index.ts` 中，路由被明确划分为两个层级：

| 层级 | 路径 | 行为 |
|------|------|------|
| **公开路由** | `/user/login`, `/user/register` | 不经过 BasicLayout 包裹，直接渲染独立页面 |
| **受保护路由** | `/` 及其所有子路由（首页、管理、图片、空间等） | 统一挂载在 `BasicLayout` 下，需通过守卫校验 |

这种设计在物理层面就将认证页面与应用核心页面分离。公开路由无需任何权限即可访问，而所有挂载在 `BasicLayout` 下的子路由——包括首页、图片管理、空间管理、后台管理等——均会触发全局守卫的权限校验。

```typescript
// router/index.ts — 路由层级划分
const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    // 公开路由（无 BasicLayout 包裹）
    { path: '/user/login', component: () => import('@/pages/user/UserLoginPage.vue') },
    { path: '/user/register', component: () => import('@/pages/user/UserRegisterPage.vue') },
    // 受保护路由（统一包裹在 BasicLayout 下）
    { path: '/', component: BasicLayout, children: [ /* 所有内部页面 */ ] },
  ],
})
```

Sources: [router/index.ts](src/router/index.ts#L8-L24)

## 第二层：Pinia Store — 状态中枢与持久化策略

`useLoginUserStore` 是整个认证系统的数据心脏。它的设计遵循"内存优先、持久化兜底、远程同步"的三级策略：

### 核心数据结构

```typescript
// LoginUserVO 类型定义
type LoginUserVO = {
  id?: number          // 用户 ID，核心标识
  userName?: string    // 用户名称，默认值为'未登录'
  userAvatar?: string  // 用户头像 URL
  userRole?: string    // 角色：'user' | 'admin' | 'vip'
  userAccount?: string // 登录账号
  userProfile?: string // 个人简介
  createTime?: string  // 创建时间
  // ...
}
```

Sources: [api/typings.d.ts](src/api/typings.d.ts#L249-L259)

### 三级状态读取策略

```mermaid
flowchart LR
    A[初始化 store] --> B[loadFromStorage 尝试读取 localStorage]
    B -->|localStorage 有有效用户| C[loginUser = 缓存数据]
    B -->|无数据或无效| D[loginUser = { userName: '未登录' }]
    C --> E[渲染页面]
    D --> E
    E --> F[首次导航触发 fetchLoginUser]
    F --> G[调用后端 /api/user/get/login]
    G -->|成功| H[更新 loginUser 并写入 localStorage]
    G -->|后端不可用| I[保持当前值，不阻塞]
```

关键设计决策在于：**初始化时不发起网络请求**。Store 在创建时优先从 `localStorage` 读取缓存数据，若无缓存则回退到默认值 `{ userName: '未登录' }`。真正的远程同步延迟到用户首次导航时由路由守卫触发。这个设计避免了页面加载时因后端不可用而白屏或卡死。

```typescript
// stores/useLoginUserStore.ts — 三级状态读取
const loginUser = ref<API.LoginUserVO>(
  loadFromStorage() || { userName: '未登录' }
)
```

Sources: [stores/useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L1-L53)

### 持久化与同步机制

Store 提供了三个关键操作：

| 操作 | 触发时机 | 行为 |
|------|---------|------|
| `fetchLoginUser()` | 首次路由导航时 | 调用 `getLoginUserUsingGet()` 获取最新用户信息，成功时更新 `loginUser` 并写入 `localStorage` |
| `setLoginUser(newUser)` | 登录/登出/信息变更 | 更新 `loginUser` 并同步写入 `localStorage` |
| `loginUser`（响应式引用） | 整个应用的生命周期 | 所有组件通过 store 读取最新状态，响应式更新 UI |

写入 `localStorage` 的时机有两处：`fetchLoginUser` 远程获取成功时，以及 `setLoginUser` 手动设置时。这种双重写入策略确保即使用户刷新页面，登录状态也不会丢失。

Sources: [stores/useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L25-L51)

## 第三层：全局路由守卫 — 拦截、同步、校验

真正的访问控制逻辑实现在 `src/access.ts` 中。这个文件在 `main.ts` 中被导入后，立即通过 `router.beforeEach` 注册全局前置守卫，拦截每一次路由导航。

```typescript
// main.ts — 守卫在应用启动时即注册
import '@/access.ts'
```

Sources: [main.ts](src/main.ts#L9)

### 守卫的三段式逻辑

```mermaid
flowchart LR
    subgraph 第一段：白名单放行
        A[检查 to.path] --> B{是否公开路径？}
        B -->|是| C[直接 next 放行]
    end
    subgraph 第二段：首次同步
        B -->|否| D{首次导航标记？}
        D -->|是| E[await fetchLoginUser]
        E --> F[关闭首次标记]
        F --> G[读取 loginUser]
        D -->|否| G
    end
    subgraph 第三段：权限校验
        G --> H{loginUser.id 存在？}
        H -->|否| I[redirect 到登录页]
        H -->|是| J{路径以 /admin 开头？}
        J -->|是 & 非 admin| K[提示无权限 + redirect]
        J -->|是 & admin| L[放行]
        J -->|否| L
    end
```

### 首次同步的巧妙设计

守卫中有一个极关键的优化点：`firstFetchLoginUser` 标记。这个模块级变量初始值为 `true`，仅在首次导航时触发远程 `fetchLoginUser` 调用，后续导航直接使用 Store 缓存。

```typescript
let firstFetchLoginUser = true

router.beforeEach(async (to, from, next) => {
  // ... 白名单放行 ...
  
  const loginUserStore = useLoginUserStore()
  let loginUser = loginUserStore.loginUser
  
  if (firstFetchLoginUser) {
    try {
      await loginUserStore.fetchLoginUser()
    } catch {
      // 后端不可用，保持本地缓存状态，不阻塞路由
    }
    loginUser = loginUserStore.loginUser
    firstFetchLoginUser = false
  }
  
  // ... 后续校验 ...
})
```

这个设计的精妙之处在于三层容错：

1. **首次导航才触发网络请求** — 避免每次路由切换都发请求，减少不必要的网络开销
2. **try/catch 包裹请求** — 即使后端完全不可用，也不会阻塞导航流程，用户仍可访问页面（以缓存或默认状态展示）
3. **首次标记在请求完成后关闭** — 无论请求成功还是失败，后续导航都不再重复请求，形成"一次尝试，终生使用"的模式

Sources: [access.ts](src/access.ts#L14-L28)

### redirect 参数的回跳机制

当未登录用户尝试访问受保护页面时，守卫会将其重定向到登录页，并携带当前目标路径作为查询参数：

```typescript
if (!loginUser || !loginUser.id) {
  next(`/user/login?redirect=${to.fullPath}`)
  return
}
```

登录页（`UserLoginPage.vue`）在登录成功后读取该参数，完成回跳：

```typescript
const redirect = route.query.redirect as string
router.push({
  path: redirect || '/',
  replace: true,
})
```

这里的 `replace: true` 是关键细节——它替换了浏览器历史记录中的登录页条目，用户点击"后退"按钮不会回到登录页，而是跳转到更早的历史记录，交互体验更加自然。

Sources: [pages/user/UserLoginPage.vue](src/pages/user/UserLoginPage.vue#L73-L78)

### 管理员路径的二级校验

对于 `/admin` 开头的管理端路由，守卫在登录校验通过后还会进行角色校验：

```typescript
if (to.path.startsWith('/admin') && loginUser.userRole !== 'admin') {
  message.error('没有权限')
  next(`/user/login?redirect=${to.fullPath}`)
  return
}
```

这意味着即使普通用户已登录，也无法通过直接输入 URL 的方式访问管理页面。前端路由层在用户看到任何内容之前就已经完成了拦截。

Sources: [access.ts](src/access.ts#L32-L35)

## 第四层：HTTP 客户端的 401 兜底拦截

路由守卫覆盖的是"正常导航流程"中的权限校验。然而，用户在已登录状态下浏览页面时，可能因 Token 过期或后端主动清除 Session 导致后续 API 请求返回 401。针对这种情况，`src/request.ts` 中的 Axios 响应拦截器提供了第二道防线。

```typescript
// request.ts — 401 拦截的防重复设计
let isRedirecting401 = false
let redirectTimer: ReturnType<typeof setTimeout> | null = null

function redirectToLogin() {
  if (isRedirecting401) return  // 3 秒内不重复触发
  isRedirecting401 = true
  message.warning('登录已过期，请重新登录')
  window.location.href = `/user/login?redirect=${encodeURIComponent(window.location.href)}`
  redirectTimer = setTimeout(() => { isRedirecting401 = false }, 3000)
}
```

这个设计需要特别关注几点：

- **白名单过滤**：`/user/get/login`、`/user/login`、`/user/register` 等路径不会触发 401 跳转，避免无限重定向循环
- **防重复机制**：通过 `isRedirecting401` 标记和 3 秒定时器，防止多个并发请求同时触发多次跳转
- **硬跳转 vs 路由跳转**：使用 `window.location.href` 而非 `router.push`，原因在于此时 Axios 拦截器运行在 Vue 路由系统之外，且硬跳转能彻底重置应用状态，清除可能的过期数据

Sources: [request.ts](src/request.ts#L13-L30)

## 全局数据流整合

将上述四个层面串联起来，形成完整的认证数据流：

```mermaid
sequenceDiagram
    actor U as 用户
    participant R as 路由守卫 access.ts
    participant S as Pinia Store
    participant L as localStorage
    participant API as 后端 API

    Note over U,API: 场景：未登录用户访问 /space/1
    U->>R: 点击"空间详情"链接
    R->>S: 读取 loginUser
    S->>L: 读取 localStorage 缓存
    L-->>S: 无数据
    S-->>R: { userName: '未登录' }
    R->>R: loginUser.id 不存在
    R->>U: 重定向到 /user/login?redirect=/space/1

    Note over U,API: 场景：用户输入凭证登录
    U->>API: 提交账号密码
    API-->>U: 登录成功，设置 Session Cookie
    U->>S: 调用 fetchLoginUser()
    S->>API: GET /api/user/get/login
    API-->>S: 返回 LoginUserVO
    S->>L: 写入 localStorage
    S-->>U: 读取 redirect 参数
    U->>R: 导航到 /space/1
    R->>S: 读取 loginUser（已登录）
    S-->>R: { id: 1, userName: '张三', ... }
    R->>R: 校验通过
    R->>U: 放行，渲染 SpaceDetailPage
```

## 与相关模块的协作

这套认证体系并非孤立运作，它与项目中的多个模块紧密配合：

| 相关模块 | 协作关系 |
|---------|---------|
| [HTTP 客户端封装](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) | 提供 401 兜底拦截，与路由守卫形成"导航前校验 + 运行时校验"的双层防护 |
| [角色权限模型](5-jiao-se-quan-xian-mo-xing-guan-li-yuan-yu-pu-tong-yong-hu-de-quan-xian-fen-ceng) | `userRole` 字段的取值决定了守卫中的管理员路径校验策略 |
| [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan) | 路由层校验通过后，页面内部还需根据空间角色进行细粒度权限判断 |
| [OpenAPI 自动生成](24-openapi-zi-dong-sheng-cheng-ji-yu-atumijs-openapi-de-jie-kou-dai-ma-sheng-cheng) | `userController.ts` 和 `typings.d.ts` 均由 OpenAPI 工具自动生成，保持与后端契约的同步 |

## 设计亮点与潜在考量

本系统的设计有几个值得关注的亮点：

**惰性同步 vs 主动拉取**：Store 初始化时不发起网络请求，将远程同步延迟到用户首次导航时。这避免了应用启动时的"请求瀑布"，也让后端不可用时前端仍可展示界面。

**一次 fetch 终身使用**：通过 `firstFetchLoginUser` 标记，全局生命周期内只发起一次用户信息获取。这在 SPA 场景中很合理——只要不刷新页面，登录状态不会凭空变化。

**双重持久化**：Pinia Store 的内存状态 + localStorage 的磁盘缓存，既保证了响应式更新的实时性，又提供了页面刷新后的状态恢复能力。

**可考虑优化的方向**：当前守卫中用户信息仅在首次导航时获取，但如果用户在浏览过程中登录状态被后端清除（例如管理员强制下线），前端无法感知。一种改进方案是引入定时轮询或在关键 API 返回 401 时主动触发 store 重置——后者已在 HTTP 拦截器中部分实现，可进一步联动 store 的 `setLoginUser` 清除缓存。