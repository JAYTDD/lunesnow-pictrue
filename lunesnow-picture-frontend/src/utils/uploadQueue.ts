/**
 * 上传并发控制器
 * 基于 Promise 实现信号量，限制同时上传的文件数量
 */

type UploadTask<T> = () => Promise<T>

export default class UploadQueue {
  private maxConcurrent: number
  private running: number = 0
  private queue: Array<{ task: UploadTask<any>; resolve: (v: any) => void; reject: (e: any) => void }> = []
  private paused: boolean = false
  private cancelled: boolean = false

  constructor(maxConcurrent: number = 3) {
    this.maxConcurrent = maxConcurrent
  }

  /**
   * 入队一个上传任务
   * @param task - 返回 Promise 的上传函数
   * @returns Promise，队列执行完成后 resolve
   */
  enqueue<T>(task: UploadTask<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      // 暂停时也入队等待，恢复后自动执行
      this.queue.push({ task, resolve, reject })
      if (!this.paused) {
        this.flush()
      }
    })
  }

  /**
   * 暂停队列（不取消已运行的任务）
   */
  pause() {
    this.paused = true
  }

  /**
   * 恢复队列
   */
  resume() {
    this.paused = false
    this.flush()
  }

  /**
   * 清空队列（未开始的任务）
   */
  clear() {
    this.queue.forEach((item) => item.reject(new Error('上传队列已清空')))
    this.queue = []
  }

  /**
   * 取消所有任务
   * 清空等待队列，标记已取消，正在运行的任务完成后不再 flush
   */
  cancelAll() {
    this.cancelled = true
    this.clear()
    this.paused = false
  }

  /**
   * 重置队列（取消后需要重新使用时调用）
   */
  reset() {
    this.cancelled = false
    this.paused = false
    this.running = 0
    this.queue = []
  }

  /**
   * 当前队列长度（等待中 + 运行中）
   */
  get size() {
    return this.running + this.queue.length
  }

  /**
   * 是否处于暂停状态
   */
  get isPaused() {
    return this.paused
  }

  /**
   * 当前正在运行的任务数
   */
  get runningCount() {
    return this.running
  }

  private flush() {
    while (this.running < this.maxConcurrent && this.queue.length > 0 && !this.paused && !this.cancelled) {
      const item = this.queue.shift()!
      this.running++
      item
        .task()
        .then(item.resolve)
        .catch(item.reject)
        .finally(() => {
          this.running--
          // 已取消则不再 flush，等所有运行中任务自然结束后 running 归零
          if (!this.cancelled && !this.paused) {
            this.flush()
          }
        })
    }
  }
}
