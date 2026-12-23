import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "storyseason",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-22",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      OPENROUTER_API_KEY: bindings.secret(),
      // Accounts, seasons, recordings and images.
      STORE: bindings.kv(),
      // Speech to text with word timings. It always runs on Cloudflare, so local runs
      // without a Cloudflare login can leave it out with STORYSEASON_NO_AI=1.
      ...(process.env.STORYSEASON_NO_AI ? {} : { AI: bindings.ai() }),
    },
  }),
});
