import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { SidenavItem } from '@aetherui-kit/core/sidenav';
import { componentConfigs, categories } from '../data/component-configs';

/**
 * The list of components, as an `<ae-sidenav>`: one group per category, the open component as
 * `current`. Its colors are the playground's own, so it follows the theme switch.
 */
@customElement('pg-sidebar')
export class PgSidebar extends LitElement {
  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      background: var(--pg-bg-secondary);
      border-right: 1px solid var(--pg-border);
      overflow: hidden;
      position: relative;
    }

    ae-sidenav {
      flex: 1;
      min-height: 0;
      --ae-sidenav-width: 100%;
      --ae-sidenav-bg: var(--pg-bg-secondary);
      --ae-sidenav-border: transparent;
      --ae-sidenav-item-color: var(--pg-text);
      --ae-sidenav-item-color-hover: var(--pg-text);
      --ae-sidenav-item-bg-hover: var(--pg-bg-tertiary);
      --ae-sidenav-item-color-current: white;
      --ae-sidenav-item-bg-current: var(--pg-accent);
      --ae-sidenav-item-marker-color: transparent;
      --ae-sidenav-group-color: var(--pg-text-muted);
      --ae-sidenav-item-focus-ring: var(--pg-accent-hover);
      --ae-sidenav-item-font: 0.8125rem var(--pg-font-sans);
      --ae-sidenav-item-padding-compact: 0.75rem;
      --ae-sidenav-item-border-radius: 0.375rem;
      --ae-sidenav-padding: 0.5rem;
    }

    .empty {
      padding: 1rem;
      text-align: center;
      color: var(--pg-text-muted);
      font-size: 0.8125rem;
    }
  `;

  @property() selected = '';
  @property() searchQuery = '';

  private get items(): SidenavItem[] {
    const query = this.searchQuery.toLowerCase();
    return categories.flatMap((category) =>
      componentConfigs
        .filter(
          (config) =>
            config.category === category &&
            (!query ||
              config.name.toLowerCase().includes(query) ||
              config.tag.toLowerCase().includes(query) ||
              config.description.toLowerCase().includes(query)),
        )
        .map((config) => ({ id: config.name, label: config.name, group: category })),
    );
  }

  private onSelect(event: CustomEvent<{ id: string }>) {
    this.dispatchEvent(
      new CustomEvent('pg-component-select', {
        bubbles: true,
        composed: true,
        detail: { name: event.detail.id },
      }),
    );
  }

  render() {
    const items = this.items;
    if (items.length === 0) {
      return html`<div class="empty">No components match "${this.searchQuery}"</div>`;
    }
    return html`<ae-sidenav
      label="Components"
      density="compact"
      breakpoint="1px"
      .items=${items}
      current=${this.selected}
      @ae-sidenav-select=${this.onSelect}
    ></ae-sidenav>`;
  }
}
