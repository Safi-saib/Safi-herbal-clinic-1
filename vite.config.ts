import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function disableHmrClientWebSocket(): Plugin {
  let wsDisabled = false;
  return {
    name: 'disable-vite-hmr-websocket',
    apply: 'serve',
    enforce: 'post',
    configResolved(config) {
      wsDisabled = config.server.hmr === false || config.server.ws === false;
    },
    transform(code, id) {
      if (!wsDisabled || !id.includes('vite/dist/client/client.mjs')) {
        return null;
      }
      return {
        code: code
          .replace('console.debug("[vite] connecting...");', '')
          .replace('transport.connect(createHMRHandler(handleMessage));', '/* HMR WebSocket disabled */'),
        map: null,
      };
    },
  };
}

// Relative base so the built app also works when served from any folder or preview host.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), disableHmrClientWebSocket()],
  server: {
    hmr: false,
    ws: false,
  },
});
