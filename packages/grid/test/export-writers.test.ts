/**
 * A module that is loaded on first use (`lazy` in `internal/export-writers.ts`, which loads the
 * writers of Excel and PDF files): one load however many calls wait for it, and a load that
 * failed rejects every one of them and is tried again by the next call.
 */
import { expect } from '@open-wc/testing';
import { lazy } from '../src/internal/export-writers';

const rejection = async (promise: Promise<unknown>): Promise<Error> => {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('the promise did not reject');
};

describe('a module loaded on first use', () => {
  it('is loaded once for calls that start together and for every call after', async () => {
    let loads = 0;
    const module = { name: 'writer' };
    const writer = lazy(async () => {
      loads++;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return module;
    }, 'the writer');
    expect(writer.ready()).to.equal(undefined);
    const [a, b] = await Promise.all([writer.load(), writer.load()]);
    expect(a).to.equal(module);
    expect(b).to.equal(module);
    expect(writer.ready()).to.equal(module);
    expect(await writer.load()).to.equal(module);
    expect(loads).to.equal(1);
  });

  it('rejects every waiting call when the load fails, and loads again on the next call', async () => {
    let loads = 0;
    const cause = new TypeError('Failed to fetch dynamically imported module');
    const writer = lazy(async () => {
      loads++;
      await Promise.resolve();
      if (loads === 1) throw cause;
      return 'writer';
    }, 'the Excel export');
    const [first, second] = await Promise.all([rejection(writer.load()), rejection(writer.load())]);
    expect(loads).to.equal(1);
    expect(first).to.equal(second);
    expect(first.message).to.equal(
      '[ae-grid] the Excel export could not be loaded: TypeError: Failed to fetch dynamically imported module',
    );
    expect(first.cause).to.equal(cause);
    expect(writer.ready()).to.equal(undefined);
    expect(await writer.load()).to.equal('writer');
    expect(loads).to.equal(2);
  });
});
