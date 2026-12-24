import type { Snapshot } from '../scripts/types.ts'

// Filled in by the build (vite.config.ts): the real snapshot when data/snapshot.json exists, otherwise an invented sample.
declare const __SNAPSHOT__: Snapshot | undefined
declare const __IS_SAMPLE__: boolean

export const embedded: { snapshot: Snapshot | null; isSample: boolean } = {
  snapshot: typeof __SNAPSHOT__ === 'undefined' ? null : __SNAPSHOT__,
  isSample: typeof __IS_SAMPLE__ === 'undefined' ? false : __IS_SAMPLE__,
}
