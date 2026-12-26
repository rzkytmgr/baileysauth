import { defineConfig } from "vitepress";

const repository = "https://github.com/rzkytmgr/baileysauth";

export default defineConfig({
    title: "baileysauth",
    description: "Store Baileys WhatsApp auth state in MySQL, PostgreSQL, MongoDB or your own storage",
    base: "/baileysauth/",
    cleanUrls: true,
    themeConfig: {
        nav: [
            { text: "Guide", link: "/guide/getting-started" },
            { text: "Reference", link: "/reference/api" },
            { text: "Changelog", link: `${repository}/blob/master/CHANGELOG.md` },
        ],
        sidebar: [
            {
                text: "Guide",
                items: [
                    { text: "Getting started", link: "/guide/getting-started" },
                    { text: "Sessions and lifecycle", link: "/guide/sessions" },
                    { text: "Migrating from 1.x or 2.x", link: "/migration" },
                ],
            },
            {
                text: "Adapters",
                items: [
                    { text: "MySQL and MariaDB", link: "/adapters/mysql" },
                    { text: "PostgreSQL", link: "/adapters/postgres" },
                    { text: "MongoDB", link: "/adapters/mongodb" },
                    { text: "Memory", link: "/adapters/memory" },
                ],
            },
            {
                text: "Reference",
                items: [
                    { text: "API", link: "/reference/api" },
                    { text: "Errors", link: "/reference/errors" },
                ],
            },
            {
                text: "Advanced",
                items: [{ text: "Writing your own adapter", link: "/advanced/custom-adapter" }],
            },
        ],
        socialLinks: [{ icon: "github", link: repository }],
        search: { provider: "local" },
        editLink: { pattern: `${repository}/edit/master/docs/:path` },
        footer: { message: "Released under the MIT License." },
    },
});
