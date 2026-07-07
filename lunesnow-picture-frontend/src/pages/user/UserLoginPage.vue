<template>
  <div id="userLoginPage">
    <h2 class="title">雪屿协作云图库</h2>
    <div class="desc">企业级智能协同云图库</div>
    <a-form :model="formState" name="basic" autocomplete="off" @finish="handleSubmit">
      <a-form-item name="userAccount" :rules="[{ required: true, message: '请输入账号' }]">
        <a-input v-model:value="formState.userAccount" placeholder="请输入账号" />
      </a-form-item>
      <a-form-item
        name="userPassword"
        :rules="[
          { required: true, message: '请输入密码' },
          { min: 8, message: '密码长度不能小于 8 位' },
        ]"
      >
        <a-input-password v-model:value="formState.userPassword" placeholder="请输入密码" />
      </a-form-item>
      <div class="tips">
        没有账号？
        <RouterLink to="/user/register">去注册</RouterLink>
      </div>
      <a-form-item>
        <a-button type="primary" html-type="submit" style="width: 100%" :loading="loading"
          >登录</a-button
        >
      </a-form-item>
    </a-form>
  </div>
</template>
<script lang="ts" setup>
import { reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { userLoginUsingPost } from '@/api/userController.ts'
import { useLoginUserStore } from '@/stores/useLoginUserStore.ts'
import { message } from 'ant-design-vue'
import router from '@/router'

const route = useRoute()

const loading = ref(false)

const formState = reactive<API.UserLoginRequest>({
  userAccount: '',
  userPassword: '',
})

const loginUserStore = useLoginUserStore()

const handleSubmit = async (values: API.UserLoginRequest) => {
  loading.value = true
  let res
  try {
    res = await userLoginUsingPost(values)
  } finally {
    loading.value = false
  }
  if (res.data.code === 0 && res.data.data) {
    // 登录成功，更新登录用户信息
    await loginUserStore.fetchLoginUser()
    message.success('登录成功')
    // 登录成功后，重定向到目标页面或首页
    // 如果有 redirect 参数，重定向到 redirect 参数指定的页面
    // 如果没有 redirect 参数，重定向到首页
    const redirect = route.query.redirect as string
    router.push({
      path: redirect || '/',
      replace: true,
    })
  } else {
    message.error('登录失败，' + res.data.message)
  }
}
</script>

<style scoped>
#userLoginPage {
  background: var(--color-bg-canvas-new);
  font-family: var(--font-sans);
  max-width: 100%;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: var(--spacing-3xl) var(--spacing-2xl);
}

#userLoginPage form {
  width: 100%;
  max-width: 480px;
}

#userLoginPage .title {
  font-size: clamp(32px, 5vw, 56px);
  font-weight: 800;
  letter-spacing: -0.05em;
  line-height: 1.05;
  text-align: left;
  margin-bottom: var(--spacing-md);
  color: var(--color-text-primary-new);
}

#userLoginPage .desc {
  text-align: left;
  color: var(--color-text-tertiary-new);
  margin-bottom: var(--spacing-3xl);
  font-size: var(--text-lg);
}

#userLoginPage .tips {
  color: var(--color-text-tertiary-new);
  text-align: right;
  font-size: var(--text-sm);
  margin-bottom: var(--spacing-md);
}

#userLoginPage .tips a {
  color: var(--color-accent);
  transition: color var(--transition-fast);
}

#userLoginPage .tips a:hover {
  color: var(--color-accent-hover);
}

#userLoginPage :deep(.ant-form-item) {
  margin-bottom: var(--spacing-md);
}

#userLoginPage :deep(.ant-input),
#userLoginPage :deep(.ant-input-affix-wrapper) {
  border-radius: var(--radius-pill);
  height: 48px;
  padding: 0 20px;
  background: var(--color-bg-surface-new) !important;
  border: 1px solid var(--color-border-new) !important;
}

#userLoginPage :deep(.ant-input-affix-wrapper) {
  display: flex;
  align-items: center;
}

#userLoginPage :deep(.ant-input-affix-wrapper .ant-input) {
  height: auto;
  padding: 0;
  background: transparent !important;
  border: none !important;
}

#userLoginPage :deep(.ant-btn-primary) {
  border-radius: var(--radius-pill);
  height: 48px;
  font-size: var(--text-lg);
  margin-top: var(--spacing-sm);
}
</style>
