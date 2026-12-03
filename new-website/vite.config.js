import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, resolve } from 'node:path'

const REPO_ASSET_DIRS = ['img_webp', 'img_800px']
const MIME_TYPES = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
}

function repoImagesMiddleware() {
  const repoRoot = resolve(import.meta.dirname, '..')
  const serveImage = (req, res, next) => {
    const rawUrl = (req.url || '').split('?')[0]
    const stripped = rawUrl.replace(/^\/Stories-about-Bitcoin\//, '/')
    for (const dir of REPO_ASSET_DIRS) {
      const prefix = `/${dir}/`
      if (stripped.startsWith(prefix)) {
        const relName = decodeURIComponent(stripped.slice(prefix.length))
        if (relName.includes('..') || relName.includes('/') || relName.includes('\\')) {
          break
        }
        const filePath = resolve(repoRoot, dir, relName)
        if (existsSync(filePath) && statSync(filePath).isFile()) {
          const mime = MIME_TYPES[extname(filePath).toLowerCase()] || 'application/octet-stream'
          res.setHeader('Content-Type', mime)
          res.setHeader('Cache-Control', 'public, max-age=3600')
          createReadStream(filePath).pipe(res)
          return
        }
      }
    }
    next()
  }

  return {
    name: 'serve-repo-chapter-images',
    configureServer(server) {
      server.middlewares.use(serveImage)
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveImage)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), repoImagesMiddleware()],
  base: '/Stories-about-Bitcoin/',
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'framer-motion': ['framer-motion'],
          'react-icons': ['react-icons'],
        },
      },
    },
  },
})
