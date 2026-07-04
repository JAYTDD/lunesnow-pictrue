<template>
  <div id="userRegisterPage">
    <h2 class="title">雪屿协作云图库 - 用户注册</h2>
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
      <a-form-item
        name="checkPassword"
        :rules="[
          { required: true, message: '请输入确认密码' },
          { min: 8, message: '确认密码长度不能小于 8 位' },
        ]"
      >
        <a-input-password v-model:value="formState.checkPassword" placeholder="请输入确认密码" />
      </a-form-item>
      <div class="tips">
        已有账号？
        <RouterLink to="/user/login">去登录</RouterLink>
      </div>
      <a-form-item>
        <a-button type="primary" html-type="submit" style="width: 100%" :loading="loading">注册</a-button>
      </a-form-item>
    </a-form>
  </div>
</template>
<script lang="ts" setup>
import { reactive, ref } from 'vue'
import { userRegisterUsingPost } from '@/api/userController.ts'
import { useLoginUserStore } from '@/stores/useLoginUserStore.ts'
import { message } from 'ant-design-vue'
import router from '@/router' // 用于接受表单输入的值

// 用于接受表单输入的值
const loading = ref(false)

const formState = reactive<API.UserRegisterRequest>({
  userAccount: '',
  userPassword: '',
  checkPassword: '',
})

const loginUserStore = useLoginUserStore()

/**
 * 提交表单
 * @param values
 */
const handleSubmit = async (values: any) => {
  // 校验两次输入的密码是否一致
  if (values.userPassword !== values.checkPassword) {
    message.error('两次输入的密码不一致')
    return
  }
  loading.value = true
  let res
  try {
    res = await userRegisterUsingPost(values)
  } finally {
    loading.value = false
  }
  // 注册成功，跳转到登录页面
  if (res.data.code === 0 && res.data.data) {
    message.success('注册成功')
    router.push({
      path: '/user/login',
      replace: true,
    })
  } else {
    message.error('注册失败，' + res.data.message)
  }
}
</script>

<style scoped>
#userRegisterPage {
  background: var(--color-bg-canvas);
  font-family: var(--font-sans);
  max-width: 100%;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: var(--spacing-3xl) var(--spacing-2xl);
}

#userRegisterPage form {
  width: 100%;
  max-width: 480px;
}

#userRegisterPage .title {
  font-size: var(--text-4xl);
  font-weight: 800;
  letter-spacing: -0.05em;
  line-height: 1.05;
  text-align: left;
  margin-bottom: var(--spacing-md);
  color: var(--color-text-primary);
}

#userRegisterPage .desc {
  text-align: left;
  color: var(--color-text-tertiary);
  margin-bottom: var(--spacing-3xl);
  font-size: var(--text-lg);
}

#userRegisterPage .tips {
  color: var(--color-text-tertiary);
  text-align: right;
  font-size: var(--text-sm);
  margin-bottom: var(--spacing-md);
}

#userRegisterPage .tips a {
  color: var(--color-accent);
  transition: color var(--transition-fast);
}

#userRegisterPage .tips a:hover {
  color: var(--color-accent-hover);
}

#userRegisterPage :deep(.ant-form-item) {
  margin-bottom: var(--spacing-md);
}

#userRegisterPage :deep(.ant-input),
#userRegisterPage :deep(.ant-input-affix-wrapper) {
  border-radius: var(--radius-pill);
  height: 48px;
  padding: 0 20px;
}

#userRegisterPage :deep(.ant-input-affix-wrapper) {
  display: flex;
  align-items: center;
}

#userRegisterPage :deep(.ant-input-affix-wrapper .ant-input) {
  height: auto;
  padding: 0;
}

#userRegisterPage :deep(.ant-btn-primary) {
  border-radius: var(--radius-pill);
  height: 48px;
  font-size: var(--text-lg);
  margin-top: var(--spacing-sm);
}
</style>
