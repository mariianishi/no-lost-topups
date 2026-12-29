import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [vue()],
    server: {
        // The page calls /api on its own origin, so the store API needs no CORS. "vite preview",
        // which serves the built page, takes the same proxy.
        proxy: {
            "/api/": {
                target: process.env.API_URL || "http://127.0.0.1:3000",
                rewrite: (path) => path.replace(/^\/api/, ""),
            },
        },
    },
});
