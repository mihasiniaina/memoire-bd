import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`.
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.spec.ts', 'src/**/*.spec.ts', 'scripts/**/*.spec.mjs'],
    exclude: ['test/e2e/**'],
    // `env.validator.ts` n'accepte que development et production : sans cela,
    // Vitest fixe NODE_ENV à « test » et le chargement de la configuration échoue.
    env: { NODE_ENV: 'development' },
  },
});
