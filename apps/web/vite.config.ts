import { defineConfig } from 'vite'

import { tanstackRouter } from '@tanstack/router-plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const config = defineConfig({
	resolve: { tsconfigPaths: true },
	plugins: [tailwindcss(), tanstackRouter(), viteReact()],
	server: {
		proxy: {
			'/api': {
				target: 'http://localhost:3001',
				changeOrigin: false
			}
		}
	}
})

export default config
