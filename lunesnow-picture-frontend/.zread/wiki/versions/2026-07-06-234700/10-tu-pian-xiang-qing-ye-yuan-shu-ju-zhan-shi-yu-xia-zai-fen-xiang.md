图片详情页是用户查看单张图片完整信息的核心页面。当用户在任何图片列表（首页、搜索结果、空间详情）中点击一张图片时，都会导航到此页面。该页面将后端返回的图片视图对象（`PictureVO`）中所有元数据字段以结构化方式呈现，同时提供下载、分享、编辑和删除等操作入口。整个页面基于**两栏 Bento 布局**——左侧为图片预览区，右侧为元数据信息卡——在响应式设计下自动坍缩为单列。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L1-L346), [PictureVO 类型定义](src/api/typings.d.ts#L383-L403)

## 页面架构总览

下图展示了图片详情页的组件层级、数据流和用户交互路径：

```mermaid
flowchart TB
    Router["Vue Router<br/>/picture/:id"] -->|props: id| PictureDetailPage
    
    subgraph PictureDetailPage["PictureDetailPage.vue"]
        direction TB
        
        subgraph Template["Template Layer"]
            Layout["两栏 Grid 布局<br/>(detail-layout)"]
            Preview["左侧：图片预览卡<br/><a-image> 组件"]
            Info["右侧：图片信息卡<br/>元数据 + 操作按钮"]
        end
        
        subgraph Script["Script Layer (Composition API)"]
            State["响应式状态<br/>picture = ref&lt;PictureVO&gt;({})"]
            Fetch["数据获取<br/>fetchPictureDetail()"]
            Permissions["权限检查<br/>createPermissionChecker()"]
            Actions["操作处理<br/>doDownload / doShare<br/>doEdit / doDelete"]
        end
        
        ShareModal["ShareModal.vue<br/>分享弹窗组件"]
    end
    
    subgraph API["API Layer"]
        GetVO["getPictureVoByIdUsingGet<br/>GET /api/picture/get/vo"]
        DeleteAPI["deletePictureUsingPost<br/>POST /api/picture/delete"]
    end
    
    subgraph Utils["Utility Layer"]
        FormatSize["formatSize()<br/>文件大小格式化"]
        ToHexColor["toHexColor()<br/>颜色值转换"]
        DownloadImage["downloadImage()<br/>Fetch + Blob 下载"]
    end
    
    subgraph Dependencies["External Dependencies"]
        FileSaver["file-saver<br/>saveAs()"]
        AntDesign["Ant Design Vue<br/>a-image / a-card / a-tag"]
    end
    
    Fetch -->|onMounted| GetVO
    GetVO -->|响应数据| State
    State -->|双向绑定| Info
    State -->|图片 URL| Preview
    State -->|permissionList| Permissions
    Permissions -->|v-if 控制| Actions
    
    Actions -->|下载| DownloadImage
    DownloadImage --> FileSaver
    
    Actions -->|分享| ShareModal
    
    Actions -->|编辑| doEdit --> Router
    Actions -->|删除| doDelete --> DeleteAPI
    
    Info --> FormatSize
    Info --> ToHexColor
```

**数据流概要**：页面初始化时通过路由参数 `id` 调用 `getPictureVoByIdUsingGet` 获取完整的 `PictureVO` 对象，存储在 `picture` 响应式引用中。所有 UI 通过模板绑定直接读取该对象的字段。操作按钮除了"免费下载"和"分享"始终可见外，"编辑"和"删除"根据 `picture.value.permissionList` 中的权限字符串动态控制显隐。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L1-L160), [router/index.ts](src/router/index.ts#L61-L65)

## 路由配置与页面入口

图片详情页的路由定义为 `/picture/:id`，采用 `props: true` 模式将路径参数 `id` 作为组件 Prop 传入：

| 配置项 | 值 | 作用 |
|---|---|---|
| 路径 | `picture/:id` | `id` 为动态片段，对应图片的主键 |
| 组件 | `PictureDetailPage.vue` | 懒加载（`() => import(...)`） |
| `props` | `true` | 将 `id` 自动注入组件 Props |
| 父布局 | `BasicLayout` | 继承全局导航栏和侧边栏 |

组件通过 `defineProps<{ id: string | number }>()` 接收 `id`，在 `onMounted` 生命周期中发起数据请求。这种方式保证了路由跳转时，`id` 与组件状态同步，且支持浏览器直接访问 URL 进入详情页。

Sources: [router/index.ts](src/router/index.ts#L61-L65), [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L89-L95)

## 响应式布局：两栏 Bento 架构

页面主体使用 CSS Grid 实现两栏布局，左侧为图片预览，右侧为元数据信息卡：

```css
.detail-layout {
  display: grid;
  grid-template-columns: 1fr 400px;  /* 左侧自适应，右侧固定 400px */
  gap: var(--spacing-xl);             /* 40px 间距 */
  align-items: start;                 /* 顶部对齐，防止右侧内容撑高 */
}

@media (max-width: 960px) {
  .detail-layout {
    grid-template-columns: 1fr;       /* 移动端坍缩为单列 */
  }
}
```

左右两侧均使用 `<a-card>` 组件，但覆盖了 Ant Design Vue 的默认样式以融入系统的**玻璃拟态（Glassmorphism）Bento 设计语言**。关键样式属性包括：透明背景色、`backdrop-filter: blur()` 模糊效果、柔和阴影和圆角边框。这种"双 bezel"架构让卡片看起来像是悬浮在画布上。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L200-L346), [design-tokens.css](src/styles/design-tokens.css#L1-L108)

## 数据获取：PictureVO 的完整生命周期

### API 调用链

页面加载时调用 `getPictureVoByIdUsingGet`，该函数是对 `GET /api/picture/get/vo` 的封装：

```typescript
const fetchPictureDetail = async () => {
  try {
    const res = await getPictureVoByIdUsingGet({ id: props.id })
    if (res.data.code === 0 && res.data.data) {
      picture.value = res.data.data
    } else {
      message.error('获取图片详情失败，' + res.data.message)
    }
  } catch (e: any) {
    message.error('获取图片详情失败：' + e.message)
  }
}
```

> **为什么使用 `get/vo` 而不是 `get`？**  
> 后端有两条获取图片的 API：`/api/picture/get` 返回原始的 `Picture` 实体（包含 `userId`、`reviewStatus` 等内部字段），而 `/api/picture/get/vo` 返回视图对象 `PictureVO`，它额外聚合了图片的标签数组（`tags: string[]`）、所属用户信息（`user: UserVO`）和权限列表（`permissionList: string[]`）。详情页需要展示作者头像和用户名，所以必须使用 VO 接口。

Sources: [pictureController.ts](src/api/pictureController.ts#L45-L60), [typings.d.ts](src/api/typings.d.ts#L383-L403)

### PictureVO 元数据字段详解

`PictureVO` 类型包含了图片的全部元数据，下面是详情页实际使用的字段及其业务含义：

| 字段 | 类型 | 显示位置 | 业务含义 |
|---|---|---|---|
| `url` | `string?` | 左侧预览图 | 图片的原始文件 URL，通过 `<a-image :src>` 渲染 |
| `user.userName` | `string?` | 作者行 | 图片上传者/所有者的用户名 |
| `user.userAvatar` | `string?` | 作者行 | 作者头像，通过 `<a-avatar>` 展示 |
| `name` | `string?` | 名称行 | 图片名称，缺省显示"未命名" |
| `introduction` | `string?` | 简介行 | 图片描述文本，缺省显示 `-` |
| `category` | `string?` | 分类行 | 图片分类标签，缺省显示"默认" |
| `tags` | `string[]?` | 标签行 | 标签数组，每个标签渲染为一个 `<a-tag>` |
| `picFormat` | `string?` | 格式格 | 图片文件格式，如 JPEG/PNG/WebP |
| `picWidth` / `picHeight` | `number?` | 尺寸格 | 原始像素尺寸，显示为 "宽 × 高" |
| `picScale` | `number?` | 宽高比格 | 宽度/高度的比例值 |
| `picSize` | `number?` | 大小格 | 文件字节数，通过 `formatSize()` 格式化 |
| `picColor` | `string?` | 主色调行 | 十六进制颜色值（如 `0x4A90D9`），通过 `toHexColor()` 转换 |
| `permissionList` | `string[]?` | — | 当前用户对这张图片的权限列表，控制编辑/删除按钮显隐 |
| `spaceId` | `number?` | — | 所属空间 ID，编辑时用于定位空间 |
| `id` | `number?` | — | 图片主键，分享链接和编辑/删除操作的核心参数 |

Sources: [typings.d.ts](src/api/typings.d.ts#L383-L403), [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L20-L80)

## 元数据展示结构设计

右侧信息卡内的元数据布局分为三个逻辑区域：

### 区域一：作者与文本信息（纵向排列的 meta-row）

使用 Flexbox 纵向排列，每行包含一个固定宽度的 `meta-label`（48px）和一个自适应宽度的 `meta-value`：

```html
<div class="meta-row">
  <span class="meta-label">作者</span>
  <span class="meta-value">
    <a-avatar :size="22" :src="picture.user?.userAvatar" />
    {{ picture.user?.userName }}
  </span>
</div>
<div class="meta-row">
  <span class="meta-label">名称</span>
  <span class="meta-value meta-value--bold">{{ picture.name ?? '未命名' }}</span>
</div>
```

其中"名称"行使用了 `meta-value--bold` 类增加字体权重（600），突出图片标题。标签行使用了 `v-if="picture.tags?.length"` 条件渲染，避免空标签列表时显示空白行。

### 区域二：结构化网格（2×2 meta-grid）

用一个 `div.meta-grid` 包裹了四个 `meta-cell`，每个 cell 由标签（`meta-cell-label`）和值（`meta-cell-value`）垂直堆叠。这种设计格式紧凑，适合展示短键值对。值的字体使用了 `font-family: var(--font-mono)` 等宽字体和 `font-variant-numeric: tabular-nums` 数字等宽特性，确保数字对齐的美观性。

### 区域三：主色调（条件渲染）

当 `picture.picColor` 存在时，显示主色调行。颜色值以文本形式展示（如 `0x4A90D9`），并在旁边渲染一个 14×14px 的圆点色块：

```html
<span class="color-dot" :style="{ backgroundColor: toHexColor(picture.picColor) }" />
```

`toHexColor()` 函数将后端返回的 `0x` 前缀十六进制字符串转为 CSS 可识别的 `#RRGGBB` 格式（例如 `0x4A90D9` → `#4A90D9`）。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L20-L80), [utils/index.ts](src/utils/index.ts#L46-L56)

## 操作按钮系统

信息卡底部是一个 2×2 的操作按钮网格（`action-grid`），提供四种核心操作：

```mermaid
flowchart LR
    subgraph Buttons["Action Buttons"]
        Download["免费下载<br/>DownloadOutlined"]
        Share["分享<br/>ShareAltOutlined"]
        Edit["编辑<br/>(权限控制)"]
        Delete["删除<br/>(权限控制)"]
    end
    
    Download -->|fetch + Blob| FileSaver["file-saver<br/>saveAs(blob, fileName)"]
    Share -->|构建 URL| ShareModal["ShareModal<br/>弹窗显示链接 + 二维码"]
    Edit -->|router.push| AddPage["/add_picture?id=X&spaceId=Y"]
    Delete -->|API 调用| DeleteAPI["/api/picture/delete"]
    
    style Edit stroke-dasharray: 5 5
    style Delete stroke-dasharray: 5 5
```

### 免费下载（始终可见）

点击"免费下载"按钮触发 `doDownload()`，它调用 `utils/index.ts` 中的 `downloadImage()` 函数：

```typescript
export async function downloadImage(url?: string, fileName?: string) {
  if (!url) return
  try {
    const res = await fetch(url, { mode: 'cors' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const blob = await res.blob()
    const name = fileName || getFileNameFromUrl(url, blob.type)
    saveAs(blob, name)
    message.success('下载成功')
  } catch (error) {
    console.error('图片下载失败:', error)
    message.error('图片下载失败，请稍后重试')
  }
}
```

下载采用 **Fetch API + Blob** 方式，而非直接使用 `<a>` 标签的 `download` 属性。原因有三：一是 `fetch` 支持跨域请求（`mode: 'cors'`），二是可以通过 `blob.type` 准确推断文件扩展名，三是便于统一错误处理。实际保存操作依赖 `file-saver` 库的 `saveAs()` 函数，该库处理了不同浏览器对 Blob 下载的兼容性问题。文件名从 URL 路径中提取（如 `https://example.com/photo.jpg` 提取为 `photo.jpg`），若无法提取则根据 `Content-Type` 推断。

Sources: [utils/index.ts](src/utils/index.ts#L1-L66), [package.json](package.json#L20)

### 分享（始终可见）

点击"分享"按钮执行 `doShare()`，构建当前页面的完整 URL，然后调用 `ShareModal` 组件的 `openModal()` 方法：

```typescript
const doShare = () => {
  shareLink.value = `${window.location.protocol}//${window.location.host}/picture/${picture.value.id}`
  if (shareModalRef.value) {
    shareModalRef.value.openModal()
  }
}
```

`ShareModal` 是一个通用弹窗组件，接收 `link` 属性和可选的 `title`。弹窗内显示两个内容块：顶部是**可复制的分享链接**（使用 `<a-typography-link copyable>`），底部是**手机扫码查看的二维码**（使用 `<a-qrcode>` 组件）。弹窗通过 `defineExpose({ openModal })` 暴露方法给父组件调用。

Sources: [ShareModal.vue](src/components/ShareModal.vue#L1-L58), [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L153-L160)

### 编辑（权限控制）

编辑按钮仅在当前用户拥有 `SPACE_PERMISSION_ENUM.PICTURE_EDIT`（即 `"picture:edit"`）权限时渲染。点击后通过 `router.push` 导航到 `/add_picture` 页面，并携带 `id` 和 `spaceId` 参数，复用图片上传/编辑表单来加载现有图片数据。

### 删除（权限控制）

删除按钮仅在拥有 `SPACE_PERMISSION_ENUM.PICTURE_DELETE`（即 `"picture:delete"`）权限时渲染。点击后调用 `deletePictureUsingPost` 发起删除请求，成功则显示成功提示，失败则显示错误信息。需要注意的是，当前版本删除后**没有自动跳转回上一页**——这是一个可以优化的体验细节。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L130-L160), [space.ts](src/constants/space.ts#L66-L77)

## 权限控制机制：通用权限检查器

页面定义了一个通用权限检查函数 `createPermissionChecker`，这是一个高阶函数模式：

```typescript
function createPermissionChecker(permission: string) {
  return computed(() => {
    return (picture.value.permissionList ?? []).includes(permission)
  })
}
```

它的工作原理如下：
1. **高阶函数**：接收一个权限字符串（如 `"picture:edit"`），返回一个 `computed` 引用
2. **响应式依赖**：`computed` 依赖于 `picture.value.permissionList`，当数据加载完成后自动重新计算
3. **缺省安全**：`?? []` 确保 `permissionList` 为 `undefined` 时不报错，返回 `false`

使用方式简洁明了：

```typescript
const canEdit = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
const canDelete = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_DELETE)
```

模板中通过 `v-if="canEdit"` 和 `v-if="canDelete"` 控制按钮渲染。权限枚举定义在 `constants/space.ts` 中，包括 `spaceUser:manage`、`picture:view`、`picture:upload`、`picture:edit`、`picture:delete` 五种。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L99-L110), [space.ts](src/constants/space.ts#L66-L77)

## 辅助工具函数详解

页面使用了三个从 `@/utils` 导入的工具函数，各自承担关键的格式化与转换职责：

### formatSize —— 文件大小人性化显示

```typescript
export const formatSize = (size?: number) => {
  if (!size) return '未知'
  if (size < 1024) return size + ' B'
  if (size < 1024 * 1024) return (size / 1024).toFixed(2) + ' KB'
  return (size / (1024 * 1024)).toFixed(2) + ' MB'
}
```

基于 1024 进制的三级分段，保留两位小数。输入 `undefined` 或 `0` 时返回"未知"。

### toHexColor —— 颜色值格式转换

```typescript
export function toHexColor(input: string) {
  const colorValue = input.startsWith('0x') ? input.slice(2) : input
  const hexColor = parseInt(colorValue, 16).toString(16).padStart(6, '0')
  return `#${hexColor}`
}
```

后端存储的颜色值可能为 `0x4A90D9` 格式（十六进制字面量），而 CSS 需要 `#4A90D9` 格式。该函数通过去除 `0x` 前缀、解析为整数再转回六位十六进制字符串的方式完成转换，并用 `padStart(6, '0')` 确保输出始终为六位。

Sources: [utils/index.ts](src/utils/index.ts#L1-L56)

## 设计语言：玻璃拟态 Bento 卡片

详情页的卡片样式与系统的设计令牌系统深度绑定。下面是最关键的样式映射关系：

| CSS 变量 | 值（示例） | 用途 |
|---|---|---|
| `--color-bg-elevated-new` | 透明色+模糊 | 卡片背景，非纯白以显示磨砂玻璃效果 |
| `--glass-border` | `rgba(255,255,255,0.2)` | 卡片边框，半透明白色模拟玻璃边缘高光 |
| `--glass-shadow` | 扩散阴影 | 柔和阴影增加卡片悬浮感 |
| `--glass-blur` | `16px` | `backdrop-filter` 模糊值 |
| `--bento-card-radius` | `var(--radius-xl)` = 32px | 大圆角 squircle 风格 |
| `--bento-card-padding` | 32px | 宽裕的留白间距，体现"空气感" |

预览容器内，`<a-image>` 组件设置了 `max-height: 560px` 和 `object-fit: contain`，保证大图按比例缩放、不会溢出容器。响应式断点在 960px，当屏幕宽度小于此值时，两栏布局坍缩为单列。

Sources: [PictureDetailPage.vue](src/pages/picture/PictureDetailPage.vue#L200-L346), [design-tokens.css](src/styles/design-tokens.css#L1-L108)

## 与其他页面的关联

图片详情页处于整个图片管理流程的中心枢纽位置：

- **入口来源**：用户从 [图片搜索与无限滚动列表](11-tu-pian-sou-suo-yu-wu-xian-gun-dong-lie-biao-intersection-observer-shi-zhan) 或 [个人空间与团队空间](14-ge-ren-kong-jian-yu-tuan-dui-kong-jian-kong-jian-lei-xing-yu-ji-bie-ti-xi) 中的图片列表点击进入
- **编辑跳转**：点击"编辑"按钮跳转到 [图片上传三种模式](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan) 中的 `AddPicturePage`，复用同一个表单组件
- **权限依赖**：按钮的显隐依赖于 [空间权限枚举与前端权限校验](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan) 中定义的权限体系
- **分享功能**：依赖 `ShareModal` 组件，该组件也是全局复用的分享工具

## 总结与最佳实践

图片详情页的设计体现了三个值得注意的工程模式：

1. **视图对象模式（VO）**：通过 `PictureVO` 而非原始实体 `Picture` 来展示数据，解耦了内部数据模型与前端展示需求，避免了前端直接处理审核状态、删除标记等内部字段

2. **高阶函数权限检查器**：`createPermissionChecker` 将权限校验逻辑抽象为计算属性工厂，避免了在每个页面中重复编写 `computed` 逻辑，保持代码的 DRY 原则

3. **Fetch + Blob 下载策略**：相比传统的 `<a download>` 方式，Fetch API 提供了跨域支持、错误处理扩展性和 Content-Type 推断能力，是更健壮的下载方案

对于希望扩展详情页功能的开发者，可以考虑：删除操作后增加 `router.back()` 自动返回上一页；增加图片 EXIF 等更丰富的元数据展示；以及支持一键复制图片 Markdown/HTML 引用代码等功能。