import { describe, expect, it } from 'vitest'
import {
  computePictureListStartRow,
  estimatePictureCardHeight,
  resolvePictureListColumnCount,
  resolvePictureListGap,
} from '@/components/picture/pictureListVirtual'

describe('pictureListVirtual', () => {
  it('根据容器宽度切换列数和间距', () => {
    expect(resolvePictureListColumnCount(1400)).toBe(4)
    expect(resolvePictureListColumnCount(1000)).toBe(3)
    expect(resolvePictureListColumnCount(700)).toBe(2)
    expect(resolvePictureListColumnCount(420)).toBe(1)
    expect(resolvePictureListGap(900)).toBe(20)
    expect(resolvePictureListGap(700)).toBe(12)
  })

  it('根据滚动位置计算窗口起始行', () => {
    const startRow = computePictureListStartRow({
      scrollTop: 720,
      viewportHeight: 900,
      listTop: 0,
      rowStride: 353,
      totalRows: 10,
      maxWindowRows: 4,
    })

    expect(startRow).toBe(1)
  })

  it('根据列宽和操作区估算卡片高度', () => {
    const compactHeight = estimatePictureCardHeight({
      containerWidth: 700,
      columnCount: 2,
      gridGap: 12,
      showOp: false,
    })
    const actionHeight = estimatePictureCardHeight({
      containerWidth: 700,
      columnCount: 2,
      gridGap: 12,
      showOp: true,
    })

    expect(compactHeight).toBeGreaterThan(220)
    expect(actionHeight).toBeGreaterThan(compactHeight)
  })
})
