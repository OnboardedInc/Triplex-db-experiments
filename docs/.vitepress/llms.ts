/**
 * Machine-readable documentation for coding agents (https://llmstxt.org).
 *
 * - `/llms.txt` indexes every guide in sidebar order with a one-line summary.
 * - `/llms-full.txt` concatenates every guide into one Markdown document.
 * - `/<page>.md` serves each page as plain Markdown, with code includes resolved.
 *
 * The same renderer backs the production build and the dev server.
 */
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";

import type { IncomingMessage, ServerResponse } from "node:http";

import type { DefaultTheme } from "vitepress";
import { renderReleaseSettings } from "../../profiles/v0.1.mjs";

// [DX-DOC2] Why: use the approved private origin for each deployment.
// Rejected: retaining the upstream domain or assigning a public host before deployment.
const configuredOrigin = new URL(process.env["TRIPLEX_DOCS_ORIGIN"] ?? "https://triplex.invalid");
if (
  configuredOrigin.protocol !== "https:" ||
  configuredOrigin.href !== configuredOrigin.origin + "/"
)
  throw new Error("TRIPLEX_DOCS_ORIGIN must be an HTTPS origin without a path");
export const siteUrl = configuredOrigin.origin;

const summary =
  "Triplex 0.1 is an internal fact store release distributed as a private source checkout.";

const keyFacts = `The playground needs Git, Node.js 22.18 or newer, pnpm 10.11.0 and local Docker.
It loads a small invented data set and starts a browser Console and a local JSON API.
The fixture accounts share one Datomic database backed by PostgreSQL.
The removal example uses a separate database.

Start with the Getting started path and read its pages in order. Then use the Cheatsheets and the
Reference and operations pages. Every page has a Markdown version. The home page is available as
index.md.`;

interface Page {
  readonly route: string;
  readonly file: string;
  readonly title: string;
  readonly description: string;
  readonly markdown: string;
}

const routeOf = (file: string) => {
  const route = `/${file.replace(/\.md$/, "")}`;
  return route === "/index" ? "/" : route;
};

const markdownUrl = (route: string) => `${siteUrl}${route === "/" ? "/index" : route}.md`;

