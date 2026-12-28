import { html, fixture, expect, oneEvent, aTimeout } from '@open-wc/testing';
import { type AeFilePicker, type AeFilePickerRejection, defineAeFilePicker } from '../index.js';
import {
  getComponentStyles,
  assertNoHardcodedColors,
} from '../../test-utils/theme-test-helpers.js';

defineAeFilePicker();

const file = (name: string, type = 'text/plain', size = 4, lastModified = 1) =>
  new File(['x'.repeat(size)], name, { type, lastModified });

const dropzone = (el: AeFilePicker) =>
  el.shadowRoot!.querySelector<HTMLButtonElement>('[part="dropzone"]')!;
const nativeInput = (el: AeFilePicker) =>
  el.shadowRoot!.querySelector<HTMLInputElement>('input[type="file"]')!;
const names = (el: AeFilePicker) =>
  [...el.shadowRoot!.querySelectorAll('[part="file-name"]')].map((node) =>
    node.textContent!.trim(),
  );
const removeButtons = (el: AeFilePicker) => [
  ...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('[part="remove"]'),
];

/** Chooses files as the file dialog would. */
const choose = async (el: AeFilePicker, files: File[]) => {
  const transfer = new DataTransfer();
  for (const item of files) transfer.items.add(item);
  nativeInput(el).files = transfer.files;
  nativeInput(el).dispatchEvent(new Event('change', { bubbles: true }));
  await el.updateComplete;
};

/** Drops files on the drop zone. */
const drop = async (el: AeFilePicker, files: File[]) => {
  const dataTransfer = new DataTransfer();
  for (const item of files) dataTransfer.items.add(item);
  const init = { dataTransfer, bubbles: true, cancelable: true, composed: true };
  const over = new DragEvent('dragover', init);
  dropzone(el).dispatchEvent(over);
  await el.updateComplete;
  const dragging = dropzone(el).classList.contains('dragging');
  dropzone(el).dispatchEvent(new DragEvent('drop', init));
  await el.updateComplete;
  return { accepted: over.defaultPrevented, dragging };
};

