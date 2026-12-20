import { defineConfig } from "vite";

// Dev: forward API calls to the existing services (api :3000, replayer :3001).
const api = "http://localhost:3000", replayer = "http://localhost:3001";
export default defineConfig({
  server: { proxy: {
    "/canvas": api, "/palette": api, "/snapshot": api, "/state": api, "/heat": api,
    "/play": replayer, "/status": replayer,
  } },
});
