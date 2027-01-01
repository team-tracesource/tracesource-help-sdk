import { build, transform } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const distDir = resolve(rootDir, 'dist');

rmSync(distDir, { recursive: true, force: true });

/** Minifies `/*css*\/\`...\`` template literals using esbuild's CSS minifier. */
const minifyTaggedCssPlugin = {
  name: 'minify-tagged-css',
  setup(pluginBuild) {
    pluginBuild.onLoad({ filter: /\.ts$/ }, async (args) => {
      const source = readFileSync(args.path, 'utf8');
      if (!source.includes('/*css*/`')) {
        return null;
      }
      const pattern = /\/\*css\*\/`([\s\S]*?)`/g;
      let cursor = 0;
      let out = '';
      for (const match of source.matchAll(pattern)) {
        const idx = match.index ?? 0;
        const rawCss = match[1] ?? '';
        const minified = (
          await transform(rawCss, { loader: 'css', minify: true })
        ).code.trim();
        out += source.slice(cursor, idx) + JSON.stringify(minified);
        cursor = idx + match[0].length;
      }
      out += source.slice(cursor);
      return { contents: out, loader: 'ts' };
    });
  },
};

const shared = {
  entryPoints: [resolve(rootDir, 'src/index.ts')],
  bundle: true,
  target: ['es2020'],
  charset: 'utf8',
  legalComments: 'none',
  treeShaking: true,
  plugins: [minifyTaggedCssPlugin],
};

await Promise.all([
  // 1-line drop-in script bundle (minified IIFE)
  build({
    ...shared,
    outfile: resolve(distDir, 'help-sdk.iife.js'),
    format: 'iife',
    minify: true,
    sourcemap: false,
  }),
  // ESM library bundle
  build({
    ...shared,
    outfile: resolve(distDir, 'index.mjs'),
    format: 'esm',
    minify: false,
  }),
  // CJS library bundle
  build({
    ...shared,
    outfile: resolve(distDir, 'index.cjs'),
    format: 'cjs',
    minify: false,
  }),
]);

// Emit TypeScript declarations (.d.ts)
execFileSync(
  resolve(rootDir, 'node_modules/.bin/tsc'),
  ['-p', resolve(rootDir, 'tsconfig.build.json')],
  { stdio: 'inherit' },
);

const outputs = [
  'dist/help-sdk.iife.js',
  'dist/index.mjs',
  'dist/index.cjs',
  'dist/index.d.ts',
];

console.log('\n@tracesource/help-sdk build summary:');
for (const rel of outputs) {
  const fullPath = resolve(rootDir, rel);
  const content = readFileSync(fullPath);
  const rawBytes = statSync(fullPath).size;
  const gzipBytes = gzipSync(content, { level: 9 }).length;
  const rawKb = (rawBytes / 1024).toFixed(2);
  const gzipKb = (gzipBytes / 1024).toFixed(2);
  console.log(
    `  ${rel.padEnd(24)} raw: ${rawKb.padStart(6)} KB (${rawBytes} B) | gzip: ${gzipKb.padStart(5)} KB (${gzipBytes} B)`,
  );
}
