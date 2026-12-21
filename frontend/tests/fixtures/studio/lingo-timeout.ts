// Director MX Lingo Dictionary pp. 154, 467, 471 and 667–670.
// Studio uses the name of a reviewed handler in place of executable text.
const reads = [
  'timeoutLength',
  'timeoutLapsed',
  'timeoutKeyDown',
  'timeoutMouse',
  'timeoutPlay',
  'timeoutScript',
  'pauseState',
]
  .map((property) => '  put the ' + property)
  .join('\n');

export const timeoutProbe = `on startMovie
${reads}
  set the timeoutLength to 120
  the timeoutLapsed = 60
  the timeoutKeyDown = FALSE
  the timeoutMouse = FALSE
  the timeoutPlay = TRUE
  the timeoutScript = "wake"
  pause
${reads}
end
on timeOut "wake"
  put event.handler
${reads}
  the timeoutScript = EMPTY
  cancel timeout
  continue
  put the timeoutScript
  put the pauseState
end`;

export const timeoutObservations = [
  [0, [10800, 0, true, true, false, '', false, 120, 60, false, false, true, 'wake', true]],
  [3000, ['wake', 120, 0, false, false, true, 'wake', true, '', false]],
] as const;
