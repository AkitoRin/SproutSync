import { defineConfig } from 'vite'
import uniModule from '@dcloudio/vite-plugin-uni'

// @dcloudio/vite-plugin-uni 在不同打包形态下可能是函数或 { default: fn }，两种都兼容
const uni = typeof uniModule === 'function' ? uniModule : uniModule.default

// uni-app 编译配置：@ 别名由 uni 插件自动指向 src/
export default defineConfig({
  plugins: [uni()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '^/api/(?:health|devices/[BC]/(?:telemetry|state))(?:\\?|$)': {
        target: 'http://127.0.0.1:3000',
        rewrite: (path) => path.replace(/^\/api/, '')
      }
    }
  }
})
