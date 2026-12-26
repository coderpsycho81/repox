// Times an analysis of a generated project. Usage: node scripts/measure.mjs [modules]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeProject } from '../packages/doctor/dist/index.js';

const count = Number(process.argv[2] ?? 5000);
const root = mkdtempSync(join(tmpdir(), 'repox-measure-'));
try {
  for (let i = 0; i < count; i++) {
    const folder = join(root, 'src', `group${i % 50}`);
    mkdirSync(folder, { recursive: true });
    // Each module imports up to four earlier ones, biased towards low numbers so hubs appear.
    const targets = [...new Set([1, 2, 3, 4].map((n) => Math.floor(i / (n * 3 + 1))))].filter((target) => target < i);
    const imports = targets.map((target) => `import { value${target} } from '../group${target % 50}/m${target}';`);
    const body = Array.from({ length: 60 }, (_, line) => `export function f${line}(input: number): number { return input * ${line} + ${i}; }`);
    writeFileSync(join(folder, `m${i}.ts`), [...imports, `export const value${i} = ${i};`, ...body].join('\n'));
  }
  const cache = new Map();
  for (const label of ['cold', 'warm']) {
    const start = performance.now();
    const { report } = analyzeProject({ root, cache });
    console.log(`${label}: ${report.modules.length} modules, ${report.graph.edges.length} imports, ${Math.round(performance.now() - start)} ms, ${Math.round(process.memoryUsage.rss() / 1048576)} MB RSS`);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
