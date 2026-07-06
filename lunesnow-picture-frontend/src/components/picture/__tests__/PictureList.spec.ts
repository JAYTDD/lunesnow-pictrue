import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, shallowMount } from '@vue/test-utils'
import { ref } from 'vue'
import PictureList from '@/components/picture/PictureList.vue'

const pushSpy = vi.fn()

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: pushSpy,
  }),
}))

vi.mock('@/api/pictureController.ts', () => ({
  deletePictureUsingPost: vi.fn(),
}))

// Mock @tanstack/vue-virtual，避免 jsdom 中 window 尺寸导致虚拟器计算异常
const mockVirtualItems = ref([
  { key: '0', index: 0, start: 0, end: 300, size: 300 },
  { key: '1', index: 1, start: 320, end: 620, size: 300 },
  { key: '2', index: 2, start: 640, end: 940, size: 300 },
])

vi.mock('@tanstack/vue-virtual', () => ({
  useWindowVirtualizer: vi.fn(() =>
    ref({
      getTotalSize: () => 10000,
      getVirtualItems: () => mockVirtualItems.value,
      measure: vi.fn(),
    }),
  ),
}))

function createPicture(id: number): API.PictureVO {
  return {
    id,
    name: `图片 ${id}`,
    category: '默认',
    tags: ['标签'],
    thumbnailUrl: `https://example.com/${id}.jpg`,
    url: `https://example.com/${id}.jpg`,
    picWidth: 400,
    picHeight: 300,
  }
}

function triggerResize(target: Element, width: number, height = 1200) {
  const ResizeObserverMock = globalThis.ResizeObserver as unknown as {
    instances: Array<{ callback: ResizeObserverCallback }>
  }

  ResizeObserverMock.instances.forEach((instance) => {
    instance.callback(
      [
        {
          target,
          contentRect: {
            width,
            height,
            top: 0,
            left: 0,
            right: width,
            bottom: height,
            x: 0,
            y: 0,
            toJSON: () => ({}),
          },
        } as ResizeObserverEntry,
      ],
      {} as ResizeObserver,
    )
  })
}

describe('PictureList', () => {
  beforeEach(() => {
    pushSpy.mockReset()
  })

  it('按虚拟器返回的可视行渲染，不渲染全部数据', async () => {
    const wrapper = shallowMount(PictureList, {
      props: {
        dataList: Array.from({ length: 200 }, (_, index) => createPicture(index + 1)),
      },
      global: {
        stubs: {
          ShareModal: true,
        },
      },
      attachTo: document.body,
    })

    const listElement = wrapper.get('[data-testid="picture-list-virtual"]').element as HTMLElement
    Object.defineProperty(listElement, 'clientWidth', {
      configurable: true,
      value: 1400,
    })

    triggerResize(listElement, 1400, 2400)
    await flushPromises()

    const cards = wrapper.findAll('.picture-card')
    // mock 返回 3 行，4 列共 12 个卡片，远小于 200
    expect(cards.length).toBe(12)
  })

  it('缩放后重算列数并保留卡片点击交互', async () => {
    const wrapper = shallowMount(PictureList, {
      props: {
        dataList: Array.from({ length: 40 }, (_, index) => createPicture(index + 1)),
      },
      global: {
        stubs: {
          ShareModal: true,
        },
      },
      attachTo: document.body,
    })

    const listElement = wrapper.get('[data-testid="picture-list-virtual"]').element as HTMLElement
    Object.defineProperty(listElement, 'clientWidth', {
      configurable: true,
      value: 700,
    })

    triggerResize(listElement, 700, 2200)
    await flushPromises()

    // 通过行内 CSS 变量确认列数已切换为 2
    const row = wrapper.find('.picture-list-row')
    expect(row.attributes('style')).toContain('--picture-columns: 2')

    // mock 返回 3 行，2 列共 6 个卡片
    expect(wrapper.findAll('.picture-card').length).toBe(6)

    await wrapper.find('.picture-card').trigger('click')
    expect(pushSpy).toHaveBeenCalledWith({
      path: '/picture/1',
    })
  })
})
