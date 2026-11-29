// URL helpers that never throw: sites under check are written by others, and one malformed href
// ("100%", "http://[", a canonical that isn't a URL) must become a finding, not a crash.

/** decodeURIComponent, or the text as it is when it has a malformed % escape. */
export function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** The parsed URL, or undefined when `s` isn't an absolute URL. */
export function parseUrl(s: string): URL | undefined {
  try {
    return new URL(s);
  } catch {
    return undefined;
  }
}
