# 雪屿协作云图库 — 前端

**Vue 3 + TypeScript 图形素材协作平台**，支持万级图片虚拟滚动、空间角色权限、多模式上传。

![前端架构图](./前端架构图.png)

## 技术栈

| 层 | 选型 |
|----|------|
| 框架 | Vue 3.5 + `<script setup>` |
| 构建 | Vite 5.4 + vue-tsc |
| 路由 | Vue Router 4（BasicLayout 嵌套 + beforeEach 守卫） |
| 状态 | Pinia（loginUser 持久化到 localStorage） |
| UI | Ant Design Vue 4 |
| 虚拟滚动 | @tanstack/vue-virtual（useWindowVirtualizer） |
| HTTP | axios + @umijs/openapi 代码生成 |
| 测试 | Vitest + @vue/test-utils + jsdom |

## 目录结构

```
src/
├── access.ts                  # 路由守卫（登录校验 + admin 保护）
├── router/index.ts            # 13 条路由，BasicLayout 嵌套
├── stores/useLoginUserStore   # Pinia 登录态 + localStorage 缓存
├── pages/
│   ├── space/                 # 空间详情/分析/管理
│   ├── picture/               # 图片详情/上传/搜索
│   ├── admin/                 # 用户/图片/空间管理后台
│   └── user/                  # 登录/注册/会员兑换
├── components/
│   ├── layout/                # GlobalSider, GlobalHeader, Logo
│   ├── picture/               # PictureList, (Batch|Url|)PictureUpload
│   ├── analyze/               # 6 个 ECharts 分析面板
│   └── image/                 # ImageCropper, ImageOutPainting
├── composables/
│   └── useInfiniteScroll.ts   # IntersectionObserver 封装
├── utils/
│   ├── uploadQueue.ts         # Promise 信号量并发控制器
│   ├── compressImage.ts       # compressorjs 客户端压缩
│   └── DeltaEncoder.ts        # 图片编辑增量编码
└── api/                       # 后端接口 + 自动生成 TypeScript 类型
```

## 核心设计

### 虚拟滚动（@tanstack/vue-virtual）

用 `useWindowVirtualizer` 对**行**做虚拟化，每行内部用 CSS Grid 多列排列卡片，ResizeObserver 自适应列数（1/2/3/4），图片加载后自动 `measure()` 修正行高。万级图片渲染 DOM 节点稳定在 20~30 个。

入口：`src/components/picture/PictureList.vue` + `pictureListVirtual.ts`

### 权限前端展示

后端 `SpaceUserAuthManager` 根据用户 session + 空间角色预计算 `permissionList`，前端用 `createPermissionChecker` 工厂 + `computed` 做 `includes` 判断，按钮级 `v-if` 控制。后端各写接口有 `@SaSpaceCheckPermission` 二次校验。

入口：`src/pages/space/SpaceDetailPage.vue:99-109`

### 上传并发控制

三种模式各有侧重：
- **单文件**：点击/拖拽 + 压缩（500KB 以上自动压到 1920px/0.8 quality）→ 直接调用上传 API
- **批量**：UploadQueue（自定义 Promise 信号量，max 3 并发）+ 三阶段状态机（collecting → uploading → done）+ 暂停/恢复/取消
- **URL**：远程拉取 + 进度追踪

入口：`src/utils/uploadQueue.ts` + `src/utils/compressImage.ts`

### 无限滚动

封装为独立 composable `useInfiniteScroll`，基于 IntersectionObserver + 冷却保护（仅数据量增长时才冷却），配合虚拟滚动。数据重置时自动重建 Observer。

入口：`src/composables/useInfiniteScroll.ts`

### 登录态 + 路由守卫

`beforeEach` 守卫放行登录注册页 → 首次访问远程获取用户（`firstFetchLoginUser`）→ localStorage 持久化兜底 → admin 路径额外角色校验 → 未登录重定向回跳。

入口：`src/access.ts` + `src/stores/useLoginUserStore.ts`
