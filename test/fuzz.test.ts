// Property-based tests (fuzzing) with fast-check: arbitrary HTML, URLs and JSON thrown at the
// parsers and checks, which read files from sites Prumo doesn't control. The properties are what
// must hold for any input: no crash, and results that stay inside the site.
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { clean, escapeRegExp, parsePage, words } from "../src/html.js";
import { Site } from "../src/site.js";

const FIXTURE = path.join(import.meta.dirname, "fixtures/good/docs");
const temps: string[] = [];
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});

function copyFixture(): string {
  const tmp = mkdtempSync(path.join(tmpdir(), "prumo-fuzz-"));
  temps.push(tmp);
  const dir = path.join(tmp, "docs");
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}

/** Text with the kinds of HTML entities the FAQ check decodes, valid or not. */
const entityText = fc
  .array(fc.oneof(fc.string(), fc.constantFrom("&#39;", "&#x20;", "&#99999999;", "&#x110000;", "&#xD800;", "&nbsp;", "&amp;", "&lt;b&gt;", "&#0;")), { maxLength: 8 })
  .map((parts) => parts.join(""));

/**
 * JSON-LD with the node types the checks act on (WebSite, FAQPage, the main entity with offers),
 * filled with arbitrary values: fc.json() alone would almost never produce "@type": "FAQPage".
 */
const jsonld = fc
  .record({
    website: fc.record({ "@type": fc.constant("WebSite"), "@id": fc.oneof(fc.webUrl(), fc.string()), creator: fc.anything() }, { requiredKeys: ["@type"] }),
    faq: fc.record({
      "@type": fc.constant("FAQPage"),
      mainEntity: fc.oneof(
        fc.array(fc.record({ "@type": fc.constant("Question"), name: entityText, acceptedAnswer: fc.oneof(fc.record({ text: entityText }), fc.anything()) })),
        fc.anything(),
      ),
    }),
    org: fc.record({ "@type": fc.constant("Organization"), "@id": fc.constant("https://www.example.com/#org"), sameAs: fc.anything(), hasOfferCatalog: fc.anything(), makesOffer: fc.anything() }, { requiredKeys: ["@type", "@id"] }),
  })
  .map(({ website, faq, org }) => `<script type="application/ld+json">${JSON.stringify({ "@graph": [website, faq, org] })}</script>`);

/** JSON-LD with one value nested thousands of levels deep, in a property, @type or @id. */
const deepJsonld = fc
  .record({ depth: fc.integer({ min: 100, max: 20_000 }), open: fc.constantFrom("[", '{"a":'), where: fc.constantFrom("extra", "@type", "@id") })
  .map(({ depth, open, where }) => {
    const close = open === "[" ? "]" : "}";
    const value = open.repeat(depth) + (open === "[" ? "" : "1") + close.repeat(depth);
    return `<script type="application/ld+json">{"@graph":[{"@type":"Thing","@id":"https://www.example.com/#x","${where}":${value}}]}</script>`;
  });

/** HTML-like text: tags, attributes, entities, comments and scripts in random order. */
const htmlish = fc
  .array(
    fc.oneof(
      fc.string(),
      fc.constantFrom("<", ">", "</", "/>", "<!--", "-->", "&amp;", "&#x1F600;", "&#99999999;", "\n", '"', "'", "="),
      entityText,
      fc.tuple(fc.constantFrom("a", "img", "h1", "h3", "h7", "script", "style", "link", "meta", "title", "svg", "use"), fc.string())
        .map(([tag, attr]) => `<${tag} href="${attr}" src='${attr}' srcset="${attr} 2x" aria-label="${attr}" id=${attr}>`),
      fc.json().map((j) => `<script type="application/ld+json">${j}</script>`),
      jsonld,
      deepJsonld,
    ),
    { maxLength: 40 },
  )
  .map((parts) => parts.join(""));

describe("fuzzing: HTML parsing", () => {
  it("parses any text without throwing, with sane headings and lines", async () => {
    await fc.assert(
      fc.property(fc.oneof(fc.string(), htmlish), (source) => {
        const page = parsePage(source, "https://www.example.com");
        const lines = source.split("\n").length;
        for (const h of page.headings) expect(h.level).toBeGreaterThanOrEqual(1), expect(h.level).toBeLessThanOrEqual(6);
        for (const r of page.refs) expect(r.line).toBeGreaterThanOrEqual(1), expect(r.line).toBeLessThanOrEqual(lines);
      }),
      { numRuns: 2000 },
    );
  });

  it("clean() is idempotent and trims", async () => {
    await fc.assert(
      fc.property(fc.string(), (s) => {
        const c = clean(s);
        expect(clean(c)).toBe(c);
        expect(c).toBe(c.trim());
      }),
    );
  });

  it("words() only returns lowercase ASCII words of 4+ letters", async () => {
    await fc.assert(fc.property(fc.string(), (s) => {
      for (const w of words(s)) expect(w).toMatch(/^[a-z]{4,}$/);
    }));
  });

  it("escapeRegExp() makes any text match itself literally", async () => {
    await fc.assert(fc.property(fc.string(), (s) => {
      expect(new RegExp(`^${escapeRegExp(s)}$`).test(s)).toBe(true);
    }));
  });
});

describe("fuzzing: URL resolution", () => {
  const site = new Site({ dir: FIXTURE });
  const urlish = fc.oneof(
    fc.string(),
    fc.webUrl(),
    fc.webPath(),
    fc.array(fc.constantFrom("..", ".", "", "a", "%2e%2e", "%2F", "index.html", "?q", "#x"), { maxLength: 8 }).map((p) => p.join("/")),
  );

  it("never throws, and never resolves outside the site folder", async () => {
    await fc.assert(
      fc.property(urlish, fc.constantFrom(null, "index.html", "privacy/index.html", "a/b/c.html"), (url, from) => {
        const file = site.resolve(url, from);
        if (file === undefined) return;
        expect(file.startsWith("/")).toBe(false);
        expect(file.split("/")).not.toContain("..");
      }),
      { numRuns: 3000 },
    );
  });
});

describe("fuzzing: whole audit", () => {
  it("reports, never throws, whatever the home page and its JSON-LD contain", async () => {
    await fc.assert(
      fc.property(htmlish, fc.oneof(fc.webUrl(), fc.string()), async (body, canonical) => {
        const dir = copyFixture();
        writeFileSync(
          path.join(dir, "index.html"),
          `<!DOCTYPE html><html lang="en"><head><link rel="canonical" href="${canonical.replace(/"/g, "")}"></head><body>${body}</body></html>`,
        );
        const report = await audit({ dir, htmlValidate: false });
        expect(report.results.length).toBeGreaterThan(0);
      }),
      { numRuns: 300 },
    );
  });
});
