import router from '@/router'
import { useLoginUserStore } from '@/stores/useLoginUserStore.ts'
import { message } from 'ant-design-vue'

let firstFetchLoginUser = true

router.beforeEach((to, from, next) => {
  // 公共页面：无需登录即可访问
  const publicPages = ['/user/login', '/user/register']
  if (publicPages.includes(to.path)) {
    next()
    return
  }
  // 登录校验：必须登录才能访问
  const loginUserStore = useLoginUserStore()
  if (firstFetchLoginUser) {
    firstFetchLoginUser = false
    // 不阻塞导航：后台异步刷新，成功/失败都不影响当前导航
    // 用 store 初始化时从 localStorage 加载的缓存继续
    loginUserStore.fetchLoginUser()
  }
  const loginUser = loginUserStore.loginUser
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
