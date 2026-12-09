import path from "node:path";
import { allowsHost, cspFromHeaders, SCRIPT_DIRECTIVES, strictDynamic, STYLE_DIRECTIVES } from "../csp.js";
import type { Page } from "../html.js";
import type { Report } from "../report.js";
import type { Site } from "../site.js";
import { imageDims } from "../images.js";
import { parseUrl } from "../url.js";

const REQUIRED = [
  "index.html", "404.html", "robots.txt", "sitemap.xml", "llms.txt", "favicon.ico",
  "assets/images/og-image.jpg", "assets/js/analytics.js",
  "assets/images/icons/manifest.webmanifest", "assets/images/icons/apple-touch-icon.png",
  "assets/images/icons/icon-192.png", "assets/images/icons/icon-512.png",
  "assets/images/icons/icon-maskable-512.png", "assets/images/icons/favicon-96x96.png",
  "assets/images/screenshots/wide.jpg", "assets/images/screenshots/mobile.jpg",
];

/** Required files, and the files each host reads. */
export function checkStructure(site: Site, report: Report): void {
  report.info(`host: ${site.host} (${site.hostReason})`);
  report.check(path.basename(site.root) === "docs", `site published from docs/ (checked folder: ${path.basename(site.root)}/)`);
  const required = [...REQUIRED, ...(site.host === "cloudflare-pages" ? ["_headers"] : ["CNAME", ".nojekyll"])];
  const missing = required.filter((f) => !site.has(f));
  report.check(!missing.length, "required files" + (missing.length ? ` — missing: ${missing.join(", ")}` : ""));
  if (!site.has("assets/images/icons/favicon.svg") && !site.has("assets/images/icons/favicon.png")) {
    report.warn("no assets/images/icons/favicon.svg (or favicon.png) source icon");
  }

  if (site.host === "cloudflare-pages") {
    for (const f of ["CNAME", ".nojekyll"]) {
      if (site.has(f)) report.warn(`${f} is read only by GitHub Pages (remove it, or set host: github-pages)`, f);
    }
    return;
  }

  // GitHub Pages
  if (site.has("CNAME")) {
    const cname = site.read("CNAME").trim();
    const host = site.canonical ? new URL(site.canonical).host : undefined;
    report.check(!host || cname === host, `CNAME ${cname}` + (host && cname !== host ? ` differs from the canonical host ${host}` : ""), "FAIL", "CNAME");
  }
  // Without .nojekyll, Jekyll drops files and folders starting with _ or . (e.g. .well-known/).
  const hidden = site.files.filter((f) => f.split("/").some((part) => part.startsWith("_") || (part.startsWith(".") && part !== ".nojekyll")));
  if (hidden.length && !site.has(".nojekyll")) {
    report.fail(`without .nojekyll, GitHub Pages doesn't publish ${hidden.slice(0, 3).join(", ")}`);
  }
  if (site.has("_headers")) {
    report.warn("_headers is read only by Cloudflare Pages (remove it, or set host: cloudflare-pages)", "_headers");
  }
}

/** 404 page: noindex and root-absolute paths (it is served at any depth). */
export function check404(site: Site, report: Report): void {
  const F = "404.html";
  const p = site.pages.get(F);
  if (!p) return;
  report.check((p.meta.robots ?? "").includes("noindex"), "404.html has robots noindex", "FAIL", F);
  for (const l of p.links) {
    const href = l.attrs.href ?? "";
    if (href && !href.startsWith("/") && !/^https?:/.test(href)) {
      report.warn(`relative path ${href} in 404.html (use a root-absolute path)`, F, l.line);
    }
  }
}

/** Security headers in _headers. */
export function checkHeaders(site: Site, report: Report): void {
  const F = "_headers";
  if (site.host !== "cloudflare-pages") {
    // GitHub Pages sends no custom headers; a <meta> CSP is the only option there.
    if (site.host === "github-pages" && !site.pages.get("index.html")?.meta["content-security-policy"]) {
      report.info("no CSP: GitHub Pages can't send custom headers; add <meta http-equiv=\"Content-Security-Policy\"> to the pages if you want one");
    }
    return;
  }
  if (!site.has(F)) return; // reported as a missing required file
  const text = site.read(F);
  const csp = cspFromHeaders(text);
  if (!csp) report.fail("_headers has no Content-Security-Policy", F);
  else {
    report.check(!/unsafe-inline|unsafe-eval/.test(csp), "CSP without unsafe-inline/unsafe-eval", "FAIL", F);
    for (const d of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'"]) {
      if (!csp.includes(d)) report.warn(`CSP lacks ${d}`, F);
    }
  }
  for (const h of ["Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy"]) {
    if (!text.includes(h)) report.fail(`_headers lacks ${h}`, F);
  }
  if (/^\s*Strict-Transport-Security:.*preload/m.test(text)) report.fail("HSTS has preload (the standard uses no preload)", F);
  if (text.includes("interest-cohort")) report.warn("Permissions-Policy has the obsolete interest-cohort", F);
  if (!text.includes(":project.pages.dev")) report.fail("_headers lacks the *.pages.dev noindex rules", F);
}

