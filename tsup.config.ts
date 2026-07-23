import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/**/*.ts'],
  format: ['esm'],
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  dts: false,
  splitting: true,
  treeshake: true,
  minify: false,
  bundle: true,
  // discord.js must NOT be external — bundle it to avoid Node v26 CJS named-export issues
  external: [
    'dotenv',
    'prom-client',
    '@prisma/client',
    'lavalink-client',
    'express',
    'cors',
    'socket.io',
    'zod',
    'winston',
    'redis',
  ],
  banner: {
    js: '// Phoenix — Production Discord Music Bot',
  },
  // Copy prisma client to dist
  onSuccess: 'echo "✅ Build complete"',
});
