/**
 * Content-Security-Policy sources, compared by host, never as substrings of the policy: a policy
 * that lists `evil-example.com` must not pass for `example.com`.
 */

/** Directive name → its sources. The first occurrence of a directive wins, as in browsers. */
export function directives(csp: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of csp.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), sources);
  }
  return out;
}

/**
 * True when the CSP lets `host` load: in `directive` (falling back to default-src, as browsers do),
 * or in any directive when none is given.
 */
export function allowsHost(csp: string, host: string, directive?: string): boolean {
  const all = directives(csp);
  const lists = directive ? [all.get(directive) ?? all.get("default-src") ?? []] : [...all.values()];
  return lists.some((sources) => sources.some((source) => sourceAllows(source, host.toLowerCase())));
}

/** One source expression against a host: `*`, a scheme (`https:`), a host or a `*.` wildcard. */
function sourceAllows(source: string, host: string): boolean {
  const s = source.toLowerCase();
  if (s.startsWith("'")) return false; // keywords and hashes: 'self', 'none', 'sha256-…'
  if (s === "*" || s === "https:" || s === "http:") return true;
  const name = sourceHost(s);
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