const frontmatter = (source: string) => {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(source);
  if (!match) return { data: {} as Record<string, string>, body: source };
  const data: Record<string, string> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const field = /^([a-zA-Z]+):\s*(.*)$/.exec(line);
    if (field?.[1] !== undefined) data[field[1]] = (field[2] ?? "").replace(/^["']|["']$/g, "");
  }
  return { data, body: source.slice(match[0].length) };
};

const languageOf = (path: string) => {
  const extension = extname(path).slice(1);
  return extension === "mts" || extension === "cts" ? "ts" : extension;
};

const regionOf = (source: string, region: string | undefined) => {
  const lines = source.split("\n");
  const marker = /^\s*\/\/ #(?:end)?region\b/;
  if (region === undefined) return lines.filter((line) => !marker.test(line)).join("\n");
  const start = lines.findIndex((line) => line.trim() === `// #region ${region}`);
  const end = lines.findIndex((line) => line.trim() === `// #endregion ${region}`);
  if (start === -1 || end === -1) throw new Error(`Missing snippet region "${region}"`);
  const body = lines.slice(start + 1, end).filter((line) => !marker.test(line));
  // Regions sit inside a function body; remove the shared indent, as the HTML page does.
  const indent = Math.min(
    ...body.filter((line) => line.trim() !== "").map((line) => /^ */.exec(line)![0].length),
  );
  return body.map((line) => line.slice(Number.isFinite(indent) ? indent : 0)).join("\n");
};

/** Converts the small HTML vocabulary supported in Markdown pages. */
const htmlToMarkdown = (html: string) =>
  html
    .replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/g, (_, level: string, text: string) => {
      return `\n${"#".repeat(Number(level))} ${text.trim()}\n`;
    })
    .replace(/<li>([\s\S]*?)<\/li>/g, "- $1")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g, "[$2]($1)")
    .replace(/<code>([\s\S]*?)<\/code>/g, "`$1`")
    .replace(/<strong>([\s\S]*?)<\/strong>/g, "**$1**")
    .replace(/<em>([\s\S]*?)<\/em>/g, "*$1*")
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/g, "\n$1\n")
    .replace(/<br\s*\/?>/g, "; ")
    .replace(/<span[^>]*><\/span>/g, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n");

const renderMarkdown = async (srcDir: string, file: string, body: string) => {
  const path = join(srcDir, file);
  let markdown = renderReleaseSettings(body);

  // `<!--@include: ./relative.md-->`
  for (const match of markdown.matchAll(/<!--@include:\s*([^>]+?)\s*-->/g)) {
    const included = await readFile(resolve(dirname(path), match[1] ?? ""), "utf8");
    markdown = markdown.replace(match[0], () => included.trim());
  }

  // [DX-DOC2] Why: render the same includes as the VitePress HTML page.
  // Rejected: limiting Markdown output to imports relative to the docs root.
  for (const [directive, prefix, target, region] of markdown.matchAll(
    /^<<< (@\/|\.\.?\/)([^\s#{]+)(?:#([\w-]+))?.*$/gm,
  )) {
    const snippetPath = resolve(
      prefix === "@/" ? srcDir : dirname(path),
      (prefix === "@/" ? "" : prefix) + target,
    );
    const code = regionOf(await readFile(snippetPath, "utf8"), region).trim();
    markdown = markdown.replace(
      directive,
      () => `\`\`\`${languageOf(snippetPath)}\n${code}\n\`\`\``,
    );
  }

  markdown = markdown.replace(/^```(ts|typescript)\s+check\s*$/gm, "```$1");
  if (/<(div|section|header|article|aside|nav)\b/.test(markdown)) {
    markdown = htmlToMarkdown(markdown);
  }
  // VitePress custom containers are not standard Markdown.
  markdown = markdown.replace(/^::: ?(\w+)(.*)$/gm, (_, kind: string, title: string) => {
    return `> **${(title.trim() || kind).replace(/^\w/, (c) => c.toUpperCase())}**`;
  });
  markdown = markdown.replace(/^:::$/gm, "");
  return `${markdown.trim()}\n`;
};

const firstParagraph = (markdown: string) => {
  const paragraphs = markdown
    .replace(/^#.*$/gm, "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter((paragraph) => /^[A-Z`*[]/.test(paragraph) && !paragraph.startsWith("```"));
  const text = paragraphs[0] ?? "";
  const sentence = /^(.+?[.!?])(\s|$)/.exec(text)?.[1] ?? text;
  return sentence.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
};

const loadPages = async (srcDir: string): Promise<Page[]> => {
  const files = (await readdir(srcDir)).filter((file) => file.endsWith(".md")).sort();
  return Promise.all(
    files.map(async (file) => {
      const { data, body } = frontmatter(await readFile(join(srcDir, file), "utf8"));
      const markdown = await renderMarkdown(srcDir, file, body);
      const heading = /^# (.+)$/m.exec(markdown)?.[1]?.trim();
      return {
        route: routeOf(file),
        file,
        title: heading ?? data["title"] ?? file,
        description: data["description"] ?? firstParagraph(markdown),
        markdown,
      };
    }),
  );
};

const sidebarGroups = (sidebar: DefaultTheme.SidebarItem[]) =>
  sidebar.map((group) => ({
    text: group.text ?? "Guides",
    routes: (group.items ?? [])
      .flatMap((item) => [item, ...(item.items ?? [])])
      .map((item) => item.link)
      .filter((link): link is string => link !== undefined && link.startsWith("/")),
  }));

export const renderLlmsFiles = async (
  srcDir: string,
  sidebar: DefaultTheme.SidebarItem[],
): Promise<Map<string, string>> => {
  const pages = await loadPages(srcDir);
  const byRoute = new Map(pages.map((page) => [page.route, page]));
  const groups = sidebarGroups(sidebar);
  const listed = new Set(groups.flatMap((group) => group.routes));
  const unlisted = pages.filter((page) => page.route !== "/" && !listed.has(page.route));

  const entry = (page: Page) =>
    `- [${page.title}](${markdownUrl(page.route)})${page.description ? `: ${page.description}` : ""}`;

  const index = ["# Triplex 0.1", "", `> ${summary}`, "", keyFacts, ""];
  const home = byRoute.get("/");
  // The sidebar is the ordered guide; index the home page ahead of it when the sidebar omits it.
  if (home && !listed.has("/")) index.push("## Home", "", entry(home), "");
  for (const group of groups) {
    const entries = group.routes.flatMap((route) => {
      const page = byRoute.get(route);
      return page ? [entry(page)] : [];
    });
    if (entries.length > 0) index.push(`## ${group.text}`, "", ...entries, "");
  }
  if (unlisted.length > 0) index.push("## Optional", "", ...unlisted.map(entry), "");

  const ordered = [
    ...(home ? [home] : []),
    ...groups.flatMap((group) => group.routes.flatMap((route) => byRoute.get(route) ?? [])),
    ...unlisted,
  ];
  const full = [
    `# Triplex 0.1 documentation\n\n> ${summary}\n\n${keyFacts}\n`,
    ...[...new Map(ordered.map((page) => [page.route, page])).values()].map(
      (page) => `<!-- Source: ${siteUrl}${page.route} -->\n\n${page.markdown}`,
    ),
  ].join("\n---\n\n");

  const files = new Map<string, string>([
    ["llms.txt", `${index.join("\n").trim()}\n`],
    ["llms-full.txt", full],
  ]);
  for (const page of pages) files.set(page.file, page.markdown);
  return files;
};

/** Writes the agent-readable files next to the built HTML. */
export const writeLlmsFiles = async (
  srcDir: string,
  outDir: string,
  sidebar: DefaultTheme.SidebarItem[],
) => {
  const files = await renderLlmsFiles(srcDir, sidebar);
  await Promise.all(
    [...files].map(([name, content]) => writeFile(join(outDir, name), content, "utf8")),
  );
  console.log(`Wrote llms.txt, llms-full.txt, and ${files.size - 2} Markdown pages.`);
};

/** The slice of Vite's dev server this plugin uses; `vite` is not a direct dependency. */
interface DevServer {
  readonly middlewares: {
    use(
      handler: (
        request: IncomingMessage,
        response: ServerResponse,
        next: (error?: unknown) => void,
      ) => void,
    ): void;
  };
}

/** Serves the same files from the dev server. */
export const llmsDevServer = (srcDir: string, sidebar: DefaultTheme.SidebarItem[]) => ({
  name: "triplex:llms",
  apply: "serve" as const,
  configureServer(server: DevServer) {
    server.middlewares.use((request, response, next) => {
      const [pathname = "", query] = (request.url ?? "").split("?");
      const path = decodeURIComponent(pathname).replace(/^\//, "");
      const isLlms = /^llms(-full)?\.txt$/.test(path);
      // The dev client imports pages as `/<page>.md` modules; only answer plain fetches.
      const isPageMarkdown =
        /^[\w-]+\.md$/.test(path) &&
        query === undefined &&
        request.headers["sec-fetch-dest"] !== "script";
      if (!isLlms && !isPageMarkdown) return next();
      renderLlmsFiles(srcDir, sidebar)
        .then((files) => {
          const content = files.get(path);
          if (content === undefined) return next();
          response.setHeader(
            "Content-Type",
            `${path.endsWith(".md") ? "text/markdown" : "text/plain"}; charset=utf-8`,
          );
          response.end(content);
        })
        .catch(next);
    });
  },
});
