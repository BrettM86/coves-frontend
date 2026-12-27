import { availableParallelism } from 'node:os'
import { defineConfig } from 'vitest/config'
import { sveltekit } from '@sveltejs/kit/vite'

export default defineConfig({
  plugins: [sveltekit()],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    // Concurrent jsdom workers compete for Svelte transforms on shared hosts.
    // Keep a CPU free for Vite on smaller runners.
    maxWorkers: Math.min(6, Math.max(1, availableParallelism() - 1)),
    // Restore spies automatically after every test. Without this, a test that
    // fails before its inline `mockRestore()` leaves the spy attached and its
    // recorded calls leak into the next test — which reads as a phantom extra
    // console call rather than the real failure.
    restoreMocks: true,
  },
})
