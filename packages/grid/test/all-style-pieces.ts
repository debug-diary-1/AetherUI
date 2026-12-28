/**
 * Every piece of the grid's stylesheet, for tests that compare what a grid has with what exists.
 * Importing a piece registers nothing.
 */
import { featureStyles } from '../src/styles/all-features';
import { coreStyles } from '../src/styles/core';

export const allStylePieces = [...coreStyles, ...featureStyles];
