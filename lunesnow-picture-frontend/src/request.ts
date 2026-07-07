import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios'
import { message } from 'ant-design-vue'

// ==================== 配置 ====================

const DEV_BASE_URL = 'http://localhost:8087'
const PROD_BASE_URL = ''

const REQUEST_TIMEOUT = 15000
const MAX_RETRY = 2
const RETRY_DELAY = 1000

// 防止 401 重复弹窗/跳转
let isRedirecting401 = false
let redirectTimer: ReturnType<typeof setTimeout> | null = null

// 全局错误弹窗防抖：同类错误 5 秒内只弹一次
let lastErrorMsg = ''
let lastErrorTime = 0
const ERROR_COOLDOWN = 5000

/**
 * 全局错误弹窗防抖：同类错误 5 秒内只弹一次
 * @param msg 错误信息
 * @returns
 */
function showErrorOnce(msg: string) {
  const now = Date.now()
  if (msg === lastErrorMsg && now - lastErrorTime < ERROR_COOLDOWN) {
    return
  }
  lastErrorMsg = msg
  lastErrorTime = now
  message.error(msg)
}

// ==================== 创建实例 ====================

const myAxios = axios.create({
  baseURL: import.meta.env.PROD ? PROD_BASE_URL : DEV_BASE_URL,
  timeout: REQUEST_TIMEOUT,
  withCredentials: true, // 允许携带 Cookie
  headers: {
    'Content-Type': 'application/json',
  },
})

// FormData 上传时删除 Content-Type，让浏览器自动设置正确的 multipart/form-data boundary
myAxios.interceptors.request.use((config) => {
  if (config.data instanceof FormData) {
    delete config.headers['Content-Type']
  }
  return config
})

// ==================== 响应拦截器 ====================

// 判断是否应重试（5xx / 网络错误 / 超时）
function shouldRetry(error: any): boolean {
  const { response, message: errMsg } = error
  // 没有响应时，检查是否为网络错误或超时
  if (!response) {
    return (
      errMsg?.includes('timeout') ||
      errMsg?.includes('Network Error') ||
      errMsg?.includes('ERR_NETWORK')
    )
  }
  return response.status >= 500
}

// 不触发重试的路径
const NO_RETRY_URLS = ['user/get/login', '/user/login', '/user/register']

function shouldSkipRetry(url?: string): boolean {
  if (!url) return false
  return NO_RETRY_URLS.some((path) => url.includes(path))
}

// 不触发登录跳转的白名单路径
const LOGIN_WHITE_LIST = ['user/get/login', '/user/login', '/user/register']

// 是否跳过 401 重定向
function shouldSkipRedirect401(responseURL?: string): boolean {
  if (!responseURL) return false
  return LOGIN_WHITE_LIST.some((path) => responseURL.includes(path))
}

function isOnLoginPage(): boolean {
  return window.location.pathname.includes('/user/login')
}

function redirectToLogin() {
  if (isRedirecting401) return
  isRedirecting401 = true
  message.warning('登录已过期，请重新登录')
  window.location.href = `/user/login?redirect=${encodeURIComponent(window.location.href)}`
  // 3 秒内不重复触发
  if (redirectTimer) clearTimeout(redirectTimer)
  redirectTimer = setTimeout(() => {
    isRedirecting401 = false
  }, 3000)
}

// 响应拦截器
myAxios.interceptors.response.use(
  (response: AxiosResponse) => {
    const { data } = response

    // HTTP 层成功（2xx），但业务码可能非 0
    if (data?.code !== undefined && data.code !== 0) {
      showErrorOnce(data.message || '请求失败，请稍后重试')
      return Promise.reject(new Error(data.message || '业务异常'))
    }

    return response
  },
  (error) => {
    if (axios.isCancel(error)) {
      // 请求被取消，静默处理
      return Promise.reject(error)
    }

    const { response, message: errMsg, config } = error

    // ---------- 自动重试（5xx / 网络错误 / 超时） ----------
    if (config && shouldRetry(error) && !shouldSkipRetry(config.url) && !config.__retryCount) {
      config.__retryCount = 1
      const retryDelay = RETRY_DELAY * config.__retryCount
      console.log(`请求失败，${retryDelay}ms 后第 ${config.__retryCount} 次重试...`)
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(myAxios(config))
        }, retryDelay)
      }).catch((retryError) => {
        // 第一次重试失败，尝试第二次
        if (config.__retryCount < MAX_RETRY) {
          config.__retryCount = 2
          const retryDelay2 = RETRY_DELAY * config.__retryCount
          console.log(`重试失败，${retryDelay2}ms 后第 ${config.__retryCount} 次重试...`)
          return new Promise((resolve) => {
            setTimeout(() => {
              resolve(myAxios(config))
            }, retryDelay2)
          })
        }
        return Promise.reject(retryError)
      })
    }

    // ---------- 有 HTTP 响应的情况 ----------
    if (response) {
      const status: number = response.status
      const data = response.data

      switch (status) {
        case 401:
          if (!shouldSkipRedirect401(config?.url) && !isOnLoginPage()) {
            redirectToLogin()
          }
          break
        case 403:
          showErrorOnce('没有权限访问该资源')
          break
        case 404:
          showErrorOnce('请求的资源不存在')
          break
        case 429:
          showErrorOnce('请求过于频繁，请稍后再试')
          break
        case 500:
          showErrorOnce(data?.message || '服务器内部错误')
          break
        case 502:
          showErrorOnce('网关错误，服务暂不可用')
          break
        case 503:
          showErrorOnce('服务暂时不可用，请稍后重试')
          break
        default:
          if (status >= 500) {
            showErrorOnce('服务器异常，请稍后重试')
          } else if (status >= 400) {
            showErrorOnce(data?.message || `请求失败 (${status})`)
          }
      }
    } else {
      // ---------- 无 HTTP 响应（网络层异常） ----------
      if (errMsg?.includes('timeout')) {
        showErrorOnce(`请求超时（${REQUEST_TIMEOUT / 1000}s），请检查网络后重试`)
      } else if (errMsg?.includes('Network Error') || errMsg?.includes('ERR_NETWORK')) {
        showErrorOnce('网络连接异常，请检查网络是否通畅')
      } else if (errMsg?.includes('CORS')) {
        showErrorOnce('跨域请求被拒绝，请检查后端 CORS 配置')
      } else {
        showErrorOnce('请求失败，请检查网络后重试')
      }
    }

    return Promise.reject(error)
  },
)

// ==================== 类型安全的便捷方法 ====================

function get<T = any>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return myAxios.get(url, config).then((res) => res.data?.data ?? res.data) as Promise<T>
}

function post<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
  return myAxios.post(url, data, config).then((res) => res.data?.data ?? res.data) as Promise<T>
}

function put<T = any>(url: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
  return myAxios.put(url, data, config).then((res) => res.data?.data ?? res.data) as Promise<T>
}

function del<T = any>(url: string, config?: AxiosRequestConfig): Promise<T> {
  return myAxios.delete(url, config).then((res) => res.data?.data ?? res.data) as Promise<T>
}

export { get, post, put, del }
export default myAxios
