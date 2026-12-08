import { fileURLToPath } from 'node:url';

import { createServer, createServerModuleRunner, version } from 'vite';

const TRIALS = 10;
const root = fileURLToPath(new URL('.', import.meta.url));
// Vite's own spelling of an absolute path: forward slashes, also on Windows.
const absolutePath = fileURLToPath(new URL('./src/service.ts', import.meta.url)).replaceAll('\\', '/');
const rootRelativeUrl = '/src/service.ts';

// Imports src/service.ts under two URL spellings that resolve to the same
// module id, on a fresh server and runner so every fetch starts cold.
async function trial(concurrent) {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, ws: false },
  });
  const runner = createServerModuleRunner(server.environments.ssr, { hmr: false });
  globalThis.evaluations = 0;
  try {
    const [a, b] = concurrent
      ? await Promise.all([runner.import(absolutePath), runner.import(rootRelativeUrl)])
      : [await runner.import(absolutePath), await runner.import(rootRelativeUrl)];
    return { evaluations: globalThis.evaluations, sameClass: a.Service === b.Service };
  } finally {
    await runner.close();
    await server.close();
  }
}

async function run(label, concurrent) {
  let duplicated = 0;
  for (let i = 0; i < TRIALS; i++) {
    const { evaluations, sameClass } = await trial(concurrent);
    if (evaluations !== 1 || !sameClass) duplicated++;
  }
  console.log(`${label}: ${duplicated}/${TRIALS} trials evaluated the module twice (two different Service classes)`);
  return duplicated;
}

console.log(`vite ${version}, node ${process.version}, ${process.platform}\n`);
const sequential = await run('sequential imports', false);
const concurrent = await run('concurrent imports', true);

console.log();
if (sequential === 0 && concurrent > 0) {
  console.log('Reproduced: concurrent imports of one module under two URLs evaluate it twice.');
} else {
  console.log('Not reproduced.');
  process.exitCode = 1;
}
