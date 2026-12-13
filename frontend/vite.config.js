import { defineConfig } from 'vite'
import uniModule from '@dcloudio/vite-plugin-uni'

// @dcloudio/vite-plugin-uni 在不同打包形态下可能是函数或 { default: fn }，两种都兼容
const uni = typeof uniModule === 'function' ? uniModule : uniModule.default

const apiProxy = {
  // 新版 v1 业务接口直接透传路径到后端 /api/v1/*（与云端 Nginx 保持完全一致）
  '^/api/v1/': {
    target: 'http://127.0.0.1:3000'
  },
  // 现有只读观测接口剥离 /api 前缀转发
  '^/api/(?:health|devices(?:/[ABC]/(?:telemetry|state))?)(?:\\?|$)': {
    target: 'http://127.0.0.1:3000',
    rewrite: (path) => path.replace(/^\/api/, '')
  }
}

export default defineConfig({
  plugins: [uni()],
  server: {
    host: '127.0.0.1',
    proxy: apiProxy
  },
  preview: {
    host: '127.0.0.1',
    proxy: apiProxy
  }
})
