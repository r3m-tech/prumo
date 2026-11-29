import path from "node:path";
import type { Report } from "../report.js";
import type { Site } from "../site.js";
import { safeDecode } from "../url.js";

/** Files nothing links to on purpose. */
const NOT_REFERENCED = [
  "_headers", // read by Cloudflare Pages
  "_redirects",
  "404.html", // served by Cloudflare Pages for missing paths
  "robots.txt",
  "sitemap.xml", // linked from robots.txt, checked below anyway
  "llms.txt",
  "favicon.ico", // browsers request /favicon.ico directly
  "CNAME", // GitHub Pages settings, checked by the host rules
  ".nojekyll",
  ".well-known/**",
];

/**
 * Local references resolve, every file is used, every page is in the sitemap,
 * and no page has inline CSS/JS (the CSP would block it in production).
 */
export function checkReferences(site: Site, report: Report): void {
  const used = new Set<string>();
  const before = report.count("FAIL");

  const ref = (from: string, line: number | undefined, url: string, base: string | null = from) => {
    const file = site.resolve(url, base);
    if (file === undefined) return;
    if (!site.has(file)) {
      report.fail(`broken reference ${url}`, from, line);
      return;
    }
    used.add(file);
    // An #id into an SVG (an icon sprite) must exist in that SVG.
    const fragment = url.split("#")[1];
    if (fragment && file.endsWith(".svg") && !new RegExp(`\\bid=["']${escape(safeDecode(fragment))}["']`).test(site.read(file))) {
      report.fail(`broken reference ${url}: no id="${fragment}" in ${file}`, from, line);
    }
  };

  for (const [file, page] of site.pages) {
    for (const r of page.refs) ref(file, r.line, r.url);
    const csp = site.csp(file) !== undefined;
    for (const i of page.inline) {
      if (i.code !== undefined && site.allowsScript(file, i.code)) continue; // allowed by its hash
      if (csp) report.fail(`inline code (${i.what}) blocked by the CSP: move it to a file, or allow a script by its sha256`, file, i.line);
      // No CSP applies (GitHub Pages without a <meta> CSP): it runs, but would break under one.
      else report.warn(`inline code (${i.what}): runs only because no CSP applies here; move it to a file`, file, i.line);
    }
  }

  for (const css of site.files.filter((f) => f.endsWith(".css"))) {
    const text = site.read(css);
    for (const m of text.matchAll(/url\(\s*['"]?([^'")]+)/g)) {
      ref(css, lineOf(text, m.index), m[1]!);
    }
  }

  for (const manifest of site.files.filter((f) => f.endsWith(".webmanifest"))) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(site.read(manifest));
    } catch {
      continue; // reported by the manifest check
    }
    for (const key of ["icons", "screenshots", "shortcuts"]) {
      const items = Array.isArray(data[key]) ? (data[key] as Record<string, unknown>[]) : [];
      for (const item of items) {
        for (const k of ["src", "url"]) if (typeof item[k] === "string") ref(manifest, undefined, item[k] as string);
        const icons = Array.isArray(item.icons) ? (item.icons as Record<string, unknown>[]) : [];
        for (const icon of icons) if (typeof icon.src === "string") ref(manifest, undefined, icon.src);
      }
    }
  }

  const listed = new Set<string>();
  if (site.has("sitemap.xml")) {
    const text = site.read("sitemap.xml");
    for (const m of text.matchAll(/<(?:image:)?loc>\s*([^<\s]+)\s*</g)) {
      const url = m[1]!;
      const line = lineOf(text, m.index);
      if (!site.origin || !url.startsWith(site.origin + "/")) {
        report.fail(`URL outside ${site.origin ?? "the site"}: ${url}`, "sitemap.xml", line);
        continue;
      }
      ref("sitemap.xml", line, url, null);
      // an absolute URL on the site's own origin always resolves to a file path
      listed.add(site.resolve(url, null)!);
    }
  }

  for (const name of ["robots.txt", "llms.txt"]) {
    if (!site.has(name) || !site.origin) continue;
    site.read(name).split("\n").forEach((line, i) => {
      for (const m of line.matchAll(new RegExp(escape(site.origin!) + "/[^\\s)>\\]]*", "g"))) {
        ref(name, i + 1, m[0].replace(/[.,;]+$/, ""), null);
      }
    });
  }

  for (const file of site.pages.keys()) {
    if (file !== "404.html" && !listed.has(file) && site.has("sitemap.xml")) {
      report.fail("page is not in sitemap.xml", file);
    }
  }

  const ignore = [...NOT_REFERENCED, ...(site.options.ignoreUnused ?? [])];
  for (const file of site.files) {
    if (used.has(file) || site.pages.has(file) || ignore.some((g) => path.posix.matchesGlob(file, g))) continue;
    report.fail("file not referenced by any page, stylesheet or manifest (or add it to ignore-unused)", file);
  }

  if (report.count("FAIL") === before) {
    report.pass(`${site.files.length} files, ${site.pages.size} pages: no broken references, unused files or inline code`);
  }
}

function lineOf(text: string, index: number): number {
  let n = 1;
  for (let i = 0; i < index; i++) if (text[i] === "\n") n++;
  return n;
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
