import type { JSX } from 'react';

const button: JSX.IntrinsicElements['ae-button'] = {
  variant: 'primary',
  'onae-button-click': (event) => {
    const source: Event = event.detail.sourceEvent;
    void source;
    // @ts-expect-error A button event does not carry checkbox state.
    event.detail.checked;
  },
};

const checkbox: JSX.IntrinsicElements['ae-checkbox'] = {
  checked: false,
  'onae-checkbox-change': (event) => {
    const checked: boolean = event.detail.checked;
    void checked;
  },
};

const invalidButton: JSX.IntrinsicElements['ae-button'] = {
  // @ts-expect-error React does not translate camelCase custom event names.
  onAeButtonClick: () => {},
};

const sidenav: JSX.IntrinsicElements['ae-sidenav'] = {
  label: 'Main',
  current: 'orders',
  collapsed: false,
  items: [
    { id: 'home', label: 'Home', href: '/' },
    {
      id: 'catalog',
      label: 'Catalog',
      display: 'mega',
      columns: 2,
      filter: true,
      children: [{ id: 'all', label: 'All products', href: '/products' }],
    },
  ],
  // A router takes the address from the item and keeps the browser from following the link.
  'onae-sidenav-select': (event) => {
    event.preventDefault();
    const href: string | undefined = event.detail.item.href;
    const id: string = event.detail.id;
    void [href, id];
    // @ts-expect-error A chosen item does not say whether the menu is expanded.
    event.detail.expanded;
  },
  'onae-sidenav-expand': (event) => {
    const open: string[] = event.detail.expandedIds;
    void open;
  },
};

const invalidSidenav: JSX.IntrinsicElements['ae-sidenav'] = {
  // @ts-expect-error An item has an id and a label.
  items: [{ label: 'Home' }],
};

void [button, checkbox, invalidButton, sidenav, invalidSidenav];
