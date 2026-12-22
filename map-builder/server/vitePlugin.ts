import type { Plugin } from "vite";
import { attachRelay, joinInfoMiddleware } from "./relay.ts";

/**
 * Serves the Player Device relay (WebSocket at WS_PATH) and the join-info endpoint from the
 * same http server as the app, in both `vite` (dev) and `vite preview` (`npm start`).
 */
export function playerRelay(): Plugin {
  return {
    name: "map-builder-player-relay",
    configureServer(server) {
      server.middlewares.use(joinInfoMiddleware);
      if (server.httpServer) attachRelay(server.httpServer);
    },
    configurePreviewServer(server) {
      server.middlewares.use(joinInfoMiddleware);
      attachRelay(server.httpServer);
    },
  };
}
