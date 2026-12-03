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
      { text: "4. Saving facts", link: "/saving-facts" },
      { text: "5. Two kinds of time", link: "/two-kinds-of-time" },
      { text: "6. Correcting and retiring", link: "/correcting-and-retiring" },
      { text: "7. History", link: "/history" },
      { text: "8. Positions and pinned reads", link: "/pinned-reads" },
      { text: "9. Accounts", link: "/accounts" },
      { text: "10. Entity types and releases", link: "/publish" },
      { text: "11. Questions across subjects", link: "/questions" },
      { text: "12. The change feed", link: "/change-feed" },
      { text: "13. Protected fields and removal on request", link: "/removal" },
      { text: "14. Errors", link: "/errors" },
      { text: "15. The Console and agents", link: "/console" },
      { text: "16. Where to go next", link: "/next-steps" },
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
      { text: "SDK reference", link: "/sdk" },
      { text: "Local API reference", link: "/local-api" },
      { text: "Tool catalogue", link: "/tools" },
      { text: "Connect an MCP client", link: "/agents" },
      { text: "Architecture", link: "/architecture" },
      { text: "Settings", link: "/settings" },
      { text: "The 0.1 profile", link: "/profile" },
      { text: "Scorecard and known limits", link: "/current-state" },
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
    nav: sidebar,
    sidebar,
    search: { provider: "local" },
    outline: { level: [2, 3], label: "On this page" },
  },
});
