# Visual Nerve Script language contract

Version 1 records the original preview language. Version 2 adds state, structured control flow, status changes and delayed messages. Version 3 adds manual workflows and typed editor actions. A Behavior definition can run through a node binding or its manual handler. This contract covers compilation, action proposals and the boundaries of the editor and simulator hosts. [CAR-179](https://linear.app/caripson/issue/CAR-179/sprak-1-versionssatt-grammatik-och-vardgranssnitt)

## Version and identity

`compileBehavior(source, version)` defaults to version 1 when the caller omits the version. The editor and simulator compile the recorded version from each saved definition or captured run, including versions 1 through 3. `compilePreviewBehavior(source, version)` checks compatibility with the original version 1 preview. An unsupported version yields a `version` diagnostic at line 1, column 1 before parsing. The storage envelope can retain unsupported source for inspection.

The diagram library stores a stable definition ID, name, language version, active source and optional draft source. Each binding has its own ID, node and definition references, enabled state and parameter values. Binding array order is execution order. A saved draft may contain invalid code. The previously activated source remains the executable version. Changing one binding's values leaves the other bindings independent. The graph envelope allows 50 definitions, 500 bindings, 120 UTF-16 code units per display name, 32,768 per active or draft source and 32 parameter entries per binding. Graph storage limits and rules for trust, migration and ID remapping belong to the hosts. [Behavior document model](../frontend/src/behaviors/document.ts) · [CAR-186](https://linear.app/caripson/issue/CAR-186/behaviors-kanonisk-lagring-dokumentversioner-och-id-remappning) · [CAR-187](https://linear.app/caripson/issue/CAR-187/behaviors-fortroende-import-och-samarbete)

## Execution approval

Behavior controls and execution are available by default in the isolated production app. On staging and in development, `?behaviors=1` opens the preview. Execution requires approval of the source in either environment.

The local editor asks for approval of the exact source and its language version. Open **Behavior library**, edit a definition, and review **Saved source** before choosing **Allow saved source**. **Activate source** saves and approves the source visible in the editor. Saving a draft leaves the separately approved source in place. The **Enabled** binding checkbox controls participation among approved Behaviors and remains part of the portable document.

Approval applies to the diagram currently open in that tab. A different source revision requires review. Reopen, replacement, workspace lock and entry to a live collaboration session end the approval. **Revoke execution trust** removes approval without changing saved source or binding settings. Imports, backups, history and REST/MCP graph data carry definitions and bindings without granting execution authority. The current editor and simulator support execution in local diagrams. Live collaboration disables execution and source approval for owners, editors and viewers while the room is active.

An authorized simulator run keeps its captured source for replay while its approval is valid. Explicit revocation or leaving the diagram ends that authority. To replay a saved run after reopening the diagram, inspect its captured source in the run trace and approve replay for that archive. The archive approval applies to replay of that snapshot in the open diagram. It leaves the active definitions and permission for new runs unchanged.

The template library stores built-in and workspace-local source revisions. Copying a template creates an editable draft with a fresh definition ID. Applying a later template revision in the same language version replaces the draft and keeps the approved active source in place until activation.

## Studio version 4 Message output

A Studio v4 handler or function can print a value with `put expression`. The interpreter evaluates the expression once, then emits its value with the statement’s source line and column. If a function prints while calculating that value, the function’s output comes first. The [text editing forms](#studio-text-chunks) take a destination and emit no message. The function `put(map, key, value)` returns a new map. See [Message in Studio](../hugo/content/help/visual-nerve-script.md#print-values-with-put).

### Inspect globals and locals

With `capabilities.studioShowVariables`, use `showGlobals` or `showLocals` as a standalone command in a Studio v4 handler or function. Each variable produces one `name = value` line at the command’s source location. An empty scope produces no values. Both commands use the same formatting and output budget as `put`, including symbol spelling, decimal precision, list notation and `VOID`. Text appears without surrounding quotes. Inspecting variables leaves them unchanged. [Run the example in Message](../hugo/content/help/visual-nerve-script.md#inspect-globals-and-locals)

- `showLocals` prints the current function’s arguments in parameter order, followed by visible locals in declaration order. In a handler it shows the handler’s visible locals. Active enclosing blocks count. The caller’s locals, event fields, attachment parameters and instance properties stay out of this list.
- `showGlobals` prints current global values in declaration order. During playback this includes globals declared by other scripts in the run. An isolated trial starts from the selected program’s declared values, including when its event comes from a captured trace row.

### Statement debugger

[Message → Debug](../hugo/content/help/visual-nerve-script.md#step-through-a-script) is available in editable Studio sessions. It stops before an executable statement in the captured v4 source. Breakpoints match the definition ID, complete source text and one-based line. The selected stack frame determines the visible names. The innermost frame comes first. The caller stays on the calling statement until the function returns. Loop iterations and repeated visits to a Score frame create separate stops.

**Step into** advances to the next statement. **Step over** runs deeper calls and stops at the next statement at the current depth or closer to the handler. **Step out** returns toward the caller. Explicit breakpoints in intervening calls still apply. The selected frame affects inspection only. Step commands always start at the innermost frame.

A watch reads captured locals, arguments, parameters, properties, globals and event fields. An unqualified local takes precedence over a global. Use `local.name`, `global.name`, `parameter.name`, `property.name` or `event.name` for direct inspection. A formula such as `float(n) / 2` gets its own evaluation budget and resolves values from the selected frame. User functions, commands and live host reads are unavailable. An error stays with its watch. Watching never advances the movie's random state, changes a timer, records an input or prints output. A displayed value is limited to 512 UTF-16 code units.

### Statement and Cast load tracing

With `capabilities.studioScriptTrace`, Studio exposes three movie-wide settings. Read them with `the trace`, `the traceLoad` and `the traceLogFile`. A new run or reset restores the defaults. Write a setting with either `the trace = TRUE` or `set the trace to TRUE`. Later handlers see changes made by successful evaluations. [Trace three visits to the same frame](../hugo/content/help/visual-nerve-script.md#trace-three-visits-to-one-frame)

| Setting | Default | Behavior |
| --- | --- | --- |
| `the trace` | `FALSE` | `the trace = TRUE` starts statement tracing. The interpreter emits the trimmed source line before executing a statement in a handler or function. It reports the executed branch and each execution of a loop body. Blank lines, standalone comments and block endings produce no entries. The trace includes `the trace = FALSE` when that line turns tracing off. |
| `the traceLoad` | `0` | Level 0 disables load output. Level 1 reports the Cast member name. Level 2 includes the current frame and the movie name captured at the start of the run. |
| `the traceLogFile` | `EMPTY` | A nonempty string labels new output. Use up to 128 UTF-16 code units without C0 controls. Assign `EMPTY` to stop labeling entries. A label never opens a file or triggers a download. |

A Cast load means the first placement of an authored Cast member in the run. This includes untimed placements at startup, Score spans and placements from code. The first placement counts even when tracing is off. Reusing the member or revisiting the frame does not cause a second load record. Browser playback has no disk offsets. A handler trial has no live placement history and emits no load records.

Each successful handler evaluation, including its function calls, has separate budgets for printed values (`put`, `showLocals` and `showGlobals`) and statement traces. Each category permits up to 32 entries, 1,024 UTF-16 code units per entry and 4,096 units in total. The combined output can therefore contain 64 entries. `outputTruncated` indicates shortening or omission. A failed evaluation discards pending output and setting changes. Printing and tracing propose no effects.

The Message window keeps the latest 128 entries per run across all categories. A visit number identifies the Score arrival, including another visit to the same frame. Clearing the view leaves replay unchanged. A user can select a log name and click **Save trace log** to download only the retained, uncleared entries with that label. Studio derives a safe local `.txt` filename. The standalone Player uses the same settings and records internally while keeping the log hidden from the audience.

REST and MCP omit live Message history. Run state exposes current `traceSettings` when in use, and an event trace row can carry the settings at handler entry. An isolated trial can supply `traceSettings` to override captured settings. A successful result can return `traceSettings`, `nextTraceSettings` and its own ordered `output`. A statement entry has `category: "statement"`. Printed values omit `category`. Entries can include `logFile`, `functionName` and a module’s `sourceId`.

## Studio version 4 Explore input

In the Studio development host, a reviewed Studio Behavior can use `set control ID to VALUE`. Supply the saved Explore control UUID as a text expression and a boolean, integer or decimal expression that satisfies the control's type, choices or range and increment.

```text
parameter primaryRoute as text

on frameEntered
  set control primaryRoute to false
end
```

The host validates the value against the control captured by the run, then queues it for the next eligible model boundary. The change appears in the live Explore journal with source `behavior`. The saved diagram and the control's initial value remain intact. Reset reinitializes the model from the capture. [Studio host contract](STUDIO_DEV_CONTRACT.md)

Bind the saved UUID to a text parameter for a reusable attachment. The **Explore control** picker in the Behavior editor saves the selected control's ID in that attachment. Copies and imports that assign new Explore control IDs update the matching attachment values, including a target supplied by the parameter's default. Studio preserves the exact source text. An attached Behavior with a known control target prevents removal of that control until the reference is updated or detached.

Studio v4 accepts signed decimal literals with digits on both sides of the point, such as `-0.25` and `2.0`. Use `parameter rate as decimal = 1800.5` for a per-attachment override or `local rate as decimal = 1800.5` inside a handler. Decimal parameters accept finite JSON numbers and can be compared with other decimals. Timer periods and repeat counts use the integer type `number`. The Studio bridge reports `capabilities.decimalExploreValues`. [Save an attachment](STUDIO_DEV_MCP.md#edit-saved-studio-objects)

## Studio version 4 functions and collections

Studio accepts typed `function name(arg as TYPE) as TYPE` blocks before handlers. Close with `end function`. Ordinary functions see their arguments and locals. Parent methods can also use instance properties and declared globals. A function can call built-ins, imported module functions, earlier functions or itself. All paths must return the declared type. Function calls and parenthesized expressions work inside expressions. A signed literal following the first physics coordinate still denotes the second coordinate. Parenthesize subtraction in the first coordinate to remove ambiguity. Versions 1–3 keep their original grammar.

Properties, globals, locals and function arguments and results can hold a homogeneous list or text-keyed map of a scalar type, a mixed list or a property list. Collections have value semantics. Each collection allows up to 64 entries and 16,384 UTF-16 code units across keys, text and symbol names, including nested entries. Use `[]` for an empty linear list, `[:]` for an empty property list and `{}` for an empty typed map. Commands assign a new value to the named variable. Functions return a value. The language reference lists [built-ins, arithmetic and a runnable quiz](../hugo/content/help/visual-nerve-script.md#studio-functions-and-collections). Attachment parameters accept `text`, `number`, `decimal` and `boolean`.

Studio caps each handler at 32 calls including built-ins and eight simultaneous user function frames. Each function accepts at most 16 arguments. Parentheses and calls can nest 16 levels in an expression. The 128-instruction handler limit covers calls, arithmetic and each copied collection entry in addition to the statement, condition and loop costs. Failure discards all staged writes and proposals. `sample(seed, limit)` uses a fresh `studio.sample` stream with the supplied integer seed and returns an integer from 1 through limit. It does not consume simulation randomness.

### Symbols and linear list commands

With `capabilities.studioListCommands`, Studio v4 accepts `symbol` as a type for locals, properties, globals, function arguments and results, and values in typed lists and maps. A symbol literal such as `#Bay` starts with a hash and a Unicode letter or underscore. The rest of the name can include Unicode letters, numbers and underscores. The name is limited to 200 UTF-16 code units. A script line starting with `#` is a comment, as is a hash after a complete expression. Write `# comment` for an unambiguous comment. In an expression position, `#Bay` denotes a symbol and `"#Bay"` denotes text. [Runnable example on a Stage sign](../hugo/content/help/visual-nerve-script.md#sort-stops-on-a-sign)

- `symbol("Bay")` and `"Bay".symbol` convert a valid name to a symbol. `put #Bay` displays `#Bay`. `string(#Bay)` returns `"Bay"`. Symbol comparison, lookup and ordering use lowercase names. Their spelling is preserved for display. Send `string(#Bay)` to pass the name through a text message argument.
- `symbolP(x)` and `x.symbolP` test the type. The result is false for text and `VOID`. `ilk(x)` or `x.ilk` returns the type symbol. Studio uses `#integer` for a number, `#float` for a decimal, `#string` for text, `#boolean` for a boolean, `#symbol` for a symbol, `#void` for `VOID`, `#list` for a linear list, `#propList` for a property list or map, `#point` for a point, `#rect` for a rectangle and `#date` for a calendar day.
- `ilk(x, #symbol)` and other type tests return a boolean. `#number` accepts either numeric type. `#linearList` accepts a linear list. `#list` also accepts property lists, maps, points and rectangles. A typed map has text keys. A [property list](#property-lists-and-mixed-lists) can mix text and symbol keys.

Use `[12, 31]` or `list(12, 31)` in an expression. In a Studio v4 handler or function, `bids = [12, 31]`, `set bids = [12, 31]` and `set bids to [12, 31]` can introduce a local in the current block. The `set … to` form checks existing bindings and dedicated commands such as `set timeout to 100 ms` first. It cannot introduce a local over a read-only binding or let an ordinary function write to movie state. If a linked script declares a global with that name, declare the matching global to share it or declare a local explicitly for a separate value. A subsequent assignment preserves a known type. An inferred local can hold a dynamic result and retain its runtime type. To require a particular type, use a declaration such as `local bids as list of number = value("[12, 31]")`. `put … into` assigns display text. A list property or global can start with `[]` or a bracketed sequence of matching literals. An empty list in an expression takes its expected list type. For a new local introduced with `route = []` or `route = list()`, the immediately following `add`, `append`, `addAt`, `setAt` or indexed write to that local can infer the element type from its first value. An immediate scalar write infers a typed list. An immediate write of a nested list or a dynamic value selects a mixed list. Inference ends at the next statement and does not cross a branch or loop boundary. Otherwise the default is `list of number`. Use `local route as list = []` when you plan to add different types or nested values later. [Symbol example with type inference](../hugo/content/help/visual-nerve-script.md#read-a-symbol-from-a-formula) [Runnable example with a formula and a copy](../hugo/content/help/visual-nerve-script.md#change-a-list-and-keep-the-original)

List commands update a writable variable, including a function's own argument. Other copies keep their values. Each command accepts prefix or method syntax, for example `add bids, 12` and `bids.add(12)`. Positions start at one. Use an integer for each position and the list's declared element type for each value.

| Command | Effect |
| --- | --- |
| `sort bids` | Sort ascending and enable ordered insertion across later commands and events. Numbers sort numerically, text by UTF-16 code unit, symbols by lowercase name, and booleans with false first. |
| `add bids, 9` | Insert before the first equal or greater element if ordered insertion is enabled. Otherwise append. |
| `append bids, 9` | Append at the end and disable ordered insertion. |
| `addAt bids, n, 9` | Insert at position `n` and disable ordered insertion. |
| `setAt bids, n, 9` | Replace at position `n` and disable ordered insertion. Equivalent forms include `bids[n] = 9` and `set bids[n] to 9`. |
| `deleteAt bids, n` | Delete the entry at position `n`. The position must exist. |
| `deleteOne bids, 9` | Remove the first match. Leave the list unchanged if the value is absent. |

Both deletion commands preserve ordered insertion. `addAt` and `setAt` can extend a list. Intervening positions receive zero for numbers or decimals, empty text for text and false for booleans. A symbol list cannot have gaps. Each command charges one instruction per existing entry plus one per intervening position it fills.

- Read with `getAt(bids, n)`, `bids.getAt(n)`, `bids[n]` or `at(bids, n)`. A missing position raises a diagnostic. Use `count(bids)` or `bids.count` for the size. `getLast(bids)` returns the last value. `min(bids)` and `max(bids)` accept a list of numbers, decimals or text. All three return `VOID` on an empty list of a supported type.
- `getOne(bids, 9)` and `getPos(bids, 9)` return the first matching position or zero. `findPosNear(bids, 9)` requires ordered insertion and returns the position that `add` would use, including one past the end. Each reader has a method form such as `bids.getPos(9)`.
- `duplicate(bids)` copies the entries and ordering setting. `sorted(bids)` and `append(bids, 9)` produce ordinary lists with ordered insertion disabled. They leave the source variable unchanged. The expression reader `value(text)` can call these functions and read list entries. It cannot execute a list command.

In a run or trial, the declaration distinguishes a symbol from a text value. JSON stores a symbol as its name without `#`. A typed linear list with ordered insertion enabled is represented as `{"sorted":["Bay","Pier"]}`. Other typed linear lists use arrays. A map may have a scalar value for a key named `sorted`. The Message window displays either list form as `[#Bay,#Pier]`. Captured trials start from declared values. Replay repeats the commands, including the `sort` that enabled ordered insertion.

The *Director MX Lingo Dictionary* covers `add`, `addAt` and `append` on pp. 60–61 and 76, deletions on pp. 181–182 and 185, lookup on pp. 239, 260, 270–271 and 273, type tests on pp. 303–304, `list` on p. 346, `setAt` on p. 590, `sort` on pp. 606–607 and symbol conversion on pp. 642 and 646–647. Studio's typed values, list copies, gap defaults and display rules above describe the Studio implementation.

### Property lists and mixed lists

With `capabilities.studioPropertyLists`, Studio v4 supports `propList` and `list`. A property list preserves key order and duplicate keys. A mixed linear list stores each value with its own type. Both can contain numbers, decimals, text, symbols, booleans, points, rectangles, dates, `VOID` and either kind of list. A nested typed linear list retains its elements’ types and ordered insertion setting. Typed maps cannot be entries.

Use bracketed literals for properties and globals, for example `property player as propList = [#name:"Johan", #score:0, #rounds:[1,"two"]]` or `global rounds as list = []`. Inside a handler, a literal can also use expressions. A mixed list accepts either `[1, #two, 3.5, VOID]` or `list(1, #two, 3.5, VOID)`. A sequence of matching scalar literals still infers a typed linear list. Declare `local rounds as list = [1, 2]` to allow a later `append rounds, "pending"`. See [two clicks on a score button](../hugo/content/help/visual-nerve-script.md#keep-a-player-score) and [a medal table with duplicate keys](../hugo/content/help/visual-nerve-script.md#keep-two-winners-for-the-same-medal).

Positions start at one. Integer indices select values by position. Text or symbol indices select entries by name. Key comparisons use lowercase spelling, so `#score` and `"SCORE"` match. The original spelling, key type and order survive a value change. Commands and assignments replace only the named variable’s value. Other copies retain their nested values and ordering. Use `duplicate(player)` to make an explicit copy. A local introduced by `item = player.score` uses the entry’s runtime type. It can later take a different type, as in `item = player.rounds`. A declared local such as `local item as number = player.score` requires a matching value.

| Expression or command | Result |
| --- | --- |
| `player.score`, `player[#score]`, `getProp(player, "score")` | Read the first matching value. An absent key produces a diagnostic. Use bracket syntax for a key such as `#count` where `player.count` reads the size. |
| `getaProp(player, #team)`, `findPos(player, #team)` | Read the first matching value or its position, respectively. Both return `VOID` for an absent key. A position distinguishes a stored `VOID` from an absent key. `getAProp` is an alias for `getaProp`. |
| `player[2]`, `getAt(player, 2)`, `getPropAt(player, 2)` | The first two read the second value. The last reads its key. An absent position produces a diagnostic. |
| `getOne(player, 0)`, `getPos(player, 0)` | Find the first matching value. Return its key or position, respectively. Return zero on a miss. |
| `player.score = 5`, `setProp player, #score, 5` | Replace the first match. The key must exist. Assignments may follow a nested path such as `player.rounds[1] = player.score`. |
| `setaProp player, #team, "Blue"` | Replace the first match or insert a new entry. `setAProp` is an alias. |
| `player.addProp(#team, "Blue")` | Insert a new entry even if the name exists. |
| `deleteProp player, #team` | Remove the first matching entry. An absent key leaves the list unchanged. |
| `setAt player, 2, 5`, `deleteAt player, 2` | Change the value or remove the entry at an existing position. |
| `sort player`, `findPosNear(player, #team)` | Sort by key and enable ordered insertion. The search requires this setting and gives the first position whose key is at least the requested name, or one past the end. |

Read a value with `getProp(player, #name)` or `player.getProp(#name)`. Issue a command with `addProp player, #level, 1` or `player.addProp(#level, 1)`. You can target a nested list directly with `append player.rounds, 15` or `player.rounds.append(15)`.

New properties go at the end until sorted. After sorting, a new duplicate goes after existing matches. Replacing a value or deleting an entry preserves key order. Mixed linear lists support linear list commands. Positional writes fill gaps with integer zero. Sorting compares `VOID`, booleans, numeric values, text, symbols, points, rectangles, dates, linear lists and property lists in that order. Numbers and decimals compare by numeric value. A list nested inside another list compares entry by entry.

The maximum depth is eight list levels including the root. Both the 64-entry and 16,384-unit limits apply to the entire tree. A named entry containing two nested items counts as three entries. A failed operation discards the handler’s pending changes. In run and trial JSON, each `list` or `propList` carries `kind`, an `ordered` flag and an `entries` array. Every entry has an `item` with `type` and `value`. Only a property list entry has a `key`, also with `type` and `value`. For example, `[#score:5]` has the entry `{"key":{"type":"symbol","value":"score"},"item":{"type":"number","value":5}}`. The Message window displays `[#score:5]`.

### Numeric conversions and division

Studio v4 accepts the function spellings in the *Director MX Lingo Dictionary* (pp. 244, 317 and 642). A declared function with the same name still takes precedence. [Runnable example and results](../hugo/content/help/visual-nerve-script.md#measure-a-second-in-a-movie-script)

| Expression | Result type | Rule |
| --- | --- | --- |
| `float(value)` | `decimal` | Convert a `number`, `decimal` or complete numeric text to a finite decimal. |
| `integer(value)` | `number` | Accept the same inputs and round to the nearest safe integer. Halfway cases round away from zero, so `integer(-2.5)` gives `-3`. The existing `round(-2.5)` gives `-2`. |
| `floatP(value)`, `integerP(value)` | `boolean` | Test the expression's declared or inferred type against `decimal` or `number`, respectively. `floatP(7.0)` is true even when the host stores the value as 7. Both predicates return false for text. |
| `string(value)` | `text` | Return the name without `#` for a symbol. For other scalars, points, rectangles, dates, lists and maps use the same representation as `put`. Collection formatting charges one instruction per entry. |

Numeric text allows surrounding whitespace, an optional sign, a decimal point and an optional base-ten exponent. The entire trimmed input must be numeric. Empty text, trailing units and non-finite results produce a type diagnostic. Conversion beyond the safe integer range produces a limit diagnostic. A failed direct conversion discards the handler's pending output and changes. To handle invalid expression text in a script, use [`value` and `voidP`](#studio-expressions-in-text).

Numeric `/` accepts any pair of `number` and `decimal` operands and always returns `decimal`. Both `7 / 2` and `float(7) / 2` yield `3.5`. Classic Lingo produced an integer quotient for two integers (p. 49). Division by zero fails.

### Studio expressions in text

With `capabilities.studioValueExpressions`, `value(text)` parses and evaluates one complete, single-line v4 expression in the caller's current scope. It can read visible variables, available event fields and Studio clocks, and call built-in numeric, text, collection, date and geometry functions. Statements, user-defined calls, host operations and nested `value` calls inside the text are unavailable. For example, a sprite script can read a field and pass its contents to `value` with `value(fieldText(formula))`. The outer script performs the field read. [Stage example](../hugo/content/help/visual-nerve-script.md#calculate-a-result-from-a-field)

The result keeps its runtime type. A typed assignment requires a matching value. Invalid expression text returns `VOID`, which prints as `VOID`. Test with `voidP(result)` or compare with `VOID`. The string `"VOID"` is ordinary text. The *Director MX Lingo Dictionary* (p. 705) describes a parser that could use a valid prefix. Studio rejects trailing input, so `value("7 trailing")` gives `VOID`. Exhausted budgets and unavailable host observations still produce diagnostics at the call.

Across one handler, `value` accepts up to 16,384 UTF-16 code units in total. Each call consumes a call slot and parsing costs one instruction per group of up to four tokens, rounded up per expression. The usual instruction, call, nesting, text and collection limits also apply to evaluation.

The operators `&` and `&&` join displayed values from left to right, after arithmetic and before comparisons. Only `&&` inserts a space. The text constants are `QUOTE` (double quote), `EMPTY` (empty text), `SPACE` (one space), `TAB` (horizontal tab) and `RETURN` (LF). `TRUE` and `FALSE` are boolean literals. `length(text)` counts UTF-16 code units. `stringP` tests for text and `listP` accepts lists, maps, points and rectangles. Both return false for `VOID`.

Expressions in source and in `value` support [linear lists](#symbols-and-linear-list-commands) such as `[1, 2, 3]` and `list(#Bay, #Pier)`. A typed list contains up to 64 scalars of one type (`number`, `decimal`, `text`, `boolean` or `symbol`). The same expression syntax supports [property lists and mixed lists](#property-lists-and-mixed-lists), including nested reads such as `value("player.rounds[1]")`. [Runnable movie script](../hugo/content/help/visual-nerve-script.md#evaluate-an-expression-in-text)

### Studio text chunks

With `capabilities.studioTextChunks`, VNS 4 reads and edits ranges of text. The *Director MX Lingo Dictionary* describes characters (pp. 125–127), items (pp. 324–325), lines (p. 342), words (p. 729), the last chunk (p. 335), counts (pp. 439–442) and the three editing forms of `put` (pp. 515–516). [Runnable movie and sprite examples](../hugo/content/help/visual-nerve-script.md#read-and-edit-text-chunks)

| Chunk | Read | Count | Boundary |
| --- | --- | --- | --- |
| Character | `char 2 to 4 of x`, `x.char[2..4]`, `chars(x, 2, 4)` | `the number of chars in x`, `x.char.count` | One Unicode code point, including whitespace. |
| Word | `word 2 of x`, `x.word[2]` | `the number of words in x`, `x.word.count` | Runs of non-whitespace characters, including punctuation. |
| Item | `item 2 of x`, `x.item[2]` | `the number of items in x`, `x.item.count` | The current movie delimiter. Item text retains spaces. |
| Line | `line 1 of x`, `x.line[1]` | `the number of lines in x`, `x.line.count` | Director uses CR. Studio also accepts LF and counts CRLF as one break. Soft wraps have no effect. |

Use an integer expression for each index. All four kinds accept one-based inclusive ranges and `the last`, as in `the last word of x`. Nest reads with `word 2 of line 3 of x` or `x.line[3].word[2]`. Studio keeps all intervening separators. Empty text has zero chunks. Consecutive and trailing separators create empty items or lines. A nonpositive, reversed or missing range reads as empty text. An end past the final chunk clips to that chunk. Each chunk read or destination step consumes an instruction. Expressions inside `value(text)` can read chunks and `the itemDelimiter`.

The delimiter starts as a comma. Read it with `the itemDelimiter` or `itemDelimiter()`. An event handler can write `the itemDelimiter = TAB`, `set the itemDelimiter to TAB` or `set itemDelimiter to TAB`. The same separator applies to all item operations, including pointer hits. A change emits `setItemDelimiter` and takes effect immediately within the handler. Choose a single Unicode scalar. Tab is the only permitted control character.

The text operators `contains` and `starts` compare at the same precedence as `==`. Both ignore case and diacritics, as does `offset(needle, text)` following the Macintosh convention on pp. 446 and 626. The latter returns the first matching code point's one-based position in the original text, or zero for an absent or empty search. The existing `contains(text, part)` function still uses exact case-sensitive matching. Rectangle translation still uses `offset(rectangle, dx, dy)`. Both `x.length` and `length(x)` count UTF-16 code units, so supplementary characters count twice for length and once for `char`.

`put expression into target` replaces the target with the displayed value. `before` and `after` insert at the two boundaries. The target can be a writable text variable or any nested chunk in it. A new bare name after `into` creates a block-scoped text local. Functions can write their locals and arguments. Parent methods can also write instance properties and declared globals. A numeric variable requires a typed assignment with `set`.

For `put`, Studio appends missing characters and words, adding a space before a missing word when needed. It extends missing lines and items with separators. A nonpositive or reversed destination or a result exceeding 16,384 UTF-16 code units fails the handler and discards pending changes.

### Deletion and formatted text chunks

With `capabilities.studioRichTextChunks`, VNS 4 supports `delete chunk` and preserves inline attributes during partial edits to Stage fields. Use a character, word, item or line in a writable text variable or the current sprite's field. A range or nested target works in either syntax, such as `delete word 1 of line 3 of address` or `delete address.line[3].word[1]`. Deleting a missing chunk leaves the text untouched and emits no action. Use `put EMPTY into address` to clear a whole variable.

The *Director MX Lingo Dictionary* (p. 181) describes the command. Studio uses these rules for adjacent separators, bounded by the immediate enclosing chunk.

| Target | Text removed by `delete` |
| --- | --- |
| Character | Only the specified code points. |
| Word | The words and any contiguous horizontal whitespace immediately after them, or the preceding whitespace if none follows. Adjacent line breaks stay in place. |
| Item or line | The range and one following separator, or the preceding separator at the end. A CRLF pair counts as one separator. |

In handlers that support `set fieldText of sprite`, the field destination is `fieldText(event.spriteId)` or a chunk of it. Successive destination edits use the proposed text and formatting. Ordinary `fieldText(id)` reads observe the handler-entry snapshot. Each applied `put` or `delete` on a field emits `setFieldText` with the complete resulting text and optional `runs`, and collapses the caret at the end of the field. Inline ranges use zero-based, half-open UTF-16 offsets.

Partial edits preserve unaffected styles and internal link names, shifting their offsets with the change in length. Replacing a nonempty chunk inherits the first replaced character's attributes. Inserting text inherits the character on the left, or the first character at offset zero. Whole-field `put value into fieldText(event.spriteId)` and `set fieldText of sprite to value` clear all inline styles and links and retain the field's base style. [Runnable example with a link](../hugo/content/help/visual-nerve-script.md#delete-a-word-and-keep-a-link)

### Studio decimal display

With `capabilities.studioFloatPrecision`, `the floatPrecision` reads the movie's current decimal display setting as a `number`. Any Studio event handler can write `the floatPrecision = 3` or `set the floatPrecision to precision`. The `setFloatPrecision` action requires an integer from −15 through 15. When an active script or one of its imports uses this property, the movie starts each run at 4. Other v4 movies retain compact decimal formatting.

The setting follows the *Director MX Lingo Dictionary* (p. 245). A positive value fixes the number of decimal places and preserves trailing zeros. Zero rounds the display to a whole number. A negative value sets the maximum decimal places to its absolute value and drops trailing zeros. The setting affects subsequent `put`, `string(value)`, `value.string` and `asText(value)` conversions of decimals. It also applies to decimal entries when printing or converting lists and maps with `put` or `string`. Integer output, stored numeric values and calculations stay unchanged. [Runnable example and results](../hugo/content/help/visual-nerve-script.md#choose-how-many-decimal-places-to-show)

### Studio math

With `capabilities.studioMath`, numeric `+`, `-` and `*` return a safe integer for two `number` operands and a finite `decimal` if either or both operands are decimal. The result type applies even when the value is whole. These rules leave [point arithmetic](#points-and-rectangles) unchanged. Multiplication, division, `%` and `mod` bind before addition and subtraction. Operators at each level evaluate left to right.

The remainder operator `%` accepts two integers or two decimals, retaining the existing allowance for mixed values in playback adjustments. The word `mod` takes two integers only. A nonzero remainder has the sign of the dividend, so `7 mod 4` is `3` and `-7 mod 4` is `-3`. Both operators reject a zero divisor.

| Expression | Result type | Rule |
| --- | --- | --- |
| `PI` | `decimal` | The constant π. |
| `abs(x)`, `sqrt(x)` | Type of `x` | Absolute value or square root. Integer roots round to the nearest integer. Negative inputs to `sqrt` give zero of the input type. |
| `power(base, exponent)` | `decimal` | Accept any pair of numeric types. A negative base requires a whole exponent. Zero cannot have a negative exponent. `power(0, 0)` returns `1`. |
| `sin(x)`, `cos(x)`, `tan(x)`, `atan(x)` | `decimal` | Use radians for angles. `atan` returns the angle for a tangent. |
| `log(x)`, `exp(x)` | `decimal` | Natural logarithm for positive inputs and e raised to the given power. |

Each unary function in the table takes a `number` or `decimal`. A domain error or non-finite result fails the handler. `the sqrt of value` reads one operand, so use parentheses for a compound expression. The [numeric suffixes](../hugo/content/help/visual-nerve-script.md#draw-a-dot-on-a-circle) call built-ins directly, as in `(x * x + y * y).sqrt`, `x.float` and `event.frame.integerP`. An existing function of the same name still takes precedence in an ordinary call such as `sqrt(x)`.

### Studio random numbers

With `capabilities.studioRandom`, `random(limit)` consumes the run's shared Studio sequence and returns a `number` from 1 through the positive safe integer limit, inclusive. `the randomSeed` reads its current unsigned 32-bit state. The initial state is the low 32 bits of the captured run seed. Each draw advances the state. Saving the state and restoring it before repeating the same calls reproduces the draws.

Every Studio event handler accepts `the randomSeed = 42` and the registry form `set the randomSeed to seed`. Both require an integer from 0 through 4,294,967,295. The new state is visible immediately in the handler. A failed evaluation discards pending changes. `sample(seed, limit)` remains independent of this sequence and of the simulator's stream. [Save and repeat a roll](../hugo/content/help/visual-nerve-script.md#repeat-a-die-roll)

## Studio version 4 branches

`capabilities.studioLingoBranches` covers [case and if statements](../hugo/content/help/visual-nerve-script.md#navigate-a-presentation-with-the-keyboard) in v4 event handlers, functions and Message. Versions 1–3 retain their existing block syntax.

- `case expression of` reads one selector. Each branch starts with one or more expressions separated by commas and a colon. A single statement may follow the colon on that line. A block starts on the next line. The alternate form puts `of` before each group of labels instead of after the selector. Finish with `end case`.
- Test labels left to right and stop at the first match. Each tested label costs at least one instruction. Integers and decimals compare by numeric value. Text is case-sensitive, symbols ignore case, dates compare by day, and points and rectangles compare by coordinates. VOID matches VOID. For collections use individual entries or counts.
- `otherwise` is optional and must be last. Its colon is optional. With no match and no fallback, execution continues after `end case`. Returning from `play marker` resumes the chosen branch without retesting labels or the selector.
- `if condition then statement` accepts one command and an optional `else statement` on the same line. End a multiline choice with a single `end if`, including chains of `else if condition then`. Studio keeps its [boolean evaluation rules](#studio-version-4-boolean-expressions). A one-line conditional has one trace entry and debug stop. Its executed command still counts toward the handler budget.
- Each branch has its own local scope. Assignments to existing enclosing variables are visible after the choice. A function can return from every branch of a case with a fallback. All branches compile and take part in reference checks, even those skipped at runtime.

## Studio version 4 repeat loops

`capabilities.studioLingoLoops` identifies support for [Director-style loops](../hugo/content/help/visual-nerve-script.md#repeat-a-command-in-studio). The existing `repeat COUNT` form still validates the entire count (0 through 32) before running. For the forms below, the limit applies to executed passes. The interpreter raises a limit error before entering a 33rd pass. A loop shares the handler's instruction and action limits.

- `repeat with i = start to finish` and `repeat with i = start down to finish` evaluate both integer expressions once, in order. Both include the last value when reachable. An inverted range takes zero passes. Assigning to the counter inside the body leaves the next scheduled value unchanged.
- `repeat with value in source` reads a linear list or property list once and visits its values in order. Nested values, symbols, decimals, duplicate property names and VOID keep their types and positions. The loop retains an immutable snapshot across edits to the source.
- `repeat while condition` checks the same boolean grammar as `if` before every pass. Conditions in either form accept `=` as an alias for `==`. A waiting loop cannot advance input or the movie clock.
- `exit repeat` leaves the nearest loop. `next repeat` advances it, including its limit and condition checks. Both commands also work as a single statement after `if condition then`.

A fresh counter or item belongs to the surrounding block. If no pass runs, a new range counter has the first bound and a new list iterator has VOID. Existing writable variables retain their values when the loop is skipped. Existing variables must accept the type of each assignment. A counter remains readable after `exit repeat`.

When `play marker` interrupts a loop, the worker saves loop progress and remaining work. Saved list snapshots and locals share the 64 KiB limit. Returning from the sequence resumes the current pass. A subsequent while test reads current state. Versions 1–3 keep their original syntax.

## Studio version 4 boolean expressions

With `capabilities.studioBooleanExpressions`, a comparison or logical expression produces a typed `boolean`. Use it in `if`, a local initializer, `set`, a function argument or `return`. Logical operands must be booleans. The compiler checks both sides even when evaluation can skip one. Existing variables and functions named `or` or `not` remain valid.

Arithmetic binds before comparisons. Prefix `not` negates a comparison or boolean term, then `and` and `or` share one precedence level, evaluated left to right. Each step skips its right operand when the left result is false for `and` or true for `or`. Thus `a or b and c` groups as `(a or b) and c`. When `a` is true, `b` is skipped and `c` is still evaluated. Use `a or (b and c)` to skip the whole group when `a` is true. Use `not (a or b)` to negate the group. This operator order follows the *Director MX Lingo Dictionary* (pp. 72, 436, 451). [Runnable movie script](../hugo/content/help/visual-nerve-script.md#turn-the-outer-tiles)

## Studio version 4 shared scripts

A v4 definition with `module` or `parent` on its first non-comment line has no handlers or attachment parameters. Modules are stateless. A module or root parent defines at least one typed function. A derived parent may inherit all its methods. These script kinds are independent of event scopes and cannot be attached. Older versions keep their grammar.

Before declarations, `use "definition-id" as Points` imports a module into a Behavior, parent or module. A Behavior can additionally declare `instance left = new "definition-id"(total = 5)`. The optional named overrides must be distinct declared scalar, `point` or `rect` properties with matching literals. The linker resolves quoted stable IDs against the supplied source set. Missing IDs, cycles, wrong kinds, duplicate aliases and incompatible direct calls fail before a run. Saved definitions take precedence over drafts. Each dependency compiles once per root even through multiple paths.

Calls such as `Points.score(1)` use the callee's own functions and locals. A parent method call such as `left.bump(1)` is an expression in an event handler. Properties are private to each instance and reported as `left.total` in the attachment snapshot. Parent and attachment writes commit together only on success. Each source allows 16 imports. All instances together with the attachment share the existing 16-property cap and handler budgets. The diagnostic at the caller includes the failing script ID, line and column.

The host captures and checks the exact source of every reachable dependency. Saved trials use the saved library. Trials on a trace use only the captured library. Trials never commit state or grant execution permission. See the [complete example](../hugo/content/help/visual-nerve-script.md#share-code-between-scripts).

### Inheritance and method dispatch

`parent extends "definition-id"` selects one saved parent at compile time. **Base parent** edits this declaration. The base occupies one import under the alias `ancestor`. Its properties join the child's instance state, count toward the property limit and cannot be redeclared. A same-name method must match the inherited argument count, ordered argument types and return type. Argument names may differ. The receiver supplies the state, while the script that defines the method supplies its imports and helper functions.

`left.bump(1)` searches the instance's script first, then its ancestors. `left.ancestor.bump(1)` starts at the immediate base. In a derived method, `ancestor.bump(1)` starts at the defining script's base. These expressions return the method's typed result.

Event handlers can also issue `call "bump", left, 1` or `callAncestor "bump", [left, right], 1`. Both statements accept a text expression for the method name and up to 16 arguments. Receivers are declared parent aliases, either a single alias or a bracketed sequence of up to 16 aliases. The interpreter evaluates the name and arguments once, then visits receivers in order and discards results. `callAncestor` begins lookup at each receiver's base. Missing methods raise a `binding` fault for one alias and are skipped for a bracketed sequence. A matching method with incompatible arguments raises a `type` fault in either form. Each receiver costs one instruction for lookup. Each invoked method also consumes the normal call and instruction budgets. A failed evaluation discards the entire handler's staged writes and proposals, including those from earlier receivers.

### Globals and diagnostics

A declaration such as `global hits as number = 0` is local to the source for name resolution and shared by name across the enabled scripts in one run. Handlers and parent methods can read and write globals declared in their own source. Each declaration requires a `text`, `number`, `decimal`, `symbol` or `boolean` literal, a `point` or `rect` with literal coordinates, a typed list literal matching its declared element type, a [mixed list or property list literal](#property-lists-and-mixed-lists), or `{}` for a typed map. The compiler checks the imported declarations together. The host checks the full run before dispatch. All same-name declarations must match in type and initial value. A run allows 16 distinct names, separate from the per-attachment property budget.

With `capabilities.studioDecimalState`, v4 scripts including parents can store a finite decimal in a property or global. For example, `property distance as decimal = 0.0` keeps each instance's distance and `global speed as decimal = 1.5` shares a speed across the run. Use a decimal literal even for an initial whole value.

Each handler sees the preceding successful handlers' writes. The host commits staged globals and instance state after accepting the handler's effects. A fresh run, Reset or the `clearGlobals` statement restores every declared global to its initial value. Only handlers and parent methods can execute `clearGlobals`. It leaves instance properties untouched. **Behavior diagnostics → Globals** inspects live or last-run values. **Handler trial** initializes the selected source's globals and its dependencies afresh, then reports initial and resulting values without updating the run.

ID remapping treats globals used as targets and event identities passed through globals or shared methods as computed references. Copy and removal can fail when the affected IDs cannot be resolved safely. Cast collection copies follow base declarations and imports in saved sources and drafts, then rewrite their IDs.

Director MX's Lingo allowed an object to receive its ancestor at runtime, supported globals shared across movies and cleared globals to `VOID` (*Lingo Dictionary*, pp. 71, 115–116, 134, 278). Studio uses saved inheritance links, text method names and typed values confined to one run. See the [runnable inherited counter](../hugo/content/help/visual-nerve-script.md#extend-a-parent-and-share-a-counter).

## Studio version 4 lifecycle

Each attachment compiles in one context. Movie, scene and frame handlers can use the four Score fields and the actions available to all Studio handlers. A sprite or span can additionally implement `spriteStep` and read its own sprite fields. Studio validates scope on save and again before running. Every enabled attachment counts toward the shared 500 limit.

The editor and Player share the [Score arrival and exit order](../hugo/content/help/visual-nerve-script.md#choose-when-a-script-runs). Only a live arrival dispatches steps. The outgoing frame and scene use their original position and ordinal with the current tick. Exit handlers run once at a normal end or deliberate Stop. A discarded replay candidate, lost authority and a closed package cannot start new handlers.

### Drawing on Stage at movie start

Studio v4 accepts `on startMovie` as an alias for `on movieStarted` in a movie script. The Director spelling ignores case, including `On startmovie` and the closing `End` or `End startMovie`. The two names share one handler slot, event and dispatch. Declaring both in a script is an error. The same case rules apply to [`exitFrame`](#choose-the-next-frame) in a frame script. Other event names, commands and user variables retain their usual casing.

All Studio event handlers can draw on the same layer above composited sprites and below Direct to Stage placements. The layer belongs to the run. A new name appends a drawing, an existing name replaces it in place and erasing a missing name has no effect. A run can have 256 active drawings. At the limit, replace or erase an existing drawing before creating another one. The runtime keeps these changes separate from the saved Cast, Score and diagram. [Working example](../hugo/content/help/visual-nerve-script.md#draw-on-stage-when-the-movie-starts)

| VNS command | Effect and arguments |
| --- | --- |
| `draw rectangle name at x, y size width, height color color` | `drawRectangle` fills the box from its top-left corner. |
| `draw ellipse name at x, y size width, height color color` | `drawEllipse` fills the ellipse inscribed in the box. |
| `draw line name from x, y to x2, y2 width width color color` | `drawLine` strokes the segment between its endpoints. |
| `erase drawing name` | `eraseDrawing` removes the named drawing. |

Each effect carries `name`, `line` and `column`. Drawing effects also carry the coordinates, dimensions and lowercase color from the command. Names are case-sensitive, nonblank text up to 80 UTF-16 code units without control characters. Colors are text in `#RRGGBB` form. Coordinates are integer Stage pixels from −1,000,000 through 1,000,000. Box dimensions are integers from 1 through 100,000 and line widths are integers from 1 through 128. The compiler checks literals and the evaluator checks computed values before returning proposals. The v3 editor workflow syntax still produces diagram strokes with `from` and `to` pairs.

### Runtime bitmaps

Every Studio v4 handler can create and edit named images for the current movie run. Place the same image on several runtime sprite channels to show the same pixel changes in each copy. The saved Cast and Score remain unchanged. A trial starts with an empty set of images.

| VNS command or expression | Effect and arguments |
| --- | --- |
| `create bitmap "name" size width, height` | `createBitmap` allocates transparent pixels. Reusing the name clears and resizes the existing image. |
| `draw rectangle on bitmap "name" at x, y size width, height color color` | `paintBitmap` draws a one-pixel outline inside the rectangle. |
| `draw ellipse on bitmap "name" at x, y size width, height color color` | `paintBitmap` draws a one-pixel outline inside the ellipse. |
| `fill rectangle on bitmap "name" at x, y size width, height color color` | `paintBitmap` fills the rectangle. |
| `fill ellipse on bitmap "name" at x, y size width, height color color` | `paintBitmap` fills the ellipse inscribed in the box. |
| `set pixel of bitmap "name" at x, y to color` | `setPixel` replaces a single pixel, including its alpha. |
| `copy pixels from bitmap "source" to bitmap "destination" at x, y [mask "mask name"]` | `copyPixels` copies the whole source image to the destination at the given offset. A mask must match the source dimensions. |
| `place sprite channel from bitmap "name" at x, y size width, height` | `placeBitmap` uses the runtime channel and Stage placement limits below. The registration point is the image center. |
| `getPixel(name, x, y)` | Returns the current pixel as lowercase `#rrggbbaa` text. A text expression can supply the name. |

Use quoted literal names in commands. Names are case-sensitive and use 1–80 UTF-16 code units with no control characters or surrounding whitespace. Create each image before using it. Colors accept six or eight hexadecimal digits after `#`, with the optional final byte specifying alpha. Omitting alpha makes the color opaque. Proposals preserve the supplied color spelling.

Local rectangles begin at their top-left pixel. Bitmap and shape dimensions are integers from 1 through 256. Local coordinates are integers from −256 through 256, with `(0, 0)` at the top left. Shapes and copies clip at the destination edges. Single-pixel reads and writes require an address inside the image. Overlapping copies read the original pixels. A mask alpha of 0 keeps the destination unchanged, 255 copies the source exactly and intermediate values blend the premultiplied samples.

The host stages actions and reads in source order using `BehaviorRunOptions.bitmap`. A later `getPixel` in the same handler sees earlier writes. Reads consume the ordinary function-call budget. Each write and placement returns an action carrying `bitmap`, `line` and `column` plus the supplied arguments. Painting also carries `shape` and `filled`. Copies use `source`, `bitmap` and optional `mask`. A missing host, invalid read result or host error fails evaluation at the operation's source location. The host publishes the staged pixels only after successful evaluation.

Studio supports eight runtime images with at most 65,536 pixels in total. The per-tick budget is 262,144 pixels. A creation or shape charges the requested area, a copy charges the source area, and a single-pixel read or write charges one pixel.

### Runtime vectors

Studio v4 event handlers can build named vectors for the current movie run. The names live in a separate collection from runtime bitmaps and saved Cast members. A trial or new run starts empty. Place one vector on multiple channels to show the same edits on all of them. Copy it under another name for independent changes.

| VNS command | Effect and arguments |
| --- | --- |
| `create vector "name" size width, height` | `createVector` starts with no paths, no fill and a one-pixel black stroke. |
| `copy vector "source" to "destination"` | `copyVector` writes an independent copy to the destination `vector` and carries the name `source`. |
| `add path to vector "name" from p to q` | `addVectorPath` starts an open path with points `start` and `end`. |
| `add point to path pathIndex of vector "name" at p` | `addVectorPoint` appends `value` to `path`. |
| `delete point index of path pathIndex of vector "name"` | `deleteVectorPoint` removes `index` from `path`. |
| `set point index of path pathIndex of vector "name" to p` | `setVectorPoint` moves `index` on `path` to `value`, retaining both relative handles. |
| `set inHandle index of path pathIndex of vector "name" to p` | `setVectorHandle` sets `side` to `in` and carries `index`, `path` and offset `value`. |
| `set outHandle index of path pathIndex of vector "name" to p` | `setVectorHandle` sets `side` to `out` with the same arguments. |
| `set closed of path pathIndex of vector "name" to enabled` | `setVectorClosed` sets the boolean `closed` on `path`. |
| `set stroke of vector "name" to color width thickness` | `setVectorStroke` sets `color` and `width` (0–64 pixels). |
| `set fill of vector "name" to color` | `setVectorFill` carries a `fill` of kind `solid` with `color`. |
| `set fill of vector "name" to none` | `setVectorFill` carries a `fill` of kind `none`. |
| `set fill of vector "name" to linear startColor, endColor, angle` | `setVectorFill` carries a `fill` of kind `linear` with `start`, `end` and `angle`. |
| `set fill of vector "name" to radial startColor, endColor, angle` | `setVectorFill` carries a `fill` of kind `radial` with the same arguments. |
| `place sprite channel from vector "name" at x, y size width, height` | `placeVector` uses the ordinary runtime channel and Stage placement limits. Add at least one path first. |

Use the bitmap naming rules for vectors. Actions require quoted literal names. Other arguments can be typed expressions. Width and height at creation are integers from 1 to 4,096. Points and handle offsets use integer coordinates from −32,768 to 32,768 in the vector's own coordinate system. A zero offset clears that handle. Paths and points are numbered from 1 in insertion order. Removing a point renumbers later points. An open path needs at least two points and a closed path needs three.

Colors use `#RRGGBB` with the supplied case preserved. Fill applies to closed paths only. Gradients use one cycle, 100% spread, zero offsets and an integer angle from −360 to 360 degrees. A centered radial gradient looks the same at every angle. Change a vector's fill or stroke directly. A sprite tint cannot recolor it.

| Expression | Result |
| --- | --- |
| `vectorPathCount(name)` | Number of paths, including zero on a new vector. |
| `vectorPointCount(name, path)` | Number of points on the path. |
| `vectorClosed(name, path)` | Boolean indicating whether the path closes back to its first point. |
| `vectorPoint(name, path, index)` | Position of a point. |
| `vectorInHandle(name, path, index)` | Incoming handle offset or `point(0, 0)` if absent. |
| `vectorOutHandle(name, path, index)` | Outgoing handle offset or `point(0, 0)` if absent. |

The readers take a text expression for the name and consume the function-call budget. The host processes `BehaviorRunOptions.vector` operations in source order. A read carries its function name as `kind`, the target `vector` and applicable `path` and `index`. It sees earlier writes in the same handler. Writes and placements carry `vector`, `line` and `column`. Missing or invalid host results and host errors fail at the operation's source location. The host stages writes until successful evaluation. Recreating or copying over an existing name retains its identity across placements. An empty vector draws nothing until a path is added.

A movie supports eight runtime vectors with up to 64 paths and 256 points per vector, and 1,024 points in total. The work budget is 65,536 units per tick. Reads, creation and placement cost one unit each. Other writes cost one plus the current point count of the affected vector, using the source for a copy.

### Runtime sprite channels

Every Studio event can place a Cast member, runtime vector or runtime bitmap on a runtime channel, change the sprite on that channel or remove it. Channels and layers are independent integers from 1 through 128. In ordinary layers, runtime sprites appear above authored sprites and below script drawings. [Direct to Stage](STUDIO_DEV_CONTRACT.md#direct-to-stage) places artwork above those drawings. Higher layers appear in front, with the higher channel in front on a tie. These channels belong to the run and leave the saved Score untouched. [Place and turn a sprite](../hugo/content/help/visual-nerve-script.md#place-a-cast-member-from-a-script)

| VNS command | Effect and arguments |
| --- | --- |
| `place sprite channel from member "member name" at x, y size width, height` | `placeSprite` sets the top-left coordinates of the placement box. A vector or bitmap image pins its Cast registration point to the center of this box. Coordinates and dimensions have the same limits as drawing a rectangle. The rotated bounds must stay within ±1,000,000 Stage pixels. |
| `remove sprite channel` | `removeSprite` clears the channel. Removing an empty channel has no effect. |
| `set angle of sprite channel to angle` | `setSpriteAngle` turns the runtime sprite clockwise around its Cast registration point for vectors and images or its center for shapes, animated GIFs and text. Use whole degrees from −360 to 360. |
| `set visible of sprite channel to visible` | `setSpriteVisible` takes a boolean. Hidden sprites still receive broadcasts but cannot be input targets. |
| `set directToStage of sprite channel to enabled` | `setChannelDirectToStage` takes a boolean for one occupied vector channel. |
| `set layer of sprite channel to layer` | `setSpriteLayer` changes the stacking order and keeps the channel number. |
| `set text of sprite channel to text` | `setSpriteText` replaces a text sprite’s value for this run and clears its inline styles. The text follows the same LF and length limits as `set fieldText`. |

Each proposal carries `channel`, `line` and `column` plus the arguments shown. The compiler stores the quoted member name as the plain string `member` so Player can include the required Cast content. Choose a nonblank literal matching exactly one shape, vector, bitmap image, animated GIF or text member by name. Other arguments can be typed expressions.

Placing the same member again sets a new position and size, clearing any previous position override while preserving identity, rotation, visibility, layer, text, GIF playback and the vector’s Direct to Stage mode. A different member, or a new placement after removal, creates a new sprite with the channel as its layer, zero rotation and visibility on. Channel setters require an occupied channel. Text changes require a text member.

For a vector sprite selected by a bound text parameter or `event.spriteId`, `set directToStage of sprite target to enabled` emits `setSpriteDirectToStage` with `spriteId` and `enabled`. The boolean reader `spriteDirectToStage(target)` accepts either a sprite target or a channel number. A read observes preceding writes and replacements in this handler. A different occupant starts with Direct to Stage off. For video and animated GIFs, `set directToStage of member "name" to enabled` emits `setDirectToStage` with `member` and `enabled`. The boolean reader `directToStage("name")` returns the shared mode. [Compare the two forms](../hugo/content/help/visual-nerve-script.md#switch-a-movie-between-layers).

`spriteChannel(event.spriteId)` reads the channel at handler entry. It returns zero for authored sprites, background events or targets removed before a forwarded event arrives. Geometry trial rows can include an integer `channel` from 0 through 128. Omitting it means zero.

### Script control of a saved Score channel

Any Studio handler can take control with `puppetSprite scoreChannel, enabled`. The first operand is an integer expression from 1 through 1,000,000. It selects a saved Score channel by its one-based order in the current scene. Runtime channels created by `place sprite` have their own numbering. For example, `puppetSprite 1, true` targets the first saved channel even when a runtime sprite also occupies channel 1.

Handlers that can move the event sprite can also use `set puppet of sprite to enabled`. This form targets the saved sprite receiving the event. Both forms take a boolean expression and emit `puppetSprite` with `enabled`, `line` and `column`. Only the numbered form carries `scoreChannel`.

Taking control requires an occupied channel. Studio holds the current sprite and its sampled pose while the Score advances, including across gaps. The script can override animated position, color and opacity. Physics and presentation bindings retain control of the properties they drive. Releasing with `false` restores the current Score frame and the field’s default editability. Text edits remain. Switching scenes and Reset also end control. Completed runs retain their final pose for export and replay. If an event passes to Cast after its sprite has left the span, another implicit write records a conflict. [Timed example](../hugo/content/help/visual-nerve-script.md#hold-a-sprite-while-the-score-advances)

## Studio version 4 Stage activation

`on spriteActivated` runs for a reviewed sprite attachment when the audience activates it in Stage or Player. `event.input` is `"pointer"`, `"touch"`, `"keyboard"` or `"api"`. The event also includes the sprite, current Score position and any active span or linked body. The worker processes activation at an ordered Score boundary and runs the attachment once per admitted input while it is active.

```text
parameter destination as text

on spriteActivated
  set color of sprite to "#23644d"
  go to marker destination
end
```

Bind `destination` to a saved Score marker in that attachment. `go to marker` takes a required text parameter without a source default. Each instance can choose its own destination. The saved binding retains the marker reference on document copies, and a Player export includes the destination scene. Inspect and allow the exact source before playback. The Studio bridge reports `capabilities.spriteActivation` for builds that provide this host operation. [Studio run controls](STUDIO_DEV_MCP.md#activate-a-stage-sprite) · [Player source review](STUDIO_PLAYER_PACKAGE.md)

### Scripted transport and tempo

Use the [stop-motion viewer](../hugo/content/help/visual-nerve-script.md#control-the-playhead-from-cast) to place the opening code in Cast and share one control script across multiple button sprites.

| Syntax | Trial proposal | Effect during a run |
| --- | --- | --- |
| `hold score` | `holdScore` | Suspend automatic arrivals. Inputs, timers, simulation and physics can continue. |
| `play score` or `resume score` | `playScore` | Release Hold. A waiting cue still needs a matching signal. |
| `step score forward` | `stepScoreForward` | Visit the following frame with the current Hold state. |
| `step score backward` | `stepScoreBackward` | Visit the preceding frame with the current Hold state. |
| `puppetTempo fps` | `puppetTempo` with `fps` | Override the live rate with a value from 1 to 3,000, or use 0 to return to the saved rate. |

All Studio handlers accept Hold, Play and tempo. Use steps in activation, pointer, key, timer, inactivity timeout, message, media, panorama and `frameEntered` handlers. Steps respect the playback selection, trigger normal lifecycle handlers and count toward the jump limit. Stepping from a message carries its chain depth. Cleanup at the end of playback has no subsequent transport boundary.

`frameTempo()` and `the frameTempo` return the effective rate in frames per second as a decimal. The interpreter sees earlier tempo statements in the same handler. For example, `puppetTempo the frameTempo + 10` changes 7.5 to 17.5. After `puppetTempo 0` it reads the underlying saved rate. A trial can use the live and saved rates recorded at handler entry. See [the timing rules](STUDIO_DEV_CONTRACT.md#scripted-score-playback).

### Panorama sprites

VNS 4 binds a camera to a Stage sprite. Two placements of the same Cast panorama have separate views. Commands and readers accept a required text parameter without a default, or `event.spriteId` where available. The compiler records these uses in `panoramaParameters` and `eventPanorama`. Saved bindings use sprite UUIDs. A panorama node ID identifies a view within that panorama, independently of chart node IDs.

| Command | Effect | Value |
| --- | --- | --- |
| `set pan of sprite tour to 15.5` | `setPan` | −180 to 180 degrees, positive to the right |
| `set tilt of sprite tour to -5` | `setTilt` | −90 to 90 degrees, positive upwards |
| `set fieldOfView of sprite tour to 60` | `setFieldOfView` | 20 to 110 vertical degrees |
| `set panoramaNode of sprite tour to 2` | `setPanoramaNode` | Destination ID |
| `enableHotspot sprite tour 3 false` | `enableHotspot` | Hotspot ID on the current node and a boolean |
| `cancelNavigation` | `cancelNavigation` | Veto the pending click or node exit |

Angles accept number and decimal expressions. Node and hotspot IDs are whole numbers from 1 to 2,147,483,647. Setters emit `spriteId` and `value`. Hotspot changes emit `spriteId`, `hotspotId` and `enabled`. Cancellation takes no operands. The host checks saved targets and IDs, then applies the proposed changes in script order after evaluation.

`pan(tour)`, `tilt(tour)` and `fieldOfView(tour)` return decimal degrees. `panoramaNode(tour)` returns a number. `ptToHotSpotID(tour, point(50, 20))` returns the enabled hotspot ID at that Stage point or zero. `getHotSpotRect(tour, 3)` returns the projected Stage rectangle or `rect(0, 0, 0, 0)` when the ID is absent or out of view. Readers always use the snapshot at handler entry and are unavailable in function bodies.

Sprite events `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeExit` and `spriteNodeEnter` precede the corresponding movie events `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeExit` and `nodeEnter`. Each event adds `event.castId`, `event.panoramaNode`, `event.targetNodeId`, `event.hotspotId`, `event.pan`, `event.tilt` and `event.fieldOfView` to the sprite fields. The target is the linked destination or the requested node. The hotspot ID is zero at node entry and on a scripted exit. `pass` and `stopEvent` control propagation. Only a hotspot click or node exit can use `cancelNavigation` to prevent the move. See [the panorama tour](../hugo/content/help/visual-nerve-script.md#control-a-panorama-tour).

### Animated GIF sprites

With `studioRuntimeGifs`, a movie can start without any saved GIF sprites. A handler can [place an animated GIF from Cast](../hugo/content/help/visual-nerve-script.md#place-an-animated-gif-from-a-movie-script) on a runtime channel by name. Each placement starts on the first image, using the file delays and repeat count. Its clock keeps running through a Score hold, jump or layer change. Replacing the member or removing the sprite releases the clock. Moving the same member on that channel keeps its clock.

In VNS 4, every Studio handler can address one saved GIF sprite through a required text parameter without a default, or its own `event.spriteId` when available. Two sprites sharing one Cast member keep separate playback states. See [the four-button example](../hugo/content/help/visual-nerve-script.md#control-two-copies-of-an-animated-gif).

| Command | Proposed effect | Playback |
| --- | --- | --- |
| `pause gif sprite light` | `pauseGif` with `spriteId` | Hold the current GIF image. |
| `resume gif sprite light` | `resumeGif` with `spriteId` | Continue a paused sprite at the following image. Running sprites continue unchanged. |
| `rewind gif sprite light` | `rewindGif` with `spriteId` | Return to index zero and preserve pause. |
| `set gifFrame of sprite light to 1` | `setGifFrame` with `spriteId` and `frame` | Choose an image by zero-based index and preserve pause. |

A numeric channel expression from 1 through 128 selects a runtime sprite. The commands in the table then emit `pauseChannelGif`, `resumeChannelGif`, `rewindChannelGif` and `setChannelGifFrame`, each with `channel` in place of `spriteId`. For example, `set gifFrame of sprite 2 to 1` seeks the current occupant of runtime channel 2 to its second image. A channel can be filled earlier in the same handler. An `event.spriteId` remains bound to its original occupant. Empty channels and other types of artwork cannot receive GIF commands.

A fresh trial starts with empty runtime channels. A captured trial uses the original project's Cast and the read-only `runtimeGifSamples` from the handler entry. Join the live `state.behaviors.runtimeSprites` and `state.score.gifFrames` by `spriteId` to see which image is visible on each channel.

The frame expression is a whole number from 0 to 255. Playback checks the actual frame count. A handler trial reports the requested effects without advancing an animation. Read the current frame and status by sprite ID in `state.score.gifFrames`.

### Video track selection

The [narration and subtitles example](../hugo/content/help/visual-nerve-script.md#switch-narration-and-subtitles) uses a Studio v4 sprite handler. Every Studio handler can issue `setTrackEnabled sprite screen 3 true`. The interpreter emits `setTrackEnabled` with `spriteId`, one-based `track` and boolean `enabled`. The compiler checks literal track numbers and the interpreter checks computed values before releasing actions. The range is 1–18. The host checks membership in the selected video.

The target is a required text parameter without a default, bound to a video sprite, or `event.spriteId` when the sender is the video. The compiler indexes both read and write bindings in `mediaTrackParameters` and flags references to the event sprite with `eventMediaTrack`. Commands affect one placement. They preserve the source clock and saved Cast defaults.

| Track | Selection |
| --- | --- |
| 1 | Picture. Disable to hold its current frame. Enable to rejoin the source clock. |
| 2 | Original soundtrack, including the silent slot on a video without sound. |
| 3–18 | Attached sounds and text in Cast order. Enabling one replaces the current selection of that kind. Disabling an unselected track has no effect. |

`trackCount(screen)` returns 2–18. `trackType(screen, n)` returns `"video"`, `"sound"` or `"text"`. `trackEnabled(screen, n)` returns a boolean. `trackText(screen, n)` reads a text track at the current source time even when hidden. Cue intervals include the start and exclude the end. Gaps yield empty text. Each cue has at most 512 UTF-16 code units. A non-text target is a binding error.

`trackStartTime(screen, n)` and `trackStopTime(screen, n)` return whole sixtieths of a second, rounded down from source time. Text runs from the first cue start through the final cue's end. Picture and original sound span the video. Attached sound starts at zero and ends with the shorter of the audio and video. Scripted playback cuts leave the reported source bounds unchanged.

The host provides `BehaviorRunOptions.mediaTracks` for reads. All readers see the same handler-entry state. Commands issued during a handler become visible to subsequent handlers. See *Director MX Lingo Dictionary*, pp. 597 and 677–681.

### Video sprites and sound channels

[VNS 4 example with five Stage buttons](../hugo/content/help/visual-nerve-script.md#play-a-video-and-queue-a-soundtrack). These commands work in Studio handlers, including `on startMovie`, frame scripts and sprite activations. Trials return the effects below without playing media.

| Statement | Effect | Meaning |
| --- | --- | --- |
| `set movieTime of sprite screen to 180` | `setMovieTime` with `spriteId`, `time` | Seek to three seconds. Use 0–36,288,000 whole sixtieths. A seek outside the current range lands at the nearest endpoint. |
| `set startTime of sprite screen to 60` | `setMovieStartTime` with `spriteId`, `time` | Set the in point to one second and seek there. Use 0–36,288,000 whole sixtieths. |
| `set stopTime of sprite screen to 180` | `setMovieStopTime` with `spriteId`, `time` | End playback at three seconds. If the video has passed this point, move back to it. Use 1–36,288,000 whole sixtieths. |
| `set movieRate of sprite screen to 1` | `setMovieRate` with `spriteId`, `rate` | Use 0 to pause or 0.0625–16 for forward playback. Seek back before playing a finished video. |
| `play sound 1 member "Theme" from 1000 ms to 2500 ms` | `playSound` with `channel`, `member`, optional `startTimeMs` and `endTimeMs` | Replace playback and the queue. Restart at the in point even on a repeated click. |
| `queue sound 1 member "Theme" to 500 ms` | `queueSound` with `channel`, `member`, optional `startTimeMs` and `endTimeMs` | Start an idle channel or append up to 32 waiting sounds, each with its own range. Overflow faults at this line. |
| `pause sound 1` | `pauseSound` with `channel` | Freeze this sound and keep its queue. |
| `resume sound 1` | `resumeSound` with `channel` | Continue from pause or restart a stopped member. Use play after a natural end. |
| `stop sound 1` | `stopSound` with `channel` | Return to the in point and discard waiting members. Keep settings. |
| `set volume of sound 1 to 0.6` | `setSoundVolume` with `channel`, `volume` | Change channel gain within 0–1. |
| `set pan of sound 1 to -100` | `setSoundPan` with `channel`, `pan` | Whole values from −100 for left through 0 for center to 100 for right. |
| `fade in sound 1 over 2000 ms` | `fadeInSound` with `channel`, `durationMs` | Immediately set the level to zero and rise to the current level. |
| `fade out sound 1` | `fadeOutSound` with `channel`, `durationMs` | Reduce the current level to zero. The channel continues playing. |
| `fade sound 1 to 0.6 over 2000 ms` | `fadeSoundTo` with `channel`, `volume`, `durationMs` | Move from the current level to a level in 0–1. |
| `set mute of sound 1 to true` | `setSoundMute` with `channel`, `enabled` | Silence the channel while its clock runs. |
| `set loop of sound 1 to true` | `setSoundLoop` with `channel`, `enabled` | Repeat the current section. Set false to let the queue advance at the next out point. |

[Play part of a recording](../hugo/content/help/visual-nerve-script.md#play-part-of-a-recording) with source positions measured from the beginning of each Cast original. The start is inclusive and the end exclusive. Each video assignment must leave a valid range. After a video ends, seek back and set `movieRate` to resume.

`play sound` and `queue sound` accept `[from startTimeMs ms] [to endTimeMs ms]`. Use whole milliseconds, 0–604,800,000 for the start and 1–604,800,000 for the end. Each omitted endpoint defaults to the corresponding edge of the source. Empty or reversed ranges are invalid. Live playback also checks the duration of the original and rejects out-of-bounds endpoints.

All fades accept an optional `over duration ms`. The default is 1,000 ms. Use a whole number from 1 through 604,800,000. A fresh fade samples the current level. A pan change waits for the active fade to finish. Replacing the fade or writing volume directly applies any waiting pan first. To restore sound after a complete fade out, use `fade sound 1 to 0.6` or set the level and fade in together. See [Pan and fade a sound](../hugo/content/help/visual-nerve-script.md#pan-and-fade-a-sound).

Bind a required text parameter to a saved video sprite UUID or use `event.spriteId` on a video. A command for a sprite outside its span records a conflict. An audio name is a quoted literal and must identify exactly one audio member across the whole Cast. WAV, MP3, Ogg Vorbis, Ogg Opus and native FLAC share the same channel, cue and range operations. Sound channel numbers are integers from 1 to 8, separate from Score tracks and runtime sprites.

The [run clock](STUDIO_DEV_CONTRACT.md#scripted-media-playback) advances these media during Hold and waits. The initial sound level is 1 with mute and loop off. Scene changes and Reset clear all settings. A read-only scrub shows the authored video frame silently.

### Media cue points and playback end

The [soundtrack example](../hugo/content/help/visual-nerve-script.md#wait-for-a-cue-point-and-the-end-of-a-sound) uses `signal score "release"` from a movie handler to continue a waiting frame. Explicit VNS sound channels and script-controlled video sprites produce media events on the run clock. Ordinary Score-following clips produce none.

| Attachment | Cue crossed | End reached |
| --- | --- | --- |
| Video sprite and active span | `spriteCuePassed` | `spriteMediaEnded` |
| Cast member | `castCuePassed` | `castMediaEnded` |
| Current Score frame | `frameCuePassed` | `frameMediaEnded` |
| Movie | `cuePassed` | `mediaEnded` |

Use the table in delivery order, starting at Cast for audio. Missing handlers allow delivery to continue. A matching location consumes the event by default. `pass` exits the handler and forwards the event. `stopEvent` allows the handler to finish and stops further delivery. All media handlers can signal or navigate the Score, start a sequence or send messages. Only the two sprite handlers guarantee a current video sprite for commands such as `set opacity of sprite`.

- Every media handler receives `event.sceneId`, `event.frame`, `event.tick`, `event.arrivalOrdinal`, `event.castId`, `event.spriteId`, `event.spanId`, `event.bodyId`, `event.mediaKind`, `event.channel` and `event.timeMs`. Source time uses whole milliseconds measured from the beginning of the original. A video out point in sixtieths rounds to the nearest millisecond.
- For `"audio"`, channel is 1–8 and the sprite, span and body IDs are empty. For `"video"`, a sprite ID is required. The channel is the one-based Score channel position in the scene or 0 for an untimed sprite. Span and body IDs can be empty.
- Only a cue event supplies `event.cuePointNumber` and `event.cuePointName`. Each Cast member can have 256 cues at distinct, increasing millisecond positions. Cue numbers begin at 1 in the original, including points outside the current excerpt. Names may be empty or contain up to 80 UTF-16 code units without surrounding whitespace, control characters or unpaired surrogates.
- A cue exactly at an explicit playback start fires on the next run tick. A cue at the out point is excluded. Looping repeats cues without sending end events. A queued sound with a cue at its in point can deliver that cue on the same tick as the outgoing sound's end, after the end event.

### Inspect Cast and playback cues

[Count matching cues](../hugo/content/help/visual-nerve-script.md#count-matching-cues-in-a-recording) demonstrates the five VNS 4 readers. Cast and playback queries work from any Studio handler, including handlers outside the sound or video.

| Call | Type | Meaning |
| --- | --- | --- |
| `cuePointCount("Bell")` | number | Total points on the named Cast member, from 0 to 256 |
| `cuePointNames("Bell"[, first])` | list of text | Cue labels in source order, preserving empty strings and repetitions |
| `cuePointTimes("Bell"[, first])` | list of number | Corresponding absolute times in whole milliseconds |
| `mostRecentCuePoint(target)` | number | One-based ordinal at or before the current position, or 0 |
| `isPastCuePoint(target, id)` | number | For an integer ordinal, 1 if reached and 0 otherwise. For text, the number of reached points with that exact name, including an empty name |

A Cast name is a quoted literal unique across all member types. Only audio and video members qualify. The list readers return up to 64 values starting at one-based `first` (default 1). A start beyond the last point gives an empty list. Player export follows these references even when a member has no placements. A Cast collection carries those originals and rewrites just their references when the destination needs new names.

Use a channel number (1–8) for independent sounds and a sprite UUID for video. This includes video following Score and its media waits. An empty or stopped sound channel and an inactive placement yield zero. Paused and ended media retain their position. Results use the original's absolute playhead, including cues preceding a trimmed in point. Earlier loop passes do not accumulate. A queued sound uses the current original. Reads sample the handler's entry state, so a preceding command in the same handler has no effect on a read until the next handler.

Trace records the queried playheads in `mediaCuePositions`. Captured trials reuse them. New media event trials take the event's source and time as the single known playhead. Other fresh trials start without playback. All list readers use Cast data from the trial project.

### Choose the next frame

Attach [the title and animation scripts](../hugo/content/help/visual-nerve-script.md#wait-for-a-click-and-loop-an-animation) to Score frames 10 and 50 and a button. VNS 4 accepts the case-insensitive alias `on exitFrame` for `on frameExited` with `end` or `end exitFrame`. The two names share one frame handler slot. An active child can still have a separate `function exitFrame()` method.

| Command | Trial effect | Live destination |
| --- | --- | --- |
| `go the frame` or `go to the frame` | `gotoScoreFrame` with the event frame | A fresh visit to that frame |
| `go to frame destination` | `gotoScoreFrame` with a nonnegative safe integer `frame` | That zero-based frame in the event scene. Live playback checks the upper bound. |
| `go loop` | `loopScoreMarker` | Nearest marker on or before that frame in this scene. The first saved marker wins ties. Without a match, use frame 0. |
| `go to marker target` | `gotoScoreMarker` with `markerId` | Bound marker in any captured scene |

Use these commands in `frameExited`, `spriteActivated`, Stage pointer, Stage keyboard, media or panorama handlers. `capabilities.studioKeyNavigation` covers `primaryKey`, `spriteKey`, `castKey`, `frameKey` and `movieKey`. A jump uses the scene and frame delivered with the key. Use a phase guard to restrict navigation to the first press. [Three-page example](../hugo/content/help/visual-nerve-script.md#navigate-a-presentation-with-the-keyboard) A frame exit chooses one destination for automatic playback. The last requested destination wins. An explicit step or jump can leave a repeating frame. See [Score event order](STUDIO_DEV_CONTRACT.md#frame-navigation).

### Play a sequence

The [help and glossary example](../hugo/content/help/visual-nerve-script.md#call-a-sequence-and-return) uses `play marker target` to open a sequence at a captured marker. Bind a required text parameter without a default, just as for `go to marker`. The interpreter emits `playScoreMarker` with the marker ID. The host saves the calling position. `play done` emits `playDone` and consumes the most recent saved position. Only `play done` must finish the handler or a branch of the final `if`, outside a loop. A `play marker` can occur in an `if`, a `repeat` or between other statements.

| Handler | Where playback resumes |
| --- | --- |
| `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `moviePointer`, all media and panorama handlers | Same scene and frame as the event |
| `frameEntered`, `framePointer` | Next frame of the calling scene. On the final frame the handler finishes there, or a call with no following work inherits the outer return |

Calls stay within the captured project. With `capabilities.studioPlayContinuations`, the interpreter stops after proposing the call. A suspended handler saves its local values, selected branches, remaining loop iterations and work counters. See [Run two stops from one button](../hugo/content/help/visual-nerve-script.md#run-two-stops-from-one-button).

- A handler can save up to 64 KiB of local values measured as UTF-8 JSON with their slot numbers. Exceeding this bound reports a limit error at the call. The action, instruction and function call limits cover the entire handler across returns.
- A resumed handler sees live properties, globals and Stage values. Its event preserves the caller's frame, input and original target. The tick and arrival ordinal identify the return. The worker resumes only the suspended binding and never redelivers the original click.
- The next statement runs once, even if the script calls several sequences. A loop continues with the remaining count determined when the loop began. An isolated trial reports `suspendedAtLine` when more code would run after returning.

A return is a fresh Score arrival. A plain marker jump preserves pending callers. See [runtime limits and scheduling](STUDIO_DEV_CONTRACT.md#sequence-calls).

### Stage keyboard handlers

During playback, tab to or click a listening Stage or sprite. Use `spriteKey` or `castKey` to handle keys on a bitmap or shape. The classic Director handlers at those locations require a focused editable text field (*Lingo Dictionary*, pp. 329, 333). [Keyboard and field example](../frontend/tests/studio-e2e/value-expressions.spec.ts)

V4 supports the following delivery order.

| Handler | Attachment | When it runs |
| --- | --- | --- |
| `on primaryKey` | Movie | Before the focused target. |
| `on spriteKey` | Sprite or Score span | On the focused placement. |
| `on castKey` | Cast member | After the focused sprite and its span. |
| `on frameKey` | Score frame | At the current Score position. |
| `on movieKey` | Movie | After the frame. |

With `capabilities.studioLingoKeyHandlers`, Studio v4 accepts `on keyDown` for presses and repeats and `on keyUp` for releases. Neither receives a focus-loss cancellation. The attachment selects the corresponding sprite, Cast, frame or movie handler in the table. These aliases accept mixed case, a bare `end` or a matching named end. A script can declare each phase once. Declaring the corresponding all-phase handler in the same script creates a conflict. Scene scripts, modules and parent scripts cannot declare these handlers.

`the shiftDown`, `the controlDown`, `the optionDown` and `the commandDown` read key or pointer event flags during delivery and held codes otherwise. Option maps to Alt. Command maps to Meta on Apple platforms and Control elsewhere. Replay preserves the original convention. Set `keyboard.commandModifier` to `meta` or `ctrl` to choose a convention in a [diagnostic trial](STUDIO_DEV_MCP.md#try-classic-keyboard-handlers).

Skip absent locations. A matching location consumes the event by default. Use `pass` to exit the current handler and forward the event. Peer scripts can still run. Use `stopEvent` to stop propagation after the current handler. The Stage background bypasses the sprite and Cast steps. A shape with a key script is focusable without an activation script.

Read `event.phase` (`down` or `up`), `event.key` for the character or key name, `event.code` for a physical code such as `KeyA` or `NumpadEnter`, `event.repeat`, `event.shift`, `event.ctrl`, `event.alt` and `event.meta`. A global `cancel` on focus loss has empty key, code and target IDs and false flags. It clears the held set before dispatch to primary, frame and movie handlers. A sprite receives no synthetic releases.

`keyPressed(code)` reads the held set after this event. `lastKey()` and `lastKeyCode()` return the last press including repeats. Releasing another key leaves those values intact. Before any press both are empty, and testing the empty result of `lastKeyCode()` returns false. These functions are also available to other Studio handlers and their helpers.

With `capabilities.studioLingoKeys`, `the key`, `the keyPressed` and `keyPressed()` return the character from the most recent press, including repeats. Before input or for keys with no character they return empty text. The main Enter key yields Studio’s `RETURN` (LF), keypad Enter yields U+0003. `the keyCode` returns the [mapped Director position](../frontend/src/behaviors/director-keys.ts) or −1 without a mapping. The numeric code for `KeyA` is 0. No result depends on the replay machine’s keyboard layout.

Pass a physical code, mapped integer or single character to `keyPressed`. Character queries compare the delivered values of all held presses. ASCII letters ignore case and other characters match exactly. A dynamic empty string or −1 returns false. Invalid literal arguments fail validation. A handler, its functions and each iteration of `repeat` see one snapshot. Port polling loops to a key or step handler. [Two-key example](../hugo/content/help/visual-nerve-script.md#use-the-keyboard-on-stage) · [Admission, limits and replay](STUDIO_DEV_CONTRACT.md#stage-keyboard-input)

### Editable text

In Studio v4, setting `editable` to either `true` or `false` on a text Cast member or any of its sprites makes **every** placement of that member a separate field. All placements count toward the movie limit of 64 fields, including read-only ones. A saved sprite setting takes precedence over the Cast default. An omitted Cast default means read-only. Text without any such setting stays ordinary Stage text.

The worker starts each field with the authored text and a collapsed caret at offset zero. Text, styles and selection persist across span changes. A locked field keeps these values and accepts script edits. It cannot take field focus or accept typing. Inserting a printable character, Enter, Backspace or Delete follows `primaryKey`, `spriteKey`, `castKey`, `frameKey` and `movieKey` in order. With no handler, the default edit proceeds. An applicable handler consumes the event unless it executes `pass`. A fault or a focus change before insertion cancels that edit. Releasing the key observes the edited text.

| VNS expression or command | Behavior |
| --- | --- |
| `fieldText(id)` | Read a field's text at handler entry. |
| `fieldHTML(id)`, `fieldRTF(id)` | Serialize the entry field's text and character attributes in HTML or RTF. Keep link names inert. |
| `fieldEditable(id)` | Read the field's effective editability as a boolean at handler entry. |
| `fieldStart(id)`, `fieldEnd(id)` | Read zero-based UTF-16 offsets with an exclusive end. Neither offset can split a surrogate pair. |
| `selectedText(id)` | Read the selected substring. A collapsed selection returns an empty string. |
| `selectionStyle(id, attribute)` | Read the selected character attribute as text. Accepted names are `fontWeight`, `fontStyle`, `fontSizePx` and `color`. Resolve per character against the saved base attributes. Return `"mixed"` for varying values and `""` for an unspecified value. Colors are lowercase. |
| `lineCount(id)` | Count measured visual lines including soft wraps. |
| `lineHeight(id, n)` | Height of one-based visual line `n` in Stage CSS pixels. |
| `pageHeight(id)` | Visible text height in Stage CSS pixels, excluding padding. |
| `linePosToLocV(id, n)` | Top of one-based line `n` relative to the beginning of the text. |
| `locVToLinePos(id, y)` | One-based visual line containing unscrolled CSS pixel `y`. Add the scroll offset to a viewport-relative position first. |
| `scrollTop(id)` | Read the vertical offset in Stage pixels at handler entry. A newly opened field starts at zero. |
| `scrollByLine target, amount`, `scrollByPage target, amount` | Scroll down for a positive amount or up for a negative amount. A line includes soft wrapping. A page advances by the whole lines that fit in the viewport, or by one viewport for an oversized line. |
| `set scrollTop of target to amount` | Scroll to an absolute pixel offset, clamped to the field’s visible range. |
| `fieldFocus()` | Read the focused sprite ID, `"score"` or `"disabled"`. |
| `set fieldFocus to target` | Choose an active editable sprite. `"score"` releases the field and allows future entry. `"disabled"` prevents field entry. |
| `editShortCutsEnabled()` | Read the movie's clipboard switch. An earlier assignment in this handler is visible immediately. |
| `set editShortCutsEnabled to enabled` | Enable or disable cut, copy and paste for all Stage fields for this run. Accept a boolean expression in any Studio handler. |
| `itemDelimiter()`, `set itemDelimiter to delimiter` | Read or set the run's item separator. The default is a comma. A change is immediately visible to later calls in the same handler. |
| `select mouseChar`, `select mouseWord`, `select mouseLine`, `select mouseParagraph`, `select mouseItem`, `select mouseField` | In any Studio handler, select the indicated range in the live field under the pointer. The selection command leaves focus unchanged. |
| `set editable of sprite to enabled` | Override the event sprite's editability until its Score span ends or the run resets. In `spriteExited`, record a conflict and leave the next span alone. |
| `set editable of member to enabled` | Change the default for all placements of the event sprite's Cast member for this run. |
| `set fieldSelection of sprite to start, end` | Select a valid half-open range on the event sprite. Equal offsets place the caret. Focus stays unchanged. |
| `set selectedText of sprite to text` | Replace just the current range and collapse the selection after the insertion. An empty string deletes the selected text. |
| `set fieldText of sprite to text` | Replace the event sprite's field, reset inline styles and links and collapse the selection at the end of the new text. Use [chunk edits](#deletion-and-formatted-text-chunks) to preserve formatting. |
| `set fieldHTML of sprite to text`, `set fieldRTF of sprite to text` | Parse text and inline formatting for the event sprite. Replace its text and collapse the selection at the end. |
| `contains(text, part)` | Case-sensitive substring test. A saved helper with the same name takes precedence. |

The scroll commands follow Director MX’s *Lingo Dictionary* (pp. 577–578) with per-placement targets. The target is a field sprite ID supplied as a text expression. In handlers with `event.spriteId`, the unbound name `sprite` is shorthand for that field. The reader always takes an ID expression. A field can scroll without taking focus or changing its selection. The number of visual lines depends on the field width, text and styles. `mouseLine()` still counts only explicit line breaks. [Try line, page and pixel keys](../hugo/content/help/visual-nerve-script.md#scroll-a-text-field)

Layout readers use the handler-entry measurement of the addressed placement. Each line starts at its top pixel and ends just before the following line or the end of the last row. Line and pixel arguments must be integers from −8,000,000 to 8,000,000. A position outside the measured text or an unavailable measurement returns 0, except that `linePosToLocV` returns −1. An unknown field ID is a binding error. [Try paging with a one-line overlap](../hugo/content/help/visual-nerve-script.md#measure-wrapped-text)

For explicit and captured trials a field can carry a `layout` with increasing integer `lineTops` starting at 0, positive `height`, nonnegative `maxTop` and optional positive `lastLineHeight`. One field may have at most `text.length + 1` line tops. Its `scrollTop` cannot exceed `maxTop` and `scrollMeasured` cannot be false when layout is present. Older measurements without the final height imply `height + maxTop - lastTop` only when `maxTop > 0`. Otherwise the final height is unknown and reads as 0.

The proposals `scrollByLine`, `scrollByPage` and `setScrollTop` include `spriteId`, `amount`, `line` and `column`. Amounts are whole numbers from −8,000,000 to 8,000,000. The evaluator validates the field against the entry snapshot before proposing a change. Trials can supply a `scrollTop` from 0 to 8,000,000 on each field. Captured state can include a nonnegative `scrollRevision` and a boolean `scrollMeasured`. A missing offset reads as zero. If `startMovie` runs before Stage has measured a field, its commands wait for that first measurement. An absolute command supersedes any pending scrolls on that placement.

Both editability commands take a boolean expression and use the same event scopes as `set fieldText`. They emit `setSpriteEditable` or `setMemberEditable` with `spriteId`, `editable`, `line` and `column`. The runtime resolves the Cast member from the event sprite. Neither command changes the saved document. [Lock one field or a group](../hugo/content/help/visual-nerve-script.md#lock-one-field-or-a-group)

Effects run in proposal order. Field text, focus, selection and editability reads use the handler's entry state. A script can select and replace in a single handler. The interpreter checks later bounds and text length against earlier writes to the same sprite before emitting any effects. Selection changes also invalidate a pending cut during the Delete handler.

Formatted reads expand explicit character defaults to inline attributes and round sizes to whole pixels. The encoded string, including markup, must fit in 16,384 UTF-16 units. Each formatted assignment proposes `setFieldText` with normalized LF text and optional `runs`. A plain replacement omits `runs`. An unsupported or malformed fragment gives a diagnostic before applying the replacement. Alignment, background and theme defaults belong to the receiving sprite. No VNS file or system clipboard access is involved. [Print desk example](../hugo/content/help/visual-nerve-script.md#copy-a-formatted-headline)

The movie clipboard switch starts at `true`, as in Director 8 and later. When porting an earlier movie that relies on the old default, set it to `false` in `on startMovie`. The interpreter emits `setEditShortCutsEnabled` with `enabled`, `line` and `column`. Reading the switch alone requires no field values, keyboard samples or system clipboard access. A trial can supply the initial boolean as `editShortCutsEnabled`. A captured read records the handler's starting value even if the script changes it before reading. An interpreter error discards proposed changes.

When disabled, Stage fields ignore cut, copy and paste commands from keyboard shortcuts and context menus. Selection, ordinary typing and script edits still work. Replay uses recorded edits and never accesses the system clipboard. [Toggle clipboard commands in two fields](../hugo/content/help/visual-nerve-script.md#control-cut-copy-and-paste)

For example, offsets 2 and 5 in `abcdefg` select `cde`. A replacement inherits the overrides on `c` and moves the following styles by the change in length. Inserting at a caret inherits the character on its left or the first character at offset zero. The same rule applies to `selectionStyle` on an empty range. [Working script](../hugo/content/help/visual-nerve-script.md#select-and-replace-a-word)

A trial supplies `fields` with `focus` and an array of `values`. Each sample contains a unique `spriteId`, `text`, `start` and `end`. The optional boolean `editable` gives the effective value for this sprite. For compatibility with older trials, an omitted trial value means `true`. Optional `style` and `runs` carry the explicit base character attributes, inline styles and [run links](#text-at-an-explicit-point). The trial rejects invalid selection offsets and reports a missing sample if the handler reads an unknown field. A captured trace stores the values actually read. [Digits-only filter](../hugo/content/help/visual-nerve-script.md#validate-an-editable-field) · [Control timing](STUDIO_DEV_CONTRACT.md#editable-stage-fields)

### Switch primary Stage handlers at runtime

Use `set mouseDownScript to "gate"` to route the next press to `on primaryPointer "gate"`. The other slots are `mouseUpScript` for `up` and `upOutside`, `keyDownScript` for keyboard presses and repeats, and `keyUpScript` for key releases. The key slots select `on primaryKey "name"`. The handler name is a text expression. An existing writable variable with the slot name still takes precedence.

- Choose a case-sensitive name from exactly one enabled movie binding in the approved run. A missing, disabled, wrong-device or ambiguous target faults at the statement. A name selects compiled code. It never evaluates source text.
- An empty name skips the primary tier for that slot. Use `"primaryPointer"` or `"primaryKey"` to restore the unnamed handlers. Those names are reserved for the corresponding defaults. Other phases, including cancellation, always use the unnamed handlers.
- A handler can redirect the next delivery and use `pass` to continue the current one. In either primary event, `event.handler` is the current name. A named handler used only for a press or release does not itself enable motion sampling.
- `flushInputEvents()` discards waiting Stage pointer and keyboard observations, activity and pending insert or cut operations. It preserves current propagation, focus changes, selection, blur, sprite activation, timers, messages and Score commands. A discarded release clears its held state without running callbacks. An inactivity deadline already postponed in this tick stays postponed.
- The accepted-input journal retains discarded entries with `flushed: true`. They count toward the run limit. Replay repeats the decision. Reset discards all assignments. Trials return proposals and leave live assignments and pending input alone.

[Stamp example](../hugo/content/help/visual-nerve-script.md#switch-primary-handlers-during-playback) · [Run snapshot and journal](STUDIO_DEV_CONTRACT.md#primary-input-scripts)

### Read Stage input from any VNS 4 handler

The worker holds the last delivered Stage observation for the run. A reachable pointer reader enables samples even when no pointer handler is attached. `lastKeyTicks()` alone enables keyboard activity without requesting key text. `lastEventTicks()` enables both categories. The worker applies observations in input order after timers due at the same tick. A handler sees one sample throughout its execution, including calls to child methods. A trace captures it on the first read.

| State | Calls | Meaning |
|---|---|---|
| Position | `mouseLoc()`, `mouseH()`, `mouseV()`, `mouseInside()` | A point, its whole Stage pixel coordinates and whether the last observation hit the picture. |
| Held button | `mouseDown()`, `mouseUp()`, `mouseButton()` | Complementary booleans and one of `primary`, `middle`, `secondary` or `none`. Cancellation and pause release the button. |
| Current hit | `mouseSprite()`, `mouseMember()` | Sprite and Cast IDs under the pointer. Both are empty on a background hit or outside the picture. |
| Text hit | `mouseChar()`, `mouseWord()`, `mouseLine()` | One-based UTF-16 position, whitespace-delimited word and explicit line of the last observed glyph. A miss returns zero for all three. |
| Field item | `mouseItem()` | One-based item containing that position in the field at handler entry, using the current delimiter. Returns zero on a separator, outside a live field or without a valid text hit. |
| Last press | `clickLoc()`, `clickOn()`, `clickMember()` | Point, sprite ID and Cast ID from the last down. Releasing over another sprite preserves these values. |
| Elapsed time | `lastClickTicks()`, `lastRollTicks()`, `lastKeyTicks()`, `lastEventTicks()` | Studio ticks since the latest relevant input or [`startTimer`](#studio-version-4-clock-properties), whichever came later. The inputs are a press, movement, non-repeat key down or the latest of the three. Before either occurs, count from run start. Divide by 50 for Director ticks or by 3,000 for seconds. `lastKey()` still returns text. |

The initial points are (0, 0), IDs empty, pointer outside and button up. Hold advances the clocks. Pause freezes time. Reset clears the sample. Replay reads the recorded input, including a drag's actual hit independently of the recipient. For the wire format and trial bounds see [Stage pointer input](STUDIO_DEV_CONTRACT.md#stage-pointer-input). Try the [drag guide](../hugo/content/help/visual-nerve-script.md#read-the-pointer-from-another-script).

### Select text under the pointer

Studio v4 follows the mouse chunk and item delimiter commands in the Director MX *Lingo Dictionary* (pp. 325–326, 390, 395, 397, 403). A text hit adds `charIndex`, `wordIndex` and `lineIndex` to `inputState` together. Each is an integer from 1 through 1,000,000. The sample must be inside Stage with a sprite ID and a Cast ID. A miss, `leave`, `upOutside`, `cancel` or a captured event over another sprite drops all three. Older samples without indices remain valid. Reading these numbers requires no field text. CR, LF and CRLF each start a new source line. Wrapping and changes of style leave the counts alone.

The six selection commands resolve the sampled character on the hit field even in movie or frame handlers. They emit the existing `setFieldSelection` effect with that `spriteId`, zero-based half-open UTF-16 offsets `start` and `end`, and the source `line` and `column`. A missing field, a whitespace hit or an invalid character boundary leaves the previous selection intact. A character spans one Unicode scalar. A word extends to whitespace. A field uses LF, so a line ends before LF and a paragraph joins consecutive nonblank lines including the intervening LFs. A whole-field selection includes all text. Selection respects earlier writes to the same field.

Items span the entire field. Each occurrence of the delimiter advances the item number, including consecutive separators. The delimiter belongs to no item. The delimiter must be one Unicode scalar. Tab is the only allowed control character. An assignment emits `setItemDelimiter` with `delimiter`, `line` and `column`. A trial can supply `itemDelimiter`. A trace records the entry value on first use, including a read reached through a helper or child method. Invalid assignments discard the handler's pending changes. [Try the selection example](../hugo/content/help/visual-nerve-script.md#select-text-under-the-pointer).

### Text at an explicit point

With `capabilities.studioTextPoints`, VNS 4 reads the layout of a saved text sprite or field without requiring a pointer event. Use its sprite ID and a point or character number. Point queries can observe up to 64 additional read-only Cast text placements alongside the 64 fields. Use explicit IDs in a large movie. Text must have valid Unicode, LF line breaks and at most 16,384 UTF-16 units. Measurements arrive after paint. A query can miss before the first measurement or while text reflows. Reads use the accepted character rectangles, scroll offset and placement at handler entry. An invalid target is a binding error.

| Reader | Coordinates and result |
| --- | --- |
| `charPosToLoc(id, n)` | Return the lower left corner of the character, rounded to whole pixels before scrolling. The end of a nonempty line and positions past the text use the preceding character’s lower right corner. With no measurement, an empty line break, a surrogate tail or a nonpositive index, return `point(-1, -1)`. |
| `locToCharPos(id, p)` | Inside the untransformed local border box including padding, find the nearest visible character after scrolling. Spaces count. |
| `pointToChar(id, p)` | At a Stage point, return the first UTF-16 unit of the character. |
| `pointToWord(id, p)` | At a Stage point, count whitespace-separated words from the start. |
| `pointToLine(id, p)`, `pointToParagraph(id, p)` | Count hard line breaks before the Stage hit. Both ignore wrapping. |
| `pointToItem(id, p)` | Count items using the current `itemDelimiter()`. The separator itself is a miss. |
| `pointInHyperlink(id, p)`, `pointToLink(id, p)` | Return a boolean and the internal link name at the Stage point. These also accept a space inside a linked range. |

All numeric results are one-based with −1 on a miss. The five numeric Stage readers require a visible non-whitespace glyph. Both character positions count UTF-16 units. Link misses return `false` and `""`. The [fixed-point example](../hugo/content/help/visual-nerve-script.md#find-a-link-at-a-fixed-point) uses keyboard activation. A [captured trial](STUDIO_DEV_MCP.md#probe-a-text-link) reuses the measured layout and the four Stage corners.

See the *Director MX Lingo Dictionary*, pp. 126–127, 349–350 and 488–491 and the [character position examples](https://director-online.dasdeck.com/dougwiki/index.php/CharPosToLoc.html). Studio measures the nearest visible rectangle by straight-line distance. The nearest character may be on another row, especially to the right of short lines. For extremely wide text the browser measures long lines in segments, which can affect kerning at the joins.

The optional `link` on a text run is a case-sensitive name of 1–128 UTF-16 units without surrounding whitespace, C0 controls or DEL. It can stand alone or accompany inline formatting. The base style has no link. Stage and Player underline the range. Reading it never triggers navigation. Replacements and typing inherit link names like styles. `set fieldText` clears both. Clearing formatting in Cast preserves links, while removing a link preserves formatting.

### Stage pointer handlers

All five pointer handlers accept [`go to marker target`](../hugo/content/help/visual-nerve-script.md#jump-to-a-marker-on-release). Declare a required text parameter without a default and bind the marker on each attachment. The editor displays its name and stores its ID. Renaming a marker preserves the binding. Deletion requires removing or retargeting its references first. Project copies remap the ID. A published attachment brings its destination into the Player package.

A handler can choose the phase. Guard with `event.phase == "up" and event.button == "primary"` to handle a primary release inside the original target. The handler proposes an ordered Score action. A captured or saved trial reports `gotoScoreMarker` and the bound `markerId` without changing the playhead.

When creating a Behavior, choose the **Starter event** below the untouched code template or type the handler directly. In **Inspector**, attach this example to a text sprite. A press on a word sends its one-based word number to Score. Presses outside the text and other phases can continue to a Cast, frame or movie handler.

```text
on spritePointer
  if event.phase == "down" and event.wordIndex > 0 then
    signal score concat("word-", asText(event.wordIndex))
    stopEvent
  else
    pass
  end if
end
```

The worker checks handlers in this order. A background hit skips the sprite and Cast steps.

| Handler | Where to attach it | What it receives |
|---|---|---|
| `on primaryPointer` | Movie | First chance to handle a Stage observation, regardless of button. |
| `on spritePointer` | Sprite or Score span | The active placement and its matching span scripts. |
| `on castPointer` | Cast member | A hit on any placement of that member. |
| `on framePointer` | Score frame | The current frame at delivery. |
| `on moviePointer` | Movie | Any observation forwarded through the other locations. |

Empty locations are skipped. The first location with a matching handler consumes the event by default. `pass` exits that handler immediately and permits forwarding. All matching sprite and span scripts still get a turn unless a handler uses `stopEvent`. At other locations `pass` advances directly to the next location. `stopEvent` lets the current handler finish, prevents further delivery of that observation and takes priority over a later `pass`. Only `spritePointer` and `castPointer` can apply sprite actions.

All five handlers receive the usual Score position and the same pointer fields.

| Field | Type and meaning |
|---|---|
| `event.spriteId`, `event.castId`, `event.spanId`, `event.bodyId` | Text. An inapplicable ID is empty. Stage background uses four empty strings. |
| `event.phase` | `enter`, `within`, `move`, `leave`, `down`, `drag`, `up`, `upOutside`, `cancel` or `doubleClick`. Drag and release keep the original press target. |
| `event.pointerType`, `event.button` | Device `mouse`, `pen` or `touch`. Button `primary`, `middle`, `secondary` or `none`. |
| `event.x`, `event.y` | Signed whole Stage pixels from −1,000,000 to 1,000,000. |
| `event.shift`, `event.ctrl`, `event.alt`, `event.meta` | Boolean modifier flags. |
| `event.charIndex`, `event.wordIndex`, `event.lineIndex` | A hit on a Cast text glyph gives one-based UTF-16 character, whitespace-delimited word and source line positions. CR, LF and CRLF each start one new line. Wrapping does not change the line number. Each index is at most 1,000,000. All three are zero for a miss. |

Open **Behavior diagnostics → Trace → Pointer input** to inspect the capture. Filter by **Pointer phase**, then select **Use event in trial** to edit the coordinates, modifiers and text indices. The trial evaluates the selected handler in isolation and reports any propagation decision. [Drag and release example](../hugo/content/help/visual-nerve-script.md#respond-to-a-pointer-on-stage) · [Worker input and replay](STUDIO_DEV_CONTRACT.md#stage-pointer-input)

### Stage sprite motion

Version 4 supports `set position of sprite to x, y`, `set x of sprite to x` and `set y of sprite to y` on the same events as sprite opacity. Only the event sprite moves. Each coordinate is an integer Stage pixel within ±1,000,000. Use `round` on fractional input. A single-axis move preserves the other axis unless the current constraint limits it.

Use `event.spriteId` to read the current sprite or bind a required text parameter without a default to a saved sprite UUID. `spriteX(track)` and `spriteY(track)` return its registration point. `spriteLeft(track)`, `spriteRight(track)`, `spriteTop(track)` and `spriteBottom(track)` return the axis-aligned bounds of all four corners after perspective, flips, skew, rotation and scale. A bitmap or vector anchors its chosen registration point to the center of the saved box. The default point is the center of the artwork. A sprite pivot overrides the shared point for that placement. Other members register at their transformed local top left by default. Editing the first corner moves this default registration. Image and vector anchors and explicit pivots keep their Stage positions during corner edits. An explicit pivot on these members fixes the corresponding point on the unrotated box and makes it the script registration point. See [Cast registration and sprite pivots](STUDIO_DEV_CONTRACT.md#cast-registration-and-sprite-pivots). Reads round to integer pixels and use the handler’s entry state, including effects applied by previous handlers. An inactive target, a removed physics body or out-of-range geometry fails a position or bounds read.

`constrainH(track, x)` and `constrainV(track, y)` clamp a coordinate to the corresponding inclusive bounds without moving anything. `set constraint of sprite to track` limits both axes immediately and on each subsequent move. A target moving independently does not cause a move. Self-references and cycles fail. `clear constraint of sprite` releases the limit while preserving the position, even after the target disappears. [Two working scripts](../hugo/content/help/visual-nerve-script.md#move-a-sprite-along-a-rail) · [Position ownership](STUDIO_DEV_CONTRACT.md#scripted-stage-positions)

### Points and rectangles

Studio v4 accepts `point` and `rect` for locals, globals, properties, function arguments and results. Mixed lists and property lists also accept points and rectangles. Attachment parameters, entries in `list of` or `map of` collections, and sprite message payloads remain scalar. A point stores `x` and `y`. A rectangle stores `left`, `top`, `right` and `bottom` with ordered edges. Every component must be a safe integer. State and named overrides on parent instances accept `point(1, 2)`, `rect(1, 2, 3, 4)` or `rect(point(1, 2), point(3, 4))` with literal integers only. No script or helper executes during initialization. In expressions, existing user functions can shadow the added built-ins.

Equality and inequality compare corresponding components of like types. Ordering is unavailable. Two points support componentwise addition and subtraction. A point on the left accepts `+`, `-`, `*` and `/` with an integer. An integer on the left accepts `+` and `*` with a point. Division and `map` round to the nearest integer with ties away from zero. Each operation consumes the normal arithmetic instruction. Invalid geometry, overflow or division by zero discards the handler’s pending changes.

`spriteLoc(event.spriteId)` and `spriteRect(event.spriteId)` return the registration point and axis-aligned bounds from the same entry geometry as `spriteX`. Both accept a saved sprite parameter. On the same handlers as `set position of sprite`, `set loc of sprite to p` emits `setSpritePosition` with both coordinates. `set rect of sprite to area` emits `setSpriteRect` with `spriteId`, four edges and the source location. Assigned coordinates must be within ±1,000,000 and a sprite rectangle must have positive width and height. Zero-sized rectangles remain valid in expressions.

Fitting preserves the normalized corner coordinates, flips, skew, rotation and scale. When several local sizes fit a perspective sprite, Studio favors the width fraction `width / (width + height)` closest to the original. The derived local dimensions must each be greater than zero and at most 2,000,000 pixels. Impossible fits fail during playback. A constraint clamps the registration point after resizing. Position, rotation and scale keyframes retain ownership unless a script holds the Score channel. Physics and presentation bindings retain ownership of their properties. See the [function table and runnable example](../hugo/content/help/visual-nerve-script.md#move-and-resize-a-sprite-with-points-and-rectangles).

### Moveable sprites

Version 4 follows the registration point and drag permission model in Director MX’s *Lingo Dictionary* (pp. 152, 404). `set moveableSprite of sprite to enabled` accepts a boolean expression on the same handlers as sprite position. `set moveableSprite of channel scoreChannel to enabled` works in all Studio handlers. The integer expression selects the active sprite on an occupied saved Score channel in the current scene, numbered 1 through 1,000,000 independently of runtime placements. Both commands emit `setSpriteMoveable` with `enabled`, `line` and `column`. Only the numbered form carries `scoreChannel`.

The saved span supplies the initial drag permission. A primary press preserves the grab offset. Drag and release apply the current constraint to the registration point. Both `up` and `upOutside` handlers see the final position and can lock it. Cancellation restores the starting position. Physics, position bindings and editable fields prevent dragging. Position keyframes retain control unless the channel is held with `puppetSprite`.

`moveableSprite(event.spriteId)` returns the effective boolean permission. `spriteConstraint(event.spriteId)` returns the constraining sprite UUID as text or `""`. Both accept a required text parameter bound to a saved sprite and read the same entry snapshot as `spriteX`. Unavailable geometry fails the read. Manual and captured trials accept optional `moveable` (boolean, defaults to false) and `constraintId` (sprite UUID, omitted when unconstrained) on each measured sprite. [Drag and lock a card](../hugo/content/help/visual-nerve-script.md#drag-a-card-and-lock-it-on-release)

### Sprite hit tests

Following Director MX’s *Lingo Dictionary* (p. 619), `intersects(a, b)` tests for contact or overlap and `within(a, b)` tests whether the first sprite lies entirely inside the second, including its boundary. Both return booleans. Each target is `event.spriteId` or a required text parameter bound to a Stage sprite. Both arguments participate in binding, copying and Player dependencies. Use these readers in Studio v4 event handlers. Existing user functions with the same names keep their meaning.

The host compares projected quadrilaterals unless each sprite uses Matte, Mask or Background Transparent. The result flag `matte` indicates a contour comparison, including mixed modes. Matte uses projected shape outlines or nonwhite PNG pixels with nonzero alpha. Mask and Background Transparent use the nonzero alpha remaining after [Ink](STUDIO_DEV_CONTRACT.md#sprite-ink), before tint or sprite opacity. Perspective maps each rectangular PNG region to a quadrilateral and an ellipse to another ellipse. A sprite viewed edge-on has no hit area. Each handler captures at most 32 distinct ordered pairs at entry. The first read of a pair requests `firstId`, `secondId`, `intersects`, `within` and `matte` from the host. A later read in the same order shares that snapshot. Reversing the arguments requests a separate result. Each call consumes a function call. Missing results, mismatched IDs or invalid flags fail the handler at the source. Isolated trials use the captured pair results independently of the single-sprite geometry rows. [Drop example](../hugo/content/help/visual-nerve-script.md#check-whether-a-card-fits-in-a-tray)

### Highlight the event sprite

`highlight sprite with COLOR for DURATION ticks` accepts a six-digit hex color and an integer duration of 1 through 180,000 Studio ticks. Both operands can use typed expressions. The interpreter validates literals when compiling and validates evaluated operands when the handler runs. The resulting proposal identifies the event sprite and the source line and column.

```text
on spriteActivated
  highlight sprite with "#e59a28" for 1500 ticks
end
```

At 3,000 ticks per second, this outline lasts half a second. A later highlight on the same sprite replaces the current one. Expiry is measured at the event tick plus the duration. Score Hold keeps the clock running, and global Pause freezes playback. Leaving the active span, removing the body or resetting the run clears its highlight. A highlight proposed by `on spriteExited` records a conflict in the trace. Frame code can send a message to the sprite and let its `on spriteMessage` handler request the highlight.

### Test a Studio handler

Open **Behavior diagnostics** from Studio's **Window** menu to inspect the exact source and code position for a captured event. A trial can read the captured attachment parameters or use explicit test values. The trial starts from the source's initial properties, evaluates one handler under the normal language budgets, and reports the observed event, parameters and proposed effects. A compile error, invalid event, missing handler, invalid parameter or evaluation fault is displayed with its diagnostic location. REST and MCP use the same evaluator with a saved revision or a published trace index. [Runnable example](STUDIO_DEV_DEMOS.md) · [REST and MCP trials](STUDIO_DEV_MCP.md#try-a-studio-behavior-handler)

Studio run start and Player preparation check physics and Explore arguments supplied by code literals or bound parameters against the captured world and controls. For example, a known impulse target must be dynamic and a known Explore value must match the saved control's allowed values. The checks report the binding and source position before playback. Values derived from the event or instance state are checked at execution. [Run start diagnostics](STUDIO_DEV_MCP.md#start-a-studio-run)

## Studio version 4 sprite messages

Attach this definition to a Stage sprite. Bind the required text parameter `recipient` to a saved sprite on the **Message recipient** picker. Each attachment can choose a different recipient.

```text
parameter recipient as text
on spriteActivated
  send "show-result" to sprite recipient after 1500 ticks
end
```

Attach this definition to the recipient, either across the sprite or on the span that should receive the message. Review and allow both saved definitions before playback.

```text
on spriteMessage
  if event.message == "show-result" then
    set opacity of sprite to 60
  end if
end
```

The name is a quoted, printable string of 1–80 characters. The delay is a whole number from 0 to 259,200,000 Studio ticks. At 3,000 ticks per second, the example takes half a second. A zero or omitted delay schedules delivery for the next tick. The recipient must be active at delivery. `spriteMessage` also provides `event.senderSpriteId` and `event.senderBindingId`. Frame code has an empty sender sprite ID. The message clock advances during Score Hold and stops during a global pause. These are Studio v4 operations, available when the bridge reports `capabilities.studioMessages`. [Worker order and limits](STUDIO_DEV_CONTRACT.md#logical-clocks-and-event-order) · [Trace and replay](STUDIO_DEV_MCP.md#inspect-a-sprite-message)

The optional clauses `with value, ...`, `after delay ticks` and `into heard` follow the recipients in that order. The group form `send "bump" to sprites [left, right] with 2` accepts 1–16 required text parameters without defaults. Bind each to a saved sprite UUID. The interpreter evaluates the arguments and delay once, then emits one action per occurrence in source order. A repeated target gets repeated deliveries. Each action counts against the same budgets as a single send. [Try the two counters](../hugo/content/help/visual-nerve-script.md#send-a-value-to-several-sprites).

### Typed message arguments

`event.argumentCount` reports 0–16 values. Each argument has a scalar type of `number` (safe integer), `decimal` (finite number), `text` or `boolean`. All text arguments together allow 16,384 UTF-16 code units. The event, effect and trace representations omit both argument fields for zero values, use `payload` for one and use the ordered `args` array for 2–16. Each entry contains its own `type` and `value`, preserving the distinction between `2` and `2.0` through JSON and replay.

In all four message handlers, `event.payloadType` describes the first argument or returns `"none"`. The corresponding `event.numberValue`, `event.decimalValue`, `event.textValue` or `event.booleanValue` reads that first value. Indexed reads accept positions 1–16. `argumentType(i)` returns `"none"` for an absent argument within range. `numberArgument(i)`, `decimalArgument(i)`, `textArgument(i)` and `booleanArgument(i)` require an existing value of the exact type. Reading a decimal through `numberArgument` raises a `type` diagnostic even for `2.0`. Missing values and other type mismatches also fail at the read. Each indexed read consumes a call. A computed ID passed through a message can prevent safe remapping or removal.

### Broadcasts and listener checks

`send "flash" to all sprites with 65, "#e59a28", true after 1500 ticks into heard` snapshots eligible sprite IDs when the sender runs. An enabled `spriteMessage` handler on the sprite or matching active span qualifies. So does an enabled `castMessage` on its member. Frame and movie handlers alone do not add recipients. A listener snapshot is limited to 500 unique sprites, including queries for an explicit group or sprite. Sprites with an absent linked body are excluded. The host visits active spans in Score channel order, then untimed sprites in authored order, keeping the first occurrence of each sprite ID. A broadcast produces one `spriteBroadcast` action. Each recipient consumes a message slot. The handler fails if more than 128 sprites qualify. The shared tick and run limits still apply. Broadcasts in Player use the included scenes and untimed sprites without adding unrelated scenes or scripts to the package.

`into` assigns a declared boolean local, property or global. For an explicit sprite or group it is true when at least one recipient appears in the active listener snapshot. For a broadcast it is true when the snapshot is nonempty. Otherwise it is false. Explicit sends still queue delivery when the result is false. A broadcast to no listeners queues nothing. The result describes availability at send time. Message name checks, eligibility and handler outcomes at delivery can differ. Delivery is deferred.

### Forwarding named messages

`capabilities.studioMessagePropagation` enables four message handlers. Each delivery keeps the same name, sender, recipient sprite and span, typed arguments, sequence and delivery tick. The last three handlers also expose `event.castId`. They can apply sprite effects to the recipient.

| Handler | Attachment | Default continuation |
|---|---|---|
| `on spriteMessage` | Sprite or current span | Visit every matching sprite script and then the Cast member. |
| `on castMessage` | Non-audio Cast member | Consume here. Each binding shares its properties across all placements of the member. |
| `on frameMessage` | Current scene and frame at delivery | Consume here. |
| `on movieMessage` | Movie | End this delivery. |

Skip a location with no matching handler. `pass` ends the current handler immediately, even in an `if` or `repeat`. Remaining sprite scripts still run. At Cast and frame level it jumps to the next location. `stopEvent` lets the current handler finish, then skips all remaining handlers for this recipient and sequence. A later `pass` can exit the handler but cannot undo that stop. Neither statement changes the next delivery. Both statements are available in named message, [pointer](#stage-pointer-handlers), key, media and [panorama](#panorama-sprites) handlers. Captured trials and handled trace rows expose explicit `propagation`. [Try a shared Cast script](../hugo/content/help/visual-nerve-script.md#share-a-message-handler-across-placements)

**Handler trial → Simulated listeners** accepts an ordered `listenerSpriteIds` list of up to 500 unique sprite UUIDs. An omitted or empty list simulates no listeners. The broadcast cap of 128 still applies. A trial can reuse the listener snapshot recorded when a handler needed it. Trials return proposals without sending messages. [Try a broadcast and inspect its arguments](../hugo/content/help/visual-nerve-script.md#broadcast-typed-arguments-to-active-sprites).

## Studio version 4 clock properties

Studio handlers and their functions can read the following properties. Begin each expression with `the` and omit parentheses. An existing variable named `the` keeps its meaning, including in coordinate pairs. The navigation commands `go the frame` and `go to the frame` keep their existing behavior. [Measure a second in a movie script](../hugo/content/help/visual-nerve-script.md#measure-a-second-in-a-movie-script)

| Expression | Result type | Value at the current event |
| --- | --- | --- |
| `the frame` | `number` | The event's Score frame, equal to `event.frame`. |
| `the ticks` | `number` | Whole Director ticks since run start. Divide `event.tick` by 50 and discard the fractional part. |
| `the milliseconds` | `number` | Whole milliseconds since run start. Divide `event.tick` by 3 and discard the fractional part. |
| `the timer` | `number` | Whole Director ticks since the most recent `startTimer` or run start. |
| `the systemDate` | `date` | Local Gregorian day and whole seconds since midnight at the event tick. Also accepts `the systemdate`. |
| `the time`, `the date` | `text` | Local time or date in short form. Either accepts `short`, `long`, `abbreviated`, `abbrev` and `abbr` between `the` and the property. Long time includes seconds. Abbreviated time uses short format. Long and abbreviated dates use full and shortened weekday and month names, respectively. |

The *Director MX Lingo Dictionary* describes these properties on pp. 174, 250, 376, 665–666 and 671. Director counted ticks and milliseconds from computer startup. Studio and Player use simulation time from run start. One second equals 3,000 Studio ticks or 60 Director ticks. Each run captures the starting instant, locale and time zone. Clock formatting adds elapsed whole milliseconds to that instant. Pause freezes the clock. Hold Score allows time to advance. Replay reuses the captured origin. The saved project and exported Player package contain no sampled clock.

In any Studio handler, `startTimer` on its own line resets the elapsed timer immediately and proposes `resetElapsedTimer` for the run. As in Director (p. 627), the same reset restarts the counters for `lastClickTicks()`, `lastRollTicks()`, `lastKeyTicks()` and `lastEventTicks()`. Their units remain Studio ticks. Named timers, the inactivity timeout, `the ticks` and `the milliseconds` keep their original schedules or origins.

### Calendar dates

With `capabilities.studioDateObjects`, Studio v4 and the offline Player support the three constructors on pp. 175–176 of the *Director MX Lingo Dictionary*. The forms `date(19980618)`, `date("19980618")` and `date(1998, 6, 18)` are equivalent. A single argument needs eight ASCII digits in year-month-day order. Use a string or the three-integer form to keep years 1–999. Studio uses the proleptic Gregorian calendar in years 1–9999. It rejects impossible dates, fractional days and overflows. A bad calendar value inside `value(text)` gives `VOID`.

Declare a literal with `global opening as date = date(20240228)`. A property or parent initializer also requires a literal. Dates can be function arguments, results, locals and mixed list entries. The type test `ilk(opening, #date)` returns true (pp. 304–305). `put` and `string` render `date( 2024, 2, 28 )`. Read `opening.seconds` separately for the time.

`the systemDate` reads the run clock (p. 647). Local midnight has zero seconds, and 23:59:59 has 86399 (p. 581). A constructed date omits seconds. Reading this missing property yields `VOID`. Assign a whole number to `.year`, `.month`, `.day` or `.seconds` on a writable copy. The complete result must be valid after each assignment. A failed write discards the handler's proposals.

`day + n`, `n + day` and `day - n` use integer calendar days and preserve any assigned seconds. Subtraction of dates gives the signed count of calendar days. Comparisons and list sorting use calendar days alone. These choices define Studio's behavior where the manual leaves details open. [Try a return ticket](../hugo/content/help/visual-nerve-script.md#count-days-between-dates)

## Studio version 4 timers

Any Studio handler can start a timer. In **Code**, attach this script to the movie. Bind the required text parameter `light` to a saved sprite under **Timer target**.

```text
parameter light as text

on movieStarted
  start timer "pulse" every 250 ms
  start timer "dim" after 2000 ms to sprite light
  set timeout to 5000 ms using keyboard
end

on timer
  if event.timerName == "pulse" then
    if event.iteration == 1 then
      set period of timer event.timerName to 500 ms
    end if
    if event.iteration == 4 then
      cancel timer event.timerName
    end if
  end if
end

on timeOut
  signal score "idle"
  cancel timeout
end
```

Attach a second script to the selected sprite or its active span.

```text
on spriteTimer
  if event.timerName == "dim" then
    set opacity of sprite to 40
  end if
end
```

Use `every` for repeated delivery and `after` for one delivery. The name is a text expression yielding 1–80 printable characters with at least one non-space character. The period is a whole number expression from 1 through 86,400,000 milliseconds. Names are case-sensitive and shared within a run. Reusing a name replaces the schedule, target and persistence and starts at iteration 1. Changing its period schedules the next firing from the current tick and preserves the iteration. Changing an absent timer's period faults the run. Cancelling an absent timer is safe.

Omit the target for a movie callback. A sprite target requires a text parameter without a default. Only its active sprite and matching span scripts receive the callback. A missed firing does not wait for the sprite to appear. Append `persistent` at the end, as in `start timer "dim" after 2000 ms to sprite light persistent`, to retain the schedule in the final snapshot. A stopped clock runs no callbacks. Reset and fresh runs clear all schedules.

All three events share the Score position plus `event.periodMs`, `event.dueTick` and the one-based `event.iteration`. Named timers also expose `event.timerName`, `event.handler`, `event.repeating`, `event.persistent`, `event.senderBindingId` and `event.senderSpriteId`. The sender sprite ID is empty when there was no sending sprite. The sprite callback includes its own sprite, span and body fields.

### Timer objects and handlers

A timer name identifies one active entry across scripts in the same run. Use [the two movie scripts](../hugo/content/help/visual-nerve-script.md#watch-a-timer-from-a-second-script) to observe a deadline from a separate attachment. Studio v4 makes the following readers available to handlers and their functions.

| Reader | Type | Meaning |
| --- | --- | --- |
| `timerCount()` | number | Number of active named timers. The separate inactivity timeout is excluded. |
| `timerName(position)` | text | Name at this one-based registration position. Replacing a timer moves it to the end. |
| `timerActive(name)` | boolean | Whether the timer is present. Use this before reading a timer that another handler can remove. |
| `timerPeriodMs(name)` | number | Current interval in whole milliseconds. |
| `timerDueTick(name)` | number | Next deadline on the 3,000 Hz simulation clock. |
| `timerRemainingMs(name)` | number | Remaining ticks divided by three, rounded up to whole milliseconds and clamped at zero. |
| `timerIteration(name)` | number | One-based ordinal of the next delivery. |
| `timerPersistent(name)`, `timerRepeating(name)` | boolean | Whether the final snapshot keeps the timer and whether the timer repeats, respectively. |
| `timerTargetKind(name)`, `timerTarget(name)` | text | `"movie"` and an empty string, `"sprite"` and a sprite UUID, or `"instance"` and an alias. |
| `timerBindingId(name)` | text | The binding that created the timer, including when a different binding edits it. |
| `timerHandler(name)` | text | The next handler name. `event.handler` reports the name for the current firing. |

Invalid positions and absent names raise an error except that `timerActive(name)` returns false for an absent valid name. A read sees previous timer changes in the current handler. A repeat advances to its next firing before invoking the callback. A one-shot disappears before its callback.

Use `start timer "pulse" every 250 ms handler "flash"` with `on timer "flash"`. A sprite uses `to sprite recipient handler "flash"` and `on spriteTimer "flash"`. The command accepts a text expression, while the handler declaration requires a quoted literal. Names follow the timer name rules. The default names are `"timer"` and `"spriteTimer"`. Each timer dispatches to matching handlers only. Use `set handler of timer "pulse" to "fade"` to change the next callback while preserving its target, deadline, iteration and registration order.

Only a movie script can use `start timer "chime" every 500 ms to instance bell handler "ring"`. The [child object](../hugo/content/help/visual-nerve-script.md#call-a-child-object-on-a-timer) must be declared in that attachment. The method accepts zero arguments or one text argument for the timer name. Its return value is ignored. Optional zero-argument methods `prepareMovie`, `startMovie`, `stopMovie`, `prepareFrame` and `exitFrame` run once per matching event while the child is a timer target. A child registered during an event first receives subsequent events.

### Inactivity

`set timeout to 5000 ms` sets the movie's single inactivity timeout. Use `using keyboard`, `using pointer` or `using both` (the default). Matching Stage input restarts the interval. Until cancelled or replaced, `on timeOut` repeats at that interval while idle. Its `event.activity` reports the configured filter. In the example the first idle callback signals Score and cancels the timeout.

With `capabilities.studioLingoTimeouts`, the [movie inactivity properties](../hugo/content/help/visual-nerve-script.md#resume-a-paused-movie-after-a-delay) use a 60 Hz clock. Read them with `the` and assign using `set the timeoutLength to 120` or `the timeoutLength = 120`. Valid lengths are 1 to 5,184,000 whole ticks. `the timeoutLapsed` also accepts zero. Setting either one arms a cancelled timeout. Other edits preserve the elapsed fraction. Changes take effect for later expressions in the handler. Assigning a value at or beyond the deadline schedules a callback at the next worker tick.

`the timeoutKeyDown` and `the timeoutMouse` control which presses restart the interval. With both off, `event.activity` is `"none"`. Set `the timeoutScript` to the exact name of a unique, enabled movie callback such as `on timeOut "wake"`. The callback replaces ordinary delivery until cleared with `EMPTY`. `event.handler` gives its name or `"timeOut"`. `pause` holds the Score and sets the read-only `the pauseState` to true. `continue`, `play score`, `resume score` and the **Resume Score** control clear the script pause and resume the Score. `the timeoutPlay` controls only the script pause. Transport Pause freezes the run.

Use **Window → Behavior diagnostics → Timers** to inspect deadlines. A handler trial returns proposed timer changes without scheduling callbacks. [Clock order, activity and limits](STUDIO_DEV_CONTRACT.md#timers-and-stage-activity) · [Player behavior](STUDIO_PLAYER_PACKAGE.md#play-and-inspect)

## Studio version 4 physics

`on spriteContactBegin`, `on spriteContactImpact` and `on spriteContactEnd` receive the shared contact ID and the receiving sprite's oriented body and collider IDs. In each handler, `event.contactKind` gives the phase and `event.normalImpulseMilliNs` supplies the normal impulse in milli-newton-seconds for impact, or zero for the other phases. Compare `event.otherBodyId` to filter a handler to a counterparty. Existing `on spriteContact` definitions still receive begin events. `event.bodyId` in a sprite entry or exit handler resolves through the captured sprite's body reference, so a reusable definition can survive project copies.

```text
on spriteEntered
  apply impulse 4.25 0 to body event.bodyId
end

on spriteContactBegin
  set color of sprite to "#e05d32"
  signal score "floor-hit"
end
```

`apply impulse X Y to body ID` uses N·s. `apply force X Y to body ID` uses N for one step. Both target dynamic bodies. `set velocity X Y of body ID` uses m/s and targets a kinematic body. Add `angular Z` before `of body` to set rad/s. Each component accepts an integer expression, a signed decimal literal, a decimal parameter or a decimal local. Discover this support with `capabilities.decimalPhysicsVectors`. The host checks captured body ownership and bounds and applies proposals at the next fixed step. Sprite paint accepts six-digit hex colors. A live Score color track takes precedence. [Studio physics and replay](STUDIO_DEV_CONTRACT.md#physics-units-and-lifecycle)

`remove body ID` removes an active body at the next eligible solver step. `add body ID` restores an absent body from the same captured definition. Both accept a text expression with the body UUID. The host checks membership in the ordered command queue. To reuse a command in a copy, bind a text parameter to the body UUID. Studio remaps that binding when it assigns the body a new identity. A literal UUID in source identifies a body in the original project. [Studio physics lifecycle](STUDIO_DEV_CONTRACT.md#physics-units-and-lifecycle)

## Syntax and types

Source is case-sensitive and line-based. LF, CRLF and CR delimit lines. The parser ignores blank lines and `#` comments. In a Studio v4 expression, `#name` can be a [symbol](#symbols-and-linear-list-commands). Parameter names start with a Unicode letter or underscore and continue with letters, numbers or underscores. Reserved names and dots are excluded from parameter names. Double-quoted strings use JSON escapes. `number` is a signed safe integer, and `boolean` uses `true` or `false`.

- Declare parameters with `parameter NAME as TYPE` and an optional `= LITERAL` before the handlers. A definition needs at least one handler. Names within the parameter declarations and event handlers must be unique in their respective scopes.
- Versions 1–3 accept `text`, `number`, `boolean`, `node` and `resource`. The host resolves node and resource parameters from stable IDs supplied per binding. Text, number and boolean accept source defaults. Studio v4 accepts those three scalar types and `decimal`, all with optional defaults. Missing, unavailable or wrongly typed values yield binding diagnostics at the declaration. Undeclared entries in a binding do not become variables.
- Handlers use `on EVENT` and `end`. Conditions use `if CONDITION then` and `end if`. A condition is a boolean value or a comparison. Equality and inequality require matching types and compare without coercion. `<`, `<=`, `>` and `>=` require numbers. Studio also accepts two decimals. In versions 1–3 a comparison binds before `and`. The interpreter evaluates conjuncts left to right and skips the rest after a false result. Studio adds [boolean expressions](#studio-version-4-boolean-expressions). Statements and their conditions read declared parameters, literals and the current handler's fields.

## Version 1 events and actions

| Handler | Readable fields | Action proposals |
| --- | --- | --- |
| Editor `on connectionAdded` | `event.edgeId` (text), `event.source` and `event.target` (node) | `rename NODE to TEXT`. The editor only accepts the new connection's target. |
| Simulation `on queueChanged` | `queue.previousLength` and `queue.length` (number, waiting items) | `send "MESSAGE" to node NODE` and `open reserve slot using resource RESOURCE`. |
| Simulation `on "MESSAGE"` | `event.source` and `event.target` (node) | The same simulation proposals. A reserve request applies to the receiving Work node. |

Each fixed event and each exact message name has at most one handler per definition. A definition can declare handlers for both hosts. Messages use an exact, case-sensitive string literal with non-whitespace content and no control characters. Queue handlers run against a snapshot of the change. A reserve request in a queue handler applies to that Work node.

`behaviorLanguageContract(version)` exposes the versioned language registry. The interpreter evaluates only a matching handler and returns proposals in source order with source locations. The hosts supply typed event snapshots and own authorization, graph validation, resource allocation and application of effects. [Language registry](../frontend/src/behaviors/language-contract.ts) · [Interpreter](../frontend/src/behaviors/language.ts)

- **Editor.** The ordinary manual connection command evaluates enabled bindings on the source node in stored order. The edge and any accepted rename are one undoable edit. A bad script or an invalid proposal leaves a valid new edge in place. Conflicting valid names leave the old title in place. The existing name is a no-op. Opening, importing, undoing, redoing and applying collaboration updates do not start a handler. The trace links the binding and connection to the source position, proposed name and result. [Editor host](../frontend/src/behaviors/editor.ts)
- **Simulation.** The engine validates enabled bindings against Work nodes and resources before running. It captures active source and version, binding order, values, model and seed for a run and its replay. Committed queue changes and directed messages enqueue phase 5 events at the current simulated time, after phase 4 dispatch, with engine sequence breaking equal-time, equal-phase ties. A missing active recipient handler is recorded. A reserve request opens one extra slot using the normal waiting queue, schedules and resource allocation, including shared pools and resource-side scaling. The host requires one unit of a single staffing resource and excludes Work-side autoscaling and infrastructure-specific staffing. The operator can close an idle slot immediately or let its current item finish without starting another. The close and resulting capacity change appear in the trace. The archive records the simulated time and event boundary of the operator command for replay. [Simulation host](../frontend/src/simulation/behaviors.ts) · [Scheduling and resource allocation](../frontend/src/simulation/engine.ts)

## Staging limits and diagnostics

| Scope | Version 1 ceiling |
| --- | --- |
| Source | 16,384 UTF-16 code units and 256 lines |
| Declarations | 16 parameters and 200 UTF-16 code units per parameter name |
| Blocks | 8 nested `if` blocks |
| Handler | 128 executed instructions and 32 proposed actions |
| Bound strings | 16,384 UTF-16 code units in the interpreter. Diagram storage applies a separate 4,096-unit bound. |
| Message name | 80 UTF-16 code units |
| Simulation sends | 16 delivery hops per cause, 128 sends per simulated timestamp, and 4,096 sends per run |

Each executed statement and each evaluated conjunct consumes one instruction. Root events start at depth 0. A handler at depth 16 can still run but cannot send. The budget charges all sends proposed by a handler together and takes no partial charge when the batch exceeds a limit. Compile, binding and interpreter failures return no partial proposals for that handler. A host rejection is reported as a host outcome.

A failed compilation, binding check or interpreter call returns one diagnostic with `code`, `line`, `column` and `message`. Codes are `version`, `syntax`, `type`, `context`, `binding` and `limit`. Source positions are 1-based, with UTF-16 columns. Parse and type failures point to the offending token, binding failures to the parameter declaration, and interpreter limits to the instruction or send exceeding the budget. A source length failure points to 1:1 and a line limit failure to 257:1. The editor records script failure while retaining a valid user edit. Invalid active simulation configuration prevents run start with a source position. Interpreter failure during a run leaves that handler's effects unapplied and adds a trace row.

## Version 2 control flow and instruction costs

Compile version 2 scripts with `compileBehavior(source, 2)`. The editor and simulator use the same compiler and interpreter as the controlled conformance fixtures. [CAR-184](https://linear.app/caripson/issue/CAR-184/sprak-6-verifiera-komplett-sprak-och-las-forsta-produktionskontraktet)

- **Branches.** `if CONDITION then` can have one `else` block before `end if`. Only the selected block executes. The compiler checks both branches for syntax, types and allowed actions.
- **Locals.** `local NAME as TYPE = EXPRESSION` declares a typed local in a handler, branch or repeat body. All five parameter types are available. The name is case-sensitive and becomes visible after its initializer, through the rest of that block and inside nested blocks. Disjoint blocks can reuse a name. A declaration cannot shadow a visible local, parameter or property. `set NAME to EXPRESSION` assigns a value of the declared type to a mutable name. Parameters and event fields are read-only. Locals start fresh on each handler invocation.
- **Addition.** `+` binds before comparisons, which bind before `and`. Operands and intermediate sums must be safe integers. The interpreter adds terms left to right and charges one instruction for each addend after the first. It reports overflow or an exhausted budget at that addend. `and` short-circuits, so only evaluated conjuncts and their arithmetic incur a cost.
- **Repeat.** `repeat COUNT` runs its body through `end repeat`. The count is a number expression evaluated once before the loop and must be an integer from 0 through 32. An out-of-range literal fails at compile time. An out-of-range computed count fails before any iteration. Zero skips the body. The loop body has block scope, and declarations in it initialize on every iteration. The compiler checks the body even with a literal zero count. Each iteration adds one instruction, even for an empty body. Nested `if` and `repeat` share the depth limit of eight blocks.

Version 2 allows up to 128 executed instructions and 32 proposals per handler. Each statement and each evaluated conjunct costs one instruction. Additions and loop iterations share the same budget. Interpreter failures discard the handler's staged proposals. [Control flow and repeat tests](../frontend/tests/behavior-language-v2.test.ts)

## Version 2 instance properties

Declare a property before the handlers with `property NAME as TYPE = LITERAL`. A definition can declare up to 16 properties with initializers of their declared scalar type, which can be `text`, `number` or `boolean`. Property names follow the same identifier rules as parameters. A property name is distinct from every parameter and local variable name. A simulation handler reads a property by name and assigns to it with `set NAME to EXPRESSION`. Assignments preserve the declared type. A definition may include an editor handler alongside its property declarations. The compiler rejects property reads and writes in that handler.

A new simulation run calls `createBehaviorInstanceState(program)` for each binding and holds the resulting snapshot under that binding's ID. The snapshot starts with the values declared in the captured source. The host passes its current snapshot to `runBehavior` as `{ state }` and replaces it with the successful result's state before applying the returned actions. Omitting the input starts execution from fresh defaults. A supplied snapshot must contain every declared property with the declared type, with safe integers and strings of up to 16,384 UTF-16 code units. Missing or invalid values produce a diagnostic at the property declaration. Undeclared keys are ignored. The input record stays immutable, and an event without a matching handler returns the same declared values. Each run owns its binding snapshots, so reusing a definition or starting a new run gives independent state.

A handler stages property assignments alongside its action proposals. Interpreter diagnostics, including numeric overflow and budget exhaustion, discard both. A normal host denial after successful execution, such as a reserve request finding staff busy, still leaves the state committed. The next event observes that committed snapshot. [CAR-182](https://linear.app/caripson/issue/CAR-182/sprak-3-tillstand-med-property-per-instans-och-korning)

This test recipe sends once on each binding's second queue change.

```text
property count as number = 0
parameter receiver as node

on queueChanged
  set count to count + 1
  if count == 2 then
    send "second change" to node receiver
  end if
end
```

The controlled host interleaves two bindings and checks that each counts separately. It saves the source, version, bindings and event sequence, then verifies replay after editing the live initializer. [Instance property tests](../frontend/tests/behavior-language-state.test.ts)

## Version 2 status proposal

Inside `on connectionAdded`, `set status of NODE to TEXT` proposes an editor status change. The editor accepts the new connection's target and the same status values that the editable node properties offer. An empty value clears the status. The action carries `kind: 'setStatus'`, `nodeId`, `status`, `line` and `column`. The language checks context and operand types. The graph command applies accepted title and status proposals together with the connection. Conflicting valid proposals for one field leave that field unchanged and appear in the trace. Manual connections from the canvas and connection controls use this command. Import, API graph writes, existing-edge reconnection, undo and redo do not dispatch the handler. [CAR-189](https://linear.app/caripson/issue/CAR-189/behaviors-auktoritativa-redigeringskommandon-och-gemensam-undo)

## Version 2 delayed messages

Simulation handlers can use `send "MESSAGE" to node NODE after SECONDS`. The optional delay is a number expression in simulated seconds. It must be a safe integer from 0 through 86,400 inclusive. The compiler checks literal bounds and the interpreter checks computed bounds at the delay expression. Positive delays add `delaySeconds` to the send proposal. Omitting the delay and supplying zero both yield the immediate send shape, with the field omitted. A zero delay still queues delivery after the current handler returns.

The simulator queues sends from successful handlers. Its clock uses integer milliseconds. It orders events by time, phase and enqueue sequence. Behavior delivery is in phase 5 after normal dispatch at the same time. Each delayed delivery carries the message ID, origin and due timestamps, source location and depth from its send. Follow-up sends identify the parent message. The trace records recipients without an active matching handler.

| Budget | Simulator behavior |
| --- | --- |
| Origin time | The interpreter charges up to 128 sends per originating simulated timestamp, even when their due times differ. |
| Due time | The simulator attempts up to 128 deliveries per due timestamp, even when their origin times differ. It traces the excess as `due-time-limit` without invoking the handler. |
| Pending and per run | There are at most 4,096 pending messages and 4,096 accepted enqueues per run. Removing a queued entry releases its pending capacity. The run-wide total persists through delivery. Excess proposals give `pending-limit` or `run-limit` outcomes. The interpreter independently caps send proposals per run at 4,096. |
| Causal depth | Root events start at depth 0. Delivery is allowed through depth 16. A handler at depth 16 can run, and an attempt to send from it exceeds the chain budget. A positive delay does not reset depth. |

The simulator delivers messages through the inclusive horizon. Finishing with drain enabled continues through queued work and bounded follow-up messages. Finishing without drain discards later messages with a `beyond-horizon` outcome. Cancellation discards pending messages with a `cancelled` outcome. Reset starts from the captured input with fresh state, clock, queue and budgets. Play, MAX and replay use the same seeded input and event ordering. Scenario-specific Behavior values and participation are resolved into the run snapshot before execution. [Simulator tests](../frontend/tests/simulation-behaviors.test.ts) · [CAR-190](https://linear.app/caripson/issue/CAR-190/behaviors-integrera-runtime-med-simulator-scenarier-och-replay)

## Version 3 workflows

Version 3 extends the version 2 registry and adds the fieldless editor event `{ kind: 'run' }`. The local editor manually dispatches it for an approved stored definition. `on run` reads typed parameters provided for the invocation and does not require a node binding. `runBehavior` receives a host `allocateNodeId` callback for creating node identities. `create node … as NAME` declares a local `node` value in the current lexical block after the proposal. Repeat iterations get independent instances of the local. [Language registry](../frontend/src/behaviors/language-contract.ts) · [Manual runner](../frontend/src/behaviors/workflow-runner.ts)

The host resolves `set diagram` to the registered boolean settings `grid`, `snap` and `rulers` (`showRulers` in storage). Node creation and connections share the editor's node and edge builders and graph validation. `draw line` and `draw rectangle` use diagram coordinates and append native strokes to `diagram.settings.drawing`. `planWorkflow` stages and validates the ordinary graph changes in source order. The editor commits them as one undoable edit and saves the graph before starting media. Bound workflow actions also run on `connectionAdded` and join the initiating edge edit. Script-generated edges do not dispatch another handler. A failed bound workflow plan leaves the valid initiating edge intact. [Workflow host](../frontend/src/behaviors/workflow-host.ts) · [Editor host](../frontend/src/behaviors/editor.ts)

`export video from SOURCE` is only available in `on run`, requires `"nodes"` or `"storyboard"`, and must be the last executed action. It queues the regular browser presentation job after the graph settles, with audio and subtitles disabled. The job checks approval through capture and download, supports cancellation, and reports progress separately from the graph revision. Aborting or failing export leaves saved graph changes available through undo. Unsupported diagrams, collaboration and revoked approval block workflow execution. [Workflow tests](../frontend/tests/behavior-workflow.test.ts) · [Browser video tests](../frontend/tests/e2e/behavior-workflow-video.spec.ts) · [Language Reference examples](../hugo/content/help/visual-nerve-script.md#examples)

### Saved Studio edits

Only a local VNS 3 `on run` workflow in Studio can propose `create scene`, `place node` and `keyframe`. VNS 4 movie handlers such as `on startMovie` keep drawing into runtime state. No Player, connection event, import, REST call or MCP call grants permission to run a saved editing script.

The [Studio planner](../frontend/src/behaviors/workflow-studio.ts) appends a scene, resolves typed node references and makes a Chart Cast member per node in this invocation. Each placement gets its own sprite, named channel and span. Scene and placement names are trimmed, case-sensitive, unique per kind and local to the current invocation. The host rejects missing names, references to previously saved placements, truncated spans, duplicate keys and offsets outside the placement. Positions are in Stage pixels. Key offsets start at zero. See [the working example](../hugo/content/help/visual-nerve-script.md#animate-a-chart-node-in-score).

Review shows the proposals before the editor applies them. The host retains the exact staged graph, validates that the source grant and local editor still match, then submits a single undoable command. Cancelling review, losing approval, editing the graph or failing validation discards the plan. A video request adds a separate export decision to this review with the ordered steps and local download name. The typed bridge alternative is an ordered Studio batch starting with `chartNode.create` and `scene.upsert`, followed by `cast.upsert`, `sprite.placeAtPlayhead` and `keyframe.upsert` commands.

## Document transfer and identity

Native imports, stored templates and full workspace backups preserve source, language version and ordered bindings. A whole-diagram copy remaps known node parameters with the graph. Resource IDs remain scoped to the copied simulation model. A backup merge uses a shared diagram identity map for history, captured runs and checkpoints, including nodes that are absent from the current graph. The same restored node ID appears in known binding parameters and simulator traces. The stored source and values of unsupported versions remain available for inspection.

Copying within a diagram keeps shared resource pools and reuses matching Behavior definitions. Each cloned binding has its own ID. Copying into another diagram gives transferred definitions independent IDs and maps known node and resource parameters through the same maps as the copied objects. A typed reference to an object outside the transfer is cleared and its cloned binding is disabled. A paste, its copied bindings and its simulation data are one undoable edit. [Storage tests](../frontend/tests/behavior-storage.test.ts) · [Clipboard tests](../frontend/tests/behavior-clipboard.test.ts) · [Archive identity test](../frontend/tests/behavior-history-identity.test.ts)

## Compatibility proof

The saved rename and checkout recipes serve as fixtures. Check their parsed declarations and contexts, action payloads and source positions, deterministic diagnostics, and the following outcomes.

- A valid manual edge renames its target to the bound text. Independent bindings use their own values. Undo and redo restore the edge and name together.
- At 15 waiting items there is no send. A change from 15 to 16 sends once. A change from 16 to 17 produces no additional send. In the fixed checkout fixture, two staff and an enabled Behavior allow two completions within the 75-second run. The busy or disabled variants complete one. Play, MAX and replay give the same ordered Behavior trace for identical captured input.

The version 2 conformance suite checks ordered rename and status proposals in the same editor test-host commit. Its simulation recipe replays two delayed requests reaching one shared staffing resource at the same due time. The first opens its reserve and the second records busy staff. Both retain their own request count. Run it alongside the focused tests and the staging compatibility fixtures from the repository root. [Conformance suite](../frontend/tests/behavior-language-conformance.test.ts) · [Staging compatibility fixtures](../frontend/tests/behavior-language-compatibility.test.ts) · [Version-boundary tests](../frontend/tests/behavior-version-boundaries.test.tsx)

```sh
cd frontend
npm test -- tests/behavior-language-compatibility.test.ts tests/behavior-version-boundaries.test.tsx \
  tests/behavior-language.test.ts tests/behavior-editor.test.ts tests/simulation-behaviors.test.ts
npm test -- tests/behavior-language-conformance.test.ts tests/behavior-language-v2.test.ts \
  tests/behavior-language-state.test.ts tests/behavior-language-delay.test.ts
```

The production language reference follows conformance. [CAR-185](https://linear.app/caripson/issue/CAR-185/visual-nerve-script-versionssatt-language-reference)

## Extension seam

The registry identifies each action by stable name and describes its syntax, supported events and typed arguments in a language version. Host adapters enforce target eligibility. Future product actions should declare which target kinds they accept, required permissions and scope, how they are undone or cancelled, trace metadata and applicable budgets. Use that schema for validation, editor assistance and documentation. Parameter labels, descriptions and editor ranges can be offered as library metadata. Define their validation effect before using them as language constraints. Trusted adapters send proposals to the existing model commands or job system. The interpreter has no arbitrary host calls, filesystem or network access. Studio time and [random numbers](#studio-random-numbers) use captured run inputs for replay.

Keep budgets deterministic and charge the work before effects are applied. Preserve the behavior of stored version 1 and 2 definitions when adding a later contract. Version 3 exercises the registry seam for node, drawing, diagram settings and video actions. Asynchronous media jobs use their existing permissions, cancellation and separate lifetime. [Complete-language conformance](https://linear.app/caripson/issue/CAR-184/sprak-6-verifiera-komplett-sprak-och-las-forsta-produktionskontraktet) · [Scripted diagrams and video](https://linear.app/caripson/issue/CAR-198/visual-nerve-script-skriptstyrda-diagram-och-video)
