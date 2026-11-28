import { defineConfig } from "astro/config";
import { SITE_ORIGIN } from "./src/core/site.ts";

export default defineConfig({
  site: SITE_ORIGIN,
  output: "static",
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "auto" },
  devToolbar: { enabled: false },
  server: { port: 4321 },
});
