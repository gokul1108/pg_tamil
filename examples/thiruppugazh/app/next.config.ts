import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Node loads these packages outside the bundle to preserve the wasm-pack
  // loader's relative path. Trace only runtime files, excluding tests.
  outputFileTracingIncludes: {
    '/api/{analyze,search,feedback,admin/aliases}': [
      './node_modules/@pg-tamil/wasm/package.json',
      '../../../bindings/wasm/package.json',
      '../../../bindings/wasm/ts/**/*.ts',
      '../../../bindings/wasm/pkg/package.json',
      '../../../bindings/wasm/pkg/pg_tamil_wasm.js',
      '../../../bindings/wasm/pkg/pg_tamil_wasm_bg.wasm',
    ],
  },
};

export default nextConfig;
