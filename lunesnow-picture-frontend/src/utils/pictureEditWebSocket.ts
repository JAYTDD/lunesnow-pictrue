/**
 * 图片编辑 WebSocket 连接管理器
 * 支持心跳保活 + 指数退避重连
 */

export default class PictureEditWebSocket {
  private pictureId: number
  private socket: WebSocket | null
  private eventHandlers: Record<string, ((data?: any) => void)[]>

  // 心跳相关
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private heartbeatTimeout: ReturnType<typeof setTimeout> | null = null
  private readonly HEARTBEAT_INTERVAL = 30_000 // 每 30s 发一次 PING
  private readonly HEARTBEAT_TIMEOUT = 10_000 // 10s 未收到 PONG 判定断开

  // 重连相关
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private retryCount: number = 0
  private readonly maxRetry: number = 5
  private isManualClose: boolean = false

  // 消息队列（断线期间缓存消息，重连后自动清空）
  private messageQueue: object[] = []

  constructor(pictureId: number) {
    this.pictureId = pictureId
    this.socket = null
    this.eventHandlers = {}
  }

  /**
   * 初始化 WebSocket 连接
   */
  connect() {
    const baseUrl = import.meta.env.DEV
      ? 'ws://localhost:8087'
      : `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`
    const url = `${baseUrl}/api/ws/picture/edit?pictureId=${this.pictureId}`
    this.socket = new WebSocket(url)

    this.socket.binaryType = 'blob'

    this.socket.onopen = () => {
      console.log('WebSocket 连接已建立')
      this.resetReconnect()
      this.startHeartbeat()
      this.flushQueue()
      this.triggerEvent('open')
    }

    this.socket.onmessage = (event) => {
      const message = JSON.parse(event.data)
      console.log('收到消息:', message)

      // 收到 PONG → 重置心跳超时
      if (message.type === 'PONG') {
        this.stopHeartbeatTimeout()
        return
      }

      const type = message.type
      this.triggerEvent(type, message)
    }

    this.socket.onclose = (event) => {
      console.log('WebSocket 连接已关闭:', event)
      this.stopHeartbeat()
      this.triggerEvent('close', event)
      // 非手动关闭 → 触发重连
      if (!this.isManualClose) {
        this.reconnect()
      }
    }

    this.socket.onerror = (error) => {
      console.error('WebSocket 发生错误:', error)
      this.triggerEvent('error', error)
    }
  }

  /**
   * 关闭 WebSocket 连接
   * @param manual 是否手动关闭（手动关闭不触发重连）
   */
  disconnect(manual: boolean = false) {
    if (manual) {
      this.isManualClose = true
      this.stopHeartbeat()
      this.stopHeartbeatTimeout()
      this.stopReconnect()
      this.clearQueue()
    }
    if (this.socket) {
      this.socket.close()
      console.log('WebSocket 连接已手动关闭')
    }
  }

  /**
   * 发送消息到后端
   */
  sendMessage(message: object) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message))
      console.log('消息已发送:', message)
    } else {
      this.messageQueue.push(message)
      console.warn('WebSocket 未连接，消息已入队，等待重连后发送')
    }
  }

  /**
   * 清空消息队列
   */
  clearQueue() {
    this.messageQueue = []
  }

  /**
   * 重连成功后将队列中的消息逐条发送
   */
  private flushQueue() {
    if (this.messageQueue.length === 0) return
    console.log(`正在发送 ${this.messageQueue.length} 条缓存消息...`)
    const queue = [...this.messageQueue]
    this.messageQueue = []
    queue.forEach((msg) => this.sendMessage(msg))
  }

  /**
   * 添加自定义事件监听
   */
  on(type: string, handler: (data?: any) => void) {
    if (!this.eventHandlers[type]) {
      this.eventHandlers[type] = []
    }
    this.eventHandlers[type].push(handler)
  }

  /**
   * 触发事件
   */
  private triggerEvent(type: string, data?: any) {
    const handlers = this.eventHandlers[type]
    if (handlers) {
      handlers.forEach((handler) => handler(data))
    }
  }

  // ====== 心跳保活 ======

  /**
   * 启动心跳：每 30s 发送 PING
   */
  private startHeartbeat() {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      if (this.socket && this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(JSON.stringify({ type: 'PING' }))
        console.log('心跳 PING 已发送')
        // 启动 10s 超时检测
        this.startHeartbeatTimeout()
      }
    }, this.HEARTBEAT_INTERVAL)
  }

  /**
   * 停止心跳
   */
  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
    this.stopHeartbeatTimeout()
  }

  /**
   * 启动心跳超时：PING 后 10s 未收到 PONG → 判定断开
   */
  private startHeartbeatTimeout() {
    this.stopHeartbeatTimeout()
    this.heartbeatTimeout = setTimeout(() => {
      console.warn('心跳超时，主动断开连接')
      this.socket?.close()
    }, this.HEARTBEAT_TIMEOUT)
  }

  /**
   * 停止心跳超时（收到 PONG 时调用）
   */
  private stopHeartbeatTimeout() {
    if (this.heartbeatTimeout) {
      clearTimeout(this.heartbeatTimeout)
      this.heartbeatTimeout = null
    }
  }

  // ====== 指数退避重连 ======

  /**
   * 指数退避重连
   * 延迟：1s → 2s → 4s → 8s → 16s，最多 5 次
   */
  private reconnect() {
    if (this.retryCount >= this.maxRetry) {
      console.error(`重连失败已达 ${this.maxRetry} 次上限`)
      this.triggerEvent('reconnect_failed')
      return
    }

    const delay = Math.min(1000 * Math.pow(2, this.retryCount), 16_000)
    this.retryCount++
    console.log(`将在 ${delay}ms 后第 ${this.retryCount} 次重连...`)
    this.triggerEvent('reconnect', { retryCount: this.retryCount, delay })

    this.reconnectTimer = setTimeout(() => {
      this.connect()
    }, delay)
  }

  /**
   * 重置重连状态（连接成功时调用）
   */
  private resetReconnect() {
    this.retryCount = 0
    this.isManualClose = false
    this.stopReconnect()
  }

  /**
   * 停止重连定时器
   */
  private stopReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }
}
