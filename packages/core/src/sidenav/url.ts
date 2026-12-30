/**
 * Items can come from a content system, so an address in them is not trusted: only these
 * protocols and the page's own are followed. `javascript:` in particular is not.
 */
const LINKS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

function resolve(address: unknown): URL | undefined {
  if (typeof address !== 'string' || address.trim() === '') return undefined;
  try {
    return new URL(address, document.baseURI);
  } catch {
    return undefined;
  }
}

const isOwn = (url: URL) =>
  url.protocol === window.location.protocol && url.protocol !== 'javascript:';

/** The address as it was written when it may be followed, otherwise `undefined`. */
export function safeLink(address: unknown): string | undefined {
  const url = resolve(address);
  return url && (LINKS.has(url.protocol) || isOwn(url)) ? (address as string) : undefined;
}

/** The full address of an image, safe to write between the quotes of a CSS `url("…")`. */
export function safeImage(address: unknown): string | undefined {
  const url = resolve(address);
  if (!url) return undefined;
  const isImage =
    url.protocol === 'http:' ||
    url.protocol === 'https:' ||
    url.protocol === 'blob:' ||
    isOwn(url) ||
    /^data:image\//i.test(url.href);
  return isImage
    ? url.href.replace(/["\\\s]/g, (character) => encodeURIComponent(character))
    : undefined;
}
