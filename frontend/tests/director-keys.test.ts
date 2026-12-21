import { expect, it } from 'vitest';
import { directorKey, directorKeyCode, isDirectorKeyCode } from '../src/behaviors/director-keys';

it('keeps the physical position independent of layout, case and character width', () => {
  expect(directorKeyCode('KeyA')).toBe(0);
  expect(isDirectorKeyCode(0)).toBe(true);
  expect(directorKey('q', 'KeyA')).toBe('q');
  expect(directorKey('A', 'KeyA')).toBe('A');
  expect(directorKey('Å', 'BracketLeft')).toBe('Å');
  expect(directorKey('🎮', 'KeyB')).toBe('🎮');
  expect(directorKey(' ', 'Space')).toBe(' ');
  expect(directorKey('Dead', 'Quote')).toBe('');
  expect(directorKey('Shift', 'ShiftRight')).toBe('');
  expect(directorKey('', '')).toBe('');
});

it.each([
  ['Enter', 'Enter', 36, '\n'],
  ['Enter', 'NumpadEnter', 76, '\x03'],
  ['Tab', 'Tab', 48, '\t'],
  ['Backspace', 'Backspace', 51, '\b'],
  ['Escape', 'Escape', 53, '\x1b'],
  ['Insert', 'Insert', 114, '\x05'],
  ['Help', 'Help', 114, '\x05'],
  ['Home', 'Home', 115, '\x01'],
  ['PageUp', 'PageUp', 116, '\x0b'],
  ['Delete', 'Delete', 117, '\x7f'],
  ['End', 'End', 119, '\x04'],
  ['PageDown', 'PageDown', 121, '\f'],
  ['F1', 'F1', 122, '\x10'],
  ['F12', 'F12', 111, '\x10'],
  ['ArrowLeft', 'ArrowLeft', 123, '\x1c'],
  ['ArrowRight', 'ArrowRight', 124, '\x1d'],
  ['ArrowDown', 'ArrowDown', 125, '\x1f'],
  ['ArrowUp', 'ArrowUp', 126, '\x1e'],
  ['ArrowUp', 'Numpad8', 91, '\x1e'],
  ['8', 'Numpad8', 91, '8'],
  ['8', 'Digit8', 28, '8'],
] as const)('maps key %s at %s to code %i and its character', (key, code, number, character) => {
  expect(directorKeyCode(code)).toBe(number);
  expect(isDirectorKeyCode(number)).toBe(true);
  expect(directorKey(key, code)).toBe(character);
});

it('maps distinct positions for letters, modifiers and function keys', () => {
  expect(
    [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => directorKeyCode('Key' + letter)),
  ).toEqual([
    0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9, 13, 7, 16, 6,
  ]);
  expect(['MetaLeft', 'ShiftLeft', 'AltLeft', 'ControlLeft'].map(directorKeyCode)).toEqual([
    55, 56, 58, 59,
  ]);
  expect(['MetaRight', 'ShiftRight', 'AltRight', 'ControlRight'].map(directorKeyCode)).toEqual([
    54, 60, 61, 62,
  ]);
  expect(Array.from({ length: 20 }, (_, i) => directorKeyCode('F' + (i + 1)))).toEqual([
    122, 120, 99, 118, 96, 97, 98, 100, 101, 109, 103, 111, 105, 107, 113, 106, 64, 79, 80, 90,
  ]);
});

it('keeps empty, unsupported and inherited names distinct from KeyA', () => {
  for (const code of ['', 'a', 'Keya', 'F24', 'BrowserBack', 'constructor', '__proto__']) {
    expect(directorKeyCode(code)).toBe(-1);
  }
  expect(directorKey('toString', 'KeyA')).toBe('');
  for (const value of [-1, 0.1, 52, 66, 68, 70, 77, 108, 112, 127, NaN, Infinity, '0', false, null])
    expect(isDirectorKeyCode(value)).toBe(false);
});
