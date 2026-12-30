import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import postcss from 'postcss';
import tailwind from 'tailwindcss';

function inspect(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) inspect(path);
    else if (/\.(tsx?|css)$/.test(path)) {
      const source = readFileSync(path, 'utf8');
      assert.doesNotMatch(source, /text-\[var\(--t-[\w-]+\)\]/, `Ambiguous font size: ${path}`);
      assert.doesNotMatch(source, /font-\[var\(--f-[\w-]+\)\]/, `Ambiguous font family: ${path}`);
    }
  }
}
inspect(resolve('src'));
const { css } = await postcss([tailwind({ content: [{ raw: 'text-[length:var(--t-2xl)] font-[family-name:var(--f-display)]' }], corePlugins: { preflight: false } })]).process('@tailwind utilities;', { from: undefined });
assert.match(css, /font-size:\s*var\(--t-2xl\)/);
assert.match(css, /font-family:\s*var\(--f-display\)/);
console.log('Design token source and generated CSS checks passed.');
