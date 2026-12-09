import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { cspFromHeaders } from "./csp.js";
import { parsePage, type Page } from "./html.js";
import { parseUrl, safeDecode } from "./url.js";

export type Host = "cloudflare-pages" | "github-pages";

export interface Options {
  /** Folder published as the site (docs/ in the standard). */
  dir: string;
  /** Production origin, e.g. https://www.example.com. Read from index.html's canonical when absent. */
  site?: string;
  /** @id the WebSite node's `creator` must reference (sites made for a client). */
  creator?: string;
  /** Run html-validate on every page (default true). */
  htmlValidate?: boolean;
  /** Globs (relative to dir) of files kept on purpose without references, e.g. vector sources. */
  ignoreUnused?: string[];
  /** Where the site is served; "auto" (default) reads it from the files: a CNAME or .nojekyll means GitHub Pages. */
  host?: Host | "auto";
}

/** The published folder: its files, parsed pages and URL resolution. */
export class Site {
  readonly root: string;
  readonly files: string[];
  readonly pages = new Map<string, Page>();
  readonly origin: string | undefined;
  /** The canonical URL of the home page, as written (https://www.example.com/), when it is an absolute URL. */
  readonly canonical: string | undefined;
  /** The canonical's href when it isn't an absolute URL (reported, and ignored as the site URL). */
  readonly invalidCanonical: string | undefined;
  readonly host: Host;
  /** How the host was chosen, for the report. */
  readonly hostReason: string;

  constructor(readonly options: Options) {
    this.root = path.resolve(options.dir);
    this.files = existsSync(this.root) ? walk(this.root).sort() : [];
    const home = this.has("index.html") ? this.read("index.html") : "";
    const href = /<link\b[^>]*\brel=["']?canonical["']?[^>]*>/i
      .exec(home)?.[0]
      .match(/\bhref=["']?([^"'\s>]+)/i)?.[1];
    const absolute = href !== undefined && /^https?:$/.test(parseUrl(href)?.protocol ?? "");
    this.canonical = absolute ? href : undefined;
    this.invalidCanonical = href !== undefined && !absolute ? href : undefined;
    if (options.site !== undefined && !parseUrl(options.site)) throw new Error(`site is not an absolute URL: ${options.site}`);
    const site = options.site ?? this.canonical;
    this.origin = site ? parseUrl(site)!.origin : undefined;
    if (options.host && options.host !== "auto") {
      this.host = options.host;
      this.hostReason = "set in the workflow";
    } else if (this.has("CNAME") || this.has(".nojekyll")) {
      this.host = "github-pages";
      this.hostReason = `detected from ${this.has("CNAME") ? "CNAME" : ".nojekyll"}`;
    } else {
      this.host = "cloudflare-pages";
      this.hostReason = "no CNAME or .nojekyll";
    }
    for (const file of this.files.filter((f) => f.endsWith(".html"))) {
      this.pages.set(file, parsePage(this.read(file), this.origin));
    }
  }

  /**
   * The Content-Security-Policy that applies to a page: its own <meta http-equiv> if it has one,
   * otherwise the one in _headers on Cloudflare Pages (GitHub Pages doesn't read _headers).
   */
  csp(file: string): string | undefined {
    const meta = this.pages.get(file)?.meta["content-security-policy"];
    if (meta) return meta;
    if (this.host !== "cloudflare-pages" || !this.has("_headers")) return undefined;
    return cspFromHeaders(this.read("_headers"));
  }

  /** True when the CSP of `file` allows this inline script by its SHA-256 hash. */
  allowsScript(file: string, code: string): boolean {
    const scriptSrc = /(?:^|;)\s*script-src\s+([^;]*)/.exec(this.csp(file) ?? "")?.[1] ?? "";
    const hash = createHash("sha256").update(code, "utf8").digest("base64");
    return scriptSrc.includes(`'sha256-${hash}'`);
  }

  has(file: string): boolean {
    return this.files.includes(file);
  }

  abs(file: string): string {
    return path.join(this.root, file);
  }

  read(file: string): string {
    return readFileSync(this.abs(file), "utf8");
  }

  size(file: string): number {
    return statSync(this.abs(file)).size;
  }

  /**
   * The site file a URL points to (relative path, may not exist), or undefined for URLs
   * outside the site (other hosts, mailto:, data:, in-page anchors).
   * `from` is the referring file; null resolves against the site root.
   */
  resolve(url: string, from: string | null): string | undefined {
    const raw = url.trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("?")) return undefined;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) {
      const u = parseUrl(raw.startsWith("//") ? "https:" + raw : raw);
      if (!u || !this.origin || u.origin !== this.origin) return undefined;
      return this.toFile(safeDecode(u.pathname));
    }
    const pathname = safeDecode(raw.split(/[?#]/)[0]!);
    if (pathname.startsWith("/")) return this.toFile(pathname);
    const base = from === null ? "/" : "/" + path.posix.dirname(from) + "/";
    return this.toFile(path.posix.join(base, pathname) + (pathname.endsWith("/") ? "/" : ""));
  }

  private toFile(pathname: string): string {
    let file = path.posix.normalize(pathname).replace(/^\/+/, "");
    if (file === "" || file === "." || pathname.endsWith("/")) file = path.posix.join(file, "index.html");
    else if (!this.has(file) && this.has(path.posix.join(file, "index.html"))) {
      file = path.posix.join(file, "index.html");
    }
    return file;
  }
}

function walk(root: string, dir = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walk(root, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}
