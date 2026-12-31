import { defineConfig } from 'astro/config';
export default defineConfig({
  site: 'https://juggler.overpatch.dev',
  output: 'static',
  trailingSlash: 'always',
  build: { inlineStylesheets: 'never' },
});
