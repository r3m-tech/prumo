import { Parser } from "htmlparser2";

export type Attrs = Record<string, string>;

export interface Element {
  tag: string;
  attrs: Attrs;
  line: number;
}

export interface Script extends Element {
  text: string;
}

export interface Heading {
  level: number;
  text: string;
  line: number;
}

export interface Labelled {
  tag: string;
  label: string;
  text: string;
  line: number;
}

export interface Anchor {
  attrs: Attrs;
  text: string;
  /** [src, alt] of the images inside the link; alt is undefined when the attribute is missing. */
  images: [string, string | undefined][];
  line: number;
}

export interface Ref {
  url: string;
  line: number;
}

export interface Page {
  source: string;
  title: string;
  /** name/property/http-equiv (lowercase) → content */
  meta: Record<string, string>;
  links: Element[];
  scripts: Script[];
  images: Element[];
  headings: Heading[];
  labelled: Labelled[];
  anchors: Anchor[];
  ids: Set<string>;
  /** Every URL the page loads or links to, with JSON-LD URLs on the site's own host. */
  refs: Ref[];
  /** Inline CSS/JS the CSP would block. */
  inline: { what: string; line: number; code?: string }[];
  jsonld: { text: string; line: number }[];
}

const VOID = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr",
]);
const SKIP_TEXT = new Set(["script", "style", "svg", "template"]);
const LANDMARKS = new Set(["nav", "section", "aside", "main", "header", "footer", "form", "dialog"]);
const URL_ATTRS = new Set(["href", "xlink:href", "src", "poster", "action", "data"]);

/** Parses an HTML page into the parts the checks need. `site` is the canonical origin (https://www.example.com). */
export function parsePage(source: string, site?: string): Page {
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === "\n") lineStarts.push(i + 1);
  const lineAt = (index: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };

  const page: Page = {
    source, title: "", meta: {}, links: [], scripts: [], images: [], headings: [], labelled: [],
    anchors: [], ids: new Set(), refs: [], inline: [], jsonld: [],
  };

  // Open elements, each with the text collectors it feeds.
  const stack: { tag: string; heading?: Heading; labelled?: Labelled; skip: boolean }[] = [];
  let script: Script | undefined;
  let anchor: Anchor | undefined;
  let inTitle = false;
  let skipDepth = 0;

  const parser: Parser = new Parser(
    {
      onopentag(tag, attrs) {
        const line = lineAt(parser.startIndex);
        const el: Element = { tag, attrs, line };
        if (attrs.id) page.ids.add(attrs.id);

        for (const [name, value] of Object.entries(attrs)) {
          if (URL_ATTRS.has(name) && !(tag === "meta" && name === "data")) page.refs.push({ url: value, line });
          else if (name === "srcset" || name === "imagesrcset") {
            for (const part of value.split(",")) {
              const url = part.trim().split(/\s+/)[0];
              if (url) page.refs.push({ url, line });
            }
          } else if (name.startsWith("on")) page.inline.push({ what: `${name}= handler on <${tag}>`, line });
          else if (name === "style") page.inline.push({ what: `style= attribute on <${tag}>`, line });
        }

        switch (tag) {
          case "meta": {
            const key = attrs.name ?? attrs.property ?? attrs["http-equiv"];
            if (key) page.meta[key.toLowerCase()] = attrs.content ?? "";
            if (site && attrs.content?.startsWith(site + "/")) page.refs.push({ url: attrs.content, line });
            break;
          }
          case "link":
            page.links.push(el);
            break;
          case "style":
            page.inline.push({ what: "<style> block", line });
            break;
          case "script":
            script = { ...el, text: "" };
            break;
          case "img":
            page.images.push(el);
            anchor?.images.push([attrs.src ?? "?", attrs.alt]);
            break;
          case "title":
            inTitle = true;
            break;
          case "a":
            anchor = { attrs, text: "", images: [], line };
            page.anchors.push(anchor);
            break;
        }

        if (VOID.has(tag)) return;
        const entry: (typeof stack)[number] = { tag, skip: SKIP_TEXT.has(tag) };
        const h = /^h([1-6])$/.exec(tag);
        if (h) {
          entry.heading = { level: Number(h[1]), text: "", line };
          page.headings.push(entry.heading);
        } else if (attrs["aria-label"] && !LANDMARKS.has(tag)) {
          entry.labelled = { tag, label: attrs["aria-label"], text: "", line };
          page.labelled.push(entry.labelled);
        }
        if (entry.skip) skipDepth++;
        stack.push(entry);
      },

      ontext(text) {
        if (script) script.text += text;
        if (inTitle) page.title += text;
        if (skipDepth) return;
        if (anchor) anchor.text += text;
        for (const e of stack) {
          if (e.heading) e.heading.text += text;
          if (e.labelled) e.labelled.text += text;
        }
      },

      onclosetag(tag) {
        if (tag === "script" && script) {
          page.scripts.push(script);
          if (script.attrs.type === "application/ld+json") {
            page.jsonld.push({ text: script.text, line: script.line });
          } else if (!("src" in script.attrs) && script.text.trim()) {
            page.inline.push({ what: "<script> with code", line: script.line, code: script.text });
          }
          script = undefined;
        } else if (tag === "title") inTitle = false;
        else if (tag === "a") anchor = undefined;
        if (VOID.has(tag)) return;
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i]!.tag === tag) {
            for (const e of stack.slice(i)) if (e.skip) skipDepth--;
            stack.length = i;
            return;
          }
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(source);
  parser.end();

  if (site) {
    for (const block of page.jsonld) {
      for (const m of block.text.matchAll(new RegExp(`"(${escapeRegExp(site)}/[^"#]*)`, "g"))) {
        page.refs.push({ url: m[1]!, line: block.line });
      }
    }
  }
  return page;
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Collapses whitespace. */
export function clean(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Lowercase words of 4+ letters without accents, for loose keyword comparison. */
export function words(s: string): Set<string> {
  const plain = s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  return new Set(plain.match(/[a-z]{4,}/g) ?? []);
}
