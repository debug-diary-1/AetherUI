import { html, nothing, svg } from 'lit';
import { cssText } from '../internal/css-text';
import { safeImage } from './url';

/** An icon as SVG path data, such as most icon sets publish. */
export interface SidenavPathIcon {
  /** The `d` of one path, or of several. */
  path: string | string[];
  /** Default `0 0 24 24`. */
  viewBox?: string;
  /** `true` for solid icon sets: the shape is filled instead of drawn as a line. */
  fill?: boolean;
}

/** An icon as an image file. */
export interface SidenavImageIcon {
  /** Address of the image: http, https, relative, or `data:image/`. */
  src: string;
  /**
   * `true` draws the shape of the image in the color of the text, so it follows hover, the
   * current item and dark mode. Left out, the image keeps its own colors.
   */
  mask?: boolean;
}

/**
 * Text is looked up in `icons` first. Text that is not a name there is SVG path data when it
 * begins like a path (`M3 12…`), and otherwise shown as it is when it is one or two characters
 * long (an emoji, a letter).
 */
export type SidenavIcon = string | SidenavPathIcon | SidenavImageIcon;

const PATH_DATA = /^\s*[Mm]\s*[-+.\d]/;
/** One or two characters, or an emoji, which can be several characters joined into one. */
const isShortText = (text: string) =>
  text !== '' &&
  ([...text].length <= 2 || /^(?:\p{Extended_Pictographic}|\p{M}|\u200d)+$/u.test(text));

function drawPath({ path, viewBox, fill }: SidenavPathIcon) {
  const paths = (Array.isArray(path) ? path : [path]).filter((d) => typeof d === 'string');
  return html`
    <svg
      class="drawing ${fill === true ? 'filled' : ''}"
      viewBox=${typeof viewBox === 'string' ? viewBox : '0 0 24 24'}
      aria-hidden="true"
    >
      ${paths.map((d) => svg`<path d=${d}></path>`)}
    </svg>
  `;
}

function drawImage({ src, mask }: SidenavImageIcon) {
  const address = safeImage(src);
  if (!address) return undefined;
  if (mask !== true) return html`<img src=${address} alt="" />`;
  const image = `url("${address}")`;
  return html`
    <span
      class="mask"
      .style=${cssText({ '-webkit-mask-image': image, 'mask-image': image })}
    ></span>
  `;
}

function draw(icon: unknown, icons: Record<string, unknown>, mayLookUp: boolean): unknown {
  if (typeof icon === 'string') {
    if (mayLookUp && Object.hasOwn(icons, icon)) return draw(icons[icon], icons, false);
    if (PATH_DATA.test(icon)) return drawPath({ path: icon });
    return isShortText(icon.trim()) ? icon.trim() : undefined;
  }
  if (typeof icon !== 'object' || icon === null) return undefined;
  if ('path' in icon) return drawPath(icon as SidenavPathIcon);
  if ('src' in icon) return drawImage(icon as SidenavImageIcon);
  return undefined;
}

/** The drawing for an item. Without a usable icon, the first letter of its label. */
export function renderIcon(icon: unknown, icons: Record<string, unknown>, label: string) {
  return draw(icon, icons, true) ?? ([...label.trim()][0]?.toUpperCase() || nothing);
}
