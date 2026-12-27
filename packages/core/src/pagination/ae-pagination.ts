import { LitElement, html } from 'lit';
import { property } from 'lit/decorators.js';
import { customElement } from '../internal/custom-element';
import { pageModel, type PageModel } from './pages';
import { paginationStyles } from './styles';

/**
 * A pagination component for navigating through pages of content.
 *
 * @element ae-pagination
 *
 * @property {number} currentPage - The current active page (1-indexed). A page outside 1 to `totalPages` is shown as the nearest page that exists; the property keeps the value it was given.
 * @property {number} totalPages - The total number of pages: a whole number from 0 to 9,007,199,254,740,991. Without pages no page button is drawn.
 * @property {number} siblingCount - Number of page buttons on each side of the current page in the middle of the range: a whole number from 0 to 10, a larger number counts as 10. Near the first or last page the buttons without room on one side are drawn on the other; the element draws at most 25 page buttons and gaps.
 * @property {boolean} showFirstLast - Whether to show first/last page buttons
 * @property {boolean} showPrevNext - Whether to show previous/next buttons
 * @property {string} size - The size of the pagination (sm, md, lg)
 *
 * @fires {CustomEvent<{page: number}>} ae-page-change - Fired when page changes
 *
 * @csspart base - The component's base wrapper
 * @csspart list - The pagination list element
 * @csspart item - Each pagination item
 * @csspart button - Each pagination button
 * @csspart ellipsis - The ellipsis element
 *
 * @example
 * ```html
 * <ae-pagination current-page="5" total-pages="10"></ae-pagination>
 * <ae-pagination current-page="1" total-pages="20" show-first-last></ae-pagination>
 * ```
 */
@customElement('ae-pagination')
export class AePagination extends LitElement {
  static styles = paginationStyles;

  @property({ type: Number, attribute: 'current-page' })
  accessor currentPage = 1;

  @property({ type: Number, attribute: 'total-pages' })
  accessor totalPages = 1;

  @property({ type: Number, attribute: 'sibling-count' })
  accessor siblingCount = 1;

  @property({ type: Boolean, attribute: 'show-first-last' })
  accessor showFirstLast = false;

  @property({ type: Boolean, attribute: 'show-prev-next' })
  accessor showPrevNext = true;

  @property({ type: String, reflect: true })
  accessor size: 'sm' | 'md' | 'lg' = 'md';

  @property({ type: String, attribute: 'aria-label' })
  accessor ariaLabel = 'Pagination';

  /** The numbers as they are drawn and reported; see `pageModel`. */
  private get model(): PageModel {
    return pageModel(this.currentPage, this.totalPages, this.siblingCount);
  }

  private handlePageChange(page: number) {
    const { current, total } = this.model;
    if (page < 1 || page > total || page === current) {
      return;
    }

    this.currentPage = page;
    this.dispatchEvent(
      new CustomEvent('ae-page-change', {
        detail: { page },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handlePrevious() {
    this.handlePageChange(this.model.current - 1);
  }

  private handleNext() {
    this.handlePageChange(this.model.current + 1);
  }

  private handleFirst() {
    this.handlePageChange(1);
  }

  private handleLast() {
    this.handlePageChange(this.model.total);
  }

  render() {
    const { current, total, pages } = this.model;
    const isFirstPage = current <= 1;
    const isLastPage = current >= total;

    return html`
      <nav part="base" class="pagination-base" role="navigation" aria-label="${this.ariaLabel}">
        <ul part="list" class="pagination-list">
          ${
            this.showFirstLast
              ? html`
                  <li part="item" class="pagination-item">
                    <button
                      part="button"
                      class="pagination-button"
                      ?disabled="${isFirstPage}"
                      @click="${this.handleFirst}"
                      aria-label="First page"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M11 12L7 8L11 4M5 12V4"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  </li>
                `
              : ''
          }
          ${
            this.showPrevNext
              ? html`
                  <li part="item" class="pagination-item">
                    <button
                      part="button"
                      class="pagination-button"
                      ?disabled="${isFirstPage}"
                      @click="${this.handlePrevious}"
                      aria-label="Previous page"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M10 12L6 8L10 4"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  </li>
                `
              : ''
          }
          ${pages.map((page) =>
            page === 'ellipsis'
              ? html`
                  <li part="item" class="pagination-item">
                    <span part="ellipsis" class="pagination-ellipsis">...</span>
                  </li>
                `
              : html`
                  <li part="item" class="pagination-item">
                    <button
                      part="button"
                      class="pagination-button ${page === current ? 'active' : ''}"
                      aria-current="${page === current ? 'page' : 'false'}"
                      @click="${() => this.handlePageChange(page)}"
                      aria-label="Page ${page}"
                    >
                      ${page}
                    </button>
                  </li>
                `,
          )}
          ${
            this.showPrevNext
              ? html`
                  <li part="item" class="pagination-item">
                    <button
                      part="button"
                      class="pagination-button"
                      ?disabled="${isLastPage}"
                      @click="${this.handleNext}"
                      aria-label="Next page"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M6 4L10 8L6 12"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  </li>
                `
              : ''
          }
          ${
            this.showFirstLast
              ? html`
                  <li part="item" class="pagination-item">
                    <button
                      part="button"
                      class="pagination-button"
                      ?disabled="${isLastPage}"
                      @click="${this.handleLast}"
                      aria-label="Last page"
                    >
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                        <path
                          d="M5 4L9 8L5 12M11 4V12"
                          stroke="currentColor"
                          stroke-width="1.5"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                  </li>
                `
              : ''
          }
        </ul>
      </nav>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'ae-pagination': AePagination;
  }
}