describe('ae-file-picker', () => {
  it('registers once and renders a drop zone button with its label', async () => {
    defineAeFilePicker();
    const el = await fixture<AeFilePicker>(
      html`<ae-file-picker label="Statement" required help-text="CSV or PDF"></ae-file-picker>`,
    );
    expect(customElements.get('ae-file-picker')).to.equal(el.constructor);
    const button = dropzone(el);
    expect(button.type).to.equal('button');
    expect(button.getAttribute('aria-describedby')).to.equal('help required');
    expect(el.shadowRoot!.getElementById('required')!.textContent).to.equal('Required');
    expect(el.shadowRoot!.querySelector('[part="label"]')!.textContent).to.contain('Statement');
    expect(button.textContent).to.contain('Choose a file or drop it here');
    await expect(el).to.be.accessible();
  });

  it('names the drop zone from aria-label when there is no label', async () => {
    const el = await fixture<AeFilePicker>(
      html`<ae-file-picker aria-label="Upload a statement"></ae-file-picker>`,
    );
    expect(dropzone(el).getAttribute('aria-label')).to.equal('Upload a statement');
    await expect(el).to.be.accessible();
  });

  it('reflects accept and multiple onto the native input', async () => {
    const el = await fixture<AeFilePicker>(
      html`<ae-file-picker accept=".csv,image/*" multiple></ae-file-picker>`,
    );
    expect(nativeInput(el).accept).to.equal('.csv,image/*');
    expect(nativeInput(el).multiple).to.be.true;
    expect(dropzone(el).textContent).to.contain('Choose files or drop them here');
    el.multiple = false;
    await el.updateComplete;
    expect(nativeInput(el).multiple).to.be.false;
  });

  it('opens the file dialog from the drop zone, and not while disabled', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker label="File"></ae-file-picker>`);
    let opened = 0;
    nativeInput(el).click = () => {
      opened += 1;
    };
    dropzone(el).click();
    expect(opened).to.equal(1);

    el.disabled = true;
    await el.updateComplete;
    expect(dropzone(el).disabled).to.be.true;
    dropzone(el).click();
    expect(opened).to.equal(1);
  });

  it('keeps the drop zone a tab stop that the keyboard activates, and none while disabled', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker label="File"></ae-file-picker>`);
    // A native button in the tab order: Enter and Space activate it as the browser does.
    expect(dropzone(el).localName).to.equal('button');
    expect(dropzone(el).tabIndex).to.equal(0);
    expect(dropzone(el).matches(':disabled')).to.be.false;
    expect(nativeInput(el).tabIndex).to.equal(-1);

    el.disabled = true;
    await el.updateComplete;
    expect(dropzone(el).matches(':disabled')).to.be.true;
  });

  it('moves focus to the drop zone when the host is focused', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker label="File"></ae-file-picker>`);
    el.focus();
    expect(el.shadowRoot!.activeElement).to.equal(dropzone(el));
  });

  it('lists a chosen file and reports it', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker label="File"></ae-file-picker>`);
    const report = file('report.csv', 'text/csv', 2048);
    setTimeout(() => choose(el, [report]));
    const event = await oneEvent(el, 'ae-file-picker-change');
    expect(event.detail.files).to.deep.equal([report]);
    expect(event.bubbles && event.composed).to.be.true;
    await el.updateComplete;
    expect(names(el)).to.deep.equal(['report.csv']);
    expect(el.shadowRoot!.querySelector('[part="file-size"]')!.textContent!.trim()).to.equal(
      '2.0 KB',
    );
    expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).to.equal('1 file added.');
    await expect(el).to.be.accessible();
  });

  it('replaces the file without multiple and adds without duplicates with it', async () => {
    const single = await fixture<AeFilePicker>(html`<ae-file-picker></ae-file-picker>`);
    await choose(single, [file('a.txt')]);
    await choose(single, [file('b.txt')]);
    expect(names(single)).to.deep.equal(['b.txt']);

    const many = await fixture<AeFilePicker>(html`<ae-file-picker multiple></ae-file-picker>`);
    await choose(many, [file('a.txt'), file('b.txt')]);
    await choose(many, [file('b.txt'), file('c.txt')]);
    expect(names(many)).to.deep.equal(['a.txt', 'b.txt', 'c.txt']);

    many.multiple = false;
    await many.updateComplete;
    expect(names(many)).to.deep.equal(['a.txt']);
  });

  it('returns a copy from files', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker multiple></ae-file-picker>`);
    await choose(el, [file('a.txt')]);
    el.files.pop();
    expect(el.files).to.have.length(1);
  });

  it('leaves out files by type, size and count, and reports each with its reason', async () => {
    const el = await fixture<AeFilePicker>(
      html`<ae-file-picker
        multiple
        accept=".csv, image/*, application/pdf"
        max-size="10"
        max-files="2"
      ></ae-file-picker>`,
    );
    const offered = [
      file('ok.CSV', 'text/csv'),
      file('photo.png', 'image/png'),
      file('notes.txt', 'text/plain'),
      file('big.pdf', 'application/pdf', 11),
      file('extra.pdf', 'application/pdf'),
    ];
    setTimeout(() => choose(el, offered));
    const event = await oneEvent(el, 'ae-file-picker-reject');
    const rejected = event.detail.rejected as AeFilePickerRejection[];
    expect(rejected.map(({ file: f, reason }) => [f.name, reason])).to.deep.equal([
      ['notes.txt', 'type'],
      ['big.pdf', 'size'],
      ['extra.pdf', 'count'],
    ]);
    await el.updateComplete;
    expect(names(el)).to.deep.equal(['ok.CSV', 'photo.png']);
    const status = el.shadowRoot!.querySelector('[role="status"]')!.textContent!;
    expect(status).to.contain('2 files added.');
    expect(status).to.contain('big.pdf not added: too large.');
  });

  it('fires no change event when every offered file is left out', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker accept=".csv"></ae-file-picker>`);
    let changes = 0;
    el.addEventListener('ae-file-picker-change', () => (changes += 1));
    await choose(el, [file('notes.txt')]);
    expect(changes).to.equal(0);
    expect(el.files).to.deep.equal([]);
  });

  it('treats limits that are not positive numbers as no limit', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker multiple></ae-file-picker>`);
    for (const value of [
      0,
      -5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      'many' as unknown as number,
    ]) {
      el.maxSize = value;
      el.maxFiles = value;
      el.clear();
      await choose(el, [file('a.txt', 'text/plain', 50), file('b.txt', 'text/plain', 50)]);
      expect(el.files, String(value)).to.have.length(2);
    }
  });

  it('takes dropped files and shows the drag state', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker multiple></ae-file-picker>`);
    const result = await drop(el, [file('a.txt'), file('b.txt')]);
    expect(result).to.deep.equal({ accepted: true, dragging: true });
    expect(names(el)).to.deep.equal(['a.txt', 'b.txt']);
    expect(dropzone(el).classList.contains('dragging')).to.be.false;
  });

  it('ignores drops while disabled', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker disabled></ae-file-picker>`);
    const result = await drop(el, [file('a.txt')]);
    expect(result).to.deep.equal({ accepted: false, dragging: false });
    expect(el.files).to.deep.equal([]);
  });

  it('removes a file from its button, reports it and keeps focus in the list', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker multiple></ae-file-picker>`);
    await choose(el, [file('a.txt'), file('b.txt'), file('c.txt')]);
    expect(removeButtons(el)[1].getAttribute('aria-label')).to.equal('Remove b.txt');

    setTimeout(() => removeButtons(el)[1].click());
    const event = await oneEvent(el, 'ae-file-picker-change');
    expect(event.detail.files.map((f: File) => f.name)).to.deep.equal(['a.txt', 'c.txt']);
    await aTimeout(0);
    expect(el.shadowRoot!.activeElement).to.equal(removeButtons(el)[1]);

    removeButtons(el)[1].click();
    await aTimeout(0);
    expect(el.shadowRoot!.activeElement).to.equal(removeButtons(el)[0]);

    removeButtons(el)[0].click();
    await aTimeout(0);
    expect(names(el)).to.deep.equal([]);
    expect(el.shadowRoot!.activeElement).to.equal(dropzone(el));
    expect(el.shadowRoot!.querySelector('[role="status"]')!.textContent).to.equal('a.txt removed.');
  });

  it('changes the list from code without events', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker multiple></ae-file-picker>`);
    await choose(el, [file('a.txt'), file('b.txt')]);
    let changes = 0;
    el.addEventListener('ae-file-picker-change', () => (changes += 1));
    el.removeFile(5);
    el.removeFile(0);
    await el.updateComplete;
    expect(names(el)).to.deep.equal(['b.txt']);
    el.clear();
    await el.updateComplete;
    expect(names(el)).to.deep.equal([]);
    expect(changes).to.equal(0);
  });

  describe('in a form', () => {
    const inForm = async (picker: unknown) => {
      const form = await fixture<HTMLFormElement>(html`<form>${picker}</form>`);
      const el = form.querySelector('ae-file-picker')!;
      await el.updateComplete;
      return { form, el };
    };

    it('submits each chosen file under its name', async () => {
      const { form, el } = await inForm(
        html`<ae-file-picker name="docs" multiple></ae-file-picker>`,
      );
      expect(new FormData(form).getAll('docs')).to.deep.equal([]);
      await choose(el, [file('a.txt'), file('b.txt')]);
      const sent = new FormData(form).getAll('docs') as File[];
      expect(sent.map((f) => f.name)).to.deep.equal(['a.txt', 'b.txt']);

      el.name = 'papers';
      await el.updateComplete;
      expect(new FormData(form).getAll('docs')).to.deep.equal([]);
      expect(new FormData(form).getAll('papers')).to.have.length(2);
    });

    it('submits nothing without a name or while disabled', async () => {
      const unnamed = await inForm(html`<ae-file-picker></ae-file-picker>`);
      await choose(unnamed.el, [file('a.txt')]);
      expect([...new FormData(unnamed.form).keys()]).to.deep.equal([]);

      const disabled = await inForm(html`<ae-file-picker name="docs"></ae-file-picker>`);
      await choose(disabled.el, [file('a.txt')]);
      disabled.el.disabled = true;
      await disabled.el.updateComplete;
      expect([...new FormData(disabled.form).keys()]).to.deep.equal([]);
    });

    it('is invalid while required and empty', async () => {
      const { form, el } = await inForm(
        html`<ae-file-picker name="docs" required></ae-file-picker>`,
      );
      expect(form.checkValidity()).to.be.false;
      expect(el.checkValidity()).to.be.false;
      await choose(el, [file('a.txt')]);
      expect(form.checkValidity()).to.be.true;
      removeButtons(el)[0].click();
      await aTimeout(0);
      expect(form.checkValidity()).to.be.false;
      el.required = false;
      await el.updateComplete;
      expect(form.checkValidity()).to.be.true;
    });

    it('has the new files and validity in the form when the change event fires', async () => {
      const { form, el } = await inForm(
        html`<ae-file-picker name="doc" label="Document" required></ae-file-picker>`,
      );
      const seen: Array<{ names: string[]; valid: boolean }> = [];
      el.addEventListener('ae-file-picker-change', () =>
        seen.push({
          names: new FormData(form).getAll('doc').map((entry) => (entry as File).name),
          valid: el.checkValidity(),
        }),
      );
      await choose(el, [file('a.txt')]);
      await choose(el, [file('b.txt')]);
      expect(seen).to.deep.equal([
        { names: ['a.txt'], valid: true },
        { names: ['b.txt'], valid: true },
      ]);

      // And right after a change from code, before the next render.
      el.removeFile(0);
      expect(new FormData(form).getAll('doc')).to.deep.equal([]);
      expect(el.checkValidity()).to.be.false;
    });

    it('can be cleared before its first render', () => {
      const el = document.createElement('ae-file-picker') as AeFilePicker;
      el.required = true;
      el.clear();
      expect(el.files).to.deep.equal([]);
      expect(el.checkValidity()).to.be.false;
    });

    it('clears on form reset', async () => {
      const { form, el } = await inForm(html`<ae-file-picker name="docs"></ae-file-picker>`);
      await choose(el, [file('a.txt')]);
      form.reset();
      await el.updateComplete;
      expect(el.files).to.deep.equal([]);
      expect(names(el)).to.deep.equal([]);
    });

    it('is disabled by a disabled fieldset', async () => {
      const form = await fixture<HTMLFormElement>(
        html`<form>
          <fieldset disabled><ae-file-picker name="docs"></ae-file-picker></fieldset>
        </form>`,
      );
      const el = form.querySelector('ae-file-picker')!;
      await el.updateComplete;
      expect(dropzone(el).disabled).to.be.true;
      await drop(el, [file('a.txt')]);
      expect(el.files).to.deep.equal([]);
    });
  });

  it('shows an error and marks the drop zone invalid', async () => {
    const el = await fixture<AeFilePicker>(
      html`<ae-file-picker label="File" error="Upload failed"></ae-file-picker>`,
    );
    expect(dropzone(el).getAttribute('aria-invalid')).to.equal('true');
    expect(dropzone(el).getAttribute('aria-describedby')).to.equal('error');
    expect(el.shadowRoot!.querySelector('[part="error-text"]')!.textContent).to.contain(
      'Upload failed',
    );
    await expect(el).to.be.accessible();
  });

  it('has no hardcoded colors', async () => {
    const el = await fixture<AeFilePicker>(html`<ae-file-picker></ae-file-picker>`);
    assertNoHardcodedColors(getComponentStyles(el), { componentName: 'FilePicker' });
  });
});
