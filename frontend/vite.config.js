import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function robotsSitemapPlugin(siteUrl) {
  let sitemapUrl = '';
  if (siteUrl) {
    try {
      const parsed = new URL(siteUrl);
      if (parsed.protocol === 'https:') sitemapUrl = new URL('/api/catalogue/sitemap.xml', parsed.origin).href;
    } catch {
      sitemapUrl = '';
    }
  }

  return {
    name: 'robots-sitemap-url',
    generateBundle(_options, bundle) {
      const robots = bundle['robots.txt'];
      if (!robots || robots.type !== 'asset') return;
      const lines = String(robots.source).split(/\\r?\\n/).filter(line => !/^Sitemap:/i.test(line));
      if (sitemapUrl) lines.push(`Sitemap: ${sitemapUrl}`);
      robots.source = lines.join('\\n').trim() + '\\n';
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
  plugins: [react(), robotsSitemapPlugin(env.VITE_SITE_URL)],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  build: {
    sourcemap: false,
    target: 'es2022',
  },
  };
});