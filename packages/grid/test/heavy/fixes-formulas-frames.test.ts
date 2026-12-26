import { fixesFormulas, FRAMES } from '../fixes-formulas-suite';

// The heavy run: the same tests as test/fixes-formulas.test.ts, with the page held to frames.
fixesFormulas('fixes: calculated columns and the page, held to frames', FRAMES);
