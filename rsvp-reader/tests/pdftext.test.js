import test from 'node:test';
import assert from 'node:assert/strict';
import { toLines, pagesToBlocks } from '../js/pdftext.js';

test('placeholder', () => { assert.ok(toLines([]).length === 0 && pagesToBlocks([{ height: 100, lines: [] }]).length === 0); });
