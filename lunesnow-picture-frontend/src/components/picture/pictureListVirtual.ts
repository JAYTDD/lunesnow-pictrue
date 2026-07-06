// 虚拟网格常驻渲染的最大卡片数（已废弃，保留常量避免外部引用报错）
export const MAX_RENDERED_ITEMS = 16

// 根据容器宽度决定网格列数
export function resolvePictureListColumnCount(width: number) {
  if (width <= 480) return 1
  if (width <= 768) return 2
  if (width <= 1200) return 3
  return 4
}

// 根据容器宽度决定卡片间距
export function resolvePictureListGap(width: number) {
  return width <= 768 ? 12 : 20
}

// 估算单张卡片高度（封面按 4:3 + 固定信息区 + 可选操作区）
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
export function groupPicturesByRow<T>(pictures: T[], columnCount: number): T[][] {
  const rows: T[][] = []
  for (let i = 0; i < pictures.length; i += columnCount) {
    rows.push(pictures.slice(i, i + columnCount))
  }
  return rows
}

// 估算单行高度（卡片高度 + 行间距）
export function estimatePictureRowHeight(params: {
  containerWidth: number
  columnCount: number
  gridGap: number
  showOp: boolean
}) {
  const cardHeight = estimatePictureCardHeight(params)
  return cardHeight + params.gridGap
}

export function computePictureListStartRow(params: {
  scrollTop: number
  viewportHeight: number
  listTop: number
  rowStride: number
  totalRows: number
  maxWindowRows: number
}) {
  const safeRowStride = Math.max(1, params.rowStride)
  const visibleTop = Math.max(0, params.scrollTop - params.listTop)
  const visibleBottom = Math.max(0, params.scrollTop + params.viewportHeight - params.listTop)
  const visibleRows = Math.max(
    1,
    Math.ceil(Math.max(0, visibleBottom - visibleTop) / safeRowStride),
  )
  const bufferRows = Math.max(0, params.maxWindowRows - visibleRows)
  const maxStartRow = Math.max(0, params.totalRows - params.maxWindowRows)
  return Math.min(
    maxStartRow,
    Math.max(0, Math.floor(visibleTop / safeRowStride) - Math.min(1, bufferRows)),
  )
}
