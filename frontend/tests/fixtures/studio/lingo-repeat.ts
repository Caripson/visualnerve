// Director MX Lingo Dictionary pp. 223, 433 and 544–547.
// The inner loop skips column 2 and stops before columns 4 and 5 on each row.
export const repeatProbe = `on startMovie
  repeat with i = 1 to 3
    put i
  end repeat
  repeat with i = 20 down to 15
    put i
  end repeat
  repeat with i in [1, 2, 3, 4]
    put i
  end repeat
  local fuel as number = 3
  repeat while fuel > 0
    set fuel to fuel - 1
    put fuel
  end repeat
  repeat with row = 1 to 2
    repeat with cell = 1 to 5
      if cell == 4 then exit repeat
      if (cell mod 2) == 0 then next repeat
      put row * 10 + cell
    end repeat
  end repeat
end`;

const byLine = [
  [3, [1, 2, 3]],
  [6, [20, 19, 18, 17, 16, 15]],
  [9, [1, 2, 3, 4]],
  [14, [2, 1, 0]],
  [20, [11, 13, 21, 23]],
] as const;

export const repeatExpected = byLine.flatMap(([, values]) => [...values]);
export const repeatLines = byLine.flatMap(([line, values]) => values.map(() => line));
