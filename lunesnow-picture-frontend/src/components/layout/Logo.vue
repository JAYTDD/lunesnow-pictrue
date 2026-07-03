<template>
  <div class="logo-container" :class="{ collapsed }">
    <svg class="logo-icon" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="logoGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:#D97706;stop-opacity:1" />
          <stop offset="100%" style="stop-color:#F59E0B;stop-opacity:1" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="48" fill="url(#logoGrad)"/>
      <path d="M55 25 C35 25, 25 45, 35 60 C25 55, 20 40, 30 28 C35 22, 45 22, 55 25" fill="white" opacity="0.95"/>
      <circle cx="60" cy="35" r="3" fill="white" opacity="0.9"/>
      <circle cx="68" cy="45" r="2.5" fill="white" opacity="0.8"/>
      <circle cx="62" cy="55" r="2" fill="white" opacity="0.7"/>
      <circle cx="72" cy="38" r="1.5" fill="white" opacity="0.6"/>
    </svg>
    <transition name="fade">
      <span v-if="!collapsed" class="logo-text">雪屿</span>
    </transition>
  </div>
</template>

<script setup lang="ts">
interface Props {
  collapsed?: boolean
}

withDefaults(defineProps<Props>(), {
  collapsed: false,
})
</script>

<style scoped>
.logo-container {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  cursor: pointer;
  transition: all 0.3s ease;
}

.logo-container.collapsed {
  justify-content: center;
}

.logo-icon {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  transition: transform 0.3s ease;
}

.logo-container:hover .logo-icon {
  transform: scale(1.05);
}

.logo-text {
  font-size: 18px;
  font-weight: 700;
  background: linear-gradient(135deg, #D97706, #F59E0B);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
  transform: translateX(-10px);
}
</style>
