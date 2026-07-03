import { createRouter, createWebHistory } from 'vue-router'
import BasicLayout from '@/layouts/BasicLayout.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/user/login',
      name: '用户登录',
      component: () => import('@/pages/user/UserLoginPage.vue'),
    },
    {
      path: '/user/register',
      name: '用户注册',
      component: () => import('@/pages/user/UserRegisterPage.vue'),
    },
    {
      path: '/',
      component: BasicLayout,
      children: [
        {
          path: '',
          name: 'home',
          component: () => import('@/pages/HomePage.vue'),
        },
        {
          path: 'admin/userManage',
          name: '用户管理',
          component: () => import('@/pages/admin/UserManagePage.vue'),
        },
        {
          path: 'admin/pictureManage',
          name: '图片管理',
          component: () => import('@/pages/admin/PictureManagePage.vue'),
        },
        {
          path: 'admin/spaceManage',
          name: '空间管理',
          component: () => import('@/pages/admin/SpaceManagePage.vue'),
        },
        {
          path: 'admin/spaceUserManage/:id',
          name: '空间成员管理',
          component: () => import('@/pages/admin/SpaceUserManagePage.vue'),
          props: true,
        },
        {
          path: 'add_picture',
          name: '创建图片',
          component: () => import('@/pages/picture/AddPicturePage.vue'),
        },
        {
          path: 'add_picture/batch',
          name: '批量创建图片',
          component: () => import('@/pages/picture/AddPictureBatchPage.vue'),
        },
        {
          path: 'picture/:id',
          name: '图片详情',
          component: () => import('@/pages/picture/PictureDetailPage.vue'),
          props: true,
        },
        {
          path: 'add_space',
          name: '创建空间',
          component: () => import('@/pages/space/AddSpacePage.vue'),
        },
        {
          path: 'my_space',
          name: '我的空间',
          component: () => import('@/pages/space/MySpacePage.vue'),
        },
        {
          path: 'space/:id',
          name: '空间详情',
          component: () => import('@/pages/space/SpaceDetailPage.vue'),
          props: true,
        },
        {
          path: 'space_analyze',
          name: '空间分析',
          component: () => import('@/pages/space/SpaceAnalyzePage.vue'),
        },
        {
          path: 'search_picture',
          name: '图片搜索',
          component: () => import('@/pages/picture/SearchPicturePage.vue'),
        },
        {
          path: 'user_exchange_vip',
          name: '用户兑换会员',
          component: () => import('@/pages/user/UserExchangeVipPage.vue'),
        },
      ],
    },
  ],
})

export default router
