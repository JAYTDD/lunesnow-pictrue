<template>
  <div id="app">
    <a-config-provider :locale="zhCN" :theme="antTheme">
      <router-view />
    </a-config-provider>
  </div>
</template>

<script setup lang="ts">
import zhCN from 'ant-design-vue/es/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';
dayjs.locale('zh-cn');

const antTheme = {
  token: {
    colorPrimary: '#D97706',
    colorSuccess: '#16A34A',
    colorWarning: '#D97706',
    colorError: '#DC2626',
    colorTextBase: '#18181B',
    fontFamily: "'Geist', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    borderRadius: 12,
    colorBgContainer: '#FFFFFF',
    colorBgLayout: '#F4F4F5',
    colorBorder: '#E4E4E7',
    colorBorderSecondary: 'rgba(228, 228, 231, 0.5)',
    controlHeight: 40,
  },
};
</script>

<style scoped></style>
