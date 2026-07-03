<template>
  <div id="basicLayout">
    <a-layout style="min-height: 100vh">
      <a-layout-header class="header">
        <GlobalHeader />
      </a-layout-header>
      <a-layout>
        <GlobalSider class="sider" />
        <a-layout-content class="content">
          <router-view />
        </a-layout-content>
      </a-layout>
      <a-layout-footer class="footer">
        雪屿协作云图库
      </a-layout-footer>
    </a-layout>
  </div>
</template>

<script setup lang="ts">
import GlobalHeader from '@/components/layout/GlobalHeader.vue'
import GlobalSider from "@/components/layout/GlobalSider.vue";
</script>

<style scoped>
#basicLayout .header {
  position: fixed;
  top: var(--nav-float-top);
  left: 50%;
  transform: translateX(-50%);
  z-index: 100;
  background: var(--glass-bg);
  border: 1px solid var(--glass-border);
  border-radius: var(--radius-pill);
  backdrop-filter: blur(var(--glass-blur));
  -webkit-backdrop-filter: blur(var(--glass-blur));
  box-shadow: var(--glass-shadow);
  padding: 0 var(--nav-float-margin);
  height: var(--nav-height);
  line-height: var(--nav-height);
  width: max-content;
  max-width: calc(100% - var(--spacing-xl));
  color: unset;
}

#basicLayout .sider {
  background: transparent;
  border-right: 1px solid var(--color-border-new);
  padding-top: calc(var(--nav-height) + var(--nav-float-top) + var(--spacing-lg));
}

#basicLayout :deep(.ant-menu-root) {
  border-bottom: none !important;
  border-inline-end: none !important;
}

#basicLayout .content {
  padding: calc(var(--nav-height) + var(--nav-float-top) + var(--spacing-lg)) var(--spacing-4xl) var(--spacing-2xl);
  background: var(--color-bg-canvas-new);
  min-height: calc(100vh - var(--nav-height) - var(--nav-float-top) - 60px);
  max-width: var(--bento-max-width);
  margin: 0 auto;
}

#basicLayout .footer {
  background: transparent;
  border-top: 1px solid var(--color-border-new);
  padding: var(--spacing-2xl) var(--spacing-3xl);
  text-align: center;
  color: var(--color-text-tertiary-new);
  font-size: var(--text-sm);
  font-family: var(--font-sans);
  letter-spacing: 0.02em;
}
</style>
