import { resolve } from "node:path";
import { defineConfig } from "vitepress";
import { llmsDevServer, writeLlmsFiles } from "./llms.js";
import { renderReleaseSettings } from "../../profiles/v0.1.mjs";

const srcDir = resolve(import.meta.dirname, "..");
const sidebar = [
  {
    text: "Start",
    items: [
      { text: "What you can try in 0.1", link: "/" },
      { text: "Getting started", link: "/getting-started" },
      { text: "Troubleshooting", link: "/troubleshooting" },
    ],
  },
  {
    text: "Concepts",
    items: [
      { text: "Subjects, facts and accounts", link: "/concepts" },
      { text: "Pinned reads", link: "/pinned-reads" },
      { text: "Change feed", link: "/change-feed" },
      { text: "Publish", link: "/publish" },
      { text: "Removal on request", link: "/removal" },
    ],
  },
  {
    text: "Build and explore",
    items: [
      { text: "SDK guide", link: "/sdk" },
      { text: "Local API", link: "/local-api" },
      { text: "Local actions and Console tools", link: "/tools" },
      { text: "Console tour", link: "/console" },
      { text: "Connect an MCP client", link: "/agents" },
    ],
  },
  {
    text: "Operations and review",
    items: [
      { text: "Architecture", link: "/architecture" },
      { text: "Settings", link: "/settings" },
      { text: "Shipped profile", link: "/profile" },
      { text: "Scorecard and known limits", link: "/current-state" },
      { text: "Roadmap", link: "/roadmap" },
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
