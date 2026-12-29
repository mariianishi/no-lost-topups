import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";

export default defineConfig({
    plugins: [vue()],
    server: {
        // The page calls /api and /operator/scenario on its own origin, so neither the store API nor
        // the mock operator needs CORS. "vite preview", which serves the built page, takes the same
        // proxy.
        proxy: {
            "/api/": {
                target: process.env.API_URL || "http://127.0.0.1:3000",
                rewrite: (path) => path.replace(/^\/api/, ""),
            },
            // This one path of the operator only, so its payments, reset and test controls stay out
            // of the page's reach. A key that starts with ^ is matched as a regular expression.
            "^/operator/scenario$": {
                target: process.env.OPERATOR_URL || "http://127.0.0.1:3001",
                rewrite: (path) => path.replace(/^\/operator/, ""),
            },
        },
    },
});
