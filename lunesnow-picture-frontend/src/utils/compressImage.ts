import Compressor from 'compressorjs'

/**
 * 图片压缩工具
 * 基于 compressorjs 实现客户端图片压缩
 * @param file - 原始图片文件
 * @param options - 压缩配置
 * @returns 压缩后的 File 对象
 */
export function compressImage(
  file: File,
  options?: {
    quality?: number // 压缩质量，默认 0.8
    maxWidth?: number // 压缩后最大宽度，默认 1920
    maxHeight?: number // 压缩后最大高度，默认 1920
  },
): Promise<File> {
  return new Promise((resolve, reject) => {
    new Compressor(file, {
      quality: options?.quality ?? 0.8,
      maxWidth: options?.maxWidth ?? 1920,
      maxHeight: options?.maxHeight ?? 1920,
      success(result) {
        // 压缩后体积反而更大则返回原文件
        if (result.size >= file.size) {
          resolve(file) // 压缩后体积反而更大则返回原文件
          return
        }
        const compressedFile = new File([result], file.name, {
          type: result.type,
          lastModified: file.lastModified,
        })
        resolve(compressedFile) // 压缩后体积更小则返回压缩后的文件
      },
      error(err) {
        reject(err)
      },
    })
  })
}

/**
 * 格式化文件大小
 * @param bytes - 字节数
 * @returns 格式化后的字符串
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB'
}
