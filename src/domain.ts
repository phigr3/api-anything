/** Hosts to sites, with no file or network access, so the registry service shares it. */
import { getDomain } from "tldts";

/**
 * A host's site: its registrable domain by the Public Suffix List, private section included
 * (github.io, run.app, amazonaws.com hosts), so a cookie ref, a Set-Cookie Domain or a browser
 * import never reaches another site. An IP, localhost or a bare suffix is its own site.
 */
export const siteOf = (host: string): string => {
  const h = host.toLowerCase();
  return getDomain(h, { allowPrivateDomains: true }) ?? h;
};

/** The site of a URL's host; undefined when it is no URL. */
export const siteOfUrl = (url: string): string | undefined =>
  URL.canParse(url) ? siteOf(new URL(url).hostname) : undefined;

/** Flatten only domains that can be recovered by splitting at the last dash.
 * Keep the dots in multi-label suffixes (a.co.uk and a-co.uk must stay distinct). */
export function slugOf(host: string): string {
  const domain = siteOf(host);
  return /^[^.]+\.[^.-]+$/.test(domain) ? domain.replace(".", "-") : domain;
}