/** An external origin a page loads, and as what (the CSP directive that governs it depends on it). */
interface External {
  host: string;
  kind: "script" | "style";
}

/** External origins of a page's stylesheets and scripts, each once. */
function externalLoads(page: Page): External[] {
  const out: External[] = [];
  const add = (url: string | undefined, kind: External["kind"]) => {
    const host = /^https?:/.test(url ?? "") ? parseUrl(url!)?.host : undefined;
    if (host && !out.some((e) => e.host === host && e.kind === kind)) out.push({ host, kind });
  };
  for (const l of page.links) if (l.attrs.rel === "stylesheet") add(l.attrs.href, "style");
  for (const s of page.scripts) add(s.attrs.src, "script");
  return out;
}

/**
 * External stylesheets and scripts of every page against the CSP that applies to that page: its
 * <meta> CSP (any host) or _headers (Cloudflare Pages). A page with no CSP loads anything.
 * One finding per policy and origin, naming the first page that needs it.
 */
export function checkCspOrigins(site: Site, report: Report): void {
  const self = site.origin ? parseUrl(site.origin)?.hostname : undefined;
  const found = new Map<string, { where: string; csp: string; host: string; kind: External["kind"]; pages: string[] }>();
  for (const [file, page] of site.pages) {
    const csp = site.csp(file);
    if (!csp) continue;
    const where = page.meta["content-security-policy"] ? file : "_headers";
    for (const { host, kind } of externalLoads(page)) {
      const chain = kind === "script" ? SCRIPT_DIRECTIVES : STYLE_DIRECTIVES;
      if (allowsHost(csp, host, chain, self)) continue;
      const key = `${where} ${kind} ${host}`;
      const entry = found.get(key) ?? { where, csp, host, kind, pages: [] };
      entry.pages.push(file);
      found.set(key, entry);
    }
  }
  for (const { where, csp, host, kind, pages } of found.values()) {
    const by = pages[0] + (pages.length > 1 ? ` and ${pages.length - 1} other page${pages.length > 2 ? "s" : ""}` : "");
    if (kind === "script" && strictDynamic(csp, SCRIPT_DIRECTIVES)) {
      report.fail(`external script from ${host} used by ${by}: the CSP has 'strict-dynamic', so it loads only with a nonce or hash`, where);
    }
    else report.fail(`external origin ${host} used by ${by} but not in the CSP`, where);
  }
}

/** Web manifest fields, icons and screenshots (files exist with the declared sizes). */
export function checkManifest(site: Site, report: Report): void {
  const F = "assets/images/icons/manifest.webmanifest";
  if (!site.has(F)) return;
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(site.read(F));
  } catch (e) {
    report.fail(`manifest doesn't parse: ${(e as Error).message}`, F);
    return;
  }
  for (const k of ["name", "short_name", "lang", "start_url", "theme_color", "background_color", "icons"]) {
    if (!m[k]) report.fail(`manifest lacks ${k}`, F);
  }
  const list = (k: string) => (Array.isArray(m[k]) ? (m[k] as Record<string, unknown>[]) : []);
  const shots = list("screenshots");
  const wide = shots.filter((s) => s.form_factor === "wide");
  report.check(shots.length >= 2 && wide.length > 0, `manifest screenshots (${shots.length}, wide: ${wide.length}; need a wide and a mobile one)`, "FAIL", F);
  for (const item of [...list("icons"), ...shots]) {
    const src = String(item.src ?? "");
    const file = site.resolve(src, F);
    if (!file || !site.has(file) || typeof item.sizes !== "string") continue; // missing files: references check
    const dims = imageDims(site.abs(file));
    const want = item.sizes.split("x").map(Number);
    if (dims && (dims[0] !== want[0] || dims[1] !== want[1])) {
      report.fail(`${src} is ${dims.join("x")}, the manifest says ${item.sizes}`, F);
    }
  }
}

