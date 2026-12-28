import js from "@eslint/js";
import eslintConfigPrettier from "eslint-config-prettier";
import pluginVue from "eslint-plugin-vue";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
    globalIgnores(["**/dist/", "**/coverage/", ".claude/", "docs/", "handoff/"]),
    js.configs.recommended,
    tseslint.configs.recommendedTypeChecked,
    pluginVue.configs["flat/recommended"],
    {
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
                extraFileExtensions: [".vue"],
            },
        },
    },
    {
        files: ["**/*.vue"],
        languageOptions: { parserOptions: { parser: tseslint.parser } },
        // TypeScript already reports unknown names, and knows the DOM globals.
        rules: { "no-undef": "off" },
    },
    {
        files: ["**/*.js"],
        extends: [tseslint.configs.disableTypeChecked],
    },
    {
        rules: {
            "no-console": "error",
            "no-debugger": "error",
            "no-warning-comments": "error",
        },
    },
    // Last, so it turns off every rule that would argue with Prettier.
    eslintConfigPrettier,
);
