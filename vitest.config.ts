import { defineConfig } from "vitest/config";

const DATABASE_TESTS = "apps/*/src/**/*.db.test.ts";

export default defineConfig({
    plugins: [
        {
            // Tests read a shared package from its sources, as the type check does, so they need no
            // build first. A plugin, because it reaches every environment Vitest loads code in,
            // the one of the global setup too.
            name: "shared-package-sources",
            configEnvironment: () => ({ resolve: { conditions: ["@no-lost-topups/source"] } }),
        },
    ],
    test: {
        projects: [
            {
                extends: true,
                test: {
                    name: "unit",
                    // Sources only, so compiled copies in dist never run a second time.
                    include: [
                        "apps/*/src/**/*.test.ts",
                        "packages/*/src/**/*.test.ts",
                        "load/**/*.test.ts",
                        ".claude/hooks/**/*.test.mjs",
                    ],
                    exclude: [DATABASE_TESTS],
                },
            },
            {
                extends: true,
                test: {
                    name: "database",
                    include: [DATABASE_TESTS],
                    globalSetup: ["apps/api/src/db/test-support/global-setup.ts"],
                    // They share one test database, so the files run one after the other.
                    fileParallelism: false,
                },
            },
        ],
    },
});
