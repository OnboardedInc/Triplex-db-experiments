import { resolve } from "node:path";
import { defineConfig } from "vitepress";
import { llmsDevServer, writeLlmsFiles } from "./llms.js";
import { renderReleaseSettings } from "../../profiles/v0.1.mjs";

const srcDir = resolve(import.meta.dirname, "..");
const sidebar = [
  {
    text: "Getting started",
    items: [
      { text: "1. Introduction", link: "/getting-started" },
      { text: "2. Subjects and facts", link: "/concepts" },
      { text: "3. Value types", link: "/value-types" },
      { text: "4. Saves and receipts", link: "/saves-and-receipts" },
      { text: "5. Valid time and record time", link: "/valid-time-and-record-time" },
      { text: "6. Corrections and retirements", link: "/corrections-and-retirements" },
      { text: "7. Journal and field history", link: "/history" },
      { text: "8. Positions and pinned reads", link: "/pinned-reads" },
      { text: "9. Accounts and IDs", link: "/accounts" },
      {
        text: "10. Entity types and versions",
        link: "/entity-types-and-versions",
        items: [
          { text: "Manage entity types in code", link: "/entity-types-in-code" },
          { text: "Manage entity types at runtime", link: "/entity-types-at-runtime" },
        ],
      },
      { text: "11. Questions across subjects", link: "/questions" },
      { text: "12. Change feed", link: "/change-feed" },
      { text: "13. Protected fields and removal on request", link: "/removal" },
      { text: "14. Error codes", link: "/error-codes" },
      { text: "15. Console and MCP tools", link: "/console" },
      { text: "16. Reference index", link: "/reference-index" },
    ],
  },
  {
    text: "Feature guides",
    items: [
      { text: "Reproducing a past read", link: "/reproducing-a-past-read" },
      { text: "Backdated corrections", link: "/backdated-corrections" },
      { text: "Retries and command IDs", link: "/retries-and-command-ids" },
      { text: "Keeping another system in sync", link: "/keeping-another-system-in-sync" },
      { text: "Using Triplex from an agent", link: "/using-triplex-from-an-agent" },
    ],
  },
  {
    text: "Cheatsheets",
    items: [
      { text: "SDK cheatsheet", link: "/sdk-cheatsheet" },
      { text: "Local API cheatsheet", link: "/local-api-cheatsheet" },
      { text: "Value types cheatsheet", link: "/value-types-cheatsheet" },
    ],
  },
  {
    text: "Reference and operations",
    items: [
      { text: "Architecture", link: "/architecture" },
      { text: "SDK reference", link: "/sdk" },
      { text: "Local API reference", link: "/local-api" },
      { text: "Tool catalogue", link: "/tools" },
      { text: "MCP client connections", link: "/agents" },
      { text: "Playground settings", link: "/settings" },
      { text: "0.1 runtime settings", link: "/profile" },
      { text: "Measured results and known limits", link: "/current-state" },
      { text: "Roadmap", link: "/roadmap" },
      { text: "Troubleshooting", link: "/troubleshooting" },
    ],
  },
];

export default defineConfig({
  lang: "en-US",
  title: "Triplex 0.1",
  description: "Internal source release of the Triplex fact store.",
  cleanUrls: true,
  srcExclude: ["snippets/**"],
  lastUpdated: true,
  outDir: resolve(import.meta.dirname, "../../dist"),
  markdown: {
    config: (markdown) => {
      markdown.core.ruler.before("block", "release-profile", (state) => {
        state.src = renderReleaseSettings(state.src);
      });
    },
  },
  buildEnd: (site) => writeLlmsFiles(srcDir, site.outDir, sidebar),
  vite: { plugins: [llmsDevServer(srcDir, sidebar)] },
  head: [
    ["link", { rel: "icon", type: "image/svg+xml", href: "/mark.svg" }],
    ["link", { rel: "alternate", type: "text/plain", href: "/llms.txt", title: "llms.txt" }],
    [
      "link",
      { rel: "alternate", type: "text/plain", href: "/llms-full.txt", title: "llms-full.txt" },
    ],
  ],
  themeConfig: {
    logo: { src: "/mark.svg", alt: "Triplex" },
    // The top menu lists subpages on the same level as their parent; the sidebar nests them.
    nav: sidebar.map((group) => ({
      ...group,
      items: (group.items ?? []).flatMap(({ items, ...item }) => [item, ...(items ?? [])]),
    })),
    sidebar,
    search: { provider: "local" },
    outline: { level: [2, 3], label: "On this page" },
  },
});
