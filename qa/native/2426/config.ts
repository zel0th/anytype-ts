import { defineConfig, mergeConfig } from 'vite';
import upstream from './vite.web.config';
export default defineConfig(async (env) => {
  const base = typeof upstream === 'function' ? await upstream(env) : await upstream;
  const cfg = mergeConfig(base, { base:'./', configFile:false, publicDir:false,
    // translate.ts eagerly imports locale namespaces but reads mod.default.
    // Vite's named JSON exports otherwise create ~171,000 lexical bindings
    // in the single QA module and V8 can reject it at 1:1 with RangeError.
    // Keep every original JSON value/default export; avoid per-key bindings.
    json:{stringify:true,namedExports:false},
    build:{outDir: 'nativeqa-2426-build',emptyOutDir:true},
  });
  cfg.build.rollupOptions.input = 'nativeqa-2426.html';
  cfg.plugins = cfg.plugins.flat().filter(p => !['spa-fallback','web-upload'].includes(p?.name));
  return cfg;
});
