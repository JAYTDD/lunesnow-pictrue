本页面剖析项目中的 Axios HTTP 客户端封装层 `src/request.ts`。这个仅 224 行的模块是整个前端与后端通信的单一入口，承担了实例创建、请求拦截、响应拦截、自动重试、错误防抖、401 统一跳转以及类型安全便捷方法导出等职责。所有通过 OpenAPI 生成的 API 控制器（位于 `src/api/` 目录下）均导入此模块发送请求。

Sources: [request.ts](src/request.ts#L1-L224), [api/index.ts](src/api/index.ts#L1-L21)

## 架构总览：三层拦截器体系

HTTP 客户端的设计遵循"分层责任"原则：每一层拦截器只关注一个维度的横切关注点，通过组合形成完整的请求生命周期。

```mermaid
flowchart TD
    A[API 控制器发起请求] --> B[请求拦截器]
    B --> C{Axios 实例\nbaseURL / timeout\nwithCredentials}
    C --> D[后端服务]
    D --> E[响应拦截器]
    
    subgraph B [请求拦截器 - 1 个关注点]
        B1[FormData 类型自动删除 Content-Type\n让浏览器设置 multipart boundary]
    end
    
    subgraph E [响应拦截器 - 3 个关注点]
        E1[业务码非 0 → 错误弹窗 + reject]
        E2[HTTP 异常 → 自动重试 + 状态码映射]
        E3[401 → 防抖跳转登录页]
    end
    
    E --> F[类型安全便捷方法\nget / post / put / del]
    F --> G[调用方获得 Promise<T>]
```

这张图揭示了核心设计模式：**拦截器管道**。请求阶段只处理一个任务（FormData 的 Content-Type 修正），响应阶段则由串联的条件判断分别处理业务层异常、网络层异常和认证失效。每个阶段都有对应的防抖机制，避免在并发场景下产生重复的 UI 干扰。

Sources: [request.ts](src/request.ts#L39-L54), [request.ts](src/request.ts#L106-L201)

## 实例配置：开发/生产环境自动切换

```mermaid
flowchart LR
    subgraph 环境判断
        A[import.meta.env.PROD]
    end
    A -->|true| B[baseURL = '' 空字符串\n同源代理]
    A -->|false| C[baseURL = 'http://localhost:8087']
    B --> D[timeout: 15000ms]
    C --> D
    D --> E[withCredentials: true\n携带 Cookie]
    E --> F[默认 headers:\nContent-Type: application/json]
```

值得注意的设计决策是 `withCredentials: true`。后端通过 Cookie 维持 Session 会话，该配置确保跨域请求时自动携带凭证 Cookie。生产环境下 `baseURL` 设为空字符串，意味着请求走同源代理（通常在 Nginx 层配置 `/api` 路径转发），这在避免 CORS 问题的同时也简化了部署配置。开发环境则直接指向本地后端地址 `localhost:8087`。

Sources: [request.ts](src/request.ts#L1-L11), [request.ts](src/request.ts#L39-L46)

## 自动重试机制：线性退避 + 路径白名单

重试机制的触发条件和限流策略如下表所示：

| 维度 | 策略 | 实现细节 |
|------|------|----------|
| **触发条件** | 5xx 服务端错误 / 网络错误 / 超时 | `shouldRetry()` 检查 `response` 是否存在，以及 `errMsg` 是否包含特定关键词 |
| **重试次数** | 最多 2 次（`MAX_RETRY = 2`） | 通过 `config.__retryCount` 标记记录已重试次数，首次失败后设为 1，再次失败后设为 2 |
| **重试延迟** | 线性退避：1s × 重试次数 | 第一次重试等待 1000ms，第二次等待 2000ms |
| **跳过白名单** | 登录/注册相关路径 | `NO_RETRY_URLS = ['user/get/login', '/user/login', '/user/register']` |

重试逻辑的代码实现采用了**链式 Promise 嵌套**模式。第一次重试失败后，在 `.catch()` 中判断是否还能进行第二次重试，而非使用循环——这种模式在异步错误处理中更可控，因为每次重试都是重新发起一个 Axios 请求，如果循环中使用 `async/await` 则需要额外的错误边界管理。

选择不对登录接口做重试的原因很明确：登录请求失败通常是因为凭证错误（4xx）而非服务端故障，重试无意义；`user/get/login` 接口在路由守卫中被高频调用，重试可能导致不必要的等待叠加。

Sources: [request.ts](src/request.ts#L10-L11), [request.ts](src/request.ts#L58-L78), [request.ts](src/request.ts#L126-L149)

## 401 统一跳转：三重防护防重复

401 跳转是整个项目认证体系的关键衔接点。当后端返回 `401 Unauthorized` 时，响应拦截器会执行 `redirectToLogin()` 函数，其防重复机制有三层：

```mermaid
flowchart TD
    A[收到 401 响应] --> B{路径是否在白名单？}
    B -->|是: user/get/login 等| C[不跳转，静默处理]
    B -->|否| D{当前是否已在登录页？}
    D -->|是| E[不跳转]
    D -->|否| F{isRedirecting401 是否为 true？}
    F -->|是，3 秒内已触发过| G[放弃本次跳转]
    F -->|否| H[设置 isRedirecting401 = true]
    H --> I[提示"登录已过期"]
    I --> J[window.location.href 跳转]
    J --> K[3 秒后重置 isRedirecting401]
```

**第一层：路径白名单过滤**。`LOGIN_WHITE_LIST` 与重试白名单一致，包含 `user/get/login`、`/user/login`、`/user/register`。登录页面的请求即使返回 401 也不会触发跳转，避免陷入重定向循环。

**第二层：当前页面检测**。如果用户已经在 `/user/login` 路径，即使其他 API 返回 401 也不跳转。

**第三层：全局布尔锁 + 定时器**。`isRedirecting401` 全局变量配合 3 秒定时器实现"同一时间段内只跳转一次"。注意这里使用的是 `window.location.href` 而非 Vue Router 的 `router.push()`——这是一个刻意的选择：当登录会话失效时，使用硬跳转可以彻底重置应用状态，避免局部状态残留。

跳转 URL 携带 `redirect` 参数（`/user/login?redirect=${encodeURIComponent(window.location.href)}`），用户在登录页完成后可以通过该参数回到跳转前的页面，这是与路由守卫协同设计的结果——路由守卫中同样使用了 `redirect` 参数来实现未登录时的自动跳转。

Sources: [request.ts](src/request.ts#L13-L15), [request.ts](src/request.ts#L80-L103), [request.ts](src/request.ts#L156-L161)

## 错误弹窗防抖：5 秒同类去重

```typescript
function showErrorOnce(msg: string) {
  const now = Date.now()
  if (msg === lastErrorMsg && now - lastErrorTime < ERROR_COOLDOWN) {
    return
  }
  lastErrorMsg = msg
  lastErrorTime = now
  message.error(msg)
}
```

这个函数的防御场景是：当一次页面加载中多个 API 同时失败（如网络断开），或者 WebSocket 重连期间叠加了多次 HTTP 请求失败时，Ant Design Vue 的 `message.error()` 会被多次调用，在屏幕上堆叠多个弹窗。通过记录上一次错误消息和时间戳，当相同消息在 5 秒内再次触发时直接丢弃，将用户的视觉干扰降到最低。

此防抖覆盖了以下所有场景：业务码非 0 的 `showErrorOnce(data.message)`、403/404/429/500/502/503 等 HTTP 状态码的映射提示，以及网络超时、网络断开、CORS 错误等网络层错误。

Sources: [request.ts](src/request.ts#L17-L35), [request.ts](src/request.ts#L110-L113), [request.ts](src/request.ts#L162-L197)

## HTTP 状态码 → 用户友好消息映射

响应拦截器中对 4xx 和 5xx 状态码做了细致的分层处理。底层逻辑通过 `switch (status)` 分支实现，值得注意的模式是将状态码分为了三个区间：

| 区间 | 状态码 | 用户消息 | 设计意图 |
|------|--------|----------|----------|
| 认证失效 | 401 | 登录已过期，请重新登录 | 触发 `redirectToLogin()` 而非弹窗 |
| 权限/资源 | 403 / 404 | 没有权限 / 资源不存在 | 明确区分权限不足与路径错误 |
| 限流 | 429 | 请求过于频繁 | 与后端的限流策略配合 |
| 服务端异常 | 500 / 502 / 503 | 服务器内部错误 / 网关错误 / 服务暂时不可用 | 区分不同故障场景 |
| 兜底 | 400-499 / 500+ | 请求失败 (status) / 服务器异常 | 覆盖未列出的状态码 |

需要特别注意的是，`data?.message` 优先于硬编码消息——当后端在响应体中携带了自定义错误信息时，前端优先展示后端消息，让错误提示更精确。

Sources: [request.ts](src/request.ts#L151-L186)

## 网络层异常处理

当请求没有获得任何 HTTP 响应时（`response` 为 `undefined`），拦截器通过分析 `error.message` 字符串来推断异常类型：

```typescript
if (errMsg?.includes('timeout')) {
  showErrorOnce(`请求超时（${REQUEST_TIMEOUT / 1000}s），请检查网络后重试`)
} else if (errMsg?.includes('Network Error') || errMsg?.includes('ERR_NETWORK')) {
  showErrorOnce('网络连接异常，请检查网络是否通畅')
} else if (errMsg?.includes('CORS')) {
  showErrorOnce('跨域请求被拒绝，请检查后端 CORS 配置')
}
```

超时消息中动态插入了 `REQUEST_TIMEOUT / 1000`，将 15000ms 转换为"15s"，让用户感知到超时时长的具体数值。CORS 错误的检测覆盖了常见浏览器（Chrome 的 "Network Error" 和 `ERR_NETWORK` 并不总是能区分 CORS 与其他网络错误，因此单独检查 `'CORS'` 关键词作为补充）。

Sources: [request.ts](src/request.ts#L187-L198)

## 类型安全的便捷方法导出

在文件末尾，定义了四个泛型方法作为 `myAxios` 的类型安全包装：

```typescript
function get<T = any>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return myAxios.get(url, config).then((res) => res.data?.data ?? res.data) as Promise<T>
}
function post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
  return myAxios.post(url, data, config).then((res) => res.data?.data ?? res.data) as Promise<T>
}
// put, del 同理
```

这个设计解决了项目中后端接口遵循的统一响应格式 `BaseResponse<T>`（包含 `code`、`data`、`message` 三个字段）带来的解包问题。通过 `res.data?.data ?? res.data` 的短路逻辑：`res.data` 的第一个 `data` 是 Axios 的响应体（即 `BaseResponse`），第二个 `data` 才是业务数据字段。如果响应结构不符合预期，则兜底返回整个 `res.data`。

然而需要注意的是，这些便捷方法目前**并未被 OpenAPI 自动生成的 API 控制器使用**。生成的代码例如：

```typescript
export async function getLoginUserUsingGet(options?: { [key: string]: any }) {
  return request<API.BaseResponseLoginUserVO_>('/api/user/get/login', {
    method: 'GET',
    ...(options || {}),
  })
}
```

这里直接使用了 `request`（即 `myAxios` 实例本身），而非 `get`/`post` 方法。这意味着自动生成的 API 函数返回的是 `AxiosResponse` 类型而非直接解包后的 `T`，调用方需要自行处理 `res.data.code` 和 `res.data.data` 的层级。

Sources: [request.ts](src/request.ts#L204-L224), [userController.ts](src/api/userController.ts#L62-L68)

## FormData 上传的特殊处理

请求拦截器中的关键一行：

```typescript
if (config.data instanceof FormData) {
  delete config.headers['Content-Type']
}
```

当请求体是 `FormData` 实例时（如 `fileController.ts` 中的文件上传），删除手动设置的 `Content-Type`，让浏览器自动生成正确的 `multipart/form-data` 请求头并附带 `boundary` 分隔符。这是 Axios 中处理文件上传的标准模式，如果手动设置 `Content-Type: multipart/form-data` 而不包含 `boundary`，服务端将无法正确解析上传内容。

Sources: [request.ts](src/request.ts#L49-L54), [fileController.ts](src/api/fileController.ts#L20-L54)

## 与现有基础设施的集成

HTTP 客户端封装层在整个项目中与以下模块形成了协同关系：

```mermaid
flowchart LR
    subgraph 基础设施层
        req[request.ts\nHTTP 客户端封装]
        openapi[openapi.config.js\n自动生成 API 代码]
    end
    
    subgraph API 层
        ctrl["src/api/*.ts\nAPI 控制器\n(自动生成)"]
    end
    
    subgraph 消费层
        store[useLoginUserStore\nPinia 状态管理]
        comp["Vue 组件 / 页面"]
        guard["router.beforeEach\n路由守卫"]
    end
    
    openapi -->|import request from '@/request'| ctrl
    ctrl -->|调用 myAxios 实例| req
    store -->|调用 API 控制器| ctrl
    comp -->|调用 API 控制器| ctrl
    guard -->|首次加载时\nfetchLoginUser| store
    req -->|401 跳转| loginPage["/user/login?redirect="]
    guard -->|未登录跳转| loginPage
```

此图清楚地展示了认证体系的双路径保障：路由守卫（`access.ts`）在**导航阶段**检查用户是否已登录，HTTP 拦截器则在**请求阶段**捕获会话过期的 401 状态。两者使用相同的 `redirect` 参数约定，确保用户在登录后能回到目标页面。

Sources: [access.ts](src/access.ts#L7-L42), [useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L22-L52)

## 配置项总览

下表汇总了 `request.ts` 中所有可配置项及其默认值：

| 配置项 | 变量名 | 默认值 | 作用域 |
|--------|--------|--------|--------|
| 开发环境后端地址 | `DEV_BASE_URL` | `http://localhost:8087` | 全局 |
| 生产环境后端地址 | `PROD_BASE_URL` | `''`（同源） | 全局 |
| 请求超时时间 | `REQUEST_TIMEOUT` | 15000ms | 全局 |
| 最大重试次数 | `MAX_RETRY` | 2 | 响应拦截器 |
| 重试基延迟 | `RETRY_DELAY` | 1000ms | 响应拦截器 |
| 401 跳转冷却时间 | 定时器间隔 | 3000ms | `redirectToLogin` |
| 错误弹窗防抖冷却 | `ERROR_COOLDOWN` | 5000ms | `showErrorOnce` |

Sources: [request.ts](src/request.ts#L6-L20)

## 下一步阅读

HTTP 客户端封装层是前端与后端的通信基石，与之紧密相关的文档包括：

- **[路由守卫与访问控制：基于 Pinia 的登录状态管理](4-lu-you-shou-wei-yu-fang-wen-kong-zhi-ji-yu-pinia-de-deng-lu-zhuang-tai-guan-li)** — 理解 401 跳转与路由守卫双路径认证体系如何协同工作
- **[OpenAPI 自动生成：基于 @umijs/openapi 的接口层代码生成](24-openapi-zi-dong-sheng-cheng-ji-yu-atumijs-openapi-de-jie-kou-ceng-dai-ma-sheng-cheng)** — 了解 API 控制器代码的自动化生成流程及其与 `request.ts` 的集成关系
- **[并发上传队列：基于信号量的限流控制器（UploadQueue）](9-bing-fa-shang-chuan-dui-lie-ji-yu-xin-hao-liang-de-xian-liu-kong-zhi-qi-uploadqueue)** — 查看文件上传场景下如何结合 HTTP 客户端实现并发控制