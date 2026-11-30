import type { Report } from "../report.js";
import type { Site } from "../site.js";
import { clean, words, type Page } from "../html.js";
import { imageDims } from "../images.js";
import { parseUrl, safeDecode } from "../url.js";

const META = [
  "og:type", "og:site_name", "og:locale", "og:url", "og:title", "og:description", "og:image",
  "og:image:width", "og:image:height", "og:image:type", "og:image:alt",
  "twitter:card", "twitter:title", "twitter:description", "twitter:image", "twitter:image:alt",
  "theme-color", "author", "apple-mobile-web-app-title",
];

type Node = Record<string, unknown>;

/** An external origin the home page loads, and as what (the CSP directive that governs it depends on it). */
export interface External {
  host: string;
  kind: "script" | "style";
}

/** SEO, images, headings, accessible names and JSON-LD of the home page. Returns external origins it loads. */
export function checkHome(site: Site, report: Report): External[] {
  const F = "index.html";
  const external: External[] = [];
  const add = (host: string | undefined, kind: External["kind"]) => {
    if (host && !external.some((e) => e.host === host && e.kind === kind)) external.push({ host, kind });
  };
  // audit() only calls this when index.html exists
  const p = site.pages.get(F)!;

  if (/data:image/.test(p.source)) report.fail("base64 data:image in the page (move it to assets/images/)", F);

  // --- head ------------------------------------------------------------------
  const canon = site.canonical;
  if (!canon) {
    if (!site.invalidCanonical) report.fail("no <link rel=canonical>", F);
  }
  else {
    const u = new URL(canon);
    const good = u.protocol === "https:" && u.hostname.startsWith("www.") && canon.endsWith("/");
    report.check(good, `canonical ${canon}` + (good ? "" : " (expected https://www.…/)"), "WARN", F);
  }
  const title = clean(p.title);
  report.check(title.length > 0 && title.length <= 65, `<title> ${title.length} chars (max 65)`, "WARN", F);
  const desc = p.meta.description ?? "";
  report.check(desc.length >= 110 && desc.length <= 160, `meta description ${desc.length} chars (aim 120–155)`, "WARN", F);
  const robots = p.meta.robots ?? "";
  report.check(robots.includes("index") && !robots.includes("noindex"), `meta robots '${robots}'`, "WARN", F);
  const missing = META.filter((k) => !p.meta[k]);
  report.check(!missing.length, "Open Graph / Twitter / meta tags" + (missing.length ? ` — missing: ${missing.join(", ")}` : ""), "FAIL", F);
  const ogImage = p.meta["og:image"] ?? "";
  if (ogImage && !ogImage.startsWith("https://")) report.fail(`og:image must be an absolute https URL (${ogImage})`, F);
  if (canon && p.meta["og:url"] && p.meta["og:url"] !== canon) report.warn(`og:url ${p.meta["og:url"]} differs from the canonical`, F);

  const og = "assets/images/og-image.jpg";
  if (site.has(og)) {
    const size = site.size(og);
    const dims = imageDims(site.abs(og));
    const good = size < 300_000 && dims?.[0] === 1200 && dims[1] === 630;
    report.check(good, `og-image.jpg ${dims ? dims.join("×") : "?"} ${Math.round(size / 1024)} KB (need 1200×630, < 300 KB)`, "FAIL", og);
  }

  const rels = new Set(p.links.flatMap((l) => (l.attrs.rel ?? "").split(/\s+/)));
  for (const rel of ["icon", "apple-touch-icon", "manifest"]) if (!rels.has(rel)) report.fail(`no <link rel=${rel}>`, F);

  for (const l of p.links) {
    add(l.attrs.rel === "stylesheet" && /^https?:/.test(l.attrs.href ?? "") ? parseUrl(l.attrs.href!)?.host : undefined, "style");
  }
  for (const s of p.scripts) {
    add(/^https?:/.test(s.attrs.src ?? "") ? parseUrl(s.attrs.src!)?.host : undefined, "script");
  }

  const localCss = p.links.filter((l) => l.attrs.rel === "stylesheet" && !/^https?:/.test(l.attrs.href ?? ""));
  const cssOk = localCss.length > 0 && localCss.every((l) => {
    const file = site.resolve(l.attrs.href ?? "", F);
    return file?.startsWith("assets/css/") && site.has(file);
  });
  report.check(cssOk, "page styles in assets/css/" + (cssOk ? "" : ` — linked: ${localCss.map((l) => l.attrs.href).join(", ") || "none"}`), "FAIL", F);

  const blocking = p.scripts.filter((s) => s.attrs.src && !("defer" in s.attrs) && !("async" in s.attrs) && s.attrs.type !== "module");
  // A tiny local script may block on purpose (e.g. setting a class before first paint).
  const tiny = blocking.filter((s) => {
    const file = site.resolve(s.attrs.src!, F);
    return file && site.has(file) && site.size(file) <= 512;
  });
  const big = blocking.filter((s) => !tiny.includes(s));
  report.check(!big.length, "scripts load with defer/async" + (big.length ? ` — blocking: ${big.map((s) => s.attrs.src).join(", ")}` : ""), "WARN", F);
  if (tiny.length) report.info(`tiny blocking script(s) before first paint (fine if intended): ${tiny.map((s) => s.attrs.src).join(", ")}`, F);
  if (!p.scripts.some((s) => (s.attrs.src ?? "").split("?")[0]!.endsWith("analytics.js"))) {
    report.fail("assets/js/analytics.js not referenced", F);
  }

  checkImages(site, report, p, F);
  checkHeadings(report, p, F, title);
  checkLinks(report, p, F);
  checkJsonLd(site, report, p, F, canon);
  return external;
}

function checkImages(site: Site, report: Report, p: Page, F: string): void {
  const unsized = p.images.filter((i) => !(i.attrs.width && i.attrs.height));
  if (unsized.length) {
    // Not a defect by itself: CSS that fixes the box avoids layout shift too.
    report.info(`${unsized.length} <img> without width/height (fine if CSS sizes them; confirm CLS = 0): ${unsized.slice(0, 5).map((i) => i.attrs.src).join(", ")}`, F, unsized[0]!.line);
  } else if (p.images.length) report.pass("every <img> has width/height");
  for (const i of p.images.filter((i) => !("alt" in i.attrs))) report.fail(`<img> without alt: ${i.attrs.src}`, F, i.line);
  const first = p.images[0];
  if (first) {
    if (first.attrs.loading === "lazy") report.warn(`first image ${first.attrs.src} is lazy (the LCP image must not be)`, F, first.line);
    // Not a defect by itself: the LCP element is often text, which needs no fetchpriority, and the
    // files alone can't tell which element it is. Lighthouse measures it.
    if (!p.images.some((i) => i.attrs.fetchpriority === "high"))
      report.info('no image with fetchpriority="high" (fine if the LCP element is text; if it is an image, mark it; confirm with Lighthouse)', F);
  }
  for (const i of p.images) {
    const file = site.resolve(i.attrs.src ?? "", F);
    if (!file || !site.has(file) || i.attrs.srcset || i.attrs.fetchpriority === "high") continue;
    const size = site.size(file);
    if (size > 120_000) report.warn(`<img> ${file} is ${Math.round(size / 1024)} KB without srcset (add smaller copies)`, F, i.line);
  }
}

function checkHeadings(report: Report, p: Page, F: string, title: string): void {
  const h1 = p.headings.filter((h) => h.level === 1);
  if (h1.length !== 1) report.fail(`${h1.length} <h1> on the page (need exactly one)`, F);
  else {
    const text = clean(h1[0]!.text);
    const shared = [...words(text)].filter((w) => words(title).has(w));
    report.check(
      shared.length > 0,
      `<h1> "${text.slice(0, 70)}"` + (shared.length ? ` shares ${shared.sort().slice(0, 4).join(", ")} with <title>` : " shares no word with <title> (put the service/place in the H1)"),
      "WARN", F,
    );
  }
  const skips: string[] = [];
  let prev = 0;
  for (const h of p.headings) {
    if (prev && h.level > prev + 1) skips.push(`h${prev}→h${h.level} "${clean(h.text).slice(0, 30)}" (line ${h.line})`);
    prev = h.level;
  }
  const empty = p.headings.filter((h) => !clean(h.text)).map((h) => `h${h.level} (line ${h.line})`);
  report.check(
    !skips.length && !empty.length,
    "heading hierarchy" + (skips.length ? ` — skipped levels: ${skips.slice(0, 3).join("; ")}` : "") + (empty.length ? ` — empty: ${empty.join(", ")}` : ""),
    "WARN", F,
  );
  for (const l of p.labelled) {
    const text = clean(l.text);
    if (/[\p{L}\p{N}]/u.test(text) && !l.label.toLowerCase().includes(text.toLowerCase())) {
      report.warn(`aria-label "${l.label.slice(0, 40)}" doesn't contain the visible text "${text.slice(0, 40)}" (screen readers announce something else)`, F, l.line);
    }
  }
}

function checkLinks(report: Report, p: Page, F: string): void {
  for (const a of p.anchors) {
    const emptyAlt = a.images.filter(([, alt]) => alt !== undefined && !alt.trim()).map(([src]) => src);
    if (!emptyAlt.length) continue;
    const named = /[\p{L}\p{N}]/u.test(clean(a.text)) || a.attrs["aria-label"] || a.attrs["aria-labelledby"]
      || a.images.some(([, alt]) => alt?.trim());
    if (a.attrs["aria-hidden"] === "true") {
      report.warn(`alt="" on images inside an aria-hidden link: crawlers get no text (Bing: 'Alt attribute missing'); describe them: ${emptyAlt.join(", ")}`, F, a.line);
    } else if (!named) {
      report.fail(`link whose only content is an image with alt="" (no accessible name): ${emptyAlt.join(", ")}`, F, a.line);
    } else {
      report.info(`alt="" on images next to link text (right for a decorative logo): ${emptyAlt.join(", ")}`, F, a.line);
    }
  }
  const bad = p.anchors.filter((a) => {
    const href = a.attrs.href ?? "";
    return href.startsWith("#") && href.length > 1 && !p.ids.has(safeDecode(href.slice(1)));
  });
  for (const a of bad) report.fail(`in-page anchor ${a.attrs.href} points to no id`, F, a.line);
  if (!bad.length) report.pass("in-page anchors point to existing ids");
}

function checkJsonLd(site: Site, report: Report, p: Page, F: string, canon: string | undefined): void {
  if (!p.jsonld.length) {
    report.fail("no JSON-LD", F);
    return;
  }
  const nodes: Node[] = [];
  for (const block of p.jsonld) {
    try {
      const data: unknown = JSON.parse(block.text);
      // Deeply nested values would overflow the stack of the recursive checks below (and of String()).
      if (limitDepth(data, MAX_JSONLD_DEPTH)) {
        report.warn(`JSON-LD nested deeper than ${MAX_JSONLD_DEPTH} levels: the deeper values are ignored`, F, block.line);
      }
      const graph = isNode(data) && Array.isArray(data["@graph"]) ? data["@graph"] : Array.isArray(data) ? data : [data];
      nodes.push(...graph.filter(isNode));
    } catch (e) {
      report.fail(`JSON-LD doesn't parse: ${(e as Error).message}`, F, block.line);
    }
  }
  if (!nodes.length) return;
  report.pass("JSON-LD types: " + nodes.map((n) => String(n["@type"])).join(", "));
  const noId = nodes.filter((n) => !n["@id"]).map((n) => String(n["@type"]));
  if (noId.length) report.warn(`JSON-LD nodes without @id: ${noId.join(", ")}`, F);

  const ws = nodes.find((n) => n["@type"] === "WebSite");
  if (!ws) report.fail("no WebSite node in the JSON-LD", F);
  else if (canon && ws["@id"] !== canon + "#website") report.warn(`WebSite @id ${String(ws["@id"])} (expected ${canon}#website)`, F);

  const creator = site.options.creator;
  if (creator) {
    const c = ws?.creator;
    const id = isNode(c) ? c["@id"] : undefined;
    report.check(id === creator, `WebSite.creator → ${String(id)} (expected ${creator})`, "FAIL", F);
    const creatorHost = hostOf(creator);
    for (const n of nodes) {
      const same = n.sameAs === undefined ? [] : Array.isArray(n.sameAs) ? n.sameAs : [n.sameAs];
      const bad = same.filter((s): s is string => typeof s === "string" && hostOf(s) === creatorHost);
      if (bad.length) report.fail(`sameAs points to another entity (${bad.join(", ")}); use creator`, F);
    }
  }

  if (nodes.some(hasReview)) {
    report.fail("JSON-LD has Review/aggregateRating: Google ignores or penalizes self-serving reviews on the business's own site", F);
  }

  const main = nodes.find((n) => /#(negocio|org)$/.test(String(n["@id"] ?? "")));
  if (main) {
    const catalog = isNode(main.hasOfferCatalog) ? main.hasOfferCatalog : {};
    const items = Array.isArray(catalog.itemListElement) ? catalog.itemListElement : [];
    const services = items.filter((x) => isNode(x) && isNode(x.itemOffered) && x.itemOffered["@type"] === "Service");
    if (items.length && services.length < items.length) {
      report.warn(`hasOfferCatalog has ${items.length - services.length} item(s) without itemOffered Service (name + description + areaServed)`, F);
    } else if (!items.length && !main.makesOffer) {
      report.info("main entity lists no offers; add Offer → Service nodes if the page lists services", F);
    } else if (services.length) report.pass(`${services.length} Service offers in JSON-LD`);
  }

  const faq = nodes.find((n) => n["@type"] === "FAQPage");
  if (faq) {
    // Compare without whitespace, so tags inside the visible answer don't matter.
    const squash = (s: string) => s.replace(/\s+/g, "");
    // Drop <script>/<style> first: the JSON-LD itself contains every answer.
    const body = p.source.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, " ");
    const visible = squash(decodeEntities(body.replace(/<[^>]+>/g, " ")));
    const questions = Array.isArray(faq.mainEntity) ? faq.mainEntity.filter(isNode) : [];
    const wrong = questions
      .filter((q) => {
        const answer = isNode(q.acceptedAnswer) ? String(q.acceptedAnswer.text ?? "") : "";
        return !visible.includes(squash(answer));
      })
      .map((q) => String(q.name));
    report.check(!wrong.length, "FAQPage answers match the visible text" + (wrong.length ? ` — differ: ${wrong.slice(0, 3).join(" | ")}` : ""), "FAIL", F);
  }
}

/** Real JSON-LD is a few levels deep; this is far above it and far below a stack overflow. */
const MAX_JSONLD_DEPTH = 64;

/**
 * Replaces, in place, every object or array nested deeper than `max` levels with null, without
 * recursion (the input comes from the audited site and can be nested thousands of levels).
 * Returns whether anything was cut.
 */
function limitDepth(root: unknown, max: number): boolean {
  let cut = false;
  const stack: [Record<string, unknown> | unknown[], number][] = [];
  if (typeof root === "object" && root !== null) stack.push([root as Record<string, unknown>, 1]);
  while (stack.length) {
    const [container, depth] = stack.pop()!;
    for (const key of Object.keys(container)) {
      const value = (container as Record<string, unknown>)[key];
      if (typeof value !== "object" || value === null) continue;
      if (depth >= max) {
        (container as Record<string, unknown>)[key] = null;
        cut = true;
      } else stack.push([value as Record<string, unknown>, depth + 1]);
    }
  }
  return cut;
}

function isNode(x: unknown): x is Node {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function hasReview(o: unknown): boolean {
  if (Array.isArray(o)) return o.some(hasReview);
  if (!isNode(o)) return false;
  if (o["@type"] === "Review" || o["@type"] === "AggregateRating" || "aggregateRating" in o || "review" in o) return true;
  return Object.values(o).some(hasReview);
}

function hostOf(url: string): string | undefined {
  return parseUrl(url)?.hostname.replace(/^www\./, "");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (match, n) => fromCodePoint(Number(n), match))
    .replace(/&#x([0-9a-f]+);/gi, (match, n) => fromCodePoint(parseInt(n, 16), match))
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** The character for a numeric entity, or the entity as written when it is past U+10FFFF (as browsers keep it). */
function fromCodePoint(code: number, entity: string): string {
  return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
}
