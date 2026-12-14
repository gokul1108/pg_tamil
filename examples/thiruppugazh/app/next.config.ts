import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // /api/analyze imports @pg-tamil/wasm at runtime, outside the bundle, so the tracer
  // cannot follow it. Trace the package into that route's output: its TypeScript entry,
  // the wasm-pack loader, and the .wasm the loader reads from disk.
  outputFileTracingIncludes: {
    '/api/analyze': [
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
