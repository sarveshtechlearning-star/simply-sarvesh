import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Two pages: the full app at / and the phone check-in at /m/.
  build: { rollupOptions: { input: ["index.html", "m/index.html"] } },
});
