import { defineConfig } from 'mygo-cli';

export default defineConfig({
  name: 'BiliToKa',
  slug: 'bilitoka',
  identifier: 'com.yukihimeno.manyou',
  version: '1.2.0',
  devUrl: 'http://localhost:5173',
  devCommand: 'npm run dev:web',
  buildCommand: 'npm run build:web',
  frontendDist: 'dist',
  ...(process.env.BILITOKA_ANDROID_KEYSTORE ? { android: { keystore: process.env.BILITOKA_ANDROID_KEYSTORE, keyAlias: 'bilitoka' } } : {}),
  macos: { minimumSystemVersion: '12.0' },
});
