import { gridDemoHtml, gridDemoScript } from './grid-demo-data';

export interface CSSVariable {
  name: string;
  label: string;
  type: 'color' | 'size' | 'number' | 'select';
  default: string;
  options?: string[];
  min?: number;
  max?: number;
  unit?: string;
}

export interface ComponentConfig {
  name: string;
  tag: string;
  description: string;
  category: 'Form' | 'Feedback' | 'Navigation' | 'Layout' | 'Overlay' | 'Data';
  cssVariables: CSSVariable[];
  defaultHtml: string;
  variants?: { name: string; html: string }[];
  properties?: {
    name: string;
    type: 'boolean' | 'string' | 'select' | 'number';
    default: unknown;
    options?: string[];
  }[];
  interactive?: boolean;
  /** Import that registers the element when it is not part of `@aetherui-kit/core`. */
  registerImport?: string;
  /** Script that completes the example: properties that cannot be written as attributes. */
  script?: string;
}

export const componentConfigs: ComponentConfig[] = [
  // ─── Form ──────────────────────────────────────────────
  {
    name: 'Button',
    tag: 'ae-button',
    description: 'Interactive button with multiple variants and sizes',
    category: 'Form',
    cssVariables: [
      { name: '--ae-button-bg-primary', label: 'Background', type: 'color', default: '#5e7ce2' },
      { name: '--ae-button-fg-primary', label: 'Text Color', type: 'color', default: '#ffffff' },
      {
        name: '--ae-button-bg-primary-hover',
        label: 'Hover Background',
        type: 'color',
        default: '#4b69c8',
      },
      {
        name: '--ae-button-border-primary',
        label: 'Border Color',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-button-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-button-padding-x',
        label: 'Horizontal Padding',
        type: 'size',
        default: '16',
        unit: 'px',
        min: 4,
        max: 48,
      },
      {
        name: '--ae-button-padding-y',
        label: 'Vertical Padding',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 4,
        max: 24,
      },
      {
        name: '--ae-button-gap',
        label: 'Icon Gap',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 16,
      },
    ],
    defaultHtml: `<ae-button>Click Me</ae-button>`,
    variants: [
      { name: 'Primary', html: `<ae-button variant="primary">Primary</ae-button>` },
      { name: 'Secondary', html: `<ae-button variant="secondary">Secondary</ae-button>` },
      { name: 'Ghost', html: `<ae-button variant="ghost">Ghost</ae-button>` },
    ],
  },
  {
    name: 'Input',
    tag: 'ae-input',
    description: 'Text input field with label and validation',
    category: 'Form',
    cssVariables: [
      { name: '--ae-input-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-input-color', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-input-border', label: 'Border Color', type: 'color', default: '#333333' },
      { name: '--ae-input-border-focus', label: 'Focus Border', type: 'color', default: '#5e7ce2' },
      {
        name: '--ae-input-placeholder-color',
        label: 'Placeholder Color',
        type: 'color',
        default: '#666666',
      },
      { name: '--ae-input-label-color', label: 'Label Color', type: 'color', default: '#e5e5e5' },
      {
        name: '--ae-input-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-input-padding',
        label: 'Padding',
        type: 'size',
        default: '10',
        unit: 'px',
        min: 4,
        max: 24,
      },
    ],
    defaultHtml: `<ae-input label="Email" placeholder="Enter your email"></ae-input>`,
    variants: [
      {
        name: 'With Helper',
        html: `<ae-input label="Username" helper-text="Choose a unique username"></ae-input>`,
      },
      {
        name: 'Error State',
        html: `<ae-input label="Password" error="Password is required"></ae-input>`,
      },
      {
        name: 'Disabled',
        html: `<ae-input label="Disabled" disabled value="Cannot edit"></ae-input>`,
      },
    ],
  },
  {
    name: 'Checkbox',
    tag: 'ae-checkbox',
    description: 'Checkbox input with label',
    category: 'Form',
    cssVariables: [
      { name: '--ae-checkbox-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      {
        name: '--ae-checkbox-border-color',
        label: 'Border Color',
        type: 'color',
        default: '#333333',
      },
      {
        name: '--ae-checkbox-checked-bg',
        label: 'Checked Background',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-checkbox-checked-icon-color',
        label: 'Check Color',
        type: 'color',
        default: '#ffffff',
      },
      { name: '--ae-checkbox-text-color', label: 'Text Color', type: 'color', default: '#e5e5e5' },
      {
        name: '--ae-checkbox-size',
        label: 'Size',
        type: 'size',
        default: '20',
        unit: 'px',
        min: 14,
        max: 32,
      },
      {
        name: '--ae-checkbox-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '4',
        unit: 'px',
        min: 0,
        max: 16,
      },
    ],
    defaultHtml: `<ae-checkbox>Accept terms and conditions</ae-checkbox>`,
    variants: [
      { name: 'Checked', html: `<ae-checkbox checked>Remember me</ae-checkbox>` },
      { name: 'Disabled', html: `<ae-checkbox disabled>Disabled option</ae-checkbox>` },
    ],
  },
  {
    name: 'Switch',
    tag: 'ae-switch',
    description: 'Toggle switch for boolean settings',
    category: 'Form',
    cssVariables: [
      { name: '--ae-switch-bg', label: 'Track Background', type: 'color', default: '#333333' },
      { name: '--ae-switch-bg-checked', label: 'Active Track', type: 'color', default: '#5e7ce2' },
      { name: '--ae-switch-thumb-bg', label: 'Thumb Color', type: 'color', default: '#ffffff' },
      { name: '--ae-switch-text-color', label: 'Text Color', type: 'color', default: '#e5e5e5' },
      {
        name: '--ae-switch-width-md',
        label: 'Width',
        type: 'size',
        default: '44',
        unit: 'px',
        min: 32,
        max: 64,
      },
      {
        name: '--ae-switch-height-md',
        label: 'Height',
        type: 'size',
        default: '24',
        unit: 'px',
        min: 16,
        max: 40,
      },
    ],
    defaultHtml: `<ae-switch>Enable notifications</ae-switch>`,
    variants: [
      { name: 'Checked', html: `<ae-switch checked>Dark mode</ae-switch>` },
      { name: 'Disabled', html: `<ae-switch disabled>Disabled switch</ae-switch>` },
    ],
  },
  {
    name: 'Radio',
    tag: 'ae-radio-group',
    description: 'Radio button group for single selection',
    category: 'Form',
    cssVariables: [
      { name: '--ae-radio-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-radio-border-color', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-radio-checked-bg',
        label: 'Checked Background',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-radio-checked-dot-color',
        label: 'Checked Dot',
        type: 'color',
        default: '#ffffff',
      },
      { name: '--ae-radio-text-color', label: 'Text Color', type: 'color', default: '#e5e5e5' },
      {
        name: '--ae-radio-size',
        label: 'Size',
        type: 'size',
        default: '20',
        unit: 'px',
        min: 14,
        max: 32,
      },
    ],
    defaultHtml: `<ae-radio-group label="Select option">
  <ae-radio value="1">Option 1</ae-radio>
  <ae-radio value="2">Option 2</ae-radio>
  <ae-radio value="3">Option 3</ae-radio>
</ae-radio-group>`,
  },
  {
    name: 'Select',
    tag: 'ae-select',
    description: 'Dropdown select with single or multiple selection',
    category: 'Form',
    cssVariables: [
      { name: '--ae-select-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-select-color', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-select-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-select-border-focus',
        label: 'Focus Border',
        type: 'color',
        default: '#5e7ce2',
      },
      { name: '--ae-select-label-color', label: 'Label Color', type: 'color', default: '#e5e5e5' },
      {
        name: '--ae-select-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-select-font-size',
        label: 'Font Size',
        type: 'size',
        default: '16',
        unit: 'px',
        min: 12,
        max: 24,
      },
    ],
    defaultHtml: `<ae-select label="Country" name="country">
  <option value="">Select a country</option>
  <option value="us">United States</option>
  <option value="uk">United Kingdom</option>
  <option value="ca">Canada</option>
</ae-select>`,
    variants: [
      {
        name: 'Required',
        html: `<ae-select label="Priority" required>\n  <option value="">Choose priority</option>\n  <option value="low">Low</option>\n  <option value="medium">Medium</option>\n  <option value="high">High</option>\n</ae-select>`,
      },
      {
        name: 'Disabled',
        html: `<ae-select label="Status" disabled>\n  <option value="active">Active</option>\n</ae-select>`,
      },
    ],
  },
  {
    name: 'Textarea',
    tag: 'ae-textarea',
    description: 'Multi-line text input with auto-resize',
    category: 'Form',
    cssVariables: [
      { name: '--ae-textarea-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-textarea-color', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-textarea-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-textarea-border-focus',
        label: 'Focus Border',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-textarea-label-color',
        label: 'Label Color',
        type: 'color',
        default: '#e5e5e5',
      },
      {
        name: '--ae-textarea-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-textarea-font-size',
        label: 'Font Size',
        type: 'size',
        default: '16',
        unit: 'px',
        min: 12,
        max: 24,
      },
    ],
    defaultHtml: `<ae-textarea label="Description" placeholder="Enter a description..."></ae-textarea>`,
    variants: [
      {
        name: 'With Count',
        html: `<ae-textarea label="Comment" maxlength="500" show-count placeholder="Write a comment..."></ae-textarea>`,
      },
      {
        name: 'Auto Resize',
        html: `<ae-textarea label="Notes" auto-resize placeholder="Start typing..."></ae-textarea>`,
      },
      { name: 'Error', html: `<ae-textarea label="Bio" error="Bio is required"></ae-textarea>` },
    ],
  },
  {
    name: 'Autocomplete',
    tag: 'ae-autocomplete',
    description: 'Text input with suggestion dropdown',
    category: 'Form',
    cssVariables: [
      {
        name: '--ae-autocomplete-background',
        label: 'Background',
        type: 'color',
        default: '#1a1a1a',
      },
      {
        name: '--ae-autocomplete-text-color',
        label: 'Text Color',
        type: 'color',
        default: '#f5f5f5',
      },
      {
        name: '--ae-autocomplete-border-color',
        label: 'Border Color',
        type: 'color',
        default: '#333333',
      },
      {
        name: '--ae-autocomplete-focus-border-color',
        label: 'Focus Border',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-autocomplete-dropdown-background',
        label: 'Dropdown Background',
        type: 'color',
        default: '#1a1a1a',
      },
      {
        name: '--ae-autocomplete-highlight-background',
        label: 'Highlight Background',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-autocomplete-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '4',
        unit: 'px',
        min: 0,
        max: 16,
      },
    ],
    defaultHtml: `<ae-autocomplete placeholder="Search countries..." aria-label="Country selector"></ae-autocomplete>`,
    interactive: true,
  },
  {
    name: 'Combo',
    tag: 'ae-combo',
    description: 'Combobox with filtering and free input',
    category: 'Form',
    cssVariables: [
      { name: '--ae-combo-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-combo-fg', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-combo-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-combo-option-hover-bg',
        label: 'Option Hover',
        type: 'color',
        default: '#333333',
      },
      {
        name: '--ae-combo-option-selected-bg',
        label: 'Selected Background',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-combo-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 16,
      },
    ],
    defaultHtml: `<ae-combo placeholder="Select or type..." aria-label="Combo selector"></ae-combo>`,
    interactive: true,
  },

  // ─── Feedback ──────────────────────────────────────────
  {
    name: 'Alert',
    tag: 'ae-alert',
    description: 'Alert message for user feedback',
    category: 'Feedback',
    cssVariables: [
      { name: '--ae-alert-bg-info', label: 'Background', type: 'color', default: '#1e3a5f' },
      { name: '--ae-alert-fg-info', label: 'Text Color', type: 'color', default: '#93c5fd' },
      { name: '--ae-alert-border-info', label: 'Border Color', type: 'color', default: '#3b82f6' },
      {
        name: '--ae-alert-radius',
        label: 'Border Radius',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-alert-padding-md',
        label: 'Padding',
        type: 'size',
        default: '16',
        unit: 'px',
        min: 8,
        max: 32,
      },
    ],
    defaultHtml: `<ae-alert variant="info">This is an informational alert.</ae-alert>`,
    variants: [
      {
        name: 'Success',
        html: `<ae-alert variant="success">Operation completed successfully!</ae-alert>`,
      },
      { name: 'Warning', html: `<ae-alert variant="warning">Please review your input.</ae-alert>` },
      {
        name: 'Error',
        html: `<ae-alert variant="error">An error occurred. Please try again.</ae-alert>`,
      },
      {
        name: 'Closable',
        html: `<ae-alert variant="info" closable>You can dismiss this alert.</ae-alert>`,
      },
    ],
  },
  {
    name: 'Badge',
    tag: 'ae-badge',
    description: 'Small status indicator or label',
    category: 'Feedback',
    cssVariables: [
      { name: '--ae-badge-bg-primary', label: 'Background', type: 'color', default: '#5e7ce2' },
      { name: '--ae-badge-color-primary', label: 'Text Color', type: 'color', default: '#ffffff' },
      {
        name: '--ae-badge-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '9999',
        unit: 'px',
        min: 0,
        max: 9999,
      },
      {
        name: '--ae-badge-padding-md',
        label: 'Padding',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 2,
        max: 24,
      },
      {
        name: '--ae-badge-font-size-md',
        label: 'Font Size',
        type: 'size',
        default: '12',
        unit: 'px',
        min: 8,
        max: 18,
      },
    ],
    defaultHtml: `<ae-badge>New</ae-badge>`,
    variants: [
      { name: 'Success', html: `<ae-badge variant="success">Active</ae-badge>` },
      { name: 'Warning', html: `<ae-badge variant="warning">Pending</ae-badge>` },
      { name: 'Error', html: `<ae-badge variant="error">Failed</ae-badge>` },
    ],
  },
  {
    name: 'Spinner',
    tag: 'ae-spinner',
    description: 'Loading spinner indicator',
    category: 'Feedback',
    cssVariables: [
      { name: '--ae-spinner-color', label: 'Color', type: 'color', default: '#5e7ce2' },
      { name: '--ae-spinner-track-color', label: 'Track Color', type: 'color', default: '#333333' },
      {
        name: '--ae-spinner-size-md',
        label: 'Size',
        type: 'size',
        default: '32',
        unit: 'px',
        min: 16,
        max: 64,
      },
    ],
    defaultHtml: `<ae-spinner></ae-spinner>`,
    variants: [
      { name: 'Small', html: `<ae-spinner size="sm"></ae-spinner>` },
      { name: 'Large', html: `<ae-spinner size="lg"></ae-spinner>` },
    ],
  },
  {
    name: 'Progress',
    tag: 'ae-progress',
    description: 'Progress bar indicator',
    category: 'Feedback',
    cssVariables: [
      {
        name: '--ae-progress-track-bg',
        label: 'Track Background',
        type: 'color',
        default: '#333333',
      },
      { name: '--ae-progress-bg-primary', label: 'Fill Color', type: 'color', default: '#5e7ce2' },
      {
        name: '--ae-progress-height-md',
        label: 'Height',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 2,
        max: 24,
      },
      {
        name: '--ae-progress-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '9999',
        unit: 'px',
        min: 0,
        max: 9999,
      },
    ],
    defaultHtml: `<ae-progress value="60"></ae-progress>`,
    variants: [
      { name: '25%', html: `<ae-progress value="25"></ae-progress>` },
      { name: '75%', html: `<ae-progress value="75"></ae-progress>` },
      { name: 'Indeterminate', html: `<ae-progress indeterminate></ae-progress>` },
    ],
  },
  {
    name: 'Toast',
    tag: 'ae-toast',
    description: 'Temporary notification message',
    category: 'Feedback',
    interactive: true,
    cssVariables: [
      { name: '--ae-toast-bg-info', label: 'Background', type: 'color', default: '#1e3a5f' },
      { name: '--ae-toast-fg-info', label: 'Text Color', type: 'color', default: '#93c5fd' },
      {
        name: '--ae-toast-radius',
        label: 'Border Radius',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
    ],
    defaultHtml: `<ae-button id="toast-trigger">Show Toast</ae-button>
<ae-toast variant="success" duration="3000">Operation completed successfully!</ae-toast>`,
    variants: [
      {
        name: 'Info',
        html: `<ae-button id="toast-trigger">Show Toast</ae-button>\n<ae-toast variant="info" duration="3000">This is an informational message.</ae-toast>`,
      },
      {
        name: 'Warning',
        html: `<ae-button id="toast-trigger">Show Toast</ae-button>\n<ae-toast variant="warning" duration="3000">Please review your input.</ae-toast>`,
      },
      {
        name: 'Error',
        html: `<ae-button id="toast-trigger">Show Toast</ae-button>\n<ae-toast variant="error" duration="5000">An error occurred.</ae-toast>`,
      },
    ],
  },

  // ─── Navigation ────────────────────────────────────────
  {
    name: 'Tabs',
    tag: 'ae-tabs',
    description: 'Tabbed navigation component',
    category: 'Navigation',
    cssVariables: [
      { name: '--ae-tabs-border-color', label: 'Border Color', type: 'color', default: '#333333' },
      { name: '--ae-tabs-active-color', label: 'Active Color', type: 'color', default: '#5e7ce2' },
      {
        name: '--ae-tabs-gap',
        label: 'Tab Gap',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
    ],
    defaultHtml: `<ae-tabs>
  <ae-tab slot="tab">Tab 1</ae-tab>
  <ae-tab slot="tab">Tab 2</ae-tab>
  <ae-tab slot="tab">Tab 3</ae-tab>
  <ae-tab-panel slot="panel">Content for Tab 1</ae-tab-panel>
  <ae-tab-panel slot="panel">Content for Tab 2</ae-tab-panel>
  <ae-tab-panel slot="panel">Content for Tab 3</ae-tab-panel>
</ae-tabs>`,
  },
  {
    name: 'Breadcrumb',
    tag: 'ae-breadcrumb',
    description: 'Navigation breadcrumb trail',
    category: 'Navigation',
    cssVariables: [
      {
        name: '--ae-breadcrumb-link-color',
        label: 'Link Color',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-breadcrumb-link-hover',
        label: 'Link Hover',
        type: 'color',
        default: '#818cf8',
      },
      {
        name: '--ae-breadcrumb-current-color',
        label: 'Current Color',
        type: 'color',
        default: '#f5f5f5',
      },
      {
        name: '--ae-breadcrumb-separator-color',
        label: 'Separator Color',
        type: 'color',
        default: '#666666',
      },
      {
        name: '--ae-breadcrumb-font-size',
        label: 'Font Size',
        type: 'size',
        default: '14',
        unit: 'px',
        min: 10,
        max: 20,
      },
      {
        name: '--ae-breadcrumb-gap',
        label: 'Gap',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 2,
        max: 16,
      },
    ],
    defaultHtml: `<ae-breadcrumb>
  <ae-breadcrumb-item href="/">Home</ae-breadcrumb-item>
  <ae-breadcrumb-item href="/products">Products</ae-breadcrumb-item>
  <ae-breadcrumb-item>Electronics</ae-breadcrumb-item>
</ae-breadcrumb>`,
  },
  {
    name: 'Pagination',
    tag: 'ae-pagination',
    description: 'Page navigation with numbered buttons',
    category: 'Navigation',
    cssVariables: [
      { name: '--ae-pagination-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-pagination-color', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-pagination-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-pagination-bg-active',
        label: 'Active Background',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-pagination-color-active',
        label: 'Active Text',
        type: 'color',
        default: '#ffffff',
      },
      {
        name: '--ae-pagination-bg-hover',
        label: 'Hover Background',
        type: 'color',
        default: '#333333',
      },
      {
        name: '--ae-pagination-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-pagination-gap',
        label: 'Gap',
        type: 'size',
        default: '4',
        unit: 'px',
        min: 0,
        max: 12,
      },
    ],
    defaultHtml: `<ae-pagination current-page="5" total-pages="10"></ae-pagination>`,
    variants: [
      {
        name: 'First/Last',
        html: `<ae-pagination current-page="3" total-pages="20" show-first-last></ae-pagination>`,
      },
      {
        name: 'Small',
        html: `<ae-pagination current-page="1" total-pages="5" size="sm"></ae-pagination>`,
      },
    ],
  },

  // ─── Layout ────────────────────────────────────────────
  {
    name: 'Accordion',
    tag: 'ae-accordion',
    description: 'Expandable accordion sections',
    category: 'Layout',
    cssVariables: [
      { name: '--ae-accordion-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-accordion-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-accordion-header-bg',
        label: 'Header Background',
        type: 'color',
        default: '#242424',
      },
      {
        name: '--ae-accordion-header-color',
        label: 'Header Text',
        type: 'color',
        default: '#f5f5f5',
      },
      {
        name: '--ae-accordion-panel-color',
        label: 'Panel Text',
        type: 'color',
        default: '#e5e5e5',
      },
      {
        name: '--ae-accordion-radius',
        label: 'Border Radius',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
    ],
    defaultHtml: `<ae-accordion>
  <ae-accordion-item>
    <span slot="header">Section 1</span>
    <p>Content for section 1. This is expandable content.</p>
  </ae-accordion-item>
  <ae-accordion-item>
    <span slot="header">Section 2</span>
    <p>Content for section 2. Click to expand or collapse.</p>
  </ae-accordion-item>
</ae-accordion>`,
  },
  {
    name: 'TreeView',
    tag: 'ae-treeview',
    description: 'Hierarchical tree structure display',
    category: 'Layout',
    cssVariables: [
      {
        name: '--ae-treeview-hover-bg',
        label: 'Hover Background',
        type: 'color',
        default: '#333333',
      },
      {
        name: '--ae-treeview-selected-bg',
        label: 'Selected Background',
        type: 'color',
        default: '#5e7ce2',
      },
      {
        name: '--ae-treeview-selected-color',
        label: 'Selected Text',
        type: 'color',
        default: '#ffffff',
      },
      {
        name: '--ae-treeview-caret-color',
        label: 'Caret Color',
        type: 'color',
        default: '#888888',
      },
      {
        name: '--ae-treeview-font-size',
        label: 'Font Size',
        type: 'size',
        default: '14',
        unit: 'px',
        min: 10,
        max: 20,
      },
      {
        name: '--ae-treeview-indent',
        label: 'Indent',
        type: 'size',
        default: '20',
        unit: 'px',
        min: 8,
        max: 40,
      },
    ],
    defaultHtml: `<ae-treeview>
  <ae-tree-item label="Documents" expanded>
    <ae-tree-item label="Work">
      <ae-tree-item label="Project A.docx"></ae-tree-item>
      <ae-tree-item label="Report.pdf"></ae-tree-item>
    </ae-tree-item>
    <ae-tree-item label="Personal">
      <ae-tree-item label="Resume.docx"></ae-tree-item>
    </ae-tree-item>
  </ae-tree-item>
  <ae-tree-item label="Images">
    <ae-tree-item label="photo.jpg"></ae-tree-item>
  </ae-tree-item>
</ae-treeview>`,
  },

  // ─── Overlay ───────────────────────────────────────────
  {
    name: 'Modal',
    tag: 'ae-modal',
    description: 'Modal dialog overlay',
    category: 'Overlay',
    interactive: true,
    cssVariables: [
      { name: '--ae-modal-background', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-modal-text-color', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      {
        name: '--ae-modal-backdrop-color',
        label: 'Backdrop Color',
        type: 'color',
        default: 'rgba(0,0,0,0.7)',
      },
      {
        name: '--ae-modal-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '12',
        unit: 'px',
        min: 0,
        max: 32,
      },
      {
        name: '--ae-modal-padding',
        label: 'Padding',
        type: 'size',
        default: '24',
        unit: 'px',
        min: 8,
        max: 48,
      },
    ],
    defaultHtml: `<ae-button id="modal-trigger">Open Modal</ae-button>
<ae-modal>
  <h3 slot="header">Modal Title</h3>
  <p>This is the modal content. You can put any content here.</p>
  <div slot="footer">
    <ae-button variant="ghost" id="modal-close">Cancel</ae-button>
    <ae-button>Confirm</ae-button>
  </div>
</ae-modal>`,
  },
  {
    name: 'Tooltip',
    tag: 'ae-tooltip',
    description: 'Contextual tooltip on hover',
    category: 'Overlay',
    cssVariables: [
      { name: '--ae-tooltip-bg', label: 'Background', type: 'color', default: '#333333' },
      { name: '--ae-tooltip-fg', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      {
        name: '--ae-tooltip-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 16,
      },
      {
        name: '--ae-tooltip-padding',
        label: 'Padding',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 4,
        max: 24,
      },
      {
        name: '--ae-tooltip-font-size',
        label: 'Font Size',
        type: 'size',
        default: '13',
        unit: 'px',
        min: 10,
        max: 18,
      },
    ],
    defaultHtml: `<ae-tooltip content="This is helpful information">
  <ae-button>Hover me</ae-button>
</ae-tooltip>`,
    variants: [
      {
        name: 'Top',
        html: `<ae-tooltip content="Top tooltip" placement="top"><ae-button>Top</ae-button></ae-tooltip>`,
      },
      {
        name: 'Bottom',
        html: `<ae-tooltip content="Bottom tooltip" placement="bottom"><ae-button>Bottom</ae-button></ae-tooltip>`,
      },
      {
        name: 'Left',
        html: `<ae-tooltip content="Left tooltip" placement="left"><ae-button>Left</ae-button></ae-tooltip>`,
      },
      {
        name: 'Right',
        html: `<ae-tooltip content="Right tooltip" placement="right"><ae-button>Right</ae-button></ae-tooltip>`,
      },
    ],
  },
  {
    name: 'Dropdown',
    tag: 'ae-dropdown',
    description: 'Dropdown menu with items',
    category: 'Overlay',
    interactive: true,
    cssVariables: [
      { name: '--ae-dropdown-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-dropdown-fg', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-dropdown-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-dropdown-item-hover-bg',
        label: 'Item Hover',
        type: 'color',
        default: '#333333',
      },
      {
        name: '--ae-dropdown-radius',
        label: 'Border Radius',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
    ],
    defaultHtml: `<ae-dropdown>
  <ae-button slot="trigger">Options</ae-button>
  <ae-menu-item>Edit</ae-menu-item>
  <ae-menu-item>Duplicate</ae-menu-item>
  <ae-menu-divider></ae-menu-divider>
  <ae-menu-item>Delete</ae-menu-item>
</ae-dropdown>`,
  },
  {
    name: 'Popover',
    tag: 'ae-popover',
    description: 'Floating content panel triggered by interaction',
    category: 'Overlay',
    interactive: true,
    cssVariables: [
      { name: '--ae-popover-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-popover-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-popover-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
      {
        name: '--ae-popover-padding',
        label: 'Padding',
        type: 'size',
        default: '12',
        unit: 'px',
        min: 4,
        max: 32,
      },
      {
        name: '--ae-popover-max-width',
        label: 'Max Width',
        type: 'size',
        default: '300',
        unit: 'px',
        min: 150,
        max: 600,
      },
    ],
    defaultHtml: `<ae-popover trigger="click">
  <ae-button slot="trigger">Click for info</ae-button>
  <div>
    <strong>Popover Title</strong>
    <p style="margin-top: 0.5rem; font-size: 0.875rem;">This is a popover with some helpful content.</p>
  </div>
</ae-popover>`,
    variants: [
      {
        name: 'Hover',
        html: `<ae-popover trigger="hover">\n  <ae-button slot="trigger">Hover me</ae-button>\n  <div>Popover on hover</div>\n</ae-popover>`,
      },
    ],
  },
  {
    name: 'Drawer',
    tag: 'ae-drawer',
    description: 'Slide-out panel from screen edge',
    category: 'Overlay',
    interactive: true,
    cssVariables: [
      { name: '--ae-drawer-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-drawer-text-color', label: 'Text Color', type: 'color', default: '#f5f5f5' },
      {
        name: '--ae-drawer-backdrop-bg',
        label: 'Backdrop',
        type: 'color',
        default: 'rgba(0,0,0,0.5)',
      },
      {
        name: '--ae-drawer-width-md',
        label: 'Width',
        type: 'size',
        default: '400',
        unit: 'px',
        min: 200,
        max: 800,
      },
    ],
    defaultHtml: `<ae-button id="drawer-trigger">Open Drawer</ae-button>
<ae-drawer placement="right">
  <h3 slot="header">Drawer Title</h3>
  <p>Drawer content goes here. You can put forms, lists, or any content.</p>
  <div slot="footer">
    <ae-button variant="ghost" id="drawer-close">Close</ae-button>
    <ae-button>Save</ae-button>
  </div>
</ae-drawer>`,
    variants: [
      {
        name: 'Left',
        html: `<ae-button id="drawer-trigger">Open Left</ae-button>\n<ae-drawer placement="left">\n  <h3 slot="header">Left Drawer</h3>\n  <p>This drawer slides from the left.</p>\n</ae-drawer>`,
      },
    ],
  },
  {
    name: 'Menu',
    tag: 'ae-menu',
    description: 'Standalone action menu list',
    category: 'Overlay',
    cssVariables: [
      { name: '--ae-menu-bg', label: 'Background', type: 'color', default: '#1a1a1a' },
      { name: '--ae-menu-border', label: 'Border Color', type: 'color', default: '#333333' },
      {
        name: '--ae-menu-border-radius',
        label: 'Border Radius',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 0,
        max: 24,
      },
      { name: '--ae-menu-item-color', label: 'Item Color', type: 'color', default: '#f5f5f5' },
      { name: '--ae-menu-item-bg-hover', label: 'Item Hover', type: 'color', default: '#333333' },
      {
        name: '--ae-menu-item-padding',
        label: 'Item Padding',
        type: 'size',
        default: '8',
        unit: 'px',
        min: 4,
        max: 16,
      },
    ],
    defaultHtml: `<ae-menu>
  <ae-menu-item>Edit</ae-menu-item>
  <ae-menu-item>Copy</ae-menu-item>
  <ae-menu-item>Paste</ae-menu-item>
  <ae-menu-divider></ae-menu-divider>
  <ae-menu-item disabled>Delete</ae-menu-item>
</ae-menu>`,
  },

  // ─── Data ──────────────────────────────────────────────
  {
    name: 'Grid',
    tag: 'ae-grid',
    description:
      'Windowed data grid for large tables: sorting, filtering, grouping, pivot, editing, calculated columns, pages, charts, merged cells, a side bar, CSV, XLSX and PDF export',
    category: 'Data',
    interactive: true,
    registerImport: `import '@aetherui-kit/grid/define';`,
    script: gridDemoScript,
    cssVariables: [
      { name: '--ae-grid-bg', label: 'Background', type: 'color', default: '#111827' },
      { name: '--ae-grid-fg', label: 'Text Color', type: 'color', default: '#f9fafb' },
      {
        name: '--ae-grid-header-bg',
        label: 'Header Background',
        type: 'color',
        default: '#1f2937',
      },
      { name: '--ae-grid-border-color', label: 'Border Color', type: 'color', default: '#374151' },
      { name: '--ae-grid-accent-color', label: 'Accent Color', type: 'color', default: '#3b82f6' },
      { name: '--ae-grid-row-hover-bg', label: 'Row Hover', type: 'color', default: '#1f2937' },
      {
        name: '--ae-grid-height',
        label: 'Height',
        type: 'size',
        default: '420',
        unit: 'px',
        min: 200,
        max: 640,
      },
      {
        name: '--ae-grid-font-size',
        label: 'Font Size',
        type: 'size',
        default: '14',
        unit: 'px',
        min: 11,
        max: 18,
      },
      {
        name: '--ae-grid-cell-padding-x',
        label: 'Cell Padding',
        type: 'size',
        default: '12',
        unit: 'px',
        min: 4,
        max: 24,
      },
      {
        name: '--ae-grid-radius',
        label: 'Border Radius',
        type: 'size',
        default: '6',
        unit: 'px',
        min: 0,
        max: 16,
      },
    ],
    defaultHtml: gridDemoHtml(),
    variants: [
      { name: 'Grouped with totals', html: gridDemoHtml('data-pg-grouped') },
      {
        name: 'Row selection',
        html: gridDemoHtml('selection-mode="multiple" checkbox-selection'),
      },
      { name: 'Compact rows', html: gridDemoHtml('row-height="24" header-height="28"') },
      { name: 'Pivot', html: gridDemoHtml('', ['pivot', 'status-bar']) },
      {
        name: 'Column groups and row numbers',
        html: gridDemoHtml('', ['column-groups', 'row-numbers', 'status-bar']),
      },
      { name: 'Detail rows', html: gridDemoHtml('', ['detail']) },
      { name: 'Right to left', html: gridDemoHtml('', ['rtl', 'row-numbers']) },
      {
        name: 'Editing tools',
        html: gridDemoHtml('', ['fill-handle', 'batch', 'notes', 'editors']),
      },
      {
        name: 'Displays and a formula',
        html: gridDemoHtml('', ['displays', 'formula', 'status-bar']),
      },
      {
        name: 'Side bar and filter bar',
        html: gridDemoHtml('', ['side-bar', 'filter-bar']),
      },
      { name: 'Pages and a chart', html: gridDemoHtml('', ['pagination', 'chart']) },
      {
        name: 'Charts that filter and follow time',
        html: gridDemoHtml('', ['chart', 'time-chart']),
      },
      { name: 'Merged cells', html: gridDemoHtml('', ['merged']) },
      { name: 'Largest groups', html: gridDemoHtml('', ['top-groups', 'status-bar']) },
    ],
  },
];

export function getComponentByName(name: string): ComponentConfig | undefined {
  return componentConfigs.find((c) => c.name === name);
}

export function getComponentsByCategory(category: string): ComponentConfig[] {
  return componentConfigs.filter((c) => c.category === category);
}

export const categories = ['Form', 'Feedback', 'Navigation', 'Layout', 'Overlay', 'Data'] as const;
