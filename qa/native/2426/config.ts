import { defineConfig, mergeConfig } from 'vite';
import upstream from './vite.web.config';
export default defineConfig(async (env) => {
  const base = typeof upstream === 'function' ? await upstream(env) : await upstream;
  const cfg = mergeConfig(base, { base:'./', configFile:false, publicDir:false,
    build:{outDir: 'nativeqa-2426-build',emptyOutDir:true},
  });
  cfg.build.rollupOptions.input = 'nativeqa-2426.html';
  cfg.plugins = cfg.plugins.flat().filter(p => !['spa-fallback','web-upload'].includes(p?.name));
  return cfg;
});
