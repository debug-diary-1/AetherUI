/**
 * Components under a content security policy that blocks inline style attributes.
 *
 * The policy is added to this test page before anything renders. A `style` attribute written by a
 * template is then refused and reported; a style set through the element's `style` property is
 * allowed. Each component has to draw its dynamic styles without a single report.
 */
import { html, fixture, expect, aTimeout } from '@open-wc/testing';
import '../../popover/ae-popover.js';
import '../../progress/ae-progress.js';
import '../../toast/ae-toast.js';
import '../../tooltip/ae-tooltip.js';
import '../../treeview/ae-treeview.js';
import '../../treeview/ae-tree-item.js';
import type { AePopover } from '../../popover/ae-popover.js';
import type { AeProgress } from '../../progress/ae-progress.js';
import type { AeToast } from '../../toast/ae-toast.js';
import type { AeTooltip } from '../../tooltip/ae-tooltip.js';
import type { AeTreeView } from '../../treeview/ae-treeview.js';

const violations: string[] = [];

before(() => {
  document.addEventListener('securitypolicyviolation', (event) => {
    violations.push(`${event.effectiveDirective}: ${event.sample || event.blockedURI}`);
  });
  const policy = document.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "style-src-attr 'none'";
  document.head.append(policy);
});

beforeEach(() => {
  violations.length = 0;
});

describe('inline styles under a strict content security policy', () => {
  it('the policy blocks a style attribute written as markup', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<p style="width: 10px">blocked</p>';
    document.body.append(host);
    await aTimeout(0);
    expect(violations).to.have.length(1);
    expect((host.firstElementChild as HTMLElement).style.width).to.equal('');
    host.remove();
  });

  it('ae-progress sizes its bar', async () => {
    const el = await fixture<AeProgress>(html`<ae-progress value="40"></ae-progress>`);
    const bar = el.shadowRoot!.querySelector<HTMLElement>('[part="bar"]')!;
    expect(bar.style.width).to.equal('40%');
    expect(violations).to.deep.equal([]);
  });

  it('ae-popover positions its panel', async () => {
    const el = await fixture<AePopover>(
      html`<ae-popover open><button slot="trigger">Open</button>Content</ae-popover>`,
    );
    await aTimeout(50);
    await el.updateComplete;
    const panel = el.shadowRoot!.querySelector<HTMLElement>('[part="popover"]')!;
    expect(panel.style.top).to.match(/px$/);
    expect(panel.style.left).to.match(/px$/);
    expect(violations).to.deep.equal([]);
  });

  it('ae-tooltip positions its overlay and arrow', async () => {
    const el = await fixture<AeTooltip>(
      html`<ae-tooltip text="Hint" show-arrow><button>Target</button></ae-tooltip>`,
    );
    el.open = true;
    await aTimeout(100);
    await el.updateComplete;
    const overlay = el.shadowRoot!.querySelector<HTMLElement>('[part="overlay"]')!;
    expect(overlay.style.visibility).to.equal('visible');
    expect(overlay.style.left).to.match(/px$/);
    expect(overlay.style.position).to.equal(el.strategy);
    expect(violations).to.deep.equal([]);
  });

  it('ae-toast sets its progress duration', async () => {
    const el = await fixture<AeToast>(html`<ae-toast open duration="5000">Saved</ae-toast>`);
    await el.updateComplete;
    const toast = el.shadowRoot!.querySelector<HTMLElement>('[part="toast"]')!;
    expect(toast.style.getPropertyValue('--ae-toast-duration')).to.equal('5s');
    expect(violations).to.deep.equal([]);
  });

  it('ae-treeview indents data rows and slotted items', async () => {
    const tree = await fixture<AeTreeView>(html`<ae-treeview></ae-treeview>`);
    tree.indentSize = 30;
    tree.data = [{ id: 'a', label: 'A', children: [{ id: 'b', label: 'B' }] }];
    await tree.updateComplete;
    const root = tree.shadowRoot!.querySelector<HTMLElement>('[role="tree"]')!;
    expect(root.style.getPropertyValue('--ae-treeview-indent')).to.equal('30px');
    const slot = root.querySelector('slot')!;
    expect(getComputedStyle(slot).display).to.equal('none');

    const slotted = await fixture<AeTreeView>(
      html`<ae-treeview
        ><ae-tree-item expanded
          >Parent<ae-tree-item slot="children">Child</ae-tree-item></ae-tree-item
        ></ae-treeview
      >`,
    );
    await aTimeout(0);
    const child = slotted.querySelector('ae-tree-item ae-tree-item')!;
    const row = child.shadowRoot!.querySelector<HTMLElement>('[part="item"]')!;
    expect(row.style.paddingLeft).to.contain('calc(1 *');
    expect(violations).to.deep.equal([]);
  });
});
