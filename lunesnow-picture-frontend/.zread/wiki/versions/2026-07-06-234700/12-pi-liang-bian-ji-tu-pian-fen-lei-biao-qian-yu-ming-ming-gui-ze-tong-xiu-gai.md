在图片管理场景中，用户经常需要对空间内当前浏览页面的多张图片进行**元数据的统一修改**——例如将一批图片标记为相同分类、补充共同标签，或按固定格式重命名。如果逐张操作，效率极低。批量编辑功能通过一个模态表单，允许用户一次性设置分类、标签和命名规则，随后后端对所有选中的图片执行相同的更新操作。

Sources: [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L1-L140)

## 架构总览：模态驱动的批量编辑模型

整个批量编辑功能围绕一个**自包含的模态组件** `BatchEditPictureModal.vue` 展开。它不依赖全局状态管理，而是通过 Props 接收当前页面的图片列表和空间 ID，通过 `defineExpose` 暴露 `openModal` 方法供父组件按需调用。渲染完成后通过回调通知父组件刷新数据。这种设计模式确保了组件的高内聚和可复用性。

```mermaid
flowchart TB
    subgraph Parent["父组件 SpaceDetailPage.vue"]
        direction TB
        Permission["权限检查<br/>canEditPicture<br/>SPACE_PERMISSION_ENUM.PICTURE_EDIT"]
        Trigger["触发按钮<br/>v-if=canEditPicture<br/>@click=doBatchEdit"]
        Refresh["onBatchEditPictureSuccess<br/>重置无限滚动 + 刷新数据"]
    end
    
    subgraph BatchEditModal["BatchEditPictureModal.vue"]
        direction TB
        
        subgraph Props["Props (Input)"]
            PictureList["pictureList: PictureVO[]<br/>当前页所有图片对象"]
            SpaceID["spaceId: number<br/>所属空间 ID"]
            OnSuccess["onSuccess: () => void<br/>提交成功回调"]
        end
        
        subgraph Form["批量编辑表单"]
            Category["分类<br/>a-auto-complete<br/>从现有分类自动补全"]
            Tags["标签<br/>a-select mode=tags<br/>从现有标签多选"]
            NameRule["命名规则<br/>a-input<br/>支持 {序号} 动态占位符"]
        end
        
        subgraph API["API 调用"]
            Options["获取选项<br/>listPictureTagCategoryUsingGet<br/>GET /api/picture/tag_category"]
            Submit["提交编辑<br/>editPictureByBatchUsingPost<br/>POST /api/picture/edit/batch"]
        end
        
        Submit -->|code===0| Success["message.success + closeModal + onSuccess"]
        Submit -->|code!==0| Error["message.error + 保留弹窗"]
    end
    
    Permission -->|canEditPicture=true| Trigger
    Trigger -->|doBatchEdit| BatchEditModal
    
    Props -->|onMounted| Options
    Options -->|categoryList + tagList| Form
    Form -->|handleSubmit| Submit
    
    Success --> Refresh
    
    style Permission fill:#e1f5fe
    style Trigger fill:#fff3e0
    style Refresh fill:#e8f5e9
```

**数据流向**：父组件 SpaceDetailPage 在 onMounted 时通过 `listPictureVoByPageUsingPost` 获取当前页的图片列表，连同 `spaceId` 一并传入 `BatchEditPictureModal`。用户填写表单后点击提交，组件将所有图片 ID 打包为 `pictureIdList`，发送到后端执行批量更新。成功后父组件重置无限滚动状态并重新拉取数据。

Sources: [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L111-L128), [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L1-L140)

## 触发条件与权限守卫

批量编辑按钮并非对所有人可见。它的显示受**双层权限控制**：

