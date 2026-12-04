import { defineConfig } from 'mygo-cli';

export default defineConfig({
  name: 'BiliToKa',
  slug: 'bilitoka',
  identifier: 'com.yukihimeno.manyou',
  version: '1.0.0',
  devUrl: 'http://localhost:5173',
  devCommand: 'npm run dev:web',
  buildCommand: 'npm run build:web',
  frontendDist: 'dist',
  macos: { minimumSystemVersion: '12.0' },
});
