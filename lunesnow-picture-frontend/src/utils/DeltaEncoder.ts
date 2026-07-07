/**
 * 前端防抖 + 操作合并编码器
 * 将连续的相同操作聚合为一条消息，降低带宽消耗
 */

export interface EditOperation {
  editAction: string
  count: number
}

export type FlushCallback = (ops: EditOperation[]) => void

export default class DeltaEncoder {
  private pendingOps: Map<string, number> = new Map() // 待发送操作队列
  private flushTimer: ReturnType<typeof setTimeout> | null = null // 聚合定时器实例
  private flushCallback: FlushCallback // 聚合后的回调函数
  private readonly FLUSH_INTERVAL: number // 聚合窗口（毫秒），默认 100ms

  /**
   * @param callback 聚合后的回调函数
   * @param flushInterval 聚合窗口（毫秒），默认 100ms
   */
  constructor(callback: FlushCallback, flushInterval: number = 100) {
    this.flushCallback = callback
    this.FLUSH_INTERVAL = flushInterval
  }

  /**
   * 入队一个编辑操作
   * 相同操作会累计计数，100ms 后统一发送
   */
  pushAction(action: string): void {
    const count = this.pendingOps.get(action) || 0 // 获取当前操作计数，若不存在则设为 0
    this.pendingOps.set(action, count + 1) // 累加操作计数

    // 首次操作时启动定时器
    if (this.flushTimer === null) {
      this.flushTimer = setTimeout(() => {
        this.flush()
      }, this.FLUSH_INTERVAL)
    }
  }

  /**
   * 聚合并触发回调
   */
  private flush(): void {
    // 检查队列是否为空
    if (this.pendingOps.size === 0) {
      this.flushTimer = null
      return
    }

    // 转为数组格式
    const ops: EditOperation[] = []
    this.pendingOps.forEach((count, action) => {
      ops.push({ editAction: action, count })
    })

    // 清空队列
    this.pendingOps.clear()
    this.flushTimer = null

    // 触发回调
    this.flushCallback(ops)
  }

  /**
   * 清空队列，取消待发送的操作
   */
  reset(): void {
    this.pendingOps.clear()
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer)
      this.flushTimer = null
    }
  }

  /**
   * 销毁实例，释放资源
   */
  destroy(): void {
    this.reset()
  }
}
