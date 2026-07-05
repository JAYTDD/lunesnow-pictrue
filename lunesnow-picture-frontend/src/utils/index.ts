import { saveAs } from 'file-saver'
import { message } from 'ant-design-vue'

/**
 * 格式化文件大小
 * @param size
 */
export const formatSize = (size?: number) => {
  if (!size) return '未知'
  if (size < 1024) return size + ' B'
  if (size < 1024 * 1024) return (size / 1024).toFixed(2) + ' KB'
  return (size / (1024 * 1024)).toFixed(2) + ' MB'
}

/**
 * 从 URL 或 Content-Type 推断文件名
 */
function getFileNameFromUrl(url: string, contentType: string): string {
  const urlPath = new URL(url).pathname
  const urlFileName = urlPath.split('/').pop()
  if (urlFileName && urlFileName.includes('.')) {
    return urlFileName
  }
  const ext = contentType.split('/')[1] || 'png'
  return `image.${ext}`
}

/**
 * 下载图片（Fetch + Blob 方式，支持跨域）
 * @param url 图片下载地址
 * @param fileName 要保存为的文件名
 */
export async function downloadImage(url?: string, fileName?: string) {
  if (!url) return

  try {
    const res = await fetch(url, { mode: 'cors' })
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`)
    }
    const blob = await res.blob()
    const name = fileName || getFileNameFromUrl(url, blob.type)
    saveAs(blob, name)
    message.success('下载成功')
  } catch (error) {
    console.error('图片下载失败:', error)
    message.error('图片下载失败，请稍后重试')
  }
}

/**
 * 将颜色值转换为标准 #RRGGBB 格式
 * @param input
 */
export function toHexColor(input: string) {
  // 去掉 0x 前缀
  const colorValue = input.startsWith('0x') ? input.slice(2) : input

  // 将剩余部分解析为十六进制数，再转成 6 位十六进制字符串
  const hexColor = parseInt(colorValue, 16).toString(16).padStart(6, '0')

  // 返回标准 #RRGGBB 格式
  return `#${hexColor}`
}

