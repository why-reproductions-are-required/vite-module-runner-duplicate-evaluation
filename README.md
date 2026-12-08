# Vite module runner evaluates a module twice when two URLs import it concurrently

Minimal reproduction with the unmodified npm release of `vite@8.4.1`.

When the same file is imported concurrently under two URLs that resolve to the
same module id (here its absolute path and the root-relative `/src/service.ts`),
`ModuleRunner` evaluates the file twice. The two imports get different exports,
so a class from that file exists twice and identity checks between the two
copies fail.

Frameworks hit this in Vitest when a loader imports a file by its absolute path
while application code imports the same file statically, which Vite rewrites to
a root-relative URL. In eggjs/egg it shows up as
`can not get proto for clazz SingletonHelloService`: the IoC container
registered one copy of the class and the controller holds the other.

## Run

Requires Node.js 22.12.0 or later and npm. The checked-in `.node-version`
selects Node.js 24.23.0.

```sh
git clone https://github.com/why-reproductions-are-required/vite-module-runner-duplicate-evaluation.git
cd vite-module-runner-duplicate-evaluation
npm ci
npm run repro
```

[`repro.mjs`](repro.mjs) creates a fresh dev server and
`createServerModuleRunner(server.environments.ssr)` for each trial, so every
fetch starts cold. It then imports [`src/service.ts`](src/service.ts) by its
absolute path and as `/src/service.ts`. The control case awaits the two imports
one after the other. The failing case starts them together with `Promise.all`.
`src/service.ts` counts its evaluations on `globalThis` and exports a class.

## Observed behavior

```text
vite 8.4.1, node v24.23.0, darwin

sequential imports: 0/10 trials evaluated the module twice (two different Service classes)
concurrent imports: 10/10 trials evaluated the module twice (two different Service classes)

Reproduced: concurrent imports of one module under two URLs evaluate it twice.
```

Expected: the module evaluates once and both imports return the same `Service`
class, as they do in the sequential case.

The reproduction exits with code 0 when it confirms the problem. Otherwise it
prints `Not reproduced.` and exits with code 1. The GitHub Actions workflow runs
it on Linux, macOS, and Windows.

## Cause

Line references are to vitejs/vite at
[`2b68154`](https://github.com/vitejs/vite/tree/2b68154375ca367c85166c3d4c7b6f36e10c2cc9).

1. [`cachedModule`](https://github.com/vitejs/vite/blob/2b68154375ca367c85166c3d4c7b6f36e10c2cc9/packages/vite/src/module-runner/runner.ts#L308-L320)
   dedupes in-flight requests by URL, so two URLs for one file send two
   `fetchModule` calls.
2. Neither module node has `meta` yet, so both calls send
   [`cached: false`](https://github.com/vitejs/vite/blob/2b68154375ca367c85166c3d4c7b6f36e10c2cc9/packages/vite/src/module-runner/runner.ts#L369-L379),
   and the server answers both with
   [`invalidate: !cached`](https://github.com/vitejs/vite/blob/2b68154375ca367c85166c3d4c7b6f36e10c2cc9/packages/vite/src/node/ssr/fetchModule.ts#L135),
   which is `true`.
3. Both answers map to one module node through `ensureModule(id, url)`. When
   the second answer arrives, the first import has already started evaluating
   that node.
   [`getModuleInformation`](https://github.com/vitejs/vite/blob/2b68154375ca367c85166c3d4c7b6f36e10c2cc9/packages/vite/src/module-runner/runner.ts#L401-L402)
   then calls `invalidateModule(module)`, which drops the in-flight evaluation,
   and the second import evaluates the file again.

Skipping that invalidation when the answer is for an uncached request and the
module already has an evaluation promise (adding
`!(!isCached && module.promise)` to the condition) makes both cases report
`0/10`.