/** robots.txt, sitemap.xml, llms.txt, analytics.js and a repo copy of security.txt. */
export function checkTextFiles(site: Site, report: Report): void {
  const canon = site.canonical;
  if (site.has("robots.txt")) {
    const t = site.read("robots.txt");
    if (canon && !t.includes(`Sitemap: ${canon}sitemap.xml`)) report.fail("robots.txt lacks 'Sitemap: <canonical>sitemap.xml'", "robots.txt");
    if (/^Disallow:\s*\/\s*$/m.test(t)) report.fail("robots.txt disallows everything", "robots.txt");
  }
  if (site.has("sitemap.xml")) {
    const t = site.read("sitemap.xml");
    const locs = [...t.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
    if (canon && !locs.includes(canon)) report.fail("sitemap.xml lacks the canonical URL", "sitemap.xml");
    const lastmod = /<lastmod>([^<]+)<\/lastmod>/.exec(t)?.[1];
    report.check(!!lastmod, `sitemap lastmod ${lastmod ?? "missing"}`, "WARN", "sitemap.xml");
  }
  if (site.has("llms.txt")) {
    const t = site.read("llms.txt");
    if (!t.startsWith("# ")) report.fail("llms.txt must start with '# Name'", "llms.txt");
    if (!/\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(t)) report.fail("llms.txt has no Markdown links ([name](url)); Lighthouse fails it", "llms.txt");
    const creator = site.options.creator;
    if (creator) {
      const host = parseUrl(creator)?.hostname.replace(/^www\./, "");
      if (host && !t.includes(host)) report.warn(`llms.txt doesn't credit the creator (${host})`, "llms.txt");
    }
  }
  const A = "assets/js/analytics.js";
  if (site.has(A)) {
    const a = site.read(A);
    if (a.includes("{{") || /["']CF_[A-Z_]*TOKEN|TOKEN}}/.test(a)) report.fail("analytics.js still has a placeholder token", A);
    // the GA4 host as a whole name, however the URL is built: lookalikes (evilwww…, …com.evil.example)
    // don't count; a comment naming it does, which only turns on more checks
    if (/(?<![\w.-])www\.googletagmanager\.com(?![\w-]|\.[a-z])/i.test(a)) {
      // GA4 sets cookies: LGPD needs consent before loading it.
      const home = site.pages.get("index.html");
      if (home && !home.ids.has("consent")) report.fail("analytics.js loads Google Analytics but index.html has no consent banner (#consent)", "index.html");
      if (!site.has("privacy/index.html")) report.fail("analytics.js loads Google Analytics but there is no privacy page (privacy/index.html)", A);
      if (site.host === "cloudflare-pages" && site.has("_headers")) {
        const csp = cspFromHeaders(site.read("_headers")) ?? "";
        // gtag.js is a <script> analytics.js inserts: under 'strict-dynamic' a trusted script may load it
        if (strictDynamic(csp, SCRIPT_DIRECTIVES)) {
          report.info("the CSP uses 'strict-dynamic': GA4 loads if analytics.js is trusted (nonce or hash), not by host", "_headers");
        }
        else if (!allowsHost(csp, "www.googletagmanager.com", SCRIPT_DIRECTIVES)) {
          report.fail("analytics.js loads Google Analytics but the CSP in _headers doesn't allow www.googletagmanager.com", "_headers");
        }
      }
    }
    if (canon && !a.includes(new URL(canon).host)) report.warn("analytics.js hostname check doesn't match the canonical host", A);
  }
  const S = ".well-known/security.txt";
  if (!site.has(S) && site.host === "github-pages") {
    report.warn("no .well-known/security.txt (RFC 9116); on GitHub Pages it has to be in the repo");
  }
  if (site.has(S)) {
    if (site.host === "cloudflare-pages") {
      report.warn("security.txt in the repo: on Cloudflare the standard configures it in Security Settings (remove this copy)", S);
    }
    const exp = /Expires:\s*(\S+)/.exec(site.read(S))?.[1];
    if (exp) {
      const days = Math.floor((Date.parse(exp) - Date.now()) / 86_400_000);
      report.add(days < 0 ? "FAIL" : days < 60 ? "WARN" : "PASS", `security.txt expires in ${days} days`, days < 60 ? S : undefined);
    }
  }
}
