import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const explicitTarget = env.VITE_API_TARGET || env.VITE_API_BASE;
  const apiTarget = explicitTarget?.startsWith('http') ? explicitTarget : 'http://localhost:3002';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        // 直接指向 shared 源码，免去构建步骤；前后端共享同一份类型
        '@ainvestor/shared': fileURLToPath(
          new URL('../../packages/shared/src/index.ts', import.meta.url),
        ),
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5273,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
        },
        '/ws': {
          target: apiTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            charts: ['recharts'],
            markdown: ['react-markdown'],
          },
        },
      },
    },
  };
});
