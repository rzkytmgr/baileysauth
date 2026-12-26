import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
    {
        ignores: ["docs/.vitepress/cache/", "docs/.vitepress/dist/"],
    },
    {
        extends: [eslint.configs.recommended, tseslint.configs.recommended],
        rules: {
            "@typescript-eslint/no-unused-vars": "warn",
            "@typescript-eslint/no-explicit-any": "off",
            "@typescript-eslint/ban-ts-comment": "off",
            curly: "error",
        },
        ignores: ["node_modules", "dist/**/*"],
    },
);
