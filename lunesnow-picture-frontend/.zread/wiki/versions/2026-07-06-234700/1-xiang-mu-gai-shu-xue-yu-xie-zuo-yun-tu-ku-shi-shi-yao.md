## 一句话认识它

**雪屿协作云图库**（Snowy Isle Collaborative Cloud Gallery）是一个基于 Vue 3 + TypeScript 技术栈构建的现代化 Web 端图片管理与协作平台。从 `package.json` 中可以看到项目内部名称为 `yu-picture-frontend`（鱼皮图片前端），它不是一个简单的图片展示墙，而是一套完整的**图片资产管理系统**——用户可以在其中上传、压缩、编辑、搜索、分享图片，创建个人或团队空间进行协作，并通过数据分析看板直观地掌握图库运营状况。

Sources: [package.json](package.json#L1-L6), [HomePage.vue](src/pages/HomePage.vue#L1-L204)

---

## 架构全景：前端如何组织自己

从 `main.ts` 的入口流程来看，整个应用围绕四个核心层构建：

```mermaid
flowchart TB
    subgraph 入口与配置层
        A[main.ts] --> B[createApp]
        B --> C[Pinia 状态管理]
        B --> D[Vue Router 路由]
        B --> E[Ant Design Vue UI库]
        B --> F[VueCropper 裁剪插件]
        B --> G[CSS 设计令牌]
    end

    subgraph 路由与布局层
        D --> H[router/index.ts]
        H --> I[公开页面/登录/注册]
        H --> J[BasicLayout 布局]
        J --> K[GlobalHeader 顶部导航]
        J --> L[GlobalSider 侧边栏]
        J --> M[router-view 内容区域]
    end

    subgraph 页面层
        M --> N[HomePage 公共图库]
        M --> O[图片管理页面组]
        M --> P[空间管理页面组]
        M --> Q[用户管理页面组]
        M --> R[后台管理页面组]
    end

    subgraph 基础设施层
        S[request.ts HTTP客户端] --> T[自动重试/401跳转/错误防抖]
        U[access.ts 路由守卫] --> V[登录校验/角色鉴权]
        W[Pinia Store] --> X[用户状态/本地持久化]
    end
```

**关键发现**：这个架构遵循了"配置驱动、分层解耦"的设计原则。`main.ts` 中按顺序注册了 Pinia（状态管理）→ Router（路由）→ Antd（UI）→ VueCropper（裁剪）→ CSS 样式，这种注册顺序确保了状态层早于视图层可用。所有样式文件统一在入口导入，而非分散在各个组件中，形成了集中式样式管理体系。

Sources: [main.ts](src/main.ts#L1-L23), [router/index.ts](src/router/index.ts#L1-L99), [BasicLayout.vue](src/layouts/BasicLayout.vue#L1-L76)

---

## 七大核心功能模块

### 1. 图片全生命周期管理

从上传到删除，覆盖了图片的完整生命周期：

| 阶段 | 技术实现 | 关键文件 |
|------|----------|----------|
| 上传（单文件 + 批量 + URL） | 三种上传组件 + 并发队列控制 | [PictureUpload.vue](src/components/picture/PictureUpload.vue), [UrlPictureUpload.vue](src/components/picture/UrlPictureUpload.vue), [BatchPictureUpload.vue](src/components/picture/BatchPictureUpload.vue) |
| 客户端压缩 | compressorjs 智能压缩（质量 0.8，最大 1920px） | [compressImage.ts](src/utils/compressImage.ts#L10-L40) |
| 编辑与增强 | vue-cropper 裁剪 + AI 扩图（OutPainting） | [ImageCropper.vue](src/components/image/ImageCropper.vue), [ImageOutPainting.vue](src/components/image/ImageOutPainting.vue) |
| 批量编辑 | 分类、标签、命名规则统一修改 | [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue) |
| 搜索与浏览 | 分类/标签筛选 + IntersectionObserver 无限滚动 | [SearchPicturePage.vue](src/pages/picture/SearchPicturePage.vue), [useInfiniteScroll.ts](src/composables/useInfiniteScroll.ts#L18-L116) |
| 下载与分享 | Fetch + Blob 跨域下载，分享弹窗 | [ShareModal.vue](src/components/ShareModal.vue), [index.ts](src/utils/index.ts#L33-L49) |

审核流程也体现在代码中——`PIC_REVIEW_STATUS_ENUM` 定义了 `待审核(0) → 通过(1) / 拒绝(2)` 三种状态，管理员可在后台审核面板进行状态流转。

Sources: [picture.ts](src/constants/picture.ts#L1-L27), [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue)

### 2. 空间系统：个人与团队协作

空间是这套系统的核心抽象。`space.ts` 中定义的枚举清晰地展示了空间的维度：

- **空间类型**：`私有空间(PRIVATE)` 与 `团队空间(TEAM)`——私有空间是个人图库，团队空间允许多人协作
- **空间级别**：`普通版(0)` → `专业版(1)` → `旗舰版(2)`——级别决定了存储容量和功能配额
- **空间角色**：`浏览者(viewer)` → `编辑者(editor)` → `管理员(admin)`——团队成员拥有不同操作权限
- **空间权限**：细粒度的 5 种权限，`spaceUser:manage`（成员管理）、`picture:view/upload/edit/delete`

GlobalSider 组件中有一段精巧的逻辑：当用户登录后，会自动通过 `listMyTeamSpaceUsingPost` 接口获取用户所属的团队空间列表，并在侧边栏动态渲染为"我的团队"分组菜单。这意味着用户一登录就能看到自己所有的团队空间，无需手动搜索。

Sources: [space.ts](src/constants/space.ts#L1-L77), [GlobalSider.vue](src/components/layout/GlobalSider.vue#L42-L65)

### 3. 实时协作编辑

这是项目中最具技术深度的模块之一。WebSocket 实时编辑架构由三个关键组件构成：

```
┌─────────────────────────────────────────────────────┐
│              PictureEditWebSocket                    │
│  ┌──────────┐  ┌──────────┐  ┌───────────────────┐  │
│  │ 心跳保活  │  │ 指数退避  │  │ 断线消息队列     │  │
│  │ 30s PING │  │ 重连最多  │  │ 重连后自动清空   │  │
│  │ 10s超时  │  │ 5次      │  │                  │  │
│  └──────────┘  └──────────┘  └───────────────────┘  │
└──────────────────────┬──────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────┐
│                  DeltaEncoder                        │
│  操作防抖合并：连续相同操作 100ms 内聚合为一条消息    │
│  例如：ZOOM_IN × 5 → { editAction: "ZOOM_IN", count: 5 } │
└──────────────────────────────────────────────────────┘
```

**心跳保活机制**：每 30 秒发送 `PING`，若 10 秒内未收到 `PONG` 响应则判定连接断开，主动关闭后进行重连。**指数退避重连**：首次重连等待 1 秒，第二次 2 秒，第三次 4 秒……最大 5 次。**DeltaEncoder** 将用户在 100ms 窗口内的连续相同操作（如连续放大 5 次）合并为一条带计数器的消息，显著减少 WebSocket 消息数量。

Sources: [pictureEditWebSocket.ts](src/utils/pictureEditWebSocket.ts#L6-L242), [DeltaEncoder.ts](src/utils/DeltaEncoder.ts#L1-L84)

### 4. 数据分析与可视化

通过 ECharts 实现了六维度的空间分析能力——空间 `SpaceAnalyzePage.vue` 页面集成了 6 个分析组件：

| 分析维度 | 组件文件 | 说明 |
|----------|----------|------|
| 使用量分析 | [SpaceUsageAnalyze.vue](src/components/analyze/SpaceUsageAnalyze.vue) | 空间总容量、已用容量、使用率 |
| 分类分析 | [SpaceCategoryAnalyze.vue](src/components/analyze/SpaceCategoryAnalyze.vue) | 图片按分类的分布统计 |
| 标签分析 | [SpaceTagAnalyze.vue](src/components/analyze/SpaceTagAnalyze.vue) | 标签词云展示 |
| 大小分析 | [SpaceSizeAnalyze.vue](src/components/analyze/SpaceSizeAnalyze.vue) | 图片尺寸区间分布 |
| 用户行为分析 | [SpaceUserAnalyze.vue](src/components/analyze/SpaceUserAnalyze.vue) | 用户上传/编辑行为统计 |
| 空间排行 | [SpaceRankAnalyze.vue](src/components/analyze/SpaceRankAnalyze.vue) | 各空间使用量排行 |

其中标签分析通过 `echarts-wordcloud` 插件生成词云图，视觉上直观呈现高频标签。依赖 `vue-echarts` 作为 Vue 3 与 ECharts 的桥接层。

Sources: [package.json](package.json#L23-L30), [SpaceAnalyzePage.vue](src/pages/space/SpaceAnalyzePage.vue)

### 5. 用户认证与权限体系

代码中清晰地实现了三层权限模型：

```
用户登录状态 → 路由守卫(access.ts) → 页面级权限 → 组件级权限
     ↓               ↓                    ↓              ↓
  Pinia Store    401跳转登录页        admin路径拦截    菜单项过滤
  本地缓存       redirect参数保留      message提示      GlobalHeader
```

核心机制在 `access.ts` 的路由守卫中：应用首次加载时自动调用 `fetchLoginUser()` 获取用户信息，结果缓存在 Pinia store 中并持久化到 localStorage。后续页面跳转时，守卫检查用户是否登录，未登录则跳转到 `/user/login?redirect=原路径`，登录完成后自动回到目标页。访问 `/admin/*` 路径时还会额外校验 `userRole === 'admin'`。

Sources: [access.ts](src/access.ts#L1-L43), [useLoginUserStore.ts](src/stores/useLoginUserStore.ts#L1-L53)

### 6. 健壮的 HTTP 客户端

`request.ts` 封装了远超普通 axios 实例的能力：

- **自动重试**：5xx 服务端错误、网络超时、网络断开时自动重试，最多 2 次，重试间隔递增（1 秒 → 2 秒），登录/注册接口跳过重试
- **错误弹窗防抖**：相同错误消息 5 秒内只弹一次，避免批量操作时弹窗刷屏
- **401 统一跳转**：3 秒冷却窗口防止重复跳转，白名单路径（登录/注册/获取登录用户）跳过
- **FormData 自动处理**：上传场景下删除 Content-Type 头，让浏览器自动设置 multipart/form-data 的 boundary

Sources: [request.ts](src/request.ts#L1-L224)

### 7. 工程化基础设施

| 领域 | 技术选型 | 说明 |
|------|----------|------|
| 构建工具 | Vite 5 | 支持 HMR，分包策略优化生产构建 |
| 代码生成 | @umijs/openapi | 从后端 Swagger 接口文档自动生成 TS 类型和请求函数 |
| 类型检查 | vue-tsc + TypeScript 5.6 | 确保 .vue 文件类型安全 |
| 代码质量 | ESLint 9 + Prettier | 统一代码风格 |
| 测试框架 | Vitest + @vue/test-utils | 组件单元测试 |
| 设计系统 | CSS 变量驱动 | 颜色、间距、阴影、圆角等统一令牌化管理 |

特别值得一提的是 Vite 的分包配置：`rollupOptions.output.manualChunks` 将 Vue 全家桶、Ant Design Vue、ECharts、vue-cropper 拆分为独立 chunk，充分利用浏览器缓存，减少首屏加载体积。

Sources: [vite.config.ts](vite.config.ts#L18-L29), [package.json](package.json#L39-L53), [openapi.config.js](openapi.config.js#L1-L7)

---

## 项目目录结构速览

```
yu-picture-frontend/
├── src/
│   ├── api/                  # OpenAPI 自动生成的接口层（7个控制器）
│   ├── components/           # 可复用组件
│   │   ├── layout/           # 全局布局组件（Header/Sider/Logo）
│   │   ├── picture/          # 图片相关组件（上传/列表/搜索/批量编辑）
│   │   ├── image/            # 图片编辑组件（裁剪/AI扩图）
│   │   ├── analyze/          # 数据分析组件（6大维度）
│   │   └── ShareModal.vue    # 分享弹窗
│   ├── composables/          # 组合式函数（无限滚动）
│   ├── constants/            # 常量枚举（空间/图片/权限）
│   ├── layouts/              # 页面布局
│   ├── pages/                # 页面组件（8个页面组，15+页面）
│   ├── router/               # 路由配置
│   ├── stores/               # Pinia 状态管理
│   ├── styles/               # 全局样式（设计令牌/Antd覆盖）
│   └── utils/                # 工具函数
│       ├── compressImage.ts       # 图片压缩
│       ├── uploadQueue.ts         # 并发上传队列
│       ├── DeltaEncoder.ts        # 编辑操作编码器
│       └── pictureEditWebSocket.ts # WebSocket 连接管理器
└── 配置文件集
    ├── vite.config.ts        # Vite + 分包策略
    ├── openapi.config.js     # OpenAPI 代码生成
    ├── vitest.config.ts      # 测试配置
    └── tsconfig*.json        # TypeScript 配置
```

---

## 推荐阅读路径

这份 Wiki 的设计遵循了"从入门到深入"的递进结构。作为起点，建议的阅读顺序如下：

1. **快速上手** → [快速启动：环境配置与运行指南](2-kuai-su-qi-dong-huan-jing-pei-zhi-yu-yun-xing-zhi-nan) — 配置本地开发环境并启动项目
2. **理解全局** → [技术栈全景：Vue 3 + TypeScript + Vite + Ant Design Vue 架构解析](3-ji-zhu-zhan-quan-jing-vue-3-typescript-vite-ant-design-vue-jia-gou-jie-xi) — 深入技术选型与架构设计
3. **核心流程** → 按你的兴趣选择切入：
   - 想了解上传流程 → [图片上传三种模式](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan)
   - 想了解权限体系 → [路由守卫与访问控制](4-lu-you-shou-wei-yu-fang-wen-kong-zhi-ji-yu-pinia-de-deng-lu-zhuang-tai-guan-li)
   - 想了解协作编辑 → [WebSocket 实时编辑架构](17-websocket-shi-shi-bian-ji-jia-gou-xin-tiao-bao-huo-yu-zhi-shu-tui-bi-zhong-lian)
   - 想了解工程化 → [HTTP 客户端封装](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan)

每个页面都基于实际代码进行分析，附有精确的文件引用，你可以随时对照源码验证。

---

> **本质思考**：从代码结构来看，这个项目最值得学习的设计决策在于——它没有将"图片"视为一个简单的文件上传目标，而是构建了一套围绕"空间（Space）"的资产管理系统。空间作为组织和权限的边界，图片作为空间内的资产，用户通过角色获得对空间的操作权限。这种设计让"协作云图库"从个人工具进化为团队协作平台，也为后续的 B 端商业化（空间级别计费）预留了清晰的扩展路径。