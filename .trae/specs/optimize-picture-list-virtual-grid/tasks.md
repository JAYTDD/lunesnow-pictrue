# Tasks
- [x] Task 1: 梳理虚拟网格改造边界
  - [x] SubTask 1.1: 明确 `PictureList` 的滚动容器、占位容器、可视窗口和卡片渲染职责
  - [x] SubTask 1.2: 明确首页与空间详情页对 `PictureList` 的输入输出约束，以及与无限加载的衔接方式

- [x] Task 2: 设计并实现虚拟网格窗口渲染
  - [x] SubTask 2.1: 基于 `scroll` 事件计算可视起止行与 buffer 行范围
  - [x] SubTask 2.2: 使用占位高度和偏移量维持完整滚动距离
  - [x] SubTask 2.3: 将常驻卡片 DOM 节点数控制在 16 个

- [x] Task 3: 接入动态行高测量与响应式修正
  - [x] SubTask 3.1: 使用 `ResizeObserver` 监听容器尺寸变化并重新计算列数与行高
  - [x] SubTask 3.2: 处理图片尺寸元数据缺失、首屏骨架态和窗口缩放后的布局稳定性

- [x] Task 4: 保持分页加载和卡片交互可用
  - [x] SubTask 4.1: 让虚拟网格与 `useInfiniteScroll` 的触底加载协同工作
  - [x] SubTask 4.2: 验证点击、分享、搜索、编辑、删除、空态和加载态在虚拟渲染下不回归

- [x] Task 5: 完成验证
  - [x] SubTask 5.1: 运行类型检查与必要的静态检查
  - [x] SubTask 5.2: 在首页和空间详情页手动验证首屏、滚动、缩放、触底加载和空态场景

# Task Dependencies
- Task 2 depends on Task 1
- Task 3 depends on Task 2
- Task 4 depends on Task 2
- Task 5 depends on Task 3
- Task 5 depends on Task 4
