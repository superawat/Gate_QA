import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(async ({ mode }) => {
  const devCspRelaxPlugin = {
    name: 'gateqa-dev-csp-relax',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(
        "script-src 'self' https://www.googletagmanager.com https://gc.zgo.at;",
        "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://gc.zgo.at;"
      );
    },
  };

  const plugins = [react(), devCspRelaxPlugin];

  if (mode === 'analyze') {
    const { visualizer } = await import('rollup-plugin-visualizer');
    plugins.push(
      visualizer({
        filename: 'artifacts/review/bundle-visualizer.html',
        gzipSize: true,
        brotliSize: true,
        open: false,
      })
    );
  }

  return {
    plugins,
    build: {
      outDir: 'dist',
      assetsDir: 'assets',
      manifest: true,
      sourcemap: false,
      target: 'es2020',
      cssCodeSplit: true,
      modulePreload: {
        polyfill: false,
      },
      chunkSizeWarningLimit: 350,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('vite/preload-helper')) {
              return 'vendor-preload-helper';
            }
            if (id.includes('subtopicLookup.json')) {
              return 'data-taxonomy-lookup';
            }
            if (id.includes('daTaxonomy')) {
              return 'data-da-taxonomy';
            }
            if (id.includes('weakTopicAnalyzer')) {
              return 'util-weak-topic';
            }
            if (!id.includes('node_modules')) {
              return undefined;
            }
            if (id.includes('better-react-mathjax') || id.includes('mathjax')) {
              return 'vendor-mathjax';
            }
            if (id.includes('react-helmet-async') || id.includes('react-helmet')) {
              return 'vendor-seo';
            }
            if (
              id.includes('/react/') ||
              id.includes('/react-dom/') ||
              id.includes('scheduler')
            ) {
              return 'vendor-react';
            }
            if (
              id.includes('react-router') ||
              id.includes('@remix-run/router')
            ) {
              return 'vendor-router';
            }
            if (
              id.includes('recharts') ||
              id.includes('/d3-') ||
              id.includes('d3-array') ||
              id.includes('d3-color') ||
              id.includes('d3-format') ||
              id.includes('d3-interpolate') ||
              id.includes('d3-path') ||
              id.includes('d3-scale') ||
              id.includes('d3-shape') ||
              id.includes('d3-time') ||
              id.includes('d3-time-format') ||
              id.includes('decimal.js') ||
              id.includes('internmap')
            ) {
              return 'vendor-charts';
            }
            if (id.includes('dompurify')) {
              return 'vendor-sanitize';
            }
            if (
              id.includes('jspdf') ||
              id.includes('html2canvas') ||
              id.includes('pako') ||
              id.includes('fast-png') ||
              id.includes('css-line-break') ||
              id.includes('text-segmentation') ||
              id.includes('canvg') ||
              id.includes('fflate') ||
              id.includes('rgbcolor') ||
              id.includes('stackblur-canvas')
            ) {
              return 'vendor-pdf';
            }
            if (id.includes('@supabase')) {
              return 'vendor-supabase';
            }
            if (id.includes('react-icons')) {
              return 'vendor-icons';
            }
            if (id.includes('rc-slider')) {
              return 'vendor-form-controls';
            }
            if (id.includes('framer-motion')) {
              return 'vendor-animation';
            }
            return 'vendor-misc';
          },
        },
      },
    },
    server: {
      open: true,
      watch: {
        ignored: [
          '**/audit/**',
          '**/artifacts/**',
          '**/data/**',
          '**/dist/**',
          '**/public/question-detail-shards/**',
          '**/public/question-images/**',
          '**/public/aptitude-images/**',
          '**/public/data/**',
        ],
      },
    },
    optimizeDeps: {
      entries: ['index.html'],
    },
    test: {
      globals: true,
      environment: 'node',
      testTimeout: 15000,
      setupFiles: ['./src/test-setup.js'],
      exclude: [
        'tests/e2e/**',
        'node_modules/**',
        'dist/**',
        '.git/**',
        '.codeboarding/**',
        '.kilo/**',
      ],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'lcov', 'html'],
        include: ['src/**/*.{js,jsx,ts,tsx}'],
        exclude: [
          'src/**/*.test.{js,jsx,ts,tsx}',
          'src/test-setup.js',
        ],
        thresholds: {
          statements: 60,
          branches: 50,
          functions: 55,
          lines: 60,
        },
      },
    },
    base: '/',
  };
});
