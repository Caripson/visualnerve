// Director MX Lingo Dictionary pp. 326–328 and 332. A physical KeyA can type q.
export const keyQueries = [
  'the key',
  'the keyPressed',
  'keyPressed()',
  'the keyCode',
  'keyPressed(0)',
  'keyPressed("KeyA")',
  'keyPressed("q")',
  'keyPressed("a")',
  'keyPressed("b")',
  'keyPressed("q") and keyPressed ("b")',
];
const reads = keyQueries.map((query) => '  put ' + query);
export const keyProbe = ['on startMovie', ...reads, 'end', 'on movieKey', ...reads, 'end'].join(
  '\n',
);
export const keyObservations = [
  ['start', '', '', ['', '', '', -1, false, false, false, false, false, false]],
  ['down', 'KeyA', 'q', ['q', 'q', 'q', 0, true, true, true, false, false, false]],
  ['down', 'KeyB', 'b', ['b', 'b', 'b', 11, true, true, true, false, true, true]],
  ['up', 'KeyB', 'b', ['b', 'b', 'b', 11, true, true, true, false, false, false]],
  ['up', 'KeyA', 'q', ['b', 'b', 'b', 11, false, false, false, false, false, false]],
] as const;
