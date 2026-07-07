// 根据容器宽度决定网格列数
export function resolvePictureListColumnCount(width: number) {
  if (width <= 480) return 1
  if (width <= 768) return 2
  if (width <= 992) return 3
  return 4
}

// 根据容器宽度决定卡片间距
export function resolvePictureListGap(width: number) {
  return width <= 768 ? 12 : 20
}

// 估算单张卡片高度（封面按 4:3 + 固定信息区 + 可选操作区）
/**
 * @param containerWidth 容器宽度
 * @param columnCount 列数
 * @param gridGap 卡片间距
 * @param showOp 是否显示操作区
 * @returns 单张卡片高度
 */
export function estimatePictureCardHeight(params: {
  containerWidth: number
  columnCount: number
  gridGap: number
  showOp: boolean
}) {
  const gapTotal = params.gridGap * Math.max(0, params.columnCount - 1)
  const columnWidth = Math.max(
    0,
    (params.containerWidth - gapTotal) / Math.max(1, params.columnCount),
  )
  const coverHeight = (columnWidth * 3) / 4
  const actionsHeight = params.showOp ? 49 : 0
  return Math.max(220, Math.round(coverHeight + 104 + actionsHeight))
}

// 将图片按列数分组成行，每行作为虚拟化单元
/**
 * @param pictures 图片列表
 * @param columnCount 列数
 * @returns 按行分组后的图片列表
 */
export function groupPicturesByRow<T>(pictures: T[], columnCount: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < pictures.length; i += columnCount) {
    rows.push(pictures.slice(i, i + columnCount))
  }
  return rows
}

// 估算单行高度（卡片高度 + 行间距）
/**
 * @param containerWidth 容器宽度
 * @param columnCount 列数
 * @param gridGap 卡片间距
 * @param showOp 是否显示操作区
 * @returns 单行高度
 */
export function estimatePictureRowHeight(params: {
  containerWidth: number
  columnCount: number
  gridGap: number
  showOp: boolean
}) {
  const cardHeight = estimatePictureCardHeight(params)
  return cardHeight + params.gridGap
}
