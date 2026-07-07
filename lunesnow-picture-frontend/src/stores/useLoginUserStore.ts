import { ref } from 'vue'
import { defineStore } from 'pinia'
import { getLoginUserUsingGet } from '@/api/userController.ts'

const STORAGE_KEY = 'loginUser'

// 从本地存储加载登录用户信息
function loadFromStorage(): API.LoginUserVO | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const user = JSON.parse(raw) as API.LoginUserVO
      if (user?.id) return user
    }
  } catch {}
  return null
}

/**
 * 存储登录用户信息的状态
 */
export const useLoginUserStore = defineStore('loginUser', () => {
  const loginUser = ref<API.LoginUserVO>(loadFromStorage() || { userName: '未登录' })

  /**
   * 远程获取登录用户信息
   */
  async function fetchLoginUser() {
    try {
      const res = await getLoginUserUsingGet()
      if (res.data.code === 0 && res.data.data) {
        loginUser.value = res.data.data
        // 存储到本地存储
        localStorage.setItem(STORAGE_KEY, JSON.stringify(loginUser.value))
      }
    } catch {
      // 后端不可用时保持本地缓存 / 默认值，不阻塞页面渲染
    }
  }

  /**
   * 设置登录用户
   * @param newLoginUser
   */
  function setLoginUser(newLoginUser: API.LoginUserVO) {
    loginUser.value = newLoginUser
    localStorage.setItem(STORAGE_KEY, JSON.stringify(newLoginUser))
  }

  // 返回
  return { loginUser, fetchLoginUser, setLoginUser }
})
