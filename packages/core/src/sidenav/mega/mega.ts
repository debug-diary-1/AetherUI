import { html, nothing } from 'lit';
import { SidenavFlyout } from '../flyout/flyout';
import type { SidenavItem } from '../item';

interface Section {
  /** The child the links stand under; none for the links of the item itself. */
  heading?: SidenavItem;
  links: SidenavItem[];
}

/** A link that is a parent too is the first entry of what stands under it. */
const alone = (item: SidenavItem): SidenavItem[] =>
  item.href ? [{ ...item, children: undefined }] : [];

/**
 * Shows the children of an item with `display: 'mega'` in a wide panel: a column for each child
 * that has children, and a box that narrows the links where the item asks for one. Opening,
 * closing and placement are the flyout's. Never on a narrow window, where children open in
 * place.
 */
export class SidenavMega extends SidenavFlyout {
  protected override readonly panelId = 'mega';
  protected override readonly names = 'flyout mega';
  protected override readonly first = '.mega-filter, .item:not(:disabled)';
  private query = '';

  protected override wants(item: SidenavItem): boolean {
    return item.display === 'mega';
  }

  /** A panel opens with an empty box. */
  protected override set(id: string | undefined): void {
    if (id !== this.openId) this.query = '';
    super.set(id);
  }

  private sections(item: SidenavItem): Section[] {
    const children = item.children ?? [];
    const lead = [...alone(item), ...children.filter((child) => !child.children)];
    const sections: Section[] = lead.length > 0 ? [{ links: lead }] : [];
    for (const child of children) {
      if (child.children)
        sections.push({ heading: child, links: [...alone(child), ...child.children] });
    }
    return sections;
  }

  /** The sections that hold a link with the text in its name, or have it in their own. */
  private matching(sections: Section[], text: string): Section[] {
    if (text === '') return sections;
    const has = (label: string) => label.toLowerCase().includes(text);
    return sections
      .map((section) =>
        section.heading && has(section.heading.label)
          ? section
          : { ...section, links: section.links.filter((link) => has(link.label)) },
      )
      .filter((section) => section.links.length > 0);
  }

  private get box(): HTMLInputElement | null {
    return this.panel?.querySelector<HTMLInputElement>('.mega-filter') ?? null;
  }

  private readonly onQuery = (event: Event): void => {
    this.query = (event.target as HTMLInputElement).value;
    this.host.requestUpdate();
  };

  /** Escape empties the box first, and closes the panel the next time. */
  protected override escape(): boolean {
    const box = this.box;
    if (!box || box.value === '') return false;
    box.value = '';
    this.query = '';
    this.host.requestUpdate();
    box.focus();
    return true;
  }

  protected override keys(event: KeyboardEvent, from: HTMLElement, panel: HTMLElement): void {
    const box = this.box;
    const rows = [...panel.querySelectorAll<HTMLElement>('.item:not(:disabled)')];
    if (from === box) {
      // Every other key is for the text.
      if (event.key === 'ArrowDown' && rows[0]) {
        event.preventDefault();
        rows[0].focus();
      }
      return;
    }
    if (event.key === 'ArrowUp' && box && from === rows[0]) {
      event.preventDefault();
      return box.focus();
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      this.host.navigate(event, panel);
      return;
    }
    // Sideways is from column to column, to the link at the same height.
    event.preventDefault();
    const columns = [...panel.querySelectorAll<HTMLElement>('.mega-column')].map((column) => [
      ...column.querySelectorAll<HTMLElement>('.item:not(:disabled)'),
    ]);
    const at = columns.findIndex((column) => column.includes(from));
    if (at < 0) return;
    const towardStart = this.host.matches(':dir(rtl)') ? 'ArrowRight' : 'ArrowLeft';
    const step = event.key === towardStart ? -1 : 1;
    if (at + step < 0) return this.close(true);
    const next = columns[at + step];
    next?.[Math.min(columns[at]!.indexOf(from), next.length - 1)]?.focus();
  }

  /** As wide as its columns ask, and no wider than the wider side of the window beside the menu. */
  protected override fit(panel: HTMLElement): void {
    const menu = this.host.renderRoot.querySelector('nav');
    if (!menu) return;
    const { left, right } = menu.getBoundingClientRect();
    const room = Math.max(left, window.innerWidth - right);
    // Set through the style object, which a strict content security policy allows.
    panel.style.setProperty('--_room', `${Math.max(0, Math.floor(room))}px`);
  }

  protected override body(item: SidenavItem): unknown {
    const all = this.sections(item);
    const text = item.filter === true ? this.query.trim().toLowerCase() : '';
    const shown = this.matching(all, text);
    const count = shown.reduce((sum, section) => sum + section.links.length, 0);
    const asked = Number(item.columns);
    const columns = asked >= 1 && asked <= 4 ? Math.floor(asked) : Math.min(4, all.length);
    const texts = item.filterTexts ?? {};
    return html`
      <div part="flyout-heading" class="flyout-heading" aria-hidden="true">${item.label}</div>
      ${
        item.filter === true
          ? html`<input
                part="mega-filter"
                class="mega-filter"
                type="search"
                autocomplete="off"
                aria-label=${texts.label ?? 'Filter'}
                placeholder=${texts.label ?? 'Filter'}
                aria-controls="mega-body"
                .value=${this.query}
                @input=${this.onQuery}
              />
              <div class="mega-status" role="status">
                ${text === '' ? nothing : (texts.count ?? '{count} found').replace('{count}', String(count))}
              </div>`
          : nothing
      }
      <div id="mega-body" part="mega-body" class="mega-body columns-${columns}">
        ${shown.map(
          ({ heading, links }) => html`
            <div part="mega-column" class="mega-column">
              ${
                heading
                  ? html`<h3 part="mega-heading" class="mega-heading" id="mega-${heading.id}">
                      ${heading.label}
                    </h3>`
                  : nothing
              }
              <ul
                part="list"
                role="list"
                aria-labelledby=${heading ? `mega-${heading.id}` : nothing}
                aria-label=${heading ? nothing : item.label}
              >
                ${this.host.renderItems(links, 2)}
              </ul>
            </div>
          `,
        )}
        ${
          count === 0
            ? html`<p part="mega-empty" class="mega-empty">${texts.empty ?? 'No matches'}</p>`
            : nothing
        }
      </div>
      <slot name="flyout-footer-${item.id}"></slot>
    `;
  }
}