| 层级 | 机制 | 代码位置 |
|---|---|---|
| 路由层 | 仅空间详情页 `/space/:id` 提供此功能 | [router/index.ts](src/router/index.ts#L75-L78) |
| 权限层 | `canEditPicture` computed 检查 `permissionList` 是否包含 `picture:edit` | [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L82-L84) |

权限检查通过 `createPermissionChecker` 工厂函数实现：

```typescript
const canEditPicture = createPermissionChecker(SPACE_PERMISSION_ENUM.PICTURE_EDIT)
```

其中 `SPACE_PERMISSION_ENUM.PICTURE_EDIT` 的值为 `'picture:edit'`。此权限由后端在 `SpaceVO.permissionList` 中返回，前端只做展示层控制。如果用户没有编辑权限，整个"批量编辑"按钮都不会出现在 DOM 中，从根本上杜绝了无权操作。

触发时，`doBatchEdit` 方法通过模板引用直接调用子组件暴露的方法：

```typescript
const doBatchEdit = () => {
  if (batchEditPictureModalRef.value) {
    batchEditPictureModalRef.value.openModal()
  }
}
```

这种方式避免了通过事件总线或全局状态传递调用信号，保持了组件的封装性。

Sources: [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L82-L84), [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L256-L260), [constants/space.ts](src/constants/space.ts#L64-L72)

## 表单设计：三个维度的元数据修改

批量编辑表单包含三个字段，分别对应图片的**分类、标签**和**名称**。这三个字段覆盖了图片元数据的核心可编辑部分。

```typescript
const formData = reactive<API.PictureEditByBatchRequest>({
  category: '',
  tags: [],
  nameRule: '',
})
```

`PictureEditByBatchRequest` 类型的完整定义如下：

```typescript
type PictureEditByBatchRequest = {
  category?: string      // 统一分类名称
  nameRule?: string      // 命名规则模板
  pictureIdList?: number[]  // 目标图片 ID 列表（自动填充）
  spaceId?: number       // 所属空间 ID（自动填充）
  tags?: string[]       // 标签数组
}
```

Sources: [typings.d.ts](src/api/typings.d.ts#L353-L360), [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L53-L59)

### 分类字段：AutoComplete 智能补全

分类使用 `<a-auto-complete>` 组件实现。用户既可以输入全新的分类名称，也可以从下拉列表中选择已有的分类。下拉选项来自 `listPictureTagCategoryUsingGet` API 返回的 `categoryList` 数组。

```typescript
categoryOptions.value = (res.data.data.categoryList ?? []).map((data: string) => {
  return { value: data, label: data }
})
```

`allow-clear` 属性允许用户清空分类选择，这在需要只修改标签而不改变分类时非常有用。

### 标签字段：tags 模式多选

标签使用 `<a-select mode="tags">` 组件。`mode="tags"` 意味着用户既可以从预定义的列表中选择标签，也可以直接输入全新的标签文本，按回车确认后即加入标签集合。预定义选项同样来自 `listPictureTagCategoryUsingGet` 返回的 `tagList`。

```typescript
tagOptions.value = (res.data.data.tagList ?? []).map((data: string) => {
  return { value: data, label: data }
})
```

与此前图片详情页中的单张编辑不同，批量编辑的标签字段会**覆盖**所有选中图片的标签列表，而非追加。如果某张图片原有标签 `["风景", "日落"]`，批量编辑提交 `["旅行"]`，则该图片的标签变为 `["旅行"]`。

### 命名规则字段：{序号} 动态占位符

命名规则使用一个普通的文本输入框，但约定了一个特殊占位符 `{序号}`。用户在输入规则时加入 `{序号}`，后端在处理时会将此占位符替换为图片在 `pictureIdList` 序列中的序号（从 1 开始递增）。

| 输入规则 | 第 1 张 | 第 2 张 | 第 3 张 |
|---|---|---|---|
| `欧洲之旅-{序号}` | 欧洲之旅-1 | 欧洲之旅-2 | 欧洲之旅-3 |
| `IMG_{序号}` | IMG_1 | IMG_2 | IMG_3 |
| `产品图-{序号}-v2` | 产品图-1-v2 | 产品图-2-v2 | 产品图-3-v2 |

如果用户不输入 `{序号}`（例如直接输入 `统一命名`），则所有图片将被命名为完全相同的新名称。空着此字段则不修改名称。

Sources: [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L16-L27)

## 提交流程：数据组装与异常处理

提交按钮被点击后，`handleSubmit` 函数执行以下流程：

```mermaid
sequenceDiagram
    participant User as 用户
    participant Modal as BatchEditPictureModal
    participant API as Backend API
    
    User->>Modal: 点击"提交"按钮
    Modal->>Modal: submitting = true（按钮变为 loading 状态）
    Modal->>Modal: 组装 pictureIdList（从 pictureList 提取所有 id）
    Modal->>Modal: 合并 formData（category + tags + nameRule）
    Modal->>API: POST /api/picture/edit/batch
    API-->>Modal: BaseResponseBoolean_
    alt code === 0 && data === true
        Modal->>Modal: message.success('操作成功')
        Modal->>Modal: closeModal()
        Modal->>Parent: props.onSuccess()
        Parent->>Parent: 重置无限滚动、重新拉取数据
    else 其他
        Modal->>Modal: message.error('操作失败，' + message)
        Modal->>Modal: submitting = false（保留弹窗，可重试）
    end
```

**关键实现细节**：

```typescript
const handleSubmit = async (values: any) => {
  if (!props.pictureList) return
  submitting.value = true
  let res
  try {
    res = await editPictureByBatchUsingPost({
      pictureIdList: props.pictureList.map((picture) => picture.id),
      spaceId: props.spaceId,
      ...values,
    })
  } finally {
    submitting.value = false
  }
  if (res.data.code === 0 && res.data.data) {
    message.success('操作成功')
    closeModal()
    props.onSuccess?.()
  } else {
    message.error('操作失败，' + res.data.message)
  }
}
```

注意 `finally` 块的使用保证了**无论请求成功或失败**，`submitting` 都会被重置为 `false`——这防止了网络错误场景下按钮永久锁死。在成功时调用 `closeModal()` 清空弹窗的显示状态，并通过 `props.onSuccess?.()` 触发父组件的刷新回调；失败时保留弹窗，允许用户修正后重试。

Sources: [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L61-L84)

## 选项数据预加载：标签与分类的来源

组件挂载后，`onMounted` 生命周期钩子执行 `getTagCategoryOptions`，从后端获取现有的标签和分类列表：

```typescript
const getTagCategoryOptions = async () => {
  const res = await listPictureTagCategoryUsingGet()
  if (res.data.code === 0 && res.data.data) {
    tagOptions.value = (res.data.data.tagList ?? []).map((data: string) => ({
      value: data,
      label: data,
    }))
    categoryOptions.value = (res.data.data.categoryList ?? []).map((data: string) => ({
      value: data,
      label: data,
    }))
  } else {
    message.error('获取标签分类列表失败，' + res.data.message)
  }
}
```

此 API 调用 `GET /api/picture/tag_category` 返回一个 `PictureTagCategory` 对象：

```typescript
type PictureTagCategory = {
  categoryList?: string[]  // 系统中所有已存在的分类名称
  tagList?: string[]       // 系统中所有已存在的标签名称
}
```

这些选项的用途是**辅助用户快速选择已有的分类和标签**，而不是限制输入。用户始终可以选择不在列表中的值——`a-auto-complete` 和 `a-select mode="tags"` 都允许自由输入。

与 `HomePage.vue` 中分类筛选标签和 `AddPicturePage.vue` 中分类选择使用的是**同一 API**，意味着整个系统的分类和标签选项都来源于统一的服务器端聚合查询，保证了数据一致性。

Sources: [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L86-L108), [pictureController.ts](src/api/pictureController.ts#L212-L218), [typings.d.ts](src/api/typings.d.ts#L390-L394)

## 作用域限制：为什么"只对当前页面的图片生效"

模态框标题下方有一行醒目的辅助文字：

> 只对当前页面的图片生效

这不是 UX 上的偷懒，而是有意的设计决策。其根本原因在于 `pictureIdList` 的构造方式——它直接来源于父组件传入的 `pictureList` Prop：

```typescript
pictureIdList: props.pictureList.map((picture) => picture.id),
```

在 `SpaceDetailPage.vue` 中，`pictureList` 就是当前分页/无限滚动的图片数组。如果用户想要修改**所有图片**，需要通过搜索或分页将目标图片全部加载到当前页面（利用无限滚动加载全部），然后再进行批量编辑。这种模式有以下好处：

| 方面 | 说明 |
|---|---|
| **可预测性** | 用户能直观看到即将被修改的图片范围（页面上所有可见图片） |
| **性能** | 避免一次性传输数千个 ID 导致的请求体过大 |
| **控制粒度** | 结合搜索筛选（分类、标签、关键词）可以先定位目标子集再进行批量操作 |

Sources: [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L6), [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L139-L177)

## 错误处理策略：分层防御

批量编辑涉及多个环节的错误处理，前端采用了**分层防御**策略：

| 层级 | 防御措施 | 用户感知 |
|---|---|---|
| **请求前** | 检查 `props.pictureList` 是否为空 | 空列表时函数直接 return，按钮无反应 |
| **请求中** | `submitting = true` 锁住按钮防止重复提交 | 按钮显示 loading 状态，不可重复点击 |
| **请求后** | `try/finally` 确保 submitting 重置 | 无论成功失败都不会锁死 |
| **响应后** | 检查 `res.data.code === 0 && res.data.data` | 失败时显示具体错误消息，保留弹窗内容 |
| **全局** | `request.ts` 拦截器处理 401/网络错误 | 网络级错误由统一拦截器接管 |

这种分层策略确保了在任意一个环节出问题时，用户都能得到合适的反馈，而不会进入无法恢复的状态。

Sources: [BatchEditPictureModal.vue](src/components/picture/BatchEditPictureModal.vue#L61-L84)

## 与相关功能的交叉引用

批量编辑功能在系统中的定位和与其他功能的关系：

| 相关功能 | 关系说明 | 对比维度 |
|---|---|---|
| [单张图片编辑](/picture/:id) | 详情页的单张修改更细致（支持名称、简介、分类、标签），批量编辑仅覆盖三个字段 | 作用范围 vs 字段粒度 |
| [AI 图片增强](13-ai-tu-pian-zeng-qiang-zhi-neng-cai-jian-vue-cropper-yu-ai-kuo-tu-image-outpainting) | AI 增强作用于单张图片的内容本身，批量编辑作用于元数据 | 内容修改 vs 元数据修改 |
| [图片搜索与无限滚动](11-tu-pian-sou-suo-yu-wu-xian-gun-dong-lie-biao-intersection-observer-shi-zhan) | 批量编辑的作用域受限于当前无限滚动加载的图片集合 | 数据范围限定 |
| [空间权限枚举](16-kong-jian-quan-xian-mei-ju-yu-qian-duan-quan-xian-xiao-yan) | `picture:edit` 权限控制批量编辑按钮的显隐 | 权限控制点 |

Sources: [SpaceDetailPage.vue](src/pages/space/SpaceDetailPage.vue#L82-L84)

## 下一步阅读建议

完成批量编辑功能的理解后，可以沿着以下路径继续深入：

- [操作防抖合并编码器（DeltaEncoder）](18-cao-zuo-fang-dou-he-bing-bian-ma-qi-deltaencoder-jiang-di-dai-kuan-xiao-hao)：当需要更精细地控制单张图片的实时协作编辑时，了解 DeltaEncoder 如何降低编辑操作的带宽消耗
- [图片上传三种模式](7-tu-pian-shang-chuan-san-chong-mo-shi-dan-wen-jian-pi-liang-wen-jian-yu-url-shang-chuan)：批量编辑通常与批量上传配合使用——先批量上传图片，再批量编辑元数据
- [并发上传队列](9-bing-fa-shang-chuan-dui-lie-ji-yu-xin-hao-liang-de-xian-liu-kong-zhi-qi-uploadqueue)：UploadQueue 信号量机制控制并发上传，是批量上传场景的底层基础设施