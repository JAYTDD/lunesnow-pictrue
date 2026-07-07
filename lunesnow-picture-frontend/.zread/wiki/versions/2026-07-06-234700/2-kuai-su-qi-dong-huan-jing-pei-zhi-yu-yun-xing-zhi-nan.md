本文档引导你从零开始，在本地搭建并运行**雪屿协作云图库**前端项目。无论你是刚接触该项目的协作开发者，还是想预览功能的评估者，按照以下步骤操作即可在 5 分钟内让开发服务器启动起来。本文档同时涵盖环境要求、安装步骤、可用脚本、项目结构说明以及常见问题排查，帮助你快速跨越环境障碍。

---

## 环境要求

运行本项目前，请确保你的开发机器满足以下最低要求：

| 项目          | 要求                        | 备注                                |
| ------------- | --------------------------- | ----------------------------------- |
| **Node.js**   | v18.0.0 或更高版本          | 推荐使用 v22 LTS，对 ES Modules 支持最佳 |
| **npm**       | v9.0.0 或更高版本           | 随 Node.js 一起安装，也可使用 pnpm/yarn |
| **操作系统**  | Windows / macOS / Linux     | 项目不依赖特定平台特性                |
| **后端服务**  | 运行中的后端 API 服务       | 默认地址 `http://localhost:8087`     |

> **提示**：使用 `node -v` 和 `npm -v` 命令可分别检查当前 Node.js 和 npm 的版本。如果版本过低，建议访问 [nodejs.org](https://nodejs.org/) 下载长期支持（LTS）版本。

Sources: [package.json](package.json#L1-L56)

---

## 第一步：克隆项目

```bash
git clone <仓库地址>
cd lunesnow-picture-frontend
```

项目根目录包含以下核心配置文件，它们共同决定了项目的运行方式：

| 配置文件              | 作用                                               |
| --------------------- | -------------------------------------------------- |
| `package.json`        | 项目元信息、依赖清单、可执行脚本                    |
| `vite.config.ts`      | Vite 构建工具配置（插件、别名、分包策略）           |
| `tsconfig.json`       | TypeScript 项目引用配置，串联 app 和 node 两个子配置 |
| `tsconfig.app.json`   | 前端代码的 TypeScript 编译配置                     |
| `tsconfig.node.json`  | 构建脚本（如 vite.config.ts）的 TypeScript 编译配置 |
| `eslint.config.js`    | ESLint 代码规范检查（Vue + TypeScript + Prettier）  |
| `.prettierrc.json`    | Prettier 格式化规则                                 |
| `.editorconfig`       | 跨编辑器统一编码风格                               |

Sources: [tsconfig.json](tsconfig.json#L1-L12), [eslint.config.js](eslint.config.js#L1-L20), [.prettierrc.json](.prettierrc.json#L1-L8)

---

## 第二步：安装依赖

在项目根目录执行：

```bash
npm install
```

安装完成后，`node_modules` 目录中应包含项目所需的所有运行时依赖和开发依赖。核心依赖分组如下：

| 类别         | 主要依赖                                                      | 用途                           |
| ------------ | ------------------------------------------------------------- | ------------------------------ |
| **框架**     | `vue` `vue-router` `pinia`                                    | 响应式 UI、路由、状态管理       |
| **UI 库**    | `ant-design-vue`                                              | 企业级组件库（表格、表单等）    |
| **请求**     | `axios`                                                       | HTTP 客户端                    |
| **图片**     | `compressorjs` `vue-cropper` `file-saver`                     | 压缩、裁剪、下载                |
| **可视化**   | `echarts` `vue-echarts` `echarts-wordcloud`                   | 图表与词云                     |
| **工具**     | `@tanstack/vue-virtual` `vue3-colorpicker`                    | 虚拟列表、颜色选择器            |
| **开发工具** | `vite` `vue-tsc` `typescript` `vitest` `eslint` `prettier`    | 构建、类型检查、测试、代码规范  |
| **代码生成** | `@umijs/openapi`                                              | 从 OpenAPI 规范自动生成接口代码  |

Sources: [package.json](package.json#L21-L56)

---

## 第三步：配置后端 API 地址

项目在开发环境下默认连接 `http://localhost:8087` 后端服务，该配置定义在 HTTP 客户端实例中。

```typescript
// src/request.ts
const DEV_BASE_URL = 'http://localhost:8087'
const PROD_BASE_URL = ''
```

- **开发环境**（`vite dev`）：自动使用 `DEV_BASE_URL`，即 `http://localhost:8087`
- **生产环境**（`vite build`）：使用 `PROD_BASE_URL`，默认为空字符串（同源部署）
- 切换依据是 Vite 内置的 `import.meta.env.PROD` 环境变量，**无需手动配置 `.env` 文件**

> **重要**：请确保后端服务已启动并监听 `8087` 端口。如果你将后端部署在其他端口或地址，请修改 `src/request.ts` 中的 `DEV_BASE_URL` 常量后再启动前端。

Sources: [src/request.ts](src/request.ts#L7-L8)

### 关于跨域

项目通过 `withCredentials: true` 允许跨域请求携带 Cookie，以实现基于 Session 的用户认证。后端需要配合配置 CORS（跨域资源共享），允许前端 `http://localhost:5173`（Vite 默认端口）的跨域请求。

```typescript
// src/request.ts — Axios 实例创建
const myAxios = axios.create({
  baseURL: import.meta.env.PROD ? PROD_BASE_URL : DEV_BASE_URL,
  timeout: 15000,            // 15 秒超时
  withCredentials: true,     // 允许携带 Cookie 跨域
  headers: { 'Content-Type': 'application/json' },
})
```

Sources: [src/request.ts](src/request.ts#L26-L32)

---

## 第四步：启动开发服务器

在项目根目录执行以下命令启动 Vite 开发服务器：

```bash
npm run dev
```

终端会输出类似以下的访问地址：

```
  VITE v5.4.11  ready in 200ms
  ➜  Local:   http://localhost:5173/
  ➜  Network: http://192.168.x.x:5173/
```

在浏览器打开 `http://localhost:5173/`，即可看到项目首页。Vite 支持**热模块替换（HMR）**，对 `src/` 下的任何 `.vue`、`.ts`、`.css` 文件的修改都会实时反映在浏览器中，无需手动刷新。

Sources: [package.json](package.json#L9), [vite.config.ts](vite.config.ts#L1-L31)

---

## 第五步：验证运行状态

打开浏览器访问首页后，系统会自动触发以下初始化流程：

```mermaid
flowchart LR
    A[浏览器访问首页] --> B[Vite 加载 main.ts]
    B --> C[注册 Pinia 状态管理]
    B --> D[注册 Vue Router]
    B --> E[注册 Ant Design Vue]
    B --> F[注册 VueCropper]
    B --> G[导入全局样式]
    G --> H[design-tokens.css]
    G --> I[antd-overrides.css]
    G --> J[page-overrides.css]
    B --> K[路由守卫检查]
    K --> L{已登录?}
    L -->|否| M[跳转 /user/login?redirect=...]
    L -->|是| N[渲染首页]
```

如果后端服务未启动，项目依然可以正常渲染页面，但涉及后端 API 调用的功能会展示错误提示。系统在路由守卫中已对后端不可用的情况做了静默处理，不会阻塞页面渲染。

Sources: [src/main.ts](src/main.ts#L1-L24), [src/access.ts](src/access.ts#L1-L43)

---

## 可用脚本速查

项目在 `package.json` 中定义了以下脚本，涵盖开发、构建、测试和代码规范检查：

| 脚本                      | 命令                          | 作用                                   | 适用场景                     |
| ------------------------- | ----------------------------- | -------------------------------------- | ---------------------------- |
| `npm run dev`             | `vite`                        | 启动开发服务器（支持 HMR）             | 日常开发                     |
| `npm run build`           | 类型检查 + `vite build`       | 先类型检查，再构建生产包               | 发布前完整构建               |
| `npm run pure-build`      | `vite build`                  | 仅构建，跳过类型检查                   | 快速验证构建                 |
| `npm run preview`         | `vite preview`                | 预览生产构建结果                       | 构建后本地验证               |
| `npm run openapi`         | `node openapi.config.js`      | 从后端 OpenAPI 文档自动生成接口代码    | 后端 API 变更后同步前端      |
| `npm test`                | `vitest run`                  | 执行一次单元测试                       | CI 或手动验证                |
| `npm run test:watch`      | `vitest`                      | 以 watch 模式运行测试                  | 开发中持续测试               |
| `npm run type-check`      | `vue-tsc --build`             | 项目级 TypeScript 类型检查             | CI 或手动验证                |
| `npm run lint`            | `eslint . --fix`              | 检查并自动修复代码规范问题             | 提交前代码规范检查           |
| `npm run format`          | `prettier --write src/`       | 使用 Prettier 格式化 `src/` 下所有文件 | 统一代码风格                 |

Sources: [package.json](package.json#L9-L19)

### 关键脚本详解

#### `npm run build` — 生产构建

该命令顺序执行两个子任务：`type-check`（TypeScript 类型检查）和 `build-only`（Vite 构建）。构建配置中已经预设了**分包策略**，将 Vue 核心库、Ant Design Vue、ECharts 等大体积依赖拆分为独立 chunk，提升生产环境加载性能：

```javascript
// vite.config.ts — 分包配置
manualChunks: {
  'vue-vendor': ['vue', 'vue-router', 'pinia'],       // ~120KB gzipped
  'antd':       ['ant-design-vue', '@ant-design/icons-vue'], // ~200KB gzipped
  'echarts':    ['echarts', 'echarts-wordcloud'],       // ~300KB gzipped
  'cropper':    ['vue-cropper'],                         // ~30KB gzipped
}
```

Sources: [vite.config.ts](vite.config.ts#L18-L26)

#### `npm run openapi` — 自动生成接口代码

当后端 API 发生变更时，执行此脚本可从后端的 OpenAPI（Swagger）文档自动生成前端接口层代码。脚本配置如下：

```javascript
// openapi.config.js
generateService({
  requestLibPath: "import request from '@/request'",   // 指向自定义请求层
  schemaPath: 'http://localhost:8087/api/v3/api-docs', // 后端 OpenAPI 文档地址
  serversPath: './src',                                 // 生成代码输出目录
})
```

生成的代码会写入 `src/api/` 目录，覆盖对应的 `*Controller.ts` 文件。因此，如果你修改过自动生成的接口代码，执行此脚本前请确保已做好版本管理。

Sources: [openapi.config.js](openapi.config.js#L1-L8)

---

## 项目目录结构速览

```text
lunesnow-picture-frontend/
├── index.html                  # HTML 入口
├── vite.config.ts              # Vite 构建配置
├── tsconfig*.json              # TypeScript 配置（项目引用）
├── eslint.config.js            # ESLint 规范
├── .prettierrc.json            # Prettier 格式
├── openapi.config.js           # 接口代码生成
├── vitest.config.ts            # 单元测试配置
│
├── public/
│   └── favicon.svg             # 网站图标
│
└── src/
    ├── main.ts                 # 应用入口：注册全局插件
    ├── App.vue                 # 根组件
    ├── access.ts               # 路由守卫与登录校验
    ├── request.ts              # Axios HTTP 客户端封装
    ├── env.d.ts                # TypeScript 环境类型声明
    │
    ├── api/                    # API 接口层（自动生成）
    │   ├── userController.ts   #   用户相关接口
    │   ├── pictureController.ts#   图片相关接口
    │   ├── spaceController.ts  #   空间相关接口
    │   ├── ...                 #   其他接口
    │   └── typings.d.ts        #   接口类型定义
    │
    ├── router/index.ts         # 路由配置（懒加载）
    ├── stores/                 # Pinia 状态管理
    │   └── useLoginUserStore.ts#   登录用户状态（含 localStorage 持久化）
    │
    ├── layouts/                # 布局组件
    │   └── BasicLayout.vue     #   基础布局（导航栏 + 侧边栏）
    │
    ├── pages/                  # 页面组件
    │   ├── HomePage.vue        #   首页
    │   ├── user/               #   登录 / 注册 / 会员兑换
    │   ├── picture/            #   图片详情 / 上传 / 搜索
    │   ├── space/              #   空间详情 / 创建 / 分析
    │   └── admin/              #   后台管理（用户/图片/空间）
    │
    ├── components/             # 通用组件
    │   ├── image/              #   图片列表/卡片
    │   ├── picture/            #   图片批量编辑
    │   ├── analyze/            #   分析图表
    │   ├── layout/             #   布局子组件
    │   └── ShareModal.vue      #   分享对话框
    │
    ├── composables/            # Vue 组合式函数
    │   └── useInfiniteScroll.ts#   无限滚动逻辑
    │
    ├── utils/                  # 工具函数
    │   ├── compressImage.ts    #   图片压缩
    │   ├── uploadQueue.ts      #   并发上传队列
    │   ├── DeltaEncoder.ts     #   实时编辑编码器
    │   ├── pictureEditWebSocket.ts#  WebSocket 客户端
    │   └── index.ts            #   通用工具（格式化/下载/颜色）
    │
    ├── constants/              # 常量定义
    │   ├── picture.ts          #   图片分类/标签枚举
    │   └── space.ts            #   空间类型/级别枚举
    │
    ├── styles/                 # 全局样式
    │   ├── design-tokens.css   #   设计令牌（CSS 变量）
    │   ├── antd-overrides.css  #   Ant Design 主题覆盖
    │   └── page-overrides.css  #   页面级样式覆盖
    │
    └── test/setup.ts           #   测试环境配置
```

Sources: [Directory structure from environment](.)

---

## 常见问题排查

| 问题现象                             | 可能原因                        | 解决方法                                                                                         |
| ------------------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------ |
| `npm install` 速度慢或卡住           | 网络原因导致下载 npm 包缓慢     | 使用国内镜像：`npm config set registry https://registry.npmmirror.com` 后重试                    |
| 启动后页面空白、控制台无输出         | Vite 端口被占用或浏览器缓存问题 | 尝试 `npm run dev -- --port 5174` 使用其他端口；清理浏览器缓存后重试                             |
| 打开页面后立即跳转到登录页           | 后端服务未启动                  | 确认后端服务已启动在 `8087` 端口；若使用其他端口，修改 `src/request.ts` 中的 `DEV_BASE_URL`      |
| 接口调用返回 `401` 并跳转登录页      | 登录会话过期或未登录            | 正常行为：系统自动跳转登录页。完成登录后会自动回跳                                               |
| 接口调用返回 500 或网络错误          | 后端服务异常或网络不通          | 检查后端日志；用 Postman 等工具测试 `http://localhost:8087/api/...` 是否可达                     |
| `npm run build` 类型检查报错         | TypeScript 类型不匹配           | 运行 `npm run type-check` 查看详细错误信息，修复后重试                                           |
| `npm run openapi` 执行失败           | 后端 OpenAPI 文档不可达         | 确认后端服务已启动，且 `openapi.config.js` 中的 `schemaPath` 地址可访问                          |
| 图片上传失败                         | 跨域或图片大小限制              | 检查后端 CORS 配置是否允许前端域名；确认上传图片未超过服务端限制                                 |
| HMR 更新不及时或浏览器频繁全量刷新   | 文件监听问题（常见于 WSL）      | 在 `vite.config.ts` 中配置 `server.watch.usePolling: true`                                       |
| 首次打开页面加载缓慢                 | 开发模式下未做代码分割          | 正常现象。生产构建后会有显著优化，详见构建优化章节                                               |
| `npm run build` 构建产物过大         | 未利用分包策略或依赖版本过新    | 检查构建日志，确认 `manualChunks` 分包生效；使用 `vite-bundle-visualizer` 分析包体积             |

---

## 下一步：导航建议

你已经成功启动了项目并了解了基本配置。接下来可以根据你的角色和兴趣选择阅读方向：

### 了解项目全景
- [项目概述：雪屿协作云图库是什么](1-xiang-mu-gai-shu-xue-yu-xie-zuo-yun-tu-ku-shi-shi-yao) — 如果你还不清楚这个项目要解决什么问题

### 深入技术架构
- [技术栈全景：Vue 3 + TypeScript + Vite + Ant Design Vue 架构解析](3-ji-zhu-zhan-quan-jing-vue-3-typescript-vite-ant-design-vue-jia-gou-jie-xi) — 了解本项目的前端技术选型与分层架构

### 理解核心机制
- [HTTP 客户端封装：自动重试、请求防抖与 401 统一跳转](22-http-ke-hu-duan-feng-zhuang-zi-dong-zhong-shi-qing-qiu-fang-dou-yu-401-tong-tiao-zhuan) — 深入理解你在 `src/request.ts` 中看到的 HTTP 拦截器逻辑
- [路由守卫与访问控制：基于 Pinia 的登录状态管理](4-lu-you-shou-wei-yu-fang-wen-kong-zhi-ji-yu-pinia-de-deng-lu-zhuang-tai-guan-li) — 理解 `src/access.ts` 中的路由守卫机制
- [设计令牌系统：CSS 变量驱动的主题与视觉规范](23-she-ji-ling-pai-xi-tong-css-bian-liang-qu-dong-de-zhu-ti-yu-shi-jue-gui-fan) — 探索 `design-tokens.css` 中定义的色彩与间距系统

### 开始功能开发
- [图片上传三种模式：单文件、批量文件与 URL 上传](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan) — 如果你要处理图片上传相关功能
- [OpenAPI 自动生成：基于 @umijs/openapi 的接口层代码生成](24-openapi-zi-dong-sheng-cheng-ji-yu-atumijs-openapi-de-jie-kou-ceng-dai-ma-sheng-cheng) — 如果你需要新增或修改 API 接口

---

> **版本记录**：本文档基于 `yu-picture-frontend v0.0.0` 版本编写。配置路径和脚本名称在不同版本间可能有所调整，请以当前代码为准。