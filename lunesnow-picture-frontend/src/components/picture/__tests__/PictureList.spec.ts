import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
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

  it('首屏仅保留 16 个常驻卡片节点', () => {
    const wrapper = shallowMount(PictureList, {
      props: {
        dataList: Array.from({ length: 40 }, (_, index) => createPicture(index + 1)),
      },
      global: {
        stubs: {
          ShareModal: true,
        },
      },
    })

    expect(wrapper.findAll('.picture-card')).toHaveLength(16)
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
    })

    const listElement = wrapper.get('[data-testid="picture-list-virtual"]').element as HTMLElement
    Object.defineProperty(listElement, 'clientWidth', {
      configurable: true,
      value: 700,
    })

    triggerResize(listElement, 700, 2200)
    await wrapper.vm.$nextTick()

    expect(wrapper.get('[data-testid="picture-list-window"]').attributes('style')).toContain(
      '--picture-columns: 2',
    )

    await wrapper.find('.picture-card').trigger('click')
    expect(pushSpy).toHaveBeenCalledWith({
      path: '/picture/1',
    })
  })
})
