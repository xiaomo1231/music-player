import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { alphaTab } from '@coderline/alphatab-vite';

export default defineConfig({
  // alphaTab：乐谱渲染 / 合成用的 Worker、AudioWorklet，以及字体和音色（构建时复制到 public/font、public/soundfont）
  plugins: [svelte(), alphaTab()],
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
