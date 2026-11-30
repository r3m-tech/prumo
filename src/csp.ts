/**
 * Content-Security-Policy sources, compared by host, never as substrings of the policy: a policy
 * that lists `evil-example.com` must not pass for `example.com`. A load is checked against the
 * directive the browser uses for it, following the same fallbacks.
 */

/** Directives a browser consults for a <script src>, in order: the first one present applies. */
export const SCRIPT_DIRECTIVES = ["script-src-elem", "script-src", "default-src"];
/** Directives a browser consults for a <link rel=stylesheet>, in order. */
export const STYLE_DIRECTIVES = ["style-src-elem", "style-src", "default-src"];

/** Directive name → its sources. The first occurrence of a directive wins, as in browsers. */
export function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), sources);
  }
  return out;
}

/** The sources of the first directive of `chain` the policy has (none: the load isn't restricted). */
export function effectiveSources(csp: string, chain: string[]): string[] | undefined {
  const all = directives(csp);
  for (const name of chain) {
    const sources = all.get(name);
    if (sources) return sources.map((s) => s.toLowerCase());
  }
  return undefined;
}

/** True when the effective directive has 'strict-dynamic': browsers then ignore its host sources. */
export function strictDynamic(csp: string, chain: string[]): boolean {
  return effectiveSources(csp, chain)?.includes("'strict-dynamic'") ?? false;
}

/**
 * True when the CSP lets a resource from `host` (a hostname; a port is ignored) load through the
 * directives in `chain`. `self` is the site's own hostname, which 'self' allows.
 */
export function allowsHost(csp: string, host: string, chain: string[], self?: string): boolean {
  const sources = effectiveSources(csp, chain);
  if (!sources) return true; // no directive in the chain restricts it
  if (sources.includes("'strict-dynamic'")) return false; // host sources don't count
  const name = withoutPort(host.toLowerCase());
  if (self && name === withoutPort(self.toLowerCase()) && sources.includes("'self'")) return true;
  return sources.some((source) => sourceAllows(source, name));
}

/**
 * The Content-Security-Policy of a Cloudflare Pages `_headers` file: the one under `/*` (every
 * page), else the first one. Header names are case-insensitive.
 */
export function cspFromHeaders(text: string): string | undefined {
  let path = "";
  let first: string | undefined;
  for (const line of text.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      path = line.trim();
      continue;
    }
    const header = /^\s+content-security-policy:\s*(.+?)\s*$/i.exec(line);
    if (!header) continue;
    if (path === "/*") return header[1];
    first ??= header[1];
  }
  return first;
}

/** One source expression against a hostname: `*`, a scheme (`https:`), a host or a `*.` wildcard. */
function sourceAllows(source: string, host: string): boolean {
  if (source.startsWith("'")) return false; // keywords and hashes: 'self', 'none', 'sha256-…'
  if (source === "*" || source === "https:" || source === "http:") return true;
  const name = sourceHost(source);
  if (name.startsWith("*.")) return host.endsWith(name.slice(1));
  return host === name;
}

/** The host of a source expression, without scheme, port or path. */
function sourceHost(source: string): string {
  const scheme = source.indexOf("://");
  const rest = scheme >= 0 ? source.slice(scheme + 3) : source;
  const end = [rest.indexOf(":"), rest.indexOf("/")].filter((i) => i >= 0);
  return end.length ? rest.slice(0, Math.min(...end)) : rest;
}

function withoutPort(host: string): string {
  const colon = host.indexOf(":");
  return colon >= 0 ? host.slice(0, colon) : host;
}
