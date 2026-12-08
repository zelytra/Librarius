import type { ComponentType } from 'react';

type Module = { default: ComponentType };

/**
 * A `lazy()` loader that can be fetched ahead of the render (#742).
 *
 * Once the module is in, `load` answers with a thenable that settles synchronously: React's
 * `lazy` reads it at once instead of suspending for a tick, which is what lets a pre-rendered
 * page hydrate its screen in the first pass. Before that it is the plain dynamic import.
 */
export function preloadable(importer: () => Promise<Module>) {
  let loaded: Module | undefined;
  let pending: Promise<Module> | undefined;
  const load = (): Promise<Module> => {
    if (loaded) {
      const module = loaded;
      // Typed as a promise for `lazy`, which only ever calls `then` on it.
      return { then: (resolve: (value: Module) => unknown) => resolve(module) } as unknown as Promise<Module>;
    }
    pending ??= importer().then(
      (module) => (loaded = module),
      (error: unknown) => {
        // A failed fetch (offline, a new deploy) is not remembered: the next render retries.
        pending = undefined;
        throw error;
      },
    );
    return pending;
  };
  return { load };
}
