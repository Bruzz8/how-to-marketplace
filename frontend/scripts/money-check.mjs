import assert from 'node:assert/strict';
import { parseMajorToMinor } from '../src/lib/money.js';

assert.equal(parseMajorToMinor('12.34', 'USD'), '1234');
assert.equal(parseMajorToMinor('12.5', 'KES'), '1250');
assert.equal(parseMajorToMinor('125', 'JPY'), '125');
assert.equal(parseMajorToMinor('0.01', 'USD'), '1');
assert.equal(parseMajorToMinor('1.234', 'USD'), null);
assert.equal(parseMajorToMinor('1.2', 'JPY'), null);
assert.equal(parseMajorToMinor('1,000', 'USD'), null);
assert.equal(parseMajorToMinor('-1.00', 'USD'), null);
assert.equal(parseMajorToMinor('1.00', 'XXX'), null);

console.log('Currency amount parsing checks passed.');
