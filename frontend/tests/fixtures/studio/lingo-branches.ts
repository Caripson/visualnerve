// Director MX Lingo Dictionary pp. 120, 213, 301, 328 and 455.
// Feed fixed keys through the branches so the same movie runs without a keyboard.
export const branchProbe = `on startMovie
  repeat with pressed in ["A", "B", "C", "Q"]
    case (pressed) of
      "A": put "Apple"
      "B", "C":
        put pressed
        put "Oranges"
      otherwise:
        put "Invalid key"
    end case
  end repeat
  repeat with choice in ["C", "Q"]
    case choice
      of "A": put "Apple"
      of "B", "C": put "Mango"
      otherwise put "Beep"
    end case
  end repeat
  repeat with code in [123, 126, 125, 124]
    case code of
      123: put "Left"
      126: put "Forward"
      125: put "Back"
      124: put "Right"
    end case
  end repeat
  repeat with n = 1 to 3
    if n = 1 then put "Ready"
    if n = 3 then
      put "Go"
    else if n = 2 then
      put "Set"
    else
      put "Start"
    end if
  end repeat
end`;

const observations = [
  [4, 'Apple'],
  [6, 'B'],
  [7, 'Oranges'],
  [6, 'C'],
  [7, 'Oranges'],
  [9, 'Invalid key'],
  [15, 'Mango'],
  [16, 'Beep'],
  [21, 'Left'],
  [22, 'Forward'],
  [23, 'Back'],
  [24, 'Right'],
  [28, 'Ready'],
  [34, 'Start'],
  [32, 'Set'],
  [30, 'Go'],
] as const;

export const branchExpected = observations.map(([, value]) => value);
export const branchLines = observations.map(([line]) => line);
