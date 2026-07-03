import router from '@/router'
import { useLoginUserStore } from '@/stores/useLoginUserStore.ts'
import { message } from 'ant-design-vue'

let firstFetchLoginUser = true

router.beforeEach(async (to, from, next) => {
  // 登录/注册页面放行
  const publicPages = ['/user/login', '/user/register']
  if (publicPages.includes(to.path)) {
    if (to.path === '/user/login' && to.query.redirect) {
      next()
      return
    }
    next()
    return
  }

  const loginUserStore = useLoginUserStore()
  let loginUser = loginUserStore.loginUser
  if (firstFetchLoginUser) {
    try {
      await loginUserStore.fetchLoginUser()
    } catch {
      // 后端不可用，保持本地缓存状态，不阻塞路由
    }
    loginUser = loginUserStore.loginUser
    firstFetchLoginUser = false
  }
  // 未登录，跳转登录页
  if (!loginUser || !loginUser.id) {
    next(`/user/login?redirect=${to.fullPath}`)
    return
  }
  // 管理员权限校验
  if (to.path.startsWith('/admin') && loginUser.userRole !== 'admin') {
    message.error('没有权限')
    next(`/user/login?redirect=${to.fullPath}`)
    return
  }
  next()
})
