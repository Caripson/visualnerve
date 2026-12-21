---
title: "Visual Nerve Script Language Reference"
summary: "Look up Behavior versions, syntax, types, events, actions, execution limits and runnable examples."
weight: 28
---

Visual Nerve Script is the language for **Behaviors**. A definition contains the source and its language version. A binding attaches an event-driven definition to an object and supplies that instance's parameters. A manual workflow takes parameters when you run it. Lingo inspired the handler blocks and reusable Behaviors. Visual Nerve Script defines its own syntax, object types and kinds of work a script can request.

For Charts and Process Simulator, start with the [Behaviors guide](/help/behaviors/). For animation, Stage and interactive playback in Studio, try the [Studio recipes](/help/studio-recipes/).

## Language versions and host support

| Version | Language support | Where it runs |
| --- | --- | --- |
| 1 | Typed parameters, event handlers, conditions, target renaming, immediate messages and reserve requests | The local 2D editor and Process Simulator. |
| 2 | Version 1 features, plus `else`, typed locals, addition, instance properties, counted repeats, status changes and delayed messages | The local 2D editor and Process Simulator. |
| 3 | Version 2 features, plus manual workflows, diagram settings, node creation, connections, drawing and presentation video | The same version 2 hosts. Workflow actions require a local editable 2D diagram without a simulation model. |
| 4 | Movie, scene, frame, Cast and sprite events, Stage activation, Score signals and marker jumps, sprite paint, physics commands, live Explore inputs, shared modules, parent scripts and globals | Studio and compatible Player packages. |

The production workspace enables the Behavior library by default. Staging and development use `?behaviors=1` for the regular library. For Studio authoring, open [Studio](/help/studio-templates/#open-studio). Every saved source requires approval in the current open diagram. A Player tab asks for its own approval for the sources included in its package.

| Version field | What it governs |
| --- | --- |
| Behavior `version` | Selects the parser and language contract for a saved definition. A version 1 definition continues to use version 1 syntax and behavior. |
| Project and transfer formats | Graph `formatVersion: 1` describes the diagram. `diagram.settings.studio.schemaVersion: 1` describes its Studio project. The Studio project and workspace transfer envelopes have their own `formatVersion: 1`. |
| Host capability | Chooses which handlers and actions the open surface accepts. The Charts editor can run a version 3 manual workflow. Studio runs version 4 handlers on movies, scenes, frames, sprites and Score spans. The Process Simulator runs the captured native model Behaviors. |
| Player package and runtime | The Player manifest records `formatVersion: 1`, `hostVersion: 1`, `studioSchemaVersion: 1`, included language versions, and the exact runtime identity and file digests. A physics package also pins the solver and fixed step size. |

An unsupported-language diagnostic points to line 1, column 1. Inspect the saved source and open it with a host that supports that language version. For a Player runtime mismatch, open the presentation with the runtime bundled in the original ZIP. [Player and publication](/help/presentations/#share-a-studio-presentation-with-player)

### Studio objects and attachments

Charts holds the diagram and its process model. Cast holds reusable artwork, text, buttons and Behavior definitions. A Stage sprite is a placed instance of a Cast member with its own geometry and optional Chart or physics links. Score organizes presentation scenes, tracks and spans. A span places a sprite over a frame interval. A marker names a saved destination frame, while a cue requests a transition or transport action on arrival.

Attach a saved Behavior to the movie, a scene, a specific Score frame, a Stage sprite or one of its spans. In **Cast**, choose **Attach Behavior** to select a target with the keyboard. Every attachment keeps its own parameters and runtime properties. A span attachment follows that span when it moves. Use the same definition with different values on multiple sprites or spans. Studio validates the source, scope and required parameters before playback. A run can include up to 500 enabled v4 attachments.

Version 4 has `text`, `number`, `decimal` and `boolean` parameters. A Stage, body, marker or Explore reference used by a v4 action is its saved UUID as text. Use the host's object picker where available. The [type rules](#types-literals-and-parameters) for `node` and `resource` references apply to versions 1–3. Version 4 also supports typed locals, [case and if](#navigate-a-presentation-with-the-keyboard), [repeat loops](#repeat-a-command-in-studio) and up to 16 properties per definition in all Studio scopes. Properties start at their declared values for each attachment on a fresh run. The same instance keeps its properties across frame visits and span re-entry within that run.

## Source and identifiers

Write one declaration, handler delimiter or statement per line. Indentation helps readability. The parser accepts LF, CRLF and CR line breaks. Blank lines are ignored. Use `#` followed by a space for a comment through the end of the line. In Studio v4, `#Lake` in an expression is a [symbol](#sort-stops-on-a-sign). A `#` at the start of a script line or after a complete expression still starts a comment. A quoted `"#Lake"` is text.

Names and keywords are case-sensitive. Identifiers start with a Unicode letter or underscore and can continue with Unicode letters, numbers or underscores. Dots qualify event fields, calls through a Studio script alias, [list operations](#change-a-list-and-keep-the-original) and [numeric operations](#draw-a-dot-on-a-circle). A parameter, property or local name cannot use the language's reserved words. Version 1 reserves the type names, plus `parameter`, `as`, `on`, `end`, `if`, `then`, `and`, `rename`, `to`, `send`, `open`, `reserve`, `slot`, `using`, `true`, `false`, `event` and `queue`. Version 2 also reserves `local`, `else`, `set`, `property`, `repeat` and `after`. Version 3 adds `run`, `diagram`, `create`, `named`, `at`, `connect`, `draw`, `line`, `rectangle`, `from`, `color`, `width`, `export` and `video`.

## Types, literals and parameters

<!-- vn-registry: types -->
| Type | Values | Example |
| --- | --- | --- |
| `text` | Double-quoted strings. JSON escapes represent a quote, backslash, newline or other Unicode character. | `"Ready #2"` |
| `number` | Decimal integers from −9,007,199,254,740,991 through 9,007,199,254,740,991. | `-4`, `15` |
| `boolean` | The exact literals `true` and `false`. | `true` |
| `node` | A typed reference to a node, resolved by the host. | `event.target` or a node parameter such as `receiver` |
| `resource` | A typed reference to a simulation resource. | A resource parameter such as `staffing` |

Declare parameters before handlers with `parameter NAME as TYPE`. A text, number or boolean parameter can supply a literal default with `= LITERAL`. Configure a node or resource parameter on each binding by choosing the object. The stored value is its stable ID. A quoted label is a text value. If a required parameter has no default, enter a valid value before enabling the binding.

Each binding has its own values. Handler code can read parameters and event fields. The host checks a reference's availability and compatibility when validating the binding.

## Conditions, operators and scope

Start a condition with `if CONDITION then` and close it with `end if`. A condition is a boolean expression or a comparison. Join conditions with `and`. In version 2 or later, put an optional `else` on its own line before `end if`. The interpreter runs the selected branch. Both branches must be valid source.

The table lists operators for versions 1–3 from highest to lowest precedence.

<!-- vn-registry: precedence -->
| Operators | Versions | Evaluation |
| --- | --- | --- |
| `+` | 2 and 3 | Adds safe integers from left to right. Each intermediate result must be a safe integer. |
| `==`, `!=`, `<`, `<=`, `>`, `>=` | 1–3 | Equality and inequality compare values of the same type. Ordering comparisons require numbers. A comparison takes one expression on each side. |
| `and` | 1–3 | Evaluates conditions left to right and stops at the first false result. |

Versions 2 and 3 support `local NAME as TYPE = EXPRESSION` and `set NAME to EXPRESSION`. A local can use any of the five types. Its name becomes usable after its initializer, in the rest of the block and its nested blocks. Branches and repeat bodies have separate scopes. A local cannot shadow an in-scope name. Declared locals initialize on each handler invocation and, inside a repeat, on each iteration. Assignment requires the value's declared type.

In versions 2 and 3, `repeat COUNT` and `end repeat` form a counted loop. The interpreter evaluates `COUNT` once before entering the loop. It must be an integer from 0 to 32. Zero skips the body. The compiler checks the body in every case. The eight-block nesting limit counts `if` and `repeat` together.

### Boolean expressions in Studio

In VNS 4, `and` and `or` have equal priority and run from left to right. A false result before `and` or a true result before `or` skips the next operand. Evaluation continues at the next operator. For example, `true or false and false` gives `false` because the final `and false` still runs. Write `true or (false and false)` to get `true`.

Use `not` to reverse a boolean or comparison. It binds before `and` and `or`, so `not channel == 4` means `not (channel == 4)`. To reverse a whole group, use `not (channel == 4 or channel == 6)`.

You can store a result with `local ready as boolean = count(items) > 0`, update it with `set ready to ready and not paused`, pass it to a function or `return` it. Logical operators require boolean operands. Existing names such as `or` and `not` still work as variables and functions. [Try a condition on two sprite channels](#turn-the-outer-tiles).

## Binding and execution lifecycle

A definition needs at least one handler. Start a handler with `on EVENT` and close it with `end`. Each named event and each exact quoted message name can occur once per definition. A definition can contain both editor and simulation handlers. On a given event, the host evaluates eligible, enabled bindings in their saved order and supplies the matching handler's event fields.

In the 2D editor, a manually created connection evaluates eligible bindings on the source card. Accepted title and status changes form one undoable edit with the connection. When proposals disagree on a field, that field keeps its former value and the trace shows the conflict. Opening, importing, API graph writes, reconnecting an existing edge, undo and redo do not start a handler. Behaviors run in local diagrams outside active collaboration sessions.

The simulator captures active source, version, effective binding parameters and order, initial state, model and seed at the start of a run for replay. A scenario can override whether a binding participates and the values it receives. Unspecified values inherit from Baseline. Changing a definition or scenario affects later runs, while replay uses the original capture.

Versions 2 and 3 support `property NAME as TYPE = LITERAL` for simulation. Declare up to 16 properties before the handlers, using text, number or boolean initializers. A simulation handler reads the property by name and writes it with `set`. Each binding has independent state initialized at the start of each run. A successful handler commits its state before the host evaluates the proposed actions. A routine host denial, such as busy staff, retains the new state. An interpreter diagnostic discards that handler's writes and proposals. Editor handlers cannot read or write properties.

## Events and event fields

<!-- vn-registry: events -->
| Handler | Context | Compatible node | Readable fields |
| --- | --- | --- | --- |
| `on connectionAdded` | Editor | An editable source card for the new outgoing connection | `event.edgeId` (text), `event.source` (node), `event.target` (node) |
| `on queueChanged` | Simulation | A Work node whose waiting queue changed | `queue.previousLength` (number), `queue.length` (number) |
| `on "message name"` | Simulation | The Work node identified by the send action | `event.source` (node), `event.target` (node) |
| `on run` | Editor | Runs without a node binding | None |

Events expose only the fields listed in their row. The queue length counts waiting items. Queue fields describe the specific committed queue change, even if the simulator processes other events at that timestamp.

## Actions

A successful handler returns proposals in source order. The host applies graph validation, resource rules and permissions to those proposals. Each proposal includes its source position for tracing.

<!-- vn-registry: actions -->
| Action syntax | Versions | Events and context | Compatible target or resource |
| --- | --- | --- | --- |
| `rename target to title` | 1–3 | `connectionAdded` in the editor | The new connection's target card in the editor host. The title is text. |
| `set status of target to status` | 2 and 3 | `connectionAdded` in the editor | The new connection's target card. Choose `planned`, `in-progress`, `blocked`, `done` or empty text to clear. |
| `send "message name" to node target [after seconds]` | 1–3 for immediate sends. Versions 2 and 3 also support `after seconds`. | `queueChanged` and quoted message handlers in simulation | A Work node referenced by its stable ID, including the sending Work node when explicitly selected. |
| `open reserve slot using resource staffing` | 1–3 | `queueChanged` and quoted message handlers in simulation | The Work node handling the queue change or message. The selected resource must satisfy its staffing configuration. |
| `set diagram setting to enabled` | 3 | `run` and `connectionAdded` in the editor | Set `"grid"`, `"snap"` or `"rulers"` to a boolean. |
| `create node type named title at x y as result` | 3 | `run` and `connectionAdded` in the editor | Create an ordinary node using a type such as `"note"`, a text title and diagram coordinates. `result` names a new node local for later statements in the block. |
| `create scene name frames frameCount` | 3 | `run` in the editor | Add a named Studio scene with a positive whole number of frames. |
| `place node target in scene sceneName from firstFrame for durationFrames frames at x y as name` | 3 | `run` in the editor | Place a Chart node as a named sprite on its own Score channel in a new scene. |
| `keyframe name at frame position x y` | 3 | `run` in the editor | Set a position key on a new placement. Count frames from its start. |
| `connect source to target` | 3 | `run` and `connectionAdded` in the editor | Connect two different nodes from the same diagram. An existing equivalent connection is kept. |
| `draw line from x1 y1 to x2 y2 color ink width thickness` | 3 | `run` and `connectionAdded` in the editor | Draw a line between two different points on the drawing layer. |
| `draw rectangle from x1 y1 to x2 y2 color ink width thickness` | 3 | `run` and `connectionAdded` in the editor | Draw a rectangle from opposite corners with nonzero width and height. |
| `export video from source` | 3 | `run` in the editor | Export the configured presentation with `"nodes"` or `"storyboard"`. |

Square brackets in the send row mark an optional clause. A reserve request opens one extra slot and tries to start the next waiting item using normal staffing allocation. Use **Close reserve slot** in the simulator to remove an idle slot immediately or let its current item finish before removing it. A saved run records when you close it so replay can reproduce the decision. The action supports one unit of one staffing resource, including shared pools, normal schedules and resource-side scaling. Work-side autoscaling and infrastructure staffing are outside its scope.

## Run a manual workflow

In a local editable 2D diagram, open **Behavior library**, choose **New behavior**, and select language version **3**. Add an `on run` handler and choose **Activate source**. For a saved or imported definition, review **Saved source** and choose **Allow saved source**. Then expand **Manual workflow**, supply any required parameters and choose **Run workflow**. Running uses the approved saved version and source in this tab. The workflow needs no node binding.

Coordinates are diagram units. Use hex colors such as `"#334455"` and a stroke width from 1 to 32. Created nodes and connections are normal diagram objects. Lines and rectangles are saved in the native drawing layer. The workflow saves diagram changes together as one undoable edit. When a node-bound `connectionAdded` handler adds workflow geometry, it joins the initiating connection edit. Script-created edges do not start more handlers.

Use one `export video` as the last executed action. Review the numbered nodes or storyboard scenes in order and the local download name. Choose **Apply and export video** to save changes and export, or **Export video** when there are no edits. **Cancel workflow** at review time leaves the diagram unchanged and produces no file. Set up a node presentation or storyboard before running. The export starts after diagram changes are saved and uses the presentation's existing order and timing, without narration or subtitles. Created nodes do not automatically join that order. Keep the diagram tab visible until the browser finishes the download. **Cancel workflow** can cancel the video. A cancelled or failed video leaves already saved diagram changes available to undo.

## Messages, simulated time and order

A send names an explicit receiving node and a double-quoted message. Names match exactly, including case, and must contain non-whitespace content, exclude control characters and fit within 80 UTF-16 code units. A quoted handler receives only messages with that exact name.

Immediate sends are queued for the current simulated time. The simulator processes them after the current handler and normal dispatch. Equal-time Behavior work runs in engine sequence order. A receiver with no active matching handler is recorded in the trace.

In versions 2 and 3, `after SECONDS` accepts an integer from 0 through 86,400 in simulated seconds. Omitting `after` and using `after 0` produce the same immediate proposal. Delayed deliveries follow due time, phase and enqueue sequence across senders. A normal run horizon includes messages due at the horizon. Drain mode continues into queued work and its follow-ups. Cancellation discards pending messages, and replay uses the same captured inputs to reproduce delivery order.

## Running limits and diagnostics

<!-- vn-registry: limits -->
| Limit | Value |
| --- | --- |
| Source length | 16,384 UTF-16 code units |
| Source lines | 256 |
| Parameters per definition | 16 |
| Identifier length | 200 UTF-16 code units |
| Nested blocks | 8 |
| Instructions per handler | 128 |
| Action proposals per handler | 32 |
| Message name length | 80 UTF-16 code units |
| Message hops per cause | 16 |
| Sends per originating timestamp | 128 |
| Sends per run | 4,096 |
| Properties in versions 2 and 3 | 16 |
| Globals per Studio run | 16 |
| Named recipients per Studio group | 16 |
| Arguments per Studio message | 16 |
| Combined text per Studio message | 16,384 UTF-16 code units |
| Recipients per Studio broadcast | 128 |
| Distinct ordered sprite pairs per Studio handler | 32 |
| Active named Studio timers | 128 |
| Timer firings per Studio run | 10,000 |
| Studio timer period in milliseconds | 1–86,400,000 |
| Maximum absolute Stage pointer coordinate | 1,000,000 px |
| Simultaneous held Stage keys | 32 |
| Repeat count in versions 2 and 3 | 0–32 |
| Delay in seconds in versions 2 and 3 | 0–86,400 |

Each executed statement and evaluated conjunct counts as one instruction. Versions 2 and 3 also count each addition after the first operand and each repeat iteration, including an empty one. The simulator budget counts all sends from a handler together. Delivery can reach depth 16. A handler reached at depth 16 can run without sending another message. The simulator also caps pending messages at 4,096, accepted enqueues at 4,096 per run and deliveries at 128 per due timestamp. These checks are separate from the interpreter's send limits.

A diagnostic includes a readable message and a one-based line and column. The column counts UTF-16 code units. These are the diagnostic categories.

| Type | Where to look |
| --- | --- |
| `version` | The saved language version and the version supported by the host. |
| `syntax` | The marked token, missing delimiter or invalid placement. |
| `type` | The marked operand or value, including an unsafe integer result. |
| `context` | The event, field or action's permitted host and handler. |
| `binding` | The parameter or property declaration and the instance's saved values. A reference may be unavailable. |
| `limit` | The first source position or operation that exceeds a budget. |

Save unfinished source with **Save draft**. Use **Activate source** to save and allow a valid revision. For source already saved, review it and choose **Allow saved source**. This permission applies in the current tab while the diagram is open. A runtime rejection appears in the Behavior trace. An invalid simulation configuration can prevent run start. A resource decision such as busy staff is a host outcome recorded in the trace.

The Behavior library shows the language version and keeps the working draft separate from the active source. For supported versions, the source editor highlights syntax and suggests terms for the current handler. Use **Suggestions** or press **Ctrl+Space** in the source field. Use the arrow keys to move through suggestions, **Enter** or **Tab** to insert, and **Escape** to dismiss.

Select a diagnostic's line and column to jump to the problem. A trace link opens the recorded source at that line. Saved simulation runs use the source and language version captured when the run started, even after you edit the definition. Opening captured source leaves replay approval unchanged.

## Studio events

These version 4 handlers require Studio or a compatible Player. An exact span uses the same language scope as a sprite.

<!-- vn-registry: studio-events -->
| Handler | Context | Target | Readable fields |
| --- | --- | --- | --- |
| `on spriteEntered` | Sprite or Score span | Active span enters | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text) |
| `on spriteStep` | Sprite or Score span | Active sprite on each Score arrival | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text) |
| `on spriteExited` | Sprite or Score span | Active span exits | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text) |
| `on spriteActivated` | Sprite or Score span | Sprite activated in Stage preview or Player | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.input` (text) |
| `on spriteMessage` | Sprite or Score span | A named message reaches an active sprite | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.message` (text), `event.senderSpriteId` (text), `event.senderBindingId` (text), `event.payloadType` (text), `event.numberValue` (number), `event.decimalValue` (decimal), `event.textValue` (text), `event.booleanValue` (boolean), `event.argumentCount` (number) |
| `on spriteContact` | Sprite or Score span | Legacy name for a contact begin | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.colliderId` (text), `event.otherBodyId` (text), `event.otherColliderId` (text), `event.contactId` (text), `event.contactKind` (text), `event.normalImpulseMilliNs` (number) |
| `on spriteContactBegin` | Sprite or Score span | Shapes start touching | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.colliderId` (text), `event.otherBodyId` (text), `event.otherColliderId` (text), `event.contactId` (text), `event.contactKind` (text), `event.normalImpulseMilliNs` (number) |
| `on spriteContactImpact` | Sprite or Score span | Impact meets the solver threshold | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.colliderId` (text), `event.otherBodyId` (text), `event.otherColliderId` (text), `event.contactId` (text), `event.contactKind` (text), `event.normalImpulseMilliNs` (number) |
| `on spriteContactEnd` | Sprite or Score span | Shapes stop touching | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.colliderId` (text), `event.otherBodyId` (text), `event.otherColliderId` (text), `event.contactId` (text), `event.contactKind` (text), `event.normalImpulseMilliNs` (number) |
| `on framePrepared` | Score frame | Before the target frame and sprite steps | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on frameEntered` | Score frame | After the sprite steps at this frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on frameExited` | Score frame | Before leaving the outgoing frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on moviePrepared` | Movie | Once before startup | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on movieStarted` | Movie | Before entering the first scene | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on movieStopped` | Movie | After the last scene exits | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on scenePrepared` | Scene | Before entry on each change to this scene | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on sceneEntered` | Scene | Before preparing the first visited frame of the scene | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on sceneExited` | Scene | When leaving this scene or finishing the run | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number) |
| `on castMessage` | Cast member | After sprite scripts for any placement of this member | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.message` (text), `event.senderSpriteId` (text), `event.senderBindingId` (text), `event.payloadType` (text), `event.numberValue` (number), `event.decimalValue` (decimal), `event.textValue` (text), `event.booleanValue` (boolean), `event.argumentCount` (number), `event.castId` (text) |
| `on frameMessage` | Score frame | When a message reaches the current frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.message` (text), `event.senderSpriteId` (text), `event.senderBindingId` (text), `event.payloadType` (text), `event.numberValue` (number), `event.decimalValue` (decimal), `event.textValue` (text), `event.booleanValue` (boolean), `event.argumentCount` (number), `event.castId` (text) |
| `on movieMessage` | Movie | When a message reaches the movie | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.message` (text), `event.senderSpriteId` (text), `event.senderBindingId` (text), `event.payloadType` (text), `event.numberValue` (number), `event.decimalValue` (decimal), `event.textValue` (text), `event.booleanValue` (boolean), `event.argumentCount` (number), `event.castId` (text) |
| `on timer` | Movie | A movie timer fires. Add a quoted name for a custom handler. | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.periodMs` (number), `event.dueTick` (number), `event.iteration` (number), `event.timerName` (text), `event.handler` (text), `event.repeating` (boolean), `event.persistent` (boolean), `event.senderBindingId` (text), `event.senderSpriteId` (text) |
| `on spriteTimer` | Sprite or Score span | A timer fires for this active placement. Add a quoted name for a custom handler. | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.periodMs` (number), `event.dueTick` (number), `event.iteration` (number), `event.timerName` (text), `event.handler` (text), `event.repeating` (boolean), `event.persistent` (boolean), `event.senderBindingId` (text), `event.senderSpriteId` (text) |
| `on timeOut` | Movie | The Stage has been idle for the requested interval | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.periodMs` (number), `event.dueTick` (number), `event.iteration` (number), `event.activity` (text), `event.handler` (text) |
| `on primaryPointer` | Movie | The movie sees a pointer event before its target | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.pointerType` (text), `event.button` (text), `event.x` (number), `event.y` (number), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean), `event.charIndex` (number), `event.wordIndex` (number), `event.lineIndex` (number), `event.handler` (text) |
| `on spritePointer` | Sprite or Score span | The pointer targets the active placement | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.pointerType` (text), `event.button` (text), `event.x` (number), `event.y` (number), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean), `event.charIndex` (number), `event.wordIndex` (number), `event.lineIndex` (number) |
| `on castPointer` | Cast member | A placement forwards a pointer event to its Cast member | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.pointerType` (text), `event.button` (text), `event.x` (number), `event.y` (number), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean), `event.charIndex` (number), `event.wordIndex` (number), `event.lineIndex` (number) |
| `on framePointer` | Score frame | Pointer input reaches the current frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.pointerType` (text), `event.button` (text), `event.x` (number), `event.y` (number), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean), `event.charIndex` (number), `event.wordIndex` (number), `event.lineIndex` (number) |
| `on moviePointer` | Movie | Pointer input reaches the movie after the frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.pointerType` (text), `event.button` (text), `event.x` (number), `event.y` (number), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean), `event.charIndex` (number), `event.wordIndex` (number), `event.lineIndex` (number) |
| `on primaryKey` | Movie | The movie receives a key event before the focused target | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.key` (text), `event.code` (text), `event.repeat` (boolean), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean), `event.handler` (text) |
| `on spriteKey` | Sprite or Score span | A keyboard-enabled placement has focus | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.key` (text), `event.code` (text), `event.repeat` (boolean), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean) |
| `on castKey` | Cast member | A focused placement forwards the event to its Cast member | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.key` (text), `event.code` (text), `event.repeat` (boolean), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean) |
| `on frameKey` | Score frame | Keyboard input reaches the current frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.key` (text), `event.code` (text), `event.repeat` (boolean), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean) |
| `on movieKey` | Movie | Keyboard input reaches the movie after the frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.phase` (text), `event.key` (text), `event.code` (text), `event.repeat` (boolean), `event.shift` (boolean), `event.ctrl` (boolean), `event.alt` (boolean), `event.meta` (boolean) |
| `on hotspotEnter` | Movie | The pointer enters an enabled hotspot | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on hotspotExit` | Movie | The pointer leaves a hotspot or it stops being available | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on hotspotClick` | Movie | A link is activated before its destination opens | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on nodeEnter` | Movie | A panorama view opens | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on nodeExit` | Movie | A change of view is about to leave the current node | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on spriteHotspotEnter` | Sprite or Score span | The pointer enters an enabled hotspot | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on spriteHotspotExit` | Sprite or Score span | The pointer leaves a hotspot or it stops being available | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on spriteHotspotClick` | Sprite or Score span | A link is activated before its destination opens | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on spriteNodeEnter` | Sprite or Score span | A panorama view opens | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on spriteNodeExit` | Sprite or Score span | A change of view is about to leave the current node | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.panoramaNode` (number), `event.hotspotId` (number), `event.targetNodeId` (number), `event.pan` (decimal), `event.tilt` (decimal), `event.fieldOfView` (decimal) |
| `on spriteCuePassed` | Sprite or Score span | A video sprite reaches a cue point | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number), `event.cuePointNumber` (number), `event.cuePointName` (text) |
| `on castCuePassed` | Cast member | A sound or video cue reaches its Cast member | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number), `event.cuePointNumber` (number), `event.cuePointName` (text) |
| `on frameCuePassed` | Score frame | A media cue reaches the current frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number), `event.cuePointNumber` (number), `event.cuePointName` (text) |
| `on cuePassed` | Movie | A media cue reaches the movie | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number), `event.cuePointNumber` (number), `event.cuePointName` (text) |
| `on spriteMediaEnded` | Sprite or Score span | A video sprite reaches its out point | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number) |
| `on castMediaEnded` | Cast member | A sound or video ends and the event reaches its Cast member | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number) |
| `on frameMediaEnded` | Score frame | A media end reaches the current frame | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number) |
| `on mediaEnded` | Movie | A media end reaches the movie | `event.sceneId` (text), `event.frame` (number), `event.tick` (number), `event.arrivalOrdinal` (number), `event.spriteId` (text), `event.spanId` (text), `event.bodyId` (text), `event.castId` (text), `event.mediaKind` (text), `event.channel` (number), `event.timeMs` (number) |

`event.tick` counts Studio ticks at 3,000 per second. `event.frame` is the current zero-based Score frame. A return to a frame gets a new `event.arrivalOrdinal`. Unscheduled sprites use an empty span ID, and a sprite without a physics link has an empty body ID. `event.input` is `pointer`, `touch`, `keyboard` or `api` according to how activation was accepted. Contact kind is `begin`, `impact` or `end`. The impulse field is measured in milli-newton-seconds for an impact and is zero for begin and end. Use one of `spriteContact` and `spriteContactBegin` in a definition.

### Choose when a script runs

Open **Window → Code** and choose **Movie** to initialize the entire run, **Scene** to react to entry or exit, or **Frame** to target one position. Use **Inspector** for a sprite or an exact span. Save and attach the source, review it and enable the attachment. Use **Window → Behavior diagnostics** to follow the order.

1. The first live Score arrival runs `moviePrepared` and `movieStarted`, then `scenePrepared` and `sceneEntered`. Starting at a marker uses its scene and frame.
2. Each arrival runs `framePrepared`, entry handlers for new spans, `spriteStep` for active sprites and `frameEntered`. A step follows the Score clock. Timed sprites follow channel order, then untimed sprites follow their order in the project.
3. On departure, the outgoing frame receives `frameExited`. Changed spans receive `spriteExited` with the destination position. A scene change ends the old scene with `sceneExited` before the new one prepares. A jump skips intermediate frames. Returning to the same scene keeps it active.
4. **Pause** and a scrub preview leave the script clock alone. Resuming continues the run. At the run limit or on **Stop**, cleanup follows `frameExited`, `sceneExited`, `movieStopped`. **Reset** finishes the old run and restores initial properties. A new Play starts it again.

## Studio actions

<!-- vn-registry: studio-actions -->
| Syntax | Handlers | Effect |
| --- | --- | --- |
| `send "message name" to sprite target [with value, ...] [after delay ticks] [into heard]` | All Studio handlers | Queue a message for one sprite, a group with `to sprites [left, right]` or active listeners with `to all sprites`. |
| `start timer name every periodMs ms [to sprite target or to instance alias] [handler method] [persistent]` | All Studio handlers | Start or replace a named timer. Use `after` to fire once. Only movie scripts can target a child instance, which requires a handler. |
| `cancel timer name` | All Studio handlers | Cancel this timer if active. |
| `set period of timer name to periodMs ms` | All Studio handlers | Reschedule an active timer from this tick. |
| `set handler of timer name to handler` | All Studio handlers | Change the next callback without restarting the timer. |
| `set slot to handler` | All Studio handlers | Choose a named primary handler for a mouse or key press or release, or disconnect it with `""`. |
| `flushInputEvents()` | All Studio handlers | Discard waiting Stage input and keep the current event and Score commands. |
| `set timeout to periodMs ms [using activity]` | All Studio handlers | Restart the inactivity countdown. Choose `keyboard`, `pointer` or `both` (default). |
| `cancel timeout` | All Studio handlers | Clear the inactivity countdown. |
| `draw rectangle name at x, y size width, height color color` | All Studio handlers | Fill a rectangle from its top-left corner. |
| `draw ellipse name at x, y size width, height color color` | All Studio handlers | Fill an ellipse inside the specified box. |
| `draw line name from x, y to x2, y2 width width color color` | All Studio handlers | Draw a line between two points. |
| `erase drawing name` | All Studio handlers | Remove a named drawing from Stage. |
| `create bitmap "name" size width, height` | All Studio handlers | Create a transparent image or clear and resize an existing one. |
| `draw rectangle on bitmap "name" at x, y size width, height color color` | All Studio handlers | Draw a one-pixel rectangular outline. |
| `draw ellipse on bitmap "name" at x, y size width, height color color` | All Studio handlers | Draw a one-pixel elliptical outline. |
| `fill rectangle on bitmap "name" at x, y size width, height color color` | All Studio handlers | Paint the entire rectangle. |
| `fill ellipse on bitmap "name" at x, y size width, height color color` | All Studio handlers | Paint the entire ellipse. |
| `set pixel of bitmap "name" at x, y to color` | All Studio handlers | Replace one pixel including its alpha. |
| `copy pixels from bitmap "source" to bitmap "destination" at x, y [mask "mask name"]` | All Studio handlers | Copy the source image, optionally through an alpha mask. |
| `place sprite channel from bitmap "name" at x, y size width, height` | All Studio handlers | Show a shared runtime bitmap in a script channel. |
| `create vector "name" size width, height` | All Studio handlers | Start or reset a vector for this run. |
| `copy vector "source" to "destination"` | All Studio handlers | Make an independent copy of the current artwork. |
| `add path to vector "name" from p to q` | All Studio handlers | Start an open path with two points. |
| `add point to path pathIndex of vector "name" at p` | All Studio handlers | Append a point to the path. |
| `delete point index of path pathIndex of vector "name"` | All Studio handlers | Remove a point. Open paths need at least two points and closed paths need three. |
| `set point index of path pathIndex of vector "name" to p` | All Studio handlers | Move a point and keep its handle offsets. |
| `set inHandle index of path pathIndex of vector "name" to p` | All Studio handlers | Set the incoming curve offset. Use `point(0, 0)` to clear it. |
| `set outHandle index of path pathIndex of vector "name" to p` | All Studio handlers | Set the outgoing curve offset. Use `point(0, 0)` to clear it. |
| `set closed of path pathIndex of vector "name" to enabled` | All Studio handlers | Close or reopen a path. |
| `set stroke of vector "name" to color width thickness` | All Studio handlers | Set a six-digit hex stroke and its width in pixels. |
| `set fill of vector "name" to color` | All Studio handlers | Fill closed paths with a six-digit hex color. |
| `set fill of vector "name" to none` | All Studio handlers | Remove the fill. |
| `set fill of vector "name" to linear startColor, endColor, angle` | All Studio handlers | Fill closed paths with a linear gradient. |
| `set fill of vector "name" to radial startColor, endColor, angle` | All Studio handlers | Fill closed paths with a centered radial gradient. |
| `place sprite channel from vector "name" at x, y size width, height` | All Studio handlers | Share a runtime vector across one or more channels. |
| `place sprite channel from member "member name" at x, y size width, height` | All Studio handlers | Place a Cast member on a numbered runtime channel. |
| `remove sprite channel` | All Studio handlers | Clear one runtime channel. |
| `set angle of sprite channel to angle` | All Studio handlers | Turn the sprite clockwise in degrees around the image registration point or the center of a shape or text box. |
| `set visible of sprite channel to visible` | All Studio handlers | Show the sprite with `true` or hide it with `false`. |
| `set layer of sprite channel to layer` | All Studio handlers | Change which sprites appear in front of one another. |
| `set text of sprite channel to text` | All Studio handlers | Replace a text sprite’s value for this run. |
| `puppetSprite scoreChannel, enabled` | All Studio handlers | Take or release control of a saved Score channel in the current scene. |
| `set puppet of sprite to enabled` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Take or release control of the saved sprite receiving the event. |
| `set moveableSprite of sprite to enabled` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Enable or disable dragging the event sprite during playback. |
| `set moveableSprite of channel scoreChannel to enabled` | All Studio handlers | Enable or disable dragging the current sprite on a saved Score channel. |
| `set opacity of sprite to percent` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Set event sprite opacity to an integer from 0 to 100. |
| `set position of sprite to x, y` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Move the event sprite’s registration point to these Stage pixels. |
| `set loc of sprite to p` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Move the event sprite’s registration point to a `point`. |
| `set rect of sprite to area` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Move and resize the event sprite to fit a `rect`. |
| `set x of sprite to x` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Change the horizontal position. |
| `set y of sprite to y` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Change the vertical position. |
| `set constraint of sprite to track` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Keep the registration point inside another sprite’s bounds on this and subsequent moves. |
| `clear constraint of sprite` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Remove the limit and keep the current position. |
| `set color of sprite to color` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Set event sprite fill or tint with a supported hex color. |
| `scrollByLine target, amount` | All Studio handlers | Scroll a field by visual lines, including wrapped lines. Positive numbers move down and negative numbers move up. |
| `scrollByPage target, amount` | All Studio handlers | Scroll a field by the number of lines visible in its box per page. |
| `set scrollTop of target to amount` | All Studio handlers | Set the vertical offset of a field in pixels. Zero shows the top. |
| `set fieldFocus to target` | All Studio handlers | Focus an active editable sprite by ID. Use `"score"` to release it or `"disabled"` to suspend field entry. |
| `set editShortCutsEnabled to enabled` | All Studio handlers | Allow or block cut, copy and paste in all Stage fields during this run. |
| `set the floatPrecision to precision` | All Studio handlers | [Choose how many decimal places to show](#choose-how-many-decimal-places-to-show). You can also write `the floatPrecision = 3`. |
| `set the randomSeed to seed` | All Studio handlers | Set the state for upcoming `random` calls. You can also write `the randomSeed = 42`. [Repeat a die roll](#repeat-a-die-roll). |
| `startTimer` | All Studio handlers | Reset the elapsed timer and the four input clocks. [Measure a second](#measure-a-second-in-a-movie-script). |
| `set itemDelimiter to delimiter` | All Studio handlers | Choose one character to separate field items for this run. |
| `select mouseChar` | All Studio handlers | Select the character under the pointer, including both halves of a surrogate pair. |
| `select mouseWord` | All Studio handlers | Select the word between whitespace boundaries. |
| `select mouseLine` | All Studio handlers | Select one source line, excluding its line break. |
| `select mouseParagraph` | All Studio handlers | Select consecutive nonblank lines around the pointer. |
| `select mouseItem` | All Studio handlers | Select the item between delimiters, excluding the separators. |
| `select mouseField` | All Studio handlers | Select all text in the field under the pointer. |
| `set editable of sprite to enabled` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Allow or block typing in the event sprite until its Score span ends or the film resets. |
| `set editable of member to enabled` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Set the default for all placements of the event sprite’s Cast member for this run. |
| `set fieldSelection of sprite to start, end` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Set the selection or caret with zero-based UTF-16 offsets. The end is exclusive. |
| `set selectedText of sprite to text` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Replace the current selection, inserting at a caret. Keep surrounding styles. |
| `set fieldText of sprite to text` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Replace the event sprite’s field value for this run. Move the caret to the end. |
| `set fieldHTML of sprite to text` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Replace the event sprite’s text and inline formatting from HTML. Move the caret to the end. |
| `set fieldRTF of sprite to text` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Replace the event sprite’s text and inline formatting from RTF. Move the caret to the end. |
| `highlight sprite with color for duration ticks` | `spriteEntered`, `spriteStep`, `spriteExited`, `spriteActivated`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteContact`, `spriteContactBegin`, `spriteContactImpact`, `spriteContactEnd`, `spriteTimer`, `spritePointer`, `castPointer`, `spriteKey`, `castKey`, `spriteCuePassed`, `spriteMediaEnded`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Highlight the event sprite for 1 to 180,000 Studio ticks using a six-digit hex color. |
| `apply impulse x y to body bodyId` | All Studio handlers | Apply one impulse in N·s to a dynamic body at a fixed solver step. |
| `apply force x y to body bodyId` | All Studio handlers | Apply force in newtons to a dynamic body for one fixed step. |
| `set velocity x y [angular angularSpeed] of body bodyId` | All Studio handlers | Drive a kinematic body in m/s. Add `angular SPEED` before `of body` for angular velocity in rad/s. |
| `add body bodyId` | All Studio handlers | Restore an absent captured body to its saved pose and velocity at a solver step. |
| `remove body bodyId` | All Studio handlers | Remove an active body at a solver step. |
| `set control controlId to value` | All Studio handlers | Change an Explore control at a model boundary. Use its saved UUID and an allowed boolean, integer or decimal. |
| `signal score name` | All Studio handlers | Send a named signal to Score. A matching wait can continue or go to its chosen marker. |
| `puppetTempo fps` | All Studio handlers | Set a temporary rate in frames per second. Use 0 to follow the saved tempo again. |
| `hold score` | All Studio handlers | Hold the playhead while scripts and input continue. |
| `play score` | All Studio handlers | Release Hold. A pending wait still needs its signal. |
| `step score forward` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `primaryKey`, `spriteKey`, `castKey`, `frameKey`, `movieKey`, `frameEntered`, `timer`, `spriteTimer`, `timeOut`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Move to the following frame. |
| `step score backward` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `primaryKey`, `spriteKey`, `castKey`, `frameKey`, `movieKey`, `frameEntered`, `timer`, `spriteTimer`, `timeOut`, `spriteMessage`, `castMessage`, `frameMessage`, `movieMessage`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Move to the preceding frame. |
| `set pan of sprite target to value` | All Studio handlers | Turn horizontally between −180° and 180°. Positive values look right. |
| `set tilt of sprite target to value` | All Studio handlers | Look down or up between −90° and 90°. Positive values look up. |
| `set fieldOfView of sprite target to value` | All Studio handlers | Choose a vertical field of view from 20° to 110°. Smaller values zoom in. |
| `set panoramaNode of sprite target to value` | All Studio handlers | Open the panorama node with this positive integer ID. |
| `enableHotspot sprite target hotspotId enabled` | All Studio handlers | Set a link on the current panorama node to `true` or `false`. |
| `cancelNavigation` | `hotspotClick`, `spriteHotspotClick`, `nodeExit`, `spriteNodeExit` | Keep the current panorama node open. The event can still reach other handlers. |
| `pause gif sprite target` | All Studio handlers | Keep one animated GIF sprite on its current image. |
| `resume gif sprite target` | All Studio handlers | Continue a paused GIF from the next image. |
| `rewind gif sprite target` | All Studio handlers | Return to the first image. A paused sprite stays paused. |
| `set gifFrame of sprite target to frame` | All Studio handlers | Select a zero-based image in the GIF without changing whether playback is paused. |
| `pause gif sprite channel` | All Studio handlers | Pause the GIF on the numbered script channel. |
| `resume gif sprite channel` | All Studio handlers | Continue the paused channel at its next image. |
| `rewind gif sprite channel` | All Studio handlers | Return the channel to its first image and keep its pause state. |
| `set gifFrame of sprite channel to frame` | All Studio handlers | Show a zero-based GIF image on one script channel. |
| `set directToStage of member "member name" to enabled` | All Studio handlers | Put every placement of a video or animated GIF in front of other artwork, or return them to their saved layers. |
| `set directToStage of sprite target to enabled` | All Studio handlers | Use a bound text parameter or `event.spriteId` to bring one vector sprite to the front or return it to its layer. |
| `set directToStage of sprite channel to enabled` | All Studio handlers | Use the number of a script channel occupied by a vector. Other placements keep their own settings. |
| `setTrackEnabled sprite target track enabled` | All Studio handlers | Enable or disable a numbered video, sound or text track on one sprite. |
| `set movieRate of sprite target to rate` | All Studio handlers | Set video speed from 0.0625 to 16. Use 1 for normal speed or 0 to pause. |
| `set movieTime of sprite target to time` | All Studio handlers | Seek in whole sixtieths of a second. Use 0 to rewind to the in point. |
| `set startTime of sprite target to time` | All Studio handlers | Set the video in point in whole sixtieths of a second and seek there. |
| `set stopTime of sprite target to time` | All Studio handlers | Set the video out point in whole sixtieths of a second. Playback ends there. |
| `play sound channel member "member name" [from startTimeMs ms] [to endTimeMs ms]` | All Studio handlers | Play a sound or a section of it on channel 1–8. Use whole milliseconds. |
| `queue sound channel member "member name" [from startTimeMs ms] [to endTimeMs ms]` | All Studio handlers | Queue a sound or a section of it in whole milliseconds. Start immediately on an idle, stopped or finished channel. |
| `pause sound channel` | All Studio handlers | Keep the current position and queue while paused. |
| `resume sound channel` | All Studio handlers | Continue a paused sound or restart a stopped sound. |
| `stop sound channel` | All Studio handlers | Return to the current sound's in point and clear the queue. Keep the clip and channel settings. |
| `set volume of sound channel to volume` | All Studio handlers | Set the channel level from 0 to 1. |
| `set pan of sound channel to pan` | All Studio handlers | Set stereo position using a whole number from −100 (left) to 100 (right). Use 0 for center. |
| `fade in sound channel [over duration ms]` | All Studio handlers | Drop immediately to silence and rise to the level the channel had when the fade started. |
| `fade out sound channel [over duration ms]` | All Studio handlers | Fade from the current level to silence. The sound keeps playing. |
| `fade sound channel to volume [over duration ms]` | All Studio handlers | Fade from the current level to a value from 0 to 1, including decimals. |
| `set loop of sound channel to enabled` | All Studio handlers | Repeat the selected section of the current sound while `enabled` is true. |
| `set mute of sound channel to enabled` | All Studio handlers | Silence the channel while playback continues. Use `false` to hear it again. |
| `go to marker target` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `primaryKey`, `spriteKey`, `castKey`, `frameKey`, `movieKey`, `frameExited`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Jump to a saved marker. Use a required text parameter without a default and choose the marker in the binding. |
| `go to frame destination` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `primaryKey`, `spriteKey`, `castKey`, `frameKey`, `movieKey`, `frameExited`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Jump within this scene. Use `go the frame` to repeat the current frame. |
| `go loop` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `primaryKey`, `spriteKey`, `castKey`, `frameKey`, `movieKey`, `frameExited`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Return to the nearest marker on or before this frame, or frame 0 if there is none. |
| `play marker target` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `frameEntered`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Open a sequence at a bound marker and remember where to resume. |
| `play done` | `spriteActivated`, `primaryPointer`, `spritePointer`, `castPointer`, `framePointer`, `moviePointer`, `frameEntered`, `spriteCuePassed`, `castCuePassed`, `frameCuePassed`, `cuePassed`, `spriteMediaEnded`, `castMediaEnded`, `frameMediaEnded`, `mediaEnded`, `hotspotEnter`, `hotspotExit`, `hotspotClick`, `nodeEnter`, `nodeExit`, `spriteHotspotEnter`, `spriteHotspotExit`, `spriteHotspotClick`, `spriteNodeEnter`, `spriteNodeExit` | Return from the most recent sequence. |

Body actions resolve IDs in the captured world. Impulse, force and velocity components accept integers and decimals. For example, `apply impulse 4.25 0 to body event.bodyId` gives the linked dynamic body a horizontal impulse of 4.25 N·s. Use a `decimal` parameter to set a component per attachment. The **Mass and impulse** example under **Window → Physics examples** lets you compare the effect at two masses.

For `set control`, use a text parameter and choose a saved target under **Explore control** in the Behavior editor. A copied attachment uses the corresponding control in the new diagram. When you write an ID directly in a script, Studio can also update known control and physics targets and comparisons with event IDs when the project is copied. If a target shares a value with incompatible uses, give it a dedicated value before copying. Review the saved source in the copied diagram before running it. To remove an in-use control, change its target in the relevant Behavior or Explain step first.

Use a decimal literal such as `1800.5` for a fractional arrival rate or choice. To set the rate per attachment, declare `parameter rate as decimal = 1800.5` and use `set control target to rate`. Studio v4 also accepts `local NAME as decimal` and comparisons between two decimals. A decimal literal has digits on both sides of the point. Use `number` for integer addition, loop counts and timing. The saved control defines the allowed range, increments or choices.

For a command that should work in project copies, bind a text parameter to the target body UUID. Studio updates that parameter binding when it assigns the body a new UUID. If a function computes a target ID, a global stores an event ID or a shared method receives one, Studio may be unable to identify the referenced object. This can prevent copying with new IDs or removing objects of that type. Use a direct ID or a dedicated text parameter and compare event IDs in the handler. [Try adding and removing a body](/help/studio-recipes/#add-and-remove-a-body-with-a-behavior)

A contact-driven chain can add or remove bodies up to 16 times. If it exceeds that limit, Studio or Player pauses and reports the contact and the source line of the command. Use **Reset** to restart the captured run, or stop and edit the Behavior in Studio before starting a new run.

### Draw on Stage when the movie starts

In **Cast**, choose **New movie script** and replace the starter code with this script. Choose **Save and attach**, review the saved source and choose **Allow saved source**. Press **Play**. A green dot appears at the left of a line. One second later the dot moves to the right and the line disappears. The script draws everything directly on Stage, so you can start with an empty scene.

<!-- vn-script: draw-on-start v4 -->
```text
On startMovie
  draw rectangle "panel" at 24, 24 size 240, 80 color "#e8f4ee"
  draw line "guide" from 64, 64 to 224, 64 width 3 color "#84b59e"
  draw ellipse "dot" at 48, 48 size 32, 32 color "#197150"
  start timer "move-dot" after 1000 ms
End startMovie

on timer
  if event.timerName == "move-dot" then
    draw ellipse "dot" at 208, 48 size 32, 32 color "#197150"
    erase drawing "guide"
  end if
end
```

**Choose the start event.** `On startmovie` and `on movieStarted` run at the same moment. Use one per script. You can close the handler with `end` or `end startMovie`. The Director spelling accepts any capitalization.

**Reuse a drawing.** All Studio handlers share one drawing layer above ordinary sprites and below [Direct to Stage](../studio-templates/#direct-to-stage) artwork. Reusing `"dot"` replaces the dot in its original drawing order. Erasing a missing drawing is harmless. Choose a distinct name for each drawing you want to keep. Names are case-sensitive and can contain up to 80 UTF-16 units. Avoid blank names and control characters. Up to 256 drawings can be visible at once. Reset clears them. The script stays in Cast.

**Set the geometry.** Coordinates are whole Stage pixels from −1,000,000 to 1,000,000. For rectangles and ellipses, give the top-left corner of the box and a width and height from 1 to 100,000. Equal dimensions make a circle. For a line, give both endpoints and a width from 1 to 128. Use a six-digit hex color such as `"#197150"`. You can supply variables and expressions in place of these values.

### Draw one bitmap and place it twice

Start with **Blank Studio** and choose **Cast → New movie script**. Paste this script, save and attach it, review and allow it, then enable it. Choose **Preview Stage → Play**. Click anywhere on Stage. Both lamps change from orange to green. Click again to turn them back. The two sprites have separate positions, sizes and angles. Both read the same pixels.

<!-- vn-script: shared-beacon v4 -->
```text
on startMovie
  create bitmap "Beacon" size 16, 16
  draw ellipse on bitmap "Beacon" at 0, 0 size 16, 16 color "#172d43"
  fill ellipse on bitmap "Beacon" at 2, 2 size 12, 12 color "#f08c22"
  set pixel of bitmap "Beacon" at 5, 5 to "#ffffff"
  place sprite 1 from bitmap "Beacon" at 40, 40 size 128, 128
  place sprite 2 from bitmap "Beacon" at 210, 80 size 64, 64
  set angle of sprite 2 to 30
end

on moviePointer
  if event.phase == "down" and event.button == "primary" then
    if getPixel("Beacon", 8, 8) == "#f08c22ff" then
      fill ellipse on bitmap "Beacon" at 2, 2 size 12, 12 color "#22b790"
    else
      fill ellipse on bitmap "Beacon" at 2, 2 size 12, 12 color "#f08c22"
    end if
    set pixel of bitmap "Beacon" at 5, 5 to "#ffffff"
  end if
end
```

**Read the image.** The top-left pixel is `(0, 0)`. Use whole coordinates. Colors accept `#RRGGBB` or `#RRGGBBAA`. With six digits the pixel is opaque. Alpha `00` makes it transparent. `getPixel(name, x, y)` returns lowercase text including alpha and sees changes made earlier in the handler. Reads and single-pixel writes must fall inside the image. Shape outlines are one pixel wide, inside the supplied bounds. Shapes and copies clip at the edges.

**Copy through a mask.** Create a second image named `"Sign"` and a transparent 16 × 16 bitmap named `"Mask"`. Fill the left half of Mask with opaque white. Use `copy pixels from bitmap "Beacon" to bitmap "Sign" at 0, 0 mask "Mask"`. The left half replaces pixels on Sign and the right half leaves them alone. Intermediate mask alpha blends the two. The mask must match the source dimensions. Omit the mask to replace the entire overlapping area, including transparent pixels. A copy keeps its own pixels when the source changes.

**Share a name.** Use a quoted, case-sensitive name of 1–80 UTF-16 units without surrounding whitespace or control characters. Bitmap names are shared across scripts in the movie and separate from saved Cast names. Recreating the same name clears the image for every placement. Removing a sprite leaves the image available. Reset clears all runtime images and replay rebuilds them. The saved movie contains the script. Use **Window → Paint** for a persistent Cast image. A single-handler trial starts with an empty set of images, so test the full interaction in Preview.

**Stay within the drawing limits.** A movie can hold eight runtime bitmaps with up to 65,536 pixels in total. Image and shape sizes range from 1 to 256 pixels per side. Local coordinates range from −256 to 256. In one tick all handlers together can process 262,144 pixels. Count the requested rectangle for a shape, the full image for creation or copying and one pixel for each read or write. Placements follow the Stage rules below.

### Turn the outer tiles

Start with **Blank Studio**. In **Cast → New movie script**, paste this VNS 4 script, save it and attach it to the movie. Review and allow the script, then choose **Preview Stage → Play**. The script draws one tile and places it on three channels.

<!-- vn-script: outer-tiles v4 -->
```text
on startMovie
  create bitmap "Tile" size 32, 32
  fill rectangle on bitmap "Tile" at 0, 0 size 32, 32 color "#197150"
  fill rectangle on bitmap "Tile" at 6, 6 size 20, 4 color "#ffffff"
  place sprite 4 from bitmap "Tile" at 40, 40 size 64, 64
  place sprite 5 from bitmap "Tile" at 140, 40 size 64, 64
  place sprite 6 from bitmap "Tile" at 240, 40 size 64, 64
end

on moviePointer
  local channel as number = spriteChannel(event.spriteId)
  local press as boolean = event.phase == "down" and event.button == "primary"
  if press and not event.shift and (channel == 4 or channel == 6) then
    set angle of sprite channel to 45
  end if
end
```

Click the left or right tile to turn it 45 degrees. The middle tile stays still. Hold **Shift** while clicking to leave all three unchanged. The parentheses apply the same press and Shift checks to both outer tiles. Without them, the last `or channel == 6` would let any pointer event on the right tile pass.

### Draw a vector in a movie script

In **Blank Studio**, choose **Cast → New movie script**. Paste this script, save it and attach it to the movie. Review and allow the source. Choose **Preview Stage → Play**. Both sprites use the same drawing. Click the right one to change its outline and color.

<!-- vn-script: draw-wing v4 -->
```text
on startMovie
  create vector "Wing" size 180, 120
  add path to vector "Wing" from point(8, 100) to point(153, 12)
  add point to path 1 of vector "Wing" at point(124, 84)
  set closed of path 1 of vector "Wing" to true
  set inHandle 2 of path 1 of vector "Wing" to point(-70, 0)
  set outHandle 2 of path 1 of vector "Wing" to point(34, 0)
  add path to vector "Wing" from point(24, 94) to point(122, 42)
  set fill of vector "Wing" to linear "#ffdc76", "#fa6a43", 0
  set stroke of vector "Wing" to "#183552" width 2
  place sprite 1 from vector "Wing" at 20, 40 size 180, 120
  place sprite 2 from vector "Wing" at 220, 40 size 180, 120
end

on moviePointer
  if event.phase == "down" and spriteChannel(event.spriteId) == 2 then
    copy vector "Wing" to "Solo"
    local tip as point = vectorPoint("Solo", 1, 2)
    set point 2 of path 1 of vector "Solo" to point(locH(tip) - 25, 30)
    set fill of vector "Solo" to "#39c6ce"
    place sprite 2 from vector "Solo" at 220, 40 size 180, 120
  end if
end
```

**Read the drawing.** Count paths and points from 1. `vectorPathCount("Wing")` returns 2, `vectorPointCount("Wing", 1)` returns 3 and `vectorClosed("Wing", 2)` returns false. Read the second point of the first path with `vectorPoint("Wing", 1, 2)`. Its two Bézier handles are offsets from the point. `vectorInHandle("Wing", 1, 2)` returns `point(-70, 0)`. `vectorOutHandle("Wing", 1, 2)` returns `point(34, 0)`. Moving a point keeps its offsets. Set a handle to `point(0, 0)` to clear it.

**Share a drawing.** Changes to Wing appear on every channel that uses it. Copy Wing to Solo and place Solo on channel 2 to edit that copy independently. Recreating a named vector clears it for all its sprites. Start a path with two points before placing the vector. Close a path with at least three points for a fill. A second closed path inside the first cuts a hole. Stroke and fill colors use `#RRGGBB`.

**Choose which sprite reacts.** The handler above checks `spriteChannel(event.spriteId)` in a movie script. To attach a separate script to a saved vector, select its original in Cast and choose **Open Cast scripts**. A Cast handler runs for every placement of that original. Make a separate copy first if only one wing should share that handler.

**Save your work.** A movie keeps the script. Reset clears the drawings and replay creates them again. A single-handler trial starts with an empty set of vectors. Use Preview to try both handlers together. Choose [Window → Vector Shape](/help/studio-templates/#draw-a-shared-vector-shape) to draw a persistent Cast original. To animate the control points of a drawing, try [Vector wings](/help/studio-templates/#vector-wings).

**Limits.** Use up to eight named vectors with 1,024 points in total. Each allows 64 paths and 256 points. Canvas sides range from 1 to 4,096 pixels. Use whole coordinates and offsets from −32,768 to 32,768. Stroke width ranges from 0 to 64 and gradient angles from −360° to 360°.

### Place a Cast member from a script

Create a square shape named **Badge** and a text member named **Caption** in Cast. Give each a unique name. In **Cast → New movie script**, save and attach this script. It places both sprites when playback starts and hides the caption.

<!-- vn-script: place-badge v4 -->
```text
on startMovie
  place sprite 1 from member "Badge" at 40, 50 size 60, 60
  place sprite 2 from member "Caption" at 130, 65 size 180, 40
  set text of sprite 2 to "Badge selected"
  set visible of sprite 2 to false
end
```

In Cast, select **Badge** and choose **Open Cast scripts**. Attach this second script to the member. Review and allow both sources. Press **Play**, then click the square. It turns 45 degrees and the caption appears.

<!-- vn-script: turn-badge v4 -->
```text
on castPointer
  if event.phase == "down" then
    local channel as number = spriteChannel(event.spriteId)
    if channel > 0 then
      set angle of sprite channel to 45
      set visible of sprite 2 to true
    end if
  end if
end
```

**Choose a member.** Put the exact Cast name in double quotes, including any spaces. Choose a shape, [vector drawing](/help/studio-templates/#draw-a-shared-vector-shape), bitmap image, [animated GIF](#place-an-animated-gif-from-a-movie-script) or text member. To rotate a wing around its base, set its registration point in Vector Shape before playback. Studio needs a literal name so it can include that member in Player. Use variables or expressions for the channel, position and size. The top-left coordinates and dimensions use the same Stage pixels as a rectangle. Keep the whole box within ±1,000,000 pixels, including its rotated corners. To see the current positions and angles during playback, open **Score → Script channels** in the [Pinwheels example](/help/studio-templates/#pinwheels).

**Reuse a channel.** Choose a number from 1 to 128. Place the same member on that channel again to move or resize it while keeping its angle, visibility, layer, text and GIF playback position. Change the member to get a new, visible sprite with zero rotation. Use `remove sprite 1` to clear the channel. Removing an empty channel is harmless. Place a sprite before editing it. Only text members accept `set text`.

**Place a hinge with a movie script.** In [Signal yard](/help/studio-templates/#signal-yard), the arm is 200 × 40 pixels. Choose **New movie script** in Cast to try a third copy. This script places its box at (300, 70). The gold pin at pixel (20, 20) on the original stays at Stage position (400, 90) as the arm turns. Clear the registration point in Cast to see the image turn around its center instead.

<!-- vn-script: signal-hinge v4 -->
```text
on startMovie
  place sprite 1 from member "Signal arm" at 300, 70 size 200, 40
  set angle of sprite 1 to 25
end
```

**Stack and turn sprites.** By default, runtime sprites appear above saved sprites and below script drawings. Use [Direct to Stage](#bring-one-wing-to-the-front) to bring a vector above those drawings. The initial layer matches the channel number. Use `set layer of sprite 1 to 3` to put the badge in front of a sprite on layer 2. Layers run from 1 to 128. On the same layer the higher channel appears in front. Angles are whole degrees from −360 to 360. Positive angles turn clockwise. A shape or text box turns around its center. Images turn around the point you set in Cast. Hidden sprites can receive broadcasts but cannot receive clicks.

**Find the current channel.** `spriteChannel(event.spriteId)` returns zero for a saved sprite, a background event or a sprite removed during event delivery. Check for a positive value before changing the channel. You can also use `spriteX(event.spriteId)`, `spriteY(event.spriteId)` and the bounds readers to measure a sprite at the start of the handler. Reset clears the runtime channels and leaves the saved Score and Cast unchanged.

### Hold a sprite while the Score advances

To keep a moving card on screen for two seconds after a click, put it on the **first saved Score channel** in a scene. Give the card a span that ends before the scene does. Attach this script to the card.

<!-- vn-script: hold-card v4 -->
```text
on spriteActivated
  set puppet of sprite to true
  set opacity of sprite to 70
  start timer "release-card" after 2000 ms
end
```

Attach this second script to the movie. Review and allow both scripts. Play the scene and click the card shortly before its span ends. The card stays at the position where you clicked it, at 70 percent opacity. Other sprites continue playing.

<!-- vn-script: release-card v4 -->
```text
on timer
  if event.timerName == "release-card" then
    puppetSprite 1, false
  end if
end
```

When the timer fires, the channel shows whatever belongs at the current frame. The card disappears if the channel is empty there. Switching scenes or resetting the run also ends script control. A completed run keeps its last pose for export and replay.

**Choose a target.** Use `puppetSprite 1, true` from any Studio handler when the first saved channel is occupied. Count saved Score channels from 1 in the current scene. The channel number accepts an integer expression from 1 to 1,000,000. The separate channels created by `place sprite` keep their own numbering. In a saved sprite’s handler, you can use `set puppet of sprite to true` and `set puppet of sprite to false` without counting channels.

**Change the held sprite.** During control, a script can change its position, color and opacity even when the Score normally animates them. Physics and presentation bindings still control their own properties. Releasing a text field restores its default editability and keeps edits to its text.

### Drag a card and lock it on release

Select a span in the Score and turn on **Moveable** to let viewers drag the sprite during playback. For a card that can move only inside a tray and locks in place on release, attach this version 4 script to the card. Bind `tray` to a second sprite that stays on Stage throughout the drag. The script turns on dragging when the card appears.

<!-- vn-script: moveable-card v4 -->
```text
parameter tray as text
on spriteEntered
  set constraint of sprite to tray
  set moveableSprite of sprite to true
end
on spritePointer
  if event.button == "primary" and moveableSprite(event.spriteId) and spriteConstraint(event.spriteId) == tray then
    if event.phase == "up" then
      set moveableSprite of sprite to false
    end if
    if event.phase == "upOutside" then
      set moveableSprite of sprite to false
    end if
  end if
end
```

Press **Play** and drag the card. It keeps the offset from where you pressed. The tray limits the card’s registration point, so part of the card can extend beyond the tray. Both `up` and `upOutside` apply the final position before the handler locks the card. A `cancel` returns the card to its starting position and leaves it draggable.

**Change a saved channel.** From any Studio handler, use `set moveableSprite of channel 2 to true` to unlock the sprite currently on the second saved channel of this scene. The channel must be occupied. Each new span starts with its saved **Moveable** setting.

**Check the current state.** `moveableSprite(event.spriteId)` tells you whether a viewer can drag the sprite. Physics, a position binding or editable text takes priority. A span with position keyframes also needs [script control](#hold-a-sprite-while-the-score-advances) before it can move freely. `spriteConstraint(event.spriteId)` returns the limiting sprite’s UUID or `""` when unconstrained. Both functions can also read a saved sprite selected through a required text parameter. They see the state at the start of the handler.

**Try a captured drag.** In **Behavior diagnostics → Trace**, choose **Use event in trial**. Under **Simulated sprite geometry**, change **Moveable** or **Constraint ID** and run the trial. A blank permission means locked and a blank ID means unconstrained.

### Check whether a card fits in a tray

Draw a tray and a smaller card on separate Score channels. Put the card in front, enable **Moveable** on its span and attach this script to the card. Bind `tray` to the larger sprite. Press **Play**, drag the card and release it over the tray. A fully enclosed card turns green. If the card touches the tray and part of it sticks out, it turns orange. A miss turns red.

<!-- vn-script: check-tray v4 -->
```text
parameter tray as text
on spritePointer
  local released as boolean = false
  if event.phase == "up" then
    set released to true
  end if
  if event.phase == "upOutside" then
    set released to true
  end if
  if released and event.button == "primary" then
    if within(event.spriteId, tray) then
      set color of sprite to "#198361"
    else
      if intersects(event.spriteId, tray) then
        set color of sprite to "#df8025"
      else
        set color of sprite to "#bf4431"
      end if
    end if
  end if
end
```

`intersects(a, b)` is true when the two sprites touch or overlap. `within(a, b)` checks that all of **a** fits inside **b**, including the boundary. Argument order matters. Each argument can be `event.spriteId` or a required text parameter bound to a Stage sprite.

By default the tests follow the four edges of each sprite. Move one corner of the tray inward and release the card in the space you just uncovered. The card turns red when it clears the sloping edges. To compare outlines, choose **Matte**, **Mask** or **Background Transparent** under [Sprite appearance → Ink](/help/studio-templates/#control-which-parts-of-a-sprite-show-through) on each sprite. You can mix the three modes. Matte follows the shape outline or nonwhite PNG pixels with nonzero alpha. Mask and Background Transparent use the pixels that still have nonzero alpha after the effect. Both tests read the start of the handler. To check a change made by a script, read the pair in a later handler.

**Replay a drop.** In **Behavior diagnostics → Trace**, choose **Use event in trial** on a release. Open **Simulated sprite hits** to change the captured result. For a new trial choose **Add pair**, put the card first and the tray second, then set the test results. A pair uses its own results independently of the coordinates under **Simulated sprite geometry**.

### Highlight a sprite

**Version 4 · Studio.** Attach the handler to the sprite you want to highlight.

<!-- vn-script: highlight-sprite v4 -->
```text
on spriteActivated
  highlight sprite with "#e59a28" for 1500 ticks
end
```

Review the source and activate the sprite during playback. The outline lasts half a second on the Studio clock. A later highlight replaces it. The highlight advances during **Hold Score** and freezes on **Pause**. Leaving the sprite's active span or resetting the run clears it. A highlight requested by `on spriteExited` records a conflict in the trace. The sprite's authored appearance, animation tracks and property bindings keep their own values. To cue a highlight from frame code, send a message to the sprite and put the highlight in its `on spriteMessage` handler.

### Send a message between sprites

**Version 4 · Studio.** Attach the sender to a clickable sprite. In **Sprite Behaviors**, choose the receiving sprite under **Message recipient · recipient**.

<!-- vn-script: send-result-message v4 -->
```text
parameter recipient as text
on spriteActivated
  send "show-result" to sprite recipient after 1500 ticks
end
```

Attach this handler to the recipient. If it has a Score span, make sure that span is active when the message will arrive.

<!-- vn-script: receive-result-message v4 -->
```text
on spriteMessage
  if event.message == "show-result" then
    set opacity of sprite to 60
  end if
end
```

Review and allow both sources. Start playback and activate the sender. The recipient changes to 60 percent opacity after half a second on the simulation clock. A zero or omitted delay schedules the next tick. **Hold Score** keeps the message clock running. **Pause** freezes it. The message's due tick and outcome appear in **Window → Behavior diagnostics**.

## Send a value to several sprites

To increase two counters with one click, attach this script to a button. Set **Message recipient · left** and **Message recipient · right** to two different sprites.

<!-- vn-script: send-group v4 -->
```text
parameter left as text
parameter right as text
on spriteActivated
  send "bump" to sprites [left, right] with 2 after 1500 ticks
end
```

Attach the following script to each counter. Each attachment starts at zero.

<!-- vn-script: receive-group v4 -->
```text
property total as number = 0
on spriteMessage
  if event.message == "bump" and event.payloadType == "number" then
    set total to total + event.numberValue
  end if
end
```

After reviewing and enabling the scripts, click the button. Half a second later, each active counter gains 2. Open **Window → Behavior diagnostics** and choose **Use event in trial** on a handled message. Change **Payload value** to 5 and run the isolated trial. The trial starts from zero and shows 5. The running counters keep their values.

For a single recipient use `send "bump" to sprite left with 2`. A group contains 1–16 required text parameters without defaults. Bind each to a saved sprite. A repeated name schedules another delivery. Studio evaluates the arguments and delay once and sends in the written order. Each explicit recipient counts toward the handler's action and message limits.

| First value after `with` | `event.payloadType` | Read with |
| --- | --- | --- |
| `2` | `"number"` | `event.numberValue` |
| `2.0` | `"decimal"` | `event.decimalValue` |
| `"correct"` | `"text"` | `event.textValue` |
| `false` | `"boolean"` | `event.booleanValue` |
| Omit `with` | `"none"` | `event.argumentCount` is 0. |

The fields above read the first argument even when several arrive together. A message accepts up to 16 arguments of type `text`, `number`, `decimal` or `boolean`. All text arguments together can contain 16,384 UTF-16 code units. To send a symbol name as text, use `string(#Lake)`. Points, rectangles, lists and maps stay in script state. To send a point, pass `locH(p), locV(p)` as two numbers.

## Broadcast typed arguments to active sprites

Attach this sender to a button. It asks every active listener to change opacity to 65 percent and briefly show an orange outline. The three arguments give the opacity, color and whether to show the outline.

<!-- vn-script: broadcast-highlight v4 -->
```text
property heard as boolean = false
on spriteActivated
  send "flash" to all sprites with 65, "#e59a28", true after 1500 ticks into heard
end
```

Attach this receiver to two shapes. Review the saved sources, enable the attachments and start playback. Click the button while both shapes are active. After half a second, each shape changes opacity and its outline appears for another half second.

<!-- vn-script: receive-highlight v4 -->
```text
on spriteMessage
  if event.message == "flash" and event.argumentCount == 3 then
    if argumentType(1) == "number" and argumentType(2) == "text" and argumentType(3) == "boolean" then
      set opacity of sprite to numberArgument(1)
      if booleanArgument(3) then
        highlight sprite with textArgument(2) for 1500 ticks
      end if
    end if
  end if
end
```

Use positions 1–16 inside any of the four message handlers. Check `event.argumentCount` and `argumentType(i)` before reading. An unused position within that range has type `"none"`. Read the matching type with `numberArgument(i)`, `decimalArgument(i)`, `textArgument(i)` or `booleanArgument(i)`. A missing value or a type mismatch stops the handler and identifies the failing read. In this example, `numberArgument(2)` would fail because the second argument is text. A decimal such as `2.0` also requires the decimal reader, even when its value is a whole number.

### Which sprites receive the message?

Studio takes a snapshot of active listeners when the sender runs. An enabled `on spriteMessage` handler on the sprite or its current span makes it a listener. So does an enabled `on castMessage` handler on its Cast member. Frame and movie handlers alone do not add recipients. A broadcast queues one delivery per listening sprite, first in Score channel order and then in project order for sprites without spans. A sprite with multiple matching attachments appears once. A broadcast uses one action and a message slot for each recipient. Studio stops the handler if more than 128 sprites qualify.

For any send, `with`, `after` and `into` are independently optional in that order. Declare the variable after `into` as a boolean local, property or global. Studio sets it to `true` if at least one intended recipient has an active listener when the message is sent. Otherwise it sets it to `false`. A handler can still ignore the message name.

Delivery is deferred until the next tick or the requested delay. A named recipient can become active before delivery even if `heard` was false. A broadcast keeps its original recipients. If a recipient goes inactive, the trace records that outcome. Use **Trace** to check delivery.

### Share a message handler across placements

Select a member in **Cast** and choose **Open Cast scripts**. In **Code**, create a Behavior for the member, then save, attach and review the source. Place that member twice on Stage. Send `"hide"` to one sprite. Only the addressed placement disappears. Any properties declared in this member script are shared across both placements for the current run.

<!-- vn-script: member-forward v4 -->
```text
on castMessage
  if event.message != "hide" then
    pass
  end if
  stopEvent
  set opacity of sprite to 0
end
```

For a second test, send `"flash"`. The `pass` line exits the handler immediately, so the opacity stays unchanged. Add `on frameMessage` on the frame where the message arrives, or `on movieMessage` on the movie. Use **Window → Behavior diagnostics → Trace** to follow the same recipient, sender, arguments and sequence across handlers.

1. Studio runs each matching sprite or span Behavior. A `pass` leaves that handler immediately. Other scripts on the sprite still get the custom message.
2. Delivery continues to the Cast member, the current Score frame and finally the movie. A missing handler lets the message through. Cast and frame handlers consume it by default. Use `pass` to forward it.
3. `stopEvent` lets the current handler finish, including the opacity change above. It skips all remaining handlers for this delivery. Other recipients and the next message start independently.

These rules apply to named messages sent with `send`. A trial runs just the chosen handler and reports any explicit `pass` or `stopEvent`.

### Try the sender without changing playback

Open **Window → Behavior diagnostics → Handler trial**. Select the sender and `spriteActivated`. Expand **Simulated listeners** and enter one unique sprite UUID per line in **Listener sprite IDs**. Click **Run isolated trial**. Check **Resulting properties** for `heard` set to `true` and inspect the proposed recipients in the order you entered them. Clear the list and run again to see `false`. Trials simulate listeners without delivering messages. **Use event in trial** can restore the listener list captured in the trace.

## Studio timers and inactivity

### Dim a sprite after a delay

Open **Window → Code**, choose **Movie** and save this script. Attach it and choose a sprite under **Timer target · artwork**. In the Inspector, attach the second script to that sprite. Review and enable both scripts.

<!-- vn-script: movie-clocks v4 -->
```text
parameter artwork as text
on movieStarted
  start timer "pulse" every 250 ms
  start timer "dim" after 500 ms to sprite artwork
  set timeout to 10000 ms using both
end
on timer
  if event.timerName == "pulse" then
    if event.iteration == 1 then
      set period of timer event.timerName to 500 ms
    end if
    if event.iteration == 3 then
      cancel timer event.timerName
    end if
  end if
end
on timeOut
  signal score "idle"
  cancel timeout
end
```

<!-- vn-script: sprite-clock v4 -->
```text
on spriteTimer
  if event.timerName == "dim" then
    set opacity of sprite to 35
  end if
end
```

Play the project. The sprite dims after half a second. Open **Window → Behavior diagnostics → Trace**. Look for `timer` at 250, 750 and 1,250 milliseconds and `spriteTimer` at 500 milliseconds. The first pulse changes the period and the third cancels the timer. Under **Timers**, search by timer name, target or handler. Inspect the next deadline and iteration. **Use event in trial** lets you try one handler in isolation. Its effects are proposals. They do not schedule live timers.

### Choose the clock and recipient

One millisecond equals three Studio ticks. `event.dueTick` is the scheduled time on the run clock. `event.iteration` starts at 1. `every` repeats, while `after` removes the timer just before its first callback. Timer names are case-sensitive, use 1–80 printable characters and are shared within a run. Starting the same name replaces the schedule and restarts the count. Changing the period keeps the count and schedules the next callback from the current tick. Canceling a missing timer is harmless. Changing its period stops the handler with a diagnostic.

Without a target, a named timer calls movie scripts. With `to sprite`, only the selected sprite and matching span can respond. An inactive sprite misses that occurrence. The next interval can reach it again. Messages already due run before timers. Simultaneous timers run in creation order, so an earlier handler can cancel a later one.

Timers continue across scenes and during **Hold Score**. **Pause** freezes them. Add `persistent` at the end of a start command to retain its frozen entry after **Stop**. **Reset** clears all entries. A timer never runs in another project or in the background after playback has ended.

### Watch a timer from a second script

For a working example, open **New diagram → Studio examples → Launch clock**. To build a smaller countdown, create a blank Studio project. Add two **Movie** scripts in Cast. Save, attach, review and enable both.

The first script starts a timer. After one second the same timer switches to a different handler. On its second call it draws a green light and removes itself.

<!-- vn-script: switch-clock v4 -->
```text
on startMovie
  start timer "pulse" every 1000 ms
end

on timer
  if event.timerName == "pulse" then
    set handler of timer "pulse" to "finish"
  end if
end

on timer "finish"
  draw ellipse "go" at 40, 100 size 40, 40 color "#197150"
  cancel timer "pulse"
end
```

The second script draws a bar whose width follows the time remaining on the first timer. Start playback. The bar shrinks, fills once and disappears when the light turns green.

<!-- vn-script: watch-clock v4 -->
```text
on startMovie
  start timer "screen" every 40 ms handler "refresh"
end

on timer "refresh"
  if timerActive("pulse") then
    local width as number = max(1, timerRemainingMs("pulse"))
    draw rectangle "remaining" at 40, 40 size width, 16 color "#21765f"
  else
    erase drawing "remaining"
    cancel timer "screen"
  end if
end
```

Pause and open **Window → Behavior diagnostics → Trace**. Choose **Use event in trial** on a handled refresh. Check **Timer handler**, then expand **Timers at handler entry**. You can add, reorder, edit or remove trial timers. Change the pulse deadline. Run the isolated trial and compare the width. The live movie keeps its original schedule.

| To inspect | Use |
| --- | --- |
| Active named timers in registration order | `timerCount()` and `timerName(1)` through `timerName(timerCount())`. Check the count first. A replacement moves to the end. |
| A timer that may have fired or been canceled | `timerActive(name)`. An invalid position or an absent timer in the other readers raises an error. |
| Next firing | `timerDueTick(name)`, `timerIteration(name)` and `timerRemainingMs(name)`. Remaining milliseconds round up, with a minimum of zero. |
| Interval and flags | `timerPeriodMs(name)`, `timerRepeating(name)` and `timerPersistent(name)`. |
| Recipient | `timerTargetKind(name)` returns `"movie"`, `"sprite"` or `"instance"`. `timerTarget(name)` returns an empty string, sprite ID or instance alias respectively. |
| Owner and method | `timerBindingId(name)` identifies the attachment that started the timer. `timerHandler(name)` gives the next handler. `event.handler` gives the current one. |

Reads include commands earlier in the same handler. A repeating timer already points to its next firing while its handler runs. A one-shot timer has already left the list. The separate inactivity timeout never appears here.

Use a quoted, case-sensitive name in `on timer "finish"` or `on spriteTimer "finish"`. A start or change command accepts a text expression for the name. The default names are `"timer"` and `"spriteTimer"`. A handler change keeps the target, registration order, deadline and iteration.

### Call a child object on a timer

In **Cast → New Cast script**, choose **Parent script** and name it **Bell**. The first method counts each ring. The second method counts prepared frames while the child has an active timer.

<!-- vn-script: bell-id v4 -->
```text
parent
property rings as number = 0
property frames as number = 0

function ring(name as text) as number
  set rings to rings + 1
  return rings
end function

function prepareFrame() as number
  set frames to frames + 1
  return frames
end function
```

Create a **Movie** script. Under **Shared script**, insert **Bell** with the instance name `bell`. Keep the inserted ID in place of `bell-id`. Save and attach the script, review both sources, allow them and play the movie.

<!-- vn-script: child-clock v4 -->
```text
instance bell = new "bell-id"

on startMovie
  start timer "chime" every 500 ms to instance bell handler "ring"
end
```

Use **Behavior diagnostics → Trace** to find the child’s timer and frame calls. A timer method takes no arguments or one text argument containing the timer name. Studio ignores its return value. The child belongs to the movie attachment that created it, even when another script changes the handler.

While a timer targets the child, Studio calls any matching zero-argument methods named `prepareMovie`, `startMovie`, `stopMovie`, `prepareFrame` or `exitFrame` once per event. Calls begin with the next matching event. Start the timer in `on moviePrepared` if the child needs to receive `startMovie`.

### Detect an idle Stage

The separate `on timeOut` event repeats until canceled. The example sends the Score signal `"idle"` once. To see it advance the Score, wait for that signal on a frame. Click the Stage or press a key while the Stage has focus to restart the ten-second countdown. Use `using pointer` for pointer presses and touch, or `using keyboard` for key presses. Auto-repeat and edits in form fields do not count. The inactivity timer alone records just the category and tick. A film with keyboard handlers or keyboard readers also records the keys it receives while Stage has focus. [Check what goes into replay](#use-the-keyboard-on-stage)

### Resume a paused movie after a delay

Open **Window → Code**, select **Movie** and attach this script to a movie with several frames. Review the script and press **Play**. The first frame holds for one second. In **Window → Message**, look for `wake` and `true` when playback continues.

<!-- vn-script: wake-movie v4 -->
```text
on startMovie
  set the timeoutLength to 120
  the timeoutLapsed = 60
  the timeoutMouse = FALSE
  the timeoutKeyDown = FALSE
  the timeoutPlay = TRUE
  set the timeoutScript to "wake"
  pause
end

on timeOut "wake"
  put event.handler
  put the pauseState
  set the timeoutScript to EMPTY
  cancel timeout
  continue
end
```

The movie has one inactivity clock. It counts 60 ticks per second. The example sets a two-second interval, advances the clock by one second and ignores Stage activity. `the timeoutPlay = TRUE` lets the clock run during the script's `pause`. The named handler clears the countdown before it calls `continue`.

| Property | How to use it |
| --- | --- |
| `the timeoutLength` | Set the interval in whole ticks. The default is 10,800 ticks, or three minutes. |
| `the timeoutLapsed` | Read or change elapsed ticks. Assign zero to restart the interval. |
| `the timeoutKeyDown`, `the timeoutMouse` | Each starts as true. Turn one off to ignore that input, or both to run on a fixed schedule. |
| `the timeoutScript` | Choose one named `on timeOut` handler on an enabled movie script. Use `EMPTY` to return to ordinary `on timeOut`. Names select reviewed handlers. They cannot run source text. |
| `the timeoutPlay` | Defaults to false, which freezes inactivity during a script pause. |
| `the pauseState` | Read whether the script has called `pause`. Use `continue`, `play score`, `resume score` or the **Resume Score** button to resume. |

**Hold** keeps the Score in place while inactivity and other timers run. The **Pause** button freezes the whole run, including timers, even when `timeoutPlay` is true. In **Window → Behavior diagnostics → Timers** you can watch the clock. In **Trace**, choose **Use event in trial** to change the recorded values in isolation.

### Respond to a pointer on Stage

Draw a rectangle. Attach this script to its sprite in **Inspector → Behaviors**, review it and enable it. Press **Play**. Hold the primary mouse button on the rectangle and drag beyond it. The rectangle dims while pressed, turns orange when released outside and returns to full opacity. Press and release inside to turn it green.

<!-- vn-script: pointer-release v4 -->
```text
on spritePointer
  if event.phase == "down" and event.button == "primary" then
    set opacity of sprite to 55
  end if
  if event.phase == "up" and event.button == "primary" then
    set color of sprite to "#198361"
    set opacity of sprite to 100
  end if
  if event.phase == "upOutside" and event.button == "primary" then
    set color of sprite to "#df8025"
    set opacity of sprite to 100
  end if
  if event.phase == "cancel" then
    set opacity of sprite to 100
  end if
end
```

Open **Window → Behavior diagnostics → Trace**. Choose **Use event in trial**, change the phase and try the same handler without running the rest of the film. The example changes appearance only. Use `event.x` and `event.y` to read signed Stage pixels. The coordinates stay in Stage space when you zoom the view. A drag retains its original target even outside the sprite.

| Field | Values |
| --- | --- |
| `event.phase` | `enter`, `within`, `move`, `leave`, `down`, `drag`, `up`, `upOutside`, `cancel`, `doubleClick` |
| `event.button` | `primary`, `middle`, `secondary` or `none` |
| `event.pointerType` | `mouse`, `pen` or `touch` |
| `event.shift`, `event.ctrl`, `event.alt`, `event.meta` | Modifier flags at the time of the event |
| `event.charIndex`, `event.wordIndex`, `event.lineIndex` | One-based positions on a Cast text glyph. Character offsets use UTF-16, whitespace separates words and only explicit line breaks start a new line. Wrapping the text leaves the line number unchanged. All three are zero for a miss. |

#### Jump to a marker on release

Place a marker at the beginning of the destination scene. Open **Window → Code** and choose **Cast** and the button you want to use. Save and attach the following script.

<!-- vn-script: turn-card v4 -->
```text
parameter target as text

on castPointer
  if event.phase == "up" and event.button == "primary" then
    go to marker target
  end if
end
```

Select the destination under **Score marker · target**. Review and allow the saved source, then enable the attachment. Use the same named script on another Cast member and choose a different marker. To limit it to a single sprite or span, use `on spritePointer` in the corresponding editor. See [Coast postcards](/help/studio-templates/#coast-postcards).

Only a primary release inside the button satisfies this condition. Pressing, releasing outside and canceling leave the scene unchanged. The jump works directly, including during Score Hold. A button can also have its own marker for keyboard activation. A release that already jumped consumes the matching click or tap, so the button will only navigate once.

If other actions should be able to advance the same waiting frame, use **Wait for signal** and a cue destination instead. Send the matching signal from your handler, for example `signal score "open-animation"`.

The movie can intercept input first with `on primaryPointer`. Delivery proceeds to the sprite and its active span, the Cast member, the current frame and finally the movie. A missing handler lets input continue. By default a matching tier consumes it. Use `pass` to exit a handler immediately and forward the event. Peer scripts on the sprite can still respond. Use `stopEvent` to prevent further delivery of that event while finishing the current handler. Background events have empty sprite and Cast IDs. Use `on spriteActivated` for a button that should work with keyboard activation as well.

Pointer scripts observe live playback, including Score holds. A paused or scrubbed preview does not accept pointer events. Replay uses recorded observations and text indices. The browser samples movement and skips unused phases for simple phase guards like the ones above. The journal includes Stage coordinates and modifier flags, without any text from the hit. If you pause during a press, the script can handle `cancel` when you resume.

After 3,840 recorded inputs, Studio and Player stop recording motion and `within` events. A notice appears on Stage. You can still click and release. At 4,032 inputs, only release and cancellation events remain available to pointer scripts. At 4,064, the last 32 slots are reserved for other controls. Choose **Reset** to start a new recording.

### Control the playhead from Cast

Try a stop-motion viewer. Add a sprite with motion keyframes and give its scene at least a few seconds of animation. In **Cast → New movie script**, save and attach this opening script.

<!-- vn-script: opening-tempo v4 -->
```text
on startMovie
  puppetTempo 12
  hold score
end
```

Add button sprites to Stage. Save the following script once, attach it to each button and set its **choice** parameter to the corresponding word. Leave the buttons visible throughout the animation.

<!-- vn-script: transport-buttons v4 -->
```text
parameter choice as text

on spriteActivated
  if choice == "Play" then
    play score
  end if
  if choice == "Hold" then
    hold score
  end if
  if choice == "Back" then
    hold score
    step score backward
  end if
  if choice == "Next" then
    hold score
    step score forward
  end if
  if choice == "Faster" then
    puppetTempo the frameTempo + 6
  end if
  if choice == "Score" then
    puppetTempo 0
  end if
end
```

Review and allow both sources. Enable the attachments and choose **Preview Stage → Play**. The project starts on hold at 12 frames per second. Try **Next** and **Back**. Choose the **Play** sprite, then **Faster** to reach 18 fps. The **Score** sprite restores the saved rate. Watch the **Script tempo** label in Studio or Player.

- **Hold** keeps the playhead still while timers, physics and input continue. The run duration still applies. **Pause** suspends the entire run. `play score` (also `resume score`) releases Hold. A waiting cue still needs its signal.
- A step moves one frame in the chosen direction. Use `hold score` first to stay there. An active selection loop wraps at its boundaries.
- `frameTempo()` and `the frameTempo` read the current rate in frames per second, including a [custom rate on the Tempo track](/help/studio-templates/#set-a-custom-frame-rate). `puppetTempo` accepts 1 through 3,000 fps including fractions, or 0 to release control. The next saved tempo point you visit also takes over. Reset clears the override. No saved frames or tempo points change.
- For a reproducible trial, select the handler in **Behavior diagnostics**. Enter the live and saved rates, or use a recorded handler that read the tempo. A trial shows proposed changes without moving the playhead.

### Control a panorama tour

Place a panorama on Stage with a link from node 1 to node 2. In this example the first room opens looking slightly right and down. A movie script keeps the second room locked until you change the **unlocked** binding to **true**. Attach the script to the movie and bind **tour** to the panorama sprite.

<!-- vn-script: panorama-tour v4 -->
```text
parameter tour as text
parameter unlocked as boolean = false
on nodeEnter
  if event.spriteId == tour and event.panoramaNode == 1 then
    set pan of sprite tour to 15.5
    set tilt of sprite tour to -5
    set fieldOfView of sprite tour to 60
  end if
end
on hotspotClick
  if event.spriteId == tour and event.targetNodeId == 2 and not unlocked then
    cancelNavigation
  end if
end
```

Play the movie and click the link. You stay in the first room. Change the binding and play again to follow the same link. To open another view directly, use `set panoramaNode of sprite tour to 2`. To switch off a link with ID 3 in the current room, use `enableHotspot sprite tour 3 false`. Use `true` to re-enable it.

**Read the view.** Each sprite has its own camera. Use a required text parameter without a default, or `event.spriteId` for the panorama that sent the event. Readers see the view at the start of the handler, including when you have already requested a change in that handler.

| Expression | Result |
| --- | --- |
| `pan(tour)`, `tilt(tour)`, `fieldOfView(tour)` | Camera angles in decimal degrees. |
| `panoramaNode(tour)` | The current panorama node ID. |
| `ptToHotSpotID(tour, mouseLoc())` | ID of the enabled hotspot at a Stage point, or 0 for no hit. |
| `getHotSpotRect(tour, 3)` | The projected bounds of hotspot 3 in Stage coordinates. An unknown or out-of-view ID returns `rect(0, 0, 0, 0)`. |

**Handle navigation.** Sprite handlers run first. For example, `on spriteHotspotClick` can use `pass` to forward the click to `on hotspotClick` on the movie. Use `stopEvent` to stop delivery. Use `cancelNavigation` on a click or node exit to block the actual move. A node exit can block a scripted move too. The current view is `event.panoramaNode` and the destination is `event.targetNodeId`. On node entry and scripted exits, `event.hotspotId` is 0.

### Place an animated GIF from a movie script

You can start two copies from a single Cast member without adding saved Score channels. This example holds the left copy on the second image while the right copy plays.

1. In **Blank Studio**, choose **Cast → Add image** and select a looping GIF with at least two images.
2. Choose **Import as → Animated GIF**, clear **Place on Score** and enter **Light** as the **Sequence name**. Choose **Import animated GIF**.
3. Choose **Cast → New movie script** and save this script.

<!-- vn-script: runtime-gif v4 -->
```text
on startMovie
  local leftChannel as number = 1
  place sprite leftChannel from member "Light" at 40, 60 size 144, 96
  place sprite 2 from member "Light" at 220, 60 size 144, 96
  pause gif sprite leftChannel
  set gifFrame of sprite leftChannel to 1
end

on moviePointer
  if event.phase == "down" then
    resume gif sprite 1
    rewind gif sprite 2
  end if
end
```

4. Review the saved source, allow it and check **Enabled**. Choose **Preview Stage → Play**. Press the Stage to continue the left copy at the next image and send the right copy back to its first image.

A numeric target from 1 to 128 selects a [script channel](#place-a-cast-member-from-a-script). Each copy starts with its own clock and uses the GIF file’s delays and repeat count. Placing **Light** on the same channel again moves or resizes it without restarting playback. Use `remove sprite 1` and place it again for a fresh start. **Reset** clears both copies and keeps the original in Cast.

### Control two copies of an animated GIF

Place one animated Cast member twice and let the viewer control the left copy while the right copy keeps playing.

1. Choose **Cast → Add image** and select a GIF with at least two images. In **Import image sequence**, choose **Import as → Animated GIF** and **Import animated GIF**. Drag the same member onto Stage again. Give each sprite a distinct name and make sure their spans overlap.
2. In Inspector, set both copies to **GIF delays** and **Forever**. Extend their spans so you have time to press the buttons.
3. Place four button sprites on Stage. Save this sprite script once and attach it to all four buttons. Choose the left sprite in **GIF sprite · light** on each attachment. Set **choice** to **Pause**, **Second**, **Resume** or **Rewind** as shown below.

<!-- vn-script: gif-buttons v4 -->
```text
parameter light as text
parameter choice as text

on spriteActivated
  if choice == "Pause" then
    pause gif sprite light
  end if
  if choice == "Second" then
    pause gif sprite light
    set gifFrame of sprite light to 1
  end if
  if choice == "Resume" then
    resume gif sprite light
  end if
  if choice == "Rewind" then
    rewind gif sprite light
  end if
end
```

4. Review the saved source and allow it. Choose **Preview Stage → Play**. Press **Second** to hold the left sprite on the second image. Press **Rewind** to show the first image, then **Resume** to continue. Only the left copy responds.

**Which frame?** Inspector numbers images starting at 1. In a script the first image is 0. Use a whole number from 0 to 255 that exists in this member. A required text parameter without a default names a saved sprite. In a handler on the GIF itself, you can use `event.spriteId`. For a [copy placed by a movie script](#place-an-animated-gif-from-a-movie-script), pass its numeric channel instead.

**Which clock?** GIF delays and fixed-rate playback continue during Score Hold and Wait. One image per Score frame follows the playhead. The global **Pause** suspends every sprite. A finite animation holds its last image when it ends.

### Switch a movie between layers

Place a video or animated GIF named **Ferry** on Stage. Put a text sprite in front of it with part of the text outside the picture. Leave **Direct to Stage** off in Cast. Add this movie script.

<!-- vn-script: direct-to-stage v4 -->
```text
on startMovie
  set directToStage of member "Ferry" to not directToStage("Ferry")
end
```

On Play, the picture covers the overlapping part of the text. The rest of the text stays visible. Every placement of **Ferry** follows the change, including placements that appear later. Use the exact name of a single Cast member in quotes. The read returns the current boolean setting, including changes earlier in the handler. Setting it to `false` restores the usual layer order, Ink and Opacity. Playback keeps its position. Stop the run to return to the saved [Cast setting](../studio-templates/#direct-to-stage).

### Bring one wing to the front

Place the same vector **Wing** twice behind a title. In the movie script, bind the text parameter **wing** to the right sprite. Leave **Direct to Stage** off for both sprites in Inspector.

<!-- vn-script: vector-direct v4 -->
```text
parameter wing as text
on startMovie
  place sprite 1 from member "Wing" at 40, 50 size 120, 80
  set directToStage of sprite 1 to true
  set directToStage of sprite wing to not spriteDirectToStage(wing)
end
```

On Play, the right wing and the new wing on channel 1 cover the title wherever they overlap. The left wing stays behind it. Read the current setting with `spriteDirectToStage(wing)` or `spriteDirectToStage(1)`. The read includes earlier changes in the same handler. Set the value to `false` to restore the sprite’s normal layer, Ink and Opacity. Replacing the script placement starts with the normal layer again. The Cast drawing stays unchanged.

### Switch narration and subtitles

Give the viewer one button to switch between the original soundtrack and a narrated version with subtitles. The picture keeps playing through both changes.

1. In **Cast → Add media**, import a video at least six seconds long and a separate narration file. Select the video and open **Preview media → Audio & captions**.
2. Choose **Audio**, select the narration under **Cast audio** and choose **Save track**.
3. Choose **Captions** and name the track. Under **Timed captions**, enter `00:00.000 --> 00:06.000` on one line and `The ferry is leaving.` on the next. Choose **Save track**. Start with **Original** audio and captions **Off**.
4. Place the video and a button on Stage. Make both spans long enough to watch the clip.
5. Save this sprite script and attach it to the button. Choose the **video sprite** for the required **screen** parameter.

<!-- vn-script: track-switch v4 -->
```text
parameter screen as text

on spriteActivated
  if trackCount(screen) >= 4 then
    if trackType(screen, 3) == "sound" and trackType(screen, 4) == "text" then
      if trackEnabled(screen, 3) then
        setTrackEnabled sprite screen 2 true
        setTrackEnabled sprite screen 4 false
      else
        setTrackEnabled sprite screen 3 true
        setTrackEnabled sprite screen 4 true
      end if
    end if
  end if
end
```

6. Review the saved source and allow it. Choose **Preview Stage → Play**. Click the button during the first six seconds. You should hear the narration and see the subtitle. Click again to return to the original sound and hide the text.

**Find the right track.** Track 1 is the picture. Track 2 is the video's original sound, even in a silent file. Added audio and text tracks start at 3 in the order shown in Cast. Use a whole number from 1 through `trackCount(screen)`. Different placements can make different selections.

| Expression | Result |
| --- | --- |
| `trackCount(screen)` | Number of tracks, including picture and original sound. |
| `trackType(screen, 3)` | `"video"`, `"sound"` or `"text"`. |
| `trackEnabled(screen, 3)` | Whether this track is selected, even during a pause. |
| `trackText(screen, 4)` | Current subtitle text, even when hidden. Returns `""` between cues. Use only on a text track. |
| `trackStartTime(screen, 4)`, `trackStopTime(screen, 4)` | Original track bounds in sixtieths of a second, rounded down. Trimming playback leaves these values unchanged. |

**Change one track.** Enabling a sound or text track replaces the selection of that kind. Disabling the selected sound mutes the video. Disabling the selected text hides its subtitles. Use `setTrackEnabled sprite screen 1 false` to freeze the picture while sound and subtitles continue. Set it to `true` to show the current frame again.

**Read after a change.** A handler reads the state it started with. The next handler sees its changes. To address a video from its own sprite handler, use `event.spriteId` in place of `screen`.

### Play a video and queue a soundtrack

Build a small video player on one Score frame. The video starts three seconds in. Two sounds play in order while the playhead stays still.

Sound channels can play WAV, MP3, Ogg Vorbis, Ogg Opus and FLAC from Cast. The [Color keys example](/help/studio-templates/#color-keys) shows how a movie script can queue different formats and draw a keyboard that responds to their cues.

1. In **Cast → Add media**, import a silent MP4 or WebM longer than six seconds and two short WAV files. Name the audio members **Theme** and **Outro**. Each quoted name must match exactly one member in the whole Cast, including capitalization.
2. Place the video on Stage at frame 0 of the first scene. Keep the WAV files in Cast. The script plays them directly.
3. Choose **Cast → New movie script** and save this script. Attach it to the movie and choose the video sprite for **screen**.

<!-- vn-script: opening-media v4 -->
```text
parameter screen as text

on startMovie
  hold score
  set movieTime of sprite screen to 180
  set movieRate of sprite screen to 1
  set volume of sound 1 to 0.5
  set loop of sound 1 to false
  play sound 1 member "Theme"
  queue sound 1 member "Outro"
end
```

4. Place five button sprites on the same frame. Save this sprite script once and attach it to each button. Select the same video sprite for **screen** on every attachment. Set **choice** to the corresponding button label, **Pause**, **Resume**, **Rewind**, **Mute** or **Unmute**.

<!-- vn-script: media-buttons v4 -->
```text
parameter screen as text
parameter choice as text

on spriteActivated
  if choice == "Pause" then
    set movieRate of sprite screen to 0
    pause sound 1
  end if
  if choice == "Resume" then
    set movieRate of sprite screen to 1
    resume sound 1
  end if
  if choice == "Rewind" then
    set movieRate of sprite screen to 0
    set movieTime of sprite screen to 0
    stop sound 1
  end if
  if choice == "Mute" then
    set mute of sound 1 to true
  end if
  if choice == "Unmute" then
    set mute of sound 1 to false
  end if
end
```

5. Review and allow both saved sources, enable the attachments and choose **Preview Stage → Play**. Try **Pause** during Theme, then **Resume**. Theme continues from the same point and Outro follows. Try **Mute** and **Unmute** while the video plays. **Rewind** stops the current sound and clears the queue. Press **Resume** to play the video and the current sound from the beginning. Restart the run to restore the opening sequence.

**Video timing.** Use a required text parameter without a default for a saved video sprite. In a handler on the video itself you can use `event.spriteId` instead. Set `movieTime` from 0 through 36,288,000 (seven days). Playback reports the position in the original video rounded down to whole sixtieths of a second. Seeking keeps the active rate or stays paused. Rewind a finished video before starting it again. A video override lasts only for the current sprite span.

**Sound channels.** Use a whole channel number from 1 through 8. Each channel plays up to 32 waiting sounds in order. Trying to queue a 33rd waiting sound raises an error. `play sound` clears the queue and starts the requested clip at its in point, even if it is already playing. Use it again after the last sound ends. `pause sound` keeps the queue. Muting or setting volume to zero lets time advance. To repeat Theme, set loop to `true`. Set it back to `false` to let Theme finish and Outro begin.

**Playback controls.** Video and sound clocks continue during Score Hold and Wait while the run is playing. The global **Pause** suspends the entire run, including input to the buttons. Changing scenes or restarting the run resets all channels and video controls.

### Play part of a recording

Play two seconds of video and rearrange two pieces of the same soundtrack. In the [video player](#play-a-video-and-queue-a-soundtrack) above, use a **Theme** recording at least 2.5 seconds long. Replace the opening movie script with this one and keep **screen** bound to the video sprite.

<!-- vn-script: media-ranges v4 -->
```text
parameter screen as text

on startMovie
  hold score
  set startTime of sprite screen to 60
  set stopTime of sprite screen to 180
  set movieRate of sprite screen to 1
  play sound 1 member "Theme" from 1000 ms to 2500 ms
  queue sound 1 member "Theme" to 500 ms
end
```

Save, review and allow the script. Choose **Preview Stage → Play**. The video starts one second into the original and stops at three seconds. You hear 1.5 seconds of **Theme**, then its opening half second. Both finish together while Score holds the first frame.

- **Video** uses whole sixtieths of a second. Setting `startTime` moves the video to the in point. A new `stopTime` behind the current position moves it back to that out point and ends playback. A `movieTime` seek outside the range lands on the nearest endpoint. To replay a finished section, set `movieTime` to 0 and then `movieRate` to 1.
- **Sound** uses whole milliseconds. Omit `from` to start at zero or omit `to` to play to the end of the recording. Each queued sound remembers its own range. Looping repeats the current section until you turn the loop off. Stopping returns to that section's in point and discards the queue. [Try a two-second loop in Night mix](/help/studio-templates/#night-mix).

Measure both points from the beginning of the original. Playback starts at the in point and stops before playing the out point. Each command must leave the in point before the out point, with both inside the recording. The maximum is seven days (36,288,000 video units or 604,800,000 milliseconds). Setting these points leaves the original in Cast unchanged.

### Count matching cues in a recording

Give two points in the same WAV the name `Departure`. Suppose the first one warns passengers and the second one starts the crossing. An unnamed point between them can time another action.

1. Import a WAV at least four seconds long and name the Cast member **Bell**. Open **Preview media**. If the file has no embedded markers, add `Departure` at 1000 ms, an unnamed point at 2000 ms and `Departure` at 3000 ms.
2. On frame 0, add **Wait for signal** with the signal `depart`. Place the next action on frame 1.
3. Save this movie script in Cast, attach it, review the source and play the movie.

<!-- vn-script: count-cues v4 -->
```text
on startMovie
  play sound 1 member "Bell"
end

on cuePassed
  if event.mediaKind == "audio" and event.channel == 1 then
    if event.cuePointName == "Departure" and isPastCuePoint(1, "Departure") == 2 then
      signal score "depart"
    end if
  end if
end
```

Score advances at the third point. In **Behavior diagnostics**, select that event and choose **Use event in trial**. The trial uses the channel position recorded when the handler ran, even after the film has moved to another scene.

| Expression | Result at the second bell |
| --- | --- |
| `cuePointCount("Bell")` | 3 |
| `cuePointNames("Bell")` | A list containing `"Departure"`, `""` and `"Departure"` |
| `cuePointTimes("Bell")` | A list of times in milliseconds, 1000, 2000 and 3000 |
| `mostRecentCuePoint(1)` | 3, the position of the latest cue in the original |
| `isPastCuePoint(1, 2)` | 1, because the unnamed cue has passed |
| `isPastCuePoint(1, "Departure")` | 2, the number of matching cues so far |

Use a unique, quoted Cast name for the lists and total. Each list holds up to 64 entries. For a longer recording, read the next page with `cuePointNames("Bell", 65)` and `cuePointTimes("Bell", 65)`. The original can have 256 points.

For the two playback queries, pass a sound channel number from 1 to 8 or a video sprite ID, such as `mostRecentCuePoint(event.spriteId)` in a video handler. The result is zero before the first cue or when no cue matches. A seek or loop changes the result to match the current position in the recording. The readings reflect the position when the handler began. Commands in that handler take effect after it returns.

### Give a button a click sound

Import a short WAV into Cast and name it **Click**. Add `play sound 2 member "Click"` just below `on spriteActivated` in the button script above. Channel 1 can keep playing the theme while channel 2 plays the click.

Studio and Player prepare up to eight short WAV files in advance to help the first click start promptly. Use files up to 250 ms and 256 KiB each for this. Longer sounds still work and load on demand.

### Wait for a cue point and the end of a sound

For a clip already placed on the timeline you can [wait directly in Score](/help/studio-templates/#edit-on-score-stage-and-cast) with **Tempo → Wait for media**. The example below uses an independent sound channel. A video span with a saved media wait remains under Score control. A script trying to change its movie clock records a conflict in Trace.

Time a title change to the soundtrack, then keep the title visible until the music ends. Use a scene with at least three frames and a WAV about three seconds long.

1. Import the WAV into **Cast**, name it **Theme** and select it. Open **Preview media** and choose **Add cue at playhead**. Set **Cue time (ms)** to `1000`, enter `Intro` as the **Cue name**, then choose **Save cue point**.
2. In **Score**, add a **Wait for signal** cue at frame 0. Enter `release` as the **Signal name**. Add a second wait at frame 1 with signal `finish`. Set both destinations to **Continue in this scene**. Place your title on frame 1.
3. In **Cast → New movie script**, save and attach the script below. Review and allow the saved source.

<!-- vn-script: media-cues v4 -->
```text
on startMovie
  play sound 1 member "Theme"
end

on cuePassed
  if event.mediaKind == "audio" and event.channel == 1 and event.cuePointName == "Intro" then
    signal score "release"
  end if
end

on mediaEnded
  if event.mediaKind == "audio" and event.channel == 1 then
    signal score "finish"
  end if
end
```

Choose **Preview Stage → Play**. Score waits on frame 0. One second into Theme, `Intro` triggers the first signal. Score shows frame 1 until the second signal arrives at the end of Theme. A separate `hold score` would also require `play score` to release it.

**Inspect a cue.** In **Window → Behavior diagnostics**, find `cuePassed` in Trace and choose **Use event in trial**. Change the cue name to `Verse` and run the isolated trial. The handler proposes no signal. Change it back to `Intro` to see the `release` signal.

**Read source time.** `event.timeMs` measures milliseconds from the beginning of the recording, even when you start partway through it. Cue numbers begin at 1 in time order. A cue without a name has an empty `event.cuePointName`. The two cue fields are available only in cue handlers.

**Choose who reacts.** Video first reaches the sprite and its active span, then the Cast member, the current Score frame and finally the movie. Sound starts at the Cast member. Studio skips locations with no matching handler. Use `pass` to forward the event or `stopEvent` to finish your handler and stop delivery. For example, put `on spriteCuePassed` on a video sprite to respond to just that placement.

These events come from sound channels and video sprites controlled by script. A clip that simply follows Score sends no media events. A cue at the in point of a sound you start with `play sound` arrives on the next run tick. A queued sound can deliver its first cue on the same tick as the previous sound ends. A cue at the out point lies outside the excerpt. A loop repeats its cues each time and sends no end event while looping.

### Pan and fade a sound

For a working example, choose **New diagram → Studio examples → [Night mix](/help/studio-templates/#night-mix)**. The two reels and the sound loops start in a movie script. The buttons share one script with six parameter values.

Use the [original video player](#play-a-video-and-queue-a-soundtrack) with a Theme long enough to hear the changes. Add three more button sprites. Attach this script to each one and set **choice** to **Fade in**, **Soften** or **Fade out**. Review and allow the saved source, enable the attachments and restart playback.

<!-- vn-script: sound-fades v4 -->
```text
parameter choice as text

on spriteActivated
  if choice == "Fade in" then
    set volume of sound 1 to 0.8
    set pan of sound 1 to -100
    fade in sound 1 over 2000 ms
    set pan of sound 1 to 0
  end if
  if choice == "Soften" then
    fade sound 1 to 0.25
  end if
  if choice == "Fade out" then
    fade out sound 1 over 1500 ms
  end if
end
```

Press **Fade in**. On stereo speakers the sound rises on the left for two seconds, then moves to the center. A pan change requested during a fade waits until it finishes. If you request several positions, only the last takes effect.

Press **Soften** to reach 25% volume in one second. All three fade commands default to 1,000 milliseconds. For a different duration, include `over` and `ms` with a whole number from 1 through 604,800,000 (seven days).

Press **Fade out** and wait for silence. The channel level is now zero, so a plain `fade in sound 1` would rise only to zero. The **Fade in** button sets a target of 0.8 first. You can also use `fade sound 1 to 0.8` to rise from the current level.

- A new fade interrupts the previous fade at its current level. Any pending pan takes effect before the new fade begins. Setting volume directly also ends the fade and applies the pending pan.
- The run clock controls each channel's fade. It continues when you mute the channel, play another clip, pause or stop a sound, or hold the Score at a frame or waiting cue. The global **Pause** freezes the fade.

### Wait for a click and loop an animation

Give the viewer time to read a title, then let a button start the animation. Create one scene with at least 51 frames. Studio counts from frame 0. Put a marker named **Animation** at frame 15.

1. Select frame **10** in Score. Attach this frame script in **Window → Code**.

<!-- vn-script: wait-for-click v4 -->
```text
on exitFrame
  go the frame
end
```

2. Place a button sprite on frame 10. Attach this script to the sprite. A click, tap or keyboard activation moves the playhead straight to the animation.

<!-- vn-script: start-animation v4 -->
```text
on spriteActivated
  go to frame 15
end
```

3. Animate a sprite across frames **15 to 50**. On frame **50**, add a second frame script.

<!-- vn-script: repeat-animation v4 -->
```text
on exitFrame
  go loop
end exitFrame
```

Review and allow the three scripts, enable their attachments and press **Play**. The title repeats for a full frame interval on each visit. The button skips frames 11 through 14. Frame 50 plays for its full interval before returning to **Animation**. To return to the title, put a second button across the animation and use `go to frame 10` in its activation script.

`exitFrame` is another spelling of `frameExited`. Use one per frame script. `go the frame` and `go to the frame` both repeat the current frame. `go to frame` accepts a whole frame number or a number expression in this scene. `go loop` looks for the closest marker on or before the current frame. Without one it returns to frame 0. You can also [bind a specific marker](#jump-to-a-marker-on-release) to jump across scenes.

An explicit jump or step wins over the outgoing script's choice. **Pause** suspends playback. **Score Hold** and a waiting cue delay the automatic exit. Use a wait instead of a repeating frame if you want to run the entry script only once.

### Call a sequence and return

To let a viewer open help from several places, put a **Help** marker on the first frame of the help scene. Attach this script to each help button in **Inspector → Behaviors**. Choose **Help** under **Score marker · target**. The parameter needs a binding and has no default.

<!-- vn-script: open-help v4 -->
```text
parameter target as text

on spriteActivated
  play marker target
end
```

Add a Back button to the help scene. Give it its own script.

<!-- vn-script: back-from-help v4 -->
```text
on spriteActivated
  play done
end
```

Review and allow both scripts. Play the movie and open Help. **Sequence depth** in Score and Player shows how many return positions are waiting. Press Back to return to the exact frame that opened Help. Use a **Wait for signal** cue to keep a page open until the viewer chooses a button. Otherwise the end of the scene returns automatically after its last frame.

To open a glossary from frame 13 of Help, bind the next script to that frame under **Window → Code → Frame**. Choose a glossary marker and put another copy of the Back button on the glossary page.

<!-- vn-script: open-glossary v4 -->
```text
parameter target as text

on frameEntered
  play marker target
end
```

The first Back press resumes Help at frame 14. The second returns to the original page. Both `frameEntered` and `framePointer` resume on the next frame. Other handlers resume on the calling frame. If a frame script calls from the last frame and has more work, it finishes there. A final call with no following statements inherits any earlier return position.

- Put `play done` last in the handler or a final `if` branch, outside a repeat block. You can use `play marker` anywhere in a supported handler, including inside a `repeat`.
- A plain `go to marker` changes the destination without adding a return position. With no caller, `play done` leaves playback unchanged.
- Studio can remember 32 positions in the current project. **Reset** clears them. **Verify replay** checks the return positions as well as the visible scene.

#### Run two stops from one button

Place a marker in each of two scenes. Give each scene a **Wait for signal** cue and a Continue button with the `play done` script above. In the opening scene, attach this script to a button in **Inspector → Behaviors**. Choose each destination under **Score marker**. Review and allow the scripts before starting playback.

<!-- vn-script: two-stops v4 -->
```text
parameter tower as text
parameter lens as text

on spriteActivated
  local x as number = 24
  erase drawing "tower stamp"
  erase drawing "lens stamp"
  play marker tower
  draw ellipse "tower stamp" at x, 24 size 16, 16 color "#197150"
  set x to x + 24
  play marker lens
  draw ellipse "lens stamp" at x, 24 size 16, 16 color "#197150"
end
```

The first stop opens with no stamps. Press Continue. The same script draws one green stamp and opens the second stop. Press Continue again. The opening scene now has two stamps, at x = 24 and x = 48. A second tour clears both stamps before it starts.

Studio remembers the local value of `x` and which lines remain, including the current loop iteration. Properties and movie globals reflect any changes made during the trip. The original handler's work limits still apply across all stops. A suspended handler can keep up to 64 KiB of local values.

**Behavior diagnostics → Trace** shows which `play` line a handler resumed from. A trial runs from the beginning of the handler through its first call. Use live playback to see the rest.

### Switch primary handlers during playback

For an editable movie, open **New diagram → Studio examples → [Constellation](/help/studio-templates/#constellation)**. In **Starlight**, `on startMovie` connects the mouse to two handlers. Press to plot a star and release to light it. The script disconnects them after six stars. Press **R** or click **Restart** to clear the drawing and reconnect them.

A primary handler runs before the sprite, Cast member, frame and movie handlers. Try this as a movie script in **Code**. Review and allow the saved source. Choose **Preview Stage → Play** and click once to place an orange pin. A second click leaves the pin in place. Focus Stage and release **R** to clear it and allow another stamp.

<!-- vn-script: primary-stamp v4 -->
```text
on startMovie
  set mouseDownScript to "stamp"
  set keyUpScript to "reset"
end

on primaryPointer "stamp"
  draw ellipse "pin" at event.x - 12, event.y - 12 size 24, 24 color "#f79034"
  set mouseDownScript to ""
  pass
end

on primaryKey "reset"
  if event.code == "KeyR" then
    erase drawing "pin"
    flushInputEvents()
    set mouseDownScript to "stamp"
  else
    pass
  end if
end
```

Choose the press and release handlers independently. The slot is a keyword. The handler name is a text expression. An empty string disconnects only that slot, allowing the rest of the delivery chain to run. Use the default name in quotes to restore the original unnamed handlers.

| Slot | When it runs | Default name |
|---|---|---|
| `mouseDownScript` | Pointer press | `"primaryPointer"` |
| `mouseUpScript` | Release on the original target or outside it | `"primaryPointer"` |
| `keyDownScript` | Key down, including auto-repeat | `"primaryKey"` |
| `keyUpScript` | Key release | `"primaryKey"` |

A custom name must match one enabled and approved movie binding for the right device. Case matters. The name can refer to a handler in another movie script. Studio stops at the assignment if the name is missing or ambiguous. A selection takes effect on the next delivery. Other phases, including cancellation, continue to use their unnamed handlers. Read `event.handler` in a primary callback to see its name.

**Forward an event.** Use `pass` to leave the current handler and let the next location respond. Without it, the primary handler normally consumes the event. **Reset** clears all four choices. The next play runs the opening scripts again.

**Discard waiting input.** `flushInputEvents()` ignores queued pointer, keyboard and activity observations, including pending field inserts and cuts. The current event can still pass. Field focus, selection, blur, sprite activation, timers and Score commands remain in order. Discarding a release clears the held key or button. A press that already reset the inactivity clock keeps that effect.

**Check the result.** Open **Window → Behavior diagnostics → Trace → Primary handlers** to see all four choices and the count of flushed inputs. The run log keeps the accepted inputs for replay, including discarded ones. **Use event in trial** keeps the handler name from that delivery, even after you switch it.

### Read the pointer from another script

A frame, movie or timer can read the last Stage sample even if neither sprite has a pointer handler. To try it, put two sprites on Stage and attach the following movie script in **Code**. Review and allow the saved source. Choose **Preview Stage → Play**. Press on the first sprite, drag to the second and release. A line joins the original press to the moving pointer until you release the button or leave the picture.

<!-- vn-script: pointer-monitor v4 -->
```text
on startMovie
  start timer "guide" every 40 ms
end

on timer
  if mouseInside() and mouseDown() and mouseLoc() != clickLoc() then
    draw line "guide" from locH(clickLoc()), locV(clickLoc()) to mouseH(), mouseV() width 3 color "#f79034"
  else
    erase drawing "guide"
  end if
end
```

| What you want to know | VNS 4 |
|---|---|
| Where is the pointer? | `mouseLoc()` returns a point. `mouseH()` and `mouseV()` give its x and y in whole Stage pixels. Check `mouseInside()` before drawing. |
| Is the button held? | `mouseDown()` and `mouseUp()` return opposite booleans. `mouseButton()` gives `primary`, `middle`, `secondary` or `none`. |
| What is under the pointer? | `mouseSprite()` and `mouseMember()` give the sprite and Cast IDs from the latest hit. Both are empty on the background and outside the picture. |
| Which part of the text? | `mouseChar()`, `mouseWord()` and `mouseLine()` give the latest character, word and line numbers. `mouseItem()` gives the item in a live field. Positions start at 1. A miss returns 0. |
| Where did this press start? | `clickLoc()`, `clickOn()` and `clickMember()` keep the position, sprite ID and Cast ID of the last press, even after release. Pressing the background clears both IDs. |
| How long since input? | `lastClickTicks()` measures time since a press, `lastRollTicks()` since pointer motion and `lastKeyTicks()` since a fresh key down on Stage. `lastEventTicks()` measures time since the most recent of those three. |

A drag from A to B can still deliver `upOutside` to A. In that handler `event.spriteId` and `clickOn()` identify A while `mouseSprite()` identifies B. The sample stays fixed during a handler. Before the first input, both points are (0, 0), the IDs are empty and the button is up. Reading elapsed key time alone records the input category. Use `lastKey()` when you need the actual text.

Each input clock starts at zero when the run starts or a script calls [`startTimer`](#measure-a-second-in-a-movie-script). Divide by 3,000 for seconds or by 50 for Director ticks (60 per second). A key repeat or release leaves the key clock alone. **Hold** keeps time running, **Pause** freezes time and releases the button, and **Reset** clears the sample. In **Behavior diagnostics**, select a recorded handler that reads input to inspect its sample or change a copy for a trial.

### Select text under the pointer

Place an editable text field on Stage and enter `Red||Blue sky|Green`. Add this movie script in **Code**, review and allow it, then choose **Preview Stage → Play**. Click a letter in `Blue`. The selection covers `Blue sky`. This is item 3 because the two adjacent bars leave an empty second item.

<!-- vn-script: select-item v4 -->
```text
on startMovie
  set itemDelimiter to "|"
end

on primaryPointer
  if event.phase == "up" and mouseItem() > 0 then
    select mouseItem
  else
    pass
  end if
end
```

Try replacing `select mouseItem` with `select mouseWord` to select only `Blue`. Use `select mouseChar` for one character, `select mouseLine` for the whole source line or `select mouseField` for all text. `select mouseParagraph` includes adjacent lines up to a blank line. Wrapping a long line on screen leaves it in the same paragraph and source line.

Each run starts with a comma separator. `itemDelimiter()` returns the current separator, including a change made earlier in this handler. Choose a single Unicode character. To separate items with a tab, use `set itemDelimiter to "\t"`. Other control characters, including line breaks, are invalid. The separator itself has item number 0. Selecting on a miss leaves the field selection alone.

Any Studio handler can use the latest pointer hit. A frame or timer can read `mouseChar()` even when the sprite has no pointer handler. The index counts UTF-16 units from 1. A selection keeps both halves of an emoji together. `mouseWord()` counts groups of non-whitespace characters, and `mouseLine()` counts explicit lines. These three calls also work on static Cast text. Item numbers and selection require a live field. Editing the field's text or dragging over another sprite clears the text hit until the next sample.

### Find a link at a fixed point

In Cast, create an ordinary text member with the label **Go now**. Select all six characters in the text editor, enter `Details` in **Link name** and save the content. Use centered text at 20 px. Place the sprite at (40, 40) with a size of 160 × 40 pixels and no rotation. Attach this VNS 4 script to the sprite.

<!-- vn-script: point-link v4 -->
```text
property nearest as number = 0
property hit as number = 0
property target as text = ""

on spriteActivated
  local probe as point = point(120, 60)
  set nearest to locToCharPos(event.spriteId, point(80, 20))
  set hit to pointToChar(event.spriteId, probe)
  set target to pointToLink(event.spriteId, probe)
  if pointInHyperlink(event.spriteId, probe) and target == "Details" then
    highlight sprite with "#e59a28" for 1500 ticks
  end if
end
```

Review and allow the script. Choose **Preview Stage → Play**. Once the label appears, use **Tab** to focus it and press **Enter**. An orange outline lasts half a second. The script tests the center of the sprite even when the pointer is elsewhere. Studio measures characters after painting the text, so a query at movie start can miss.

**Choose coordinates.** `locToCharPos(id, point(80, 20))` measures from the top left of the untransformed text box, including its padding. It finds the nearest visible character inside the box, including spaces. The other readers use Stage coordinates. They account for scrolling and the sprite's placement when the handler starts. Use a saved text sprite ID or a field sprite ID.

**Find a character.** `charPosToLoc(id, 1)` returns the lower left corner of the first character in whole local pixels before scrolling. Subtract `scrollTop(id)` from its vertical coordinate to track it on screen. Without a measured character you get `point(-1, -1)`. A position past the end returns the lower right corner of the final measured character.

**Inspect a recording.** In **Behavior diagnostics → Trace**, choose **Use event in trial**, expand the text field under **Text fields at handler entry** and open **Probe text**. Enter X and Y in **Stage** coordinates to check a hit or choose **Local** to look for the nearest character. A recorded layout lets you try different points without changing the movie.

**Read a position.** `pointToChar(id, probe)` counts UTF-16 units from 1. `pointToWord` counts whitespace-separated words. `pointToLine` and `pointToParagraph` both count explicit line breaks, ignoring soft wraps. `pointToItem` uses the current `itemDelimiter()` and misses on the delimiter itself. All five take the same arguments and require a non-space character under the point. Numeric readers return −1 on a miss.

**Read a link.** Spaces inside the underlined range also count for `pointInHyperlink` and `pointToLink`. Outside a link they return `false` and `""`. A link name is an internal label for scripts. It never opens a web page. Use up to 128 UTF-16 units. **Clear selection formatting** keeps the link. **Remove link** keeps the formatting. As you edit, links follow the same [inheritance rules as formatting](#select-and-replace-a-word).

### Use the keyboard on Stage

Draw a rectangle and attach this script to its sprite. Review and allow the saved source. Choose **Preview Stage** and **Play**. Click the rectangle or use **Tab** to focus it. Hold **A** and **B**, then release **A**. The rectangle stays at 80% opacity until you release **B**.

<!-- vn-script: held-keys v4 -->
```text
on spriteKey
  if keyPressed("KeyB") then
    set opacity of sprite to 80
  else
    if keyPressed("KeyA") then
      set opacity of sprite to 40
    else
      set opacity of sprite to 100
    end if
  end if
end
```

**Read the current event.** `event.phase` is `"down"` or `"up"` on the focused sprite. `event.key` gives a character or key name. `event.code` identifies its physical location. Both Enter keys report `"Enter"` as their key, with codes `"Enter"` and `"NumpadEnter"`. A space has key `" "` and code `"Space"`. Use `event.repeat` to distinguish a repeated press, and `event.shift`, `event.ctrl`, `event.alt` and `event.meta` for modifiers. On a Mac, Option sets Alt and Command sets Meta. Some browser and operating system shortcuts never reach the film.

**Read other keys.** `keyPressed("KeyB")` checks whether that physical key is still down. It works in other handlers too. `lastKey()` and `lastKeyCode()` remember the latest press after release. Both start as empty text. A keyboard handler sees the held set after this event. A release removes just one code.

**Try Director controls.** Replace the sprite script above with this one and open the Message window. Press the key at the US A position, then hold the keys that type **a** and **b** together. The first test uses a physical position. The second follows the characters delivered by your layout.

<!-- vn-script: director-keys v4 -->
```text
on spriteKey
  if event.phase == "down" then
    put the key
    put the keyCode
    if keyPressed(0) then
      put "A position held"
    end if
    if keyPressed("a") and keyPressed("b") then
      put "Both letters held"
    end if
  end if
end
```

| To read | Use |
| --- | --- |
| Latest character | `the key`, `the keyPressed` or `keyPressed()`. Empty before the first press and for keys without a character. |
| Latest Director position | `the keyCode`. The value is −1 before the first press or for an unmapped key. Left, right, down and up are 123, 124, 125 and 126. |
| A held position | `keyPressed(0)` or `keyPressed("KeyA")`. Use 36 for Return and 76 for keypad Enter. |
| A held character | `keyPressed("a")` accepts a single character. ASCII letters match either case. `keyPressed(RETURN)` checks the main Return key. |

**Handle a press and a release separately.** Attach this script to an editable text sprite. During playback, click the field, hold Shift and type A. The Message window shows the character on the press and the physical key code on release. The `pass` statements let the field receive the text and forward both events.

<!-- vn-script: director-key-handlers v4 -->
```text
on keyDown
  if the shiftDown then put the key
  pass
end keyDown

on keyUp
  put event.code
  pass
end keyUp
```

**Choose who gets the keys.** On a sprite, Score span or Cast member, `on keyDown` and `on keyUp` require a focused editable field. For a shape or PNG, use `on spriteKey` or `on castKey` and check `event.phase`. For a [presentation shortcut](#navigate-a-presentation-with-the-keyboard) that works on the Stage background, attach the script to a frame or the movie. Holding a key can repeat `keyDown`. Check `event.repeat` to skip repeats.

**Check modifiers.** Use `the shiftDown`, `the controlDown` and `the optionDown` for Shift, Control and Option or Alt. For a cross-platform shortcut, `the commandDown` reads Command on Apple devices and Control elsewhere. In a diagnostic trial, choose **Command modifier** to test either keyboard convention.

**Porting a loop.** Every iteration of `repeat` sees the same keyboard state. A loop waiting for a release cannot observe it. Check again in the next `spriteKey` or `spriteStep` handler. A release leaves the last character and position intact.

**Control delivery.** The movie sees `primaryKey` first. The focused sprite and its Score span receive `spriteKey`, then its Cast member receives `castKey`. The current frame can handle `frameKey` and finally the movie can handle `movieKey`. The first matching location consumes the event unless you use `pass`. Use `stopEvent` to stop propagation while finishing the handler. With Stage background focus the sprite and Cast steps are skipped.

**Leave Stage.** Tab moves focus and Escape remains available to the workspace. Losing focus with keys down releases the held set. A single `"cancel"` event goes to the Stage chain, with empty IDs and key values and all flags false. This does not synthesize individual `"up"` events. Effects already applied to sprites remain until you change or reset them. A paused film clears held keys. A waiting Score continues to process input.

**Inspect and replay.** While an enabled keyboard script is listening, keys on the focused Stage are part of the run journal, including characters and modifiers. An authorized bridge reader can inspect them. Keep sensitive input out of the film. Typing in editor fields stays outside Stage handlers. Open **Window → Behavior diagnostics → Trace → Keyboard input** to see available targets and held codes. Choose **Use event in trial** to change the held set in isolation. Pause and choose **Verify replay** to check the original sequence.

### Validate an editable field

Choose **New diagram → Studio examples → Parcel label**. Review and allow **Digits only** on **Postal code**. Choose **Preview Stage → Play**. Type `12A3` in Postal code. The field keeps `123`. Press Tab or Enter and enter a city. Choose **Pause → Verify replay** to check both values, then **Reset** to restore the Cast text.

<!-- vn-script: digits-only v4 -->
```text
parameter nextField as text
property accepted as text = ""

on spriteKey
  if event.phase == "up" then
    set accepted to fieldText(event.spriteId)
    pass
  end if
  if event.key == "Enter" then
    set fieldFocus to nextField
    stopEvent
  end if
  if event.key == "Backspace" then
    pass
  end if
  if event.key == "Delete" then
    pass
  end if
  if contains("0123456789", event.key) then
    pass
  end if
  stopEvent
end
```

Select a text member in Cast, edit its content and turn on **Editable during playback**. Each sprite using it gets a separate value. A sprite can override the Cast setting. If you have only set editing on one sprite, the others start read-only. Setting either editable or read-only on a member or any of its sprites makes every placement of that member count toward the film’s limit of 64 fields.

Values support up to 16,384 UTF-16 units with LF line breaks. Type, select with the pointer or keyboard, or paste up to 64 UTF-16 units at once. Cut copies the selection, then asks the field's Delete handler to allow removal. If the text changes before the cut runs, select it again and retry. Replay leaves your clipboard alone. Each character passes through the same handlers as typing. Avoid sensitive data. Scripts, replay, diagnostics and authorized run readers can see field input.

**Control editing.** A key goes through the normal delivery chain. A handler that accepts the character must use `pass`. If a handler consumes the event, insertion stops. On release, `fieldText(event.spriteId)` reads the accepted value. The example stores that value in the instance property `accepted`. In Inspector, **Field focus · nextField** points to City. Choose another editable sprite, Score or Disabled to change what Enter does. `contains(text, part)` checks for an exact, case-sensitive substring.

**Read and change a field.** `fieldStart(id)` and `fieldEnd(id)` return zero-based UTF-16 offsets. The end is exclusive and matching offsets describe a caret. These differ from one-based character hits on Stage. Reads use the values at handler entry. Use `set fieldText of sprite to ""` to clear the current field. A script can read `fieldFocus()` or choose a field with `set fieldFocus to nextField`. Set focus to `"disabled"` to prevent field typing. Set it to `"score"` to release focus and allow field entry again.

**Navigate.** Tab and Shift+Tab move between active editable fields in Score channel order. Moving a sprite on Stage preserves that order. Turn off **Tab moves to the next field** to insert a tab instead. Escape leaves the field.

### Calculate a result from a field

Place two text sprites on Stage at frame 0. Name them **Formula** and **Result**. Turn on **Editable during playback** for Formula. Give Result the text `Click to calculate` and leave it read-only. Add a **Wait for signal** cue at frame 0 with the signal name `finish` so you have time to type.

Attach this Studio v4 script to Result. In Inspector, choose **Formula** for **Editable field · formula**. Review and allow the script, then choose **Preview Stage → Play**.

<!-- vn-script: calculate-field v4 -->
```text
parameter formula as text
on spriteActivated
  the floatPrecision = 4
  set fieldText of sprite to string(value(fieldText(formula)))
end
```

Type `3 + 2 * 4` into Formula and click Result. The answer is `11`. Replace the expression with `penny` and click Result again. It shows `VOID` because this script has no variable named `penny`. Enter `the sqrt of 3.0` and click once more to see `1.7321`. Playback continues through all three attempts. [See how value reads text](#evaluate-an-expression-in-text).

### Scroll a text field

Create a text member with enough text to fill several screens. Enable **Editable during playback**, place it on Stage, and make the box short enough to show three or four lines. Attach this script to its **sprite**, review the saved source and allow it. Choose **Preview Stage → Play** and click in the field.

<!-- vn-script: scroll-field v4 -->
```text
on spriteKey
  if event.ctrl then
    pass
  end if
  if event.meta then
    pass
  end if
  if event.phase == "down" then
    if event.key == "j" then
      scrollByLine sprite, 1
      stopEvent
    end if
    if event.key == "k" then
      scrollByLine sprite, -1
      stopEvent
    end if
    if event.key == "f" then
      scrollByPage sprite, 1
      stopEvent
    end if
    if event.key == "b" then
      scrollByPage sprite, -1
      stopEvent
    end if
    if event.key == "p" then
      set scrollTop of sprite to scrollTop(event.spriteId) + 24
      stopEvent
    end if
    if event.key == "0" then
      set scrollTop of sprite to 0
      stopEvent
    end if
  end if
  pass
end
```

Press **J** or **K** to go down or up one line. Try **F** and **B** for a page, **P** to move down 24 pixels and **0** to return to the start. The script reserves those keys for navigation and passes through Control and Command shortcuts. Other keys still edit the text.

A long sentence may wrap onto three lines. `scrollByLine` steps through all three, while `mouseLine()` reports the same source line until the next hard break. Try different widths and font sizes. Each placement scrolls independently, even if both use the same Cast member.

**Choose the field.** In these commands, `sprite` means the current event sprite. You can also use its ID, a text parameter or an expression such as `fieldFocus()` when a field has focus. In a movie or frame handler without a current sprite, supply the field ID. `scrollTop(id)` reads the vertical distance from the top in Stage pixels at handler entry. To check a change, read it again in a later handler. Scrolling stops at the first and last visible positions and keeps the selected text. A scroll requested in `startMovie` waits until Stage has measured the field.

### Measure wrapped text

When you page back through a long field, it helps to keep one familiar line in view. Use the same editable field as above and replace its script with this one. Play the movie, scroll down several lines, click the field and press **U**. The first visible line moves to the bottom of the box unless you reach the start of the field. If one line fills the box, the script scrolls up one page.

<!-- vn-script: measure-lines v4 -->
```text
on spriteKey
  if event.phase == "down" and event.key == "u" and event.ctrl == false and event.meta == false then
    local id as text = event.spriteId
    local first as number = locVToLinePos(id, scrollTop(id))
    if first > 0 and first <= lineCount(id) then
      local space as number = pageHeight(id) - lineHeight(id, first)
      if space > 0 then
        set scrollTop of sprite to linePosToLocV(id, first) - space
      else
        scrollByPage sprite, -1
      end if
    end if
    stopEvent
  end if
  pass
end
```

| Reader | What it measures |
| --- | --- |
| `lineCount(id)` | Number of visual lines, including wrapped lines. The first line is 1. |
| `lineHeight(id, n)` | Height of line `n` in pixels. Different font sizes can produce different heights. |
| `pageHeight(id)` | Visible height of the text area in pixels, excluding padding. |
| `linePosToLocV(id, n)` | Pixel offset at the top of line `n`. The first line starts at 0. |
| `locVToLinePos(id, y)` | Number of the line containing pixel `y`, measured from the beginning of the text. |

To look up a point in the visible box, add `scrollTop(id)` to its vertical offset in the text area. Stage zoom leaves these pixel measurements unchanged. A missing measurement or an out-of-range position returns 0, except that `linePosToLocV` returns −1 so you can distinguish it from the first line. Stage may still be measuring the field during `startMovie`. Read again on a later event.

**Try a different layout.** Pause the movie. In **Window → Behavior diagnostics → Trace**, choose **Use event in trial** on the key press. Under **Text fields at handler entry**, open the field and expand **Visual lines**. Try changing the page height and the comma-separated list of line heights. Run the trial and compare the proposed scroll position. Changing the sample text clears its measurements. The movie stays unchanged.

### Control cut, copy and paste

Open **Parcel label** and choose **Cast → New movie script**. Save and attach this script, review and allow it, then enable it. Choose **Preview Stage → Play**. Type `123` in **Postal code**, select the digits, copy them and paste them into **City**.

<!-- vn-script: field-clipboard v4 -->
```text
on primaryKey
  if event.phase == "down" and event.key == "Enter" and event.shift then
    if event.repeat == false then
      if editShortCutsEnabled() then
        set editShortCutsEnabled to false
      else
        set editShortCutsEnabled to true
      end if
    end if
    stopEvent
  else
    pass
  end if
end
```

Press **Shift+Enter** in either field. Try cut, copy and paste with **Cmd** or **Ctrl** and **X**, **C** or **V**, then try the context menu. Both fields leave the selection and clipboard unchanged. You can still select and type. Press **Shift+Enter** again to restore the commands. Choose **Pause → Verify replay** to check the recorded edits without accessing the system clipboard.

`editShortCutsEnabled()` reads the current setting, including changes made earlier in this handler. Each run starts with clipboard commands enabled, as in Director 8 and later. When adapting a movie from an earlier version that expects them disabled, use `set editShortCutsEnabled to false` in `on startMovie`.

### Lock one field or a group

Place the same editable text member twice on Stage. Leave both sprites on the Cast default and attach this behavior to the first sprite. Play the film, type in the first field and press Enter. You can still type in the second field. Reset, then try Shift+Enter in the first field. This time both fields lock.

<!-- vn-script: lock-fields v4 -->
```text
on spriteKey
  if event.phase == "down" and event.key == "Enter" and fieldEditable(event.spriteId) then
    if event.shift then
      set editable of member to false
    else
      set editable of sprite to false
    end if
    stopEvent
  else
    pass
  end if
end
```

`fieldEditable(id)` returns `true` if the field allows typing when the handler starts. Read it again in a later event to see a change. A locked field keeps its text, formatting and selection. It cannot take field focus, but scripts can still update its text and selection.

Use `set editable of sprite to true` to unlock just the event sprite until its Score span ends or the film resets. Use `set editable of member to true` to change the default for every placement of that text member for the rest of the run. Both commands also accept a boolean variable or function result. Reset restores the saved settings.

### Copy a formatted headline

Open **New diagram → Studio examples → Print desk**. Select **HTML proof**. Review and allow **Print controls** in Inspector. Open **Window → Code**, choose **Movie** and allow **Masthead**. Choose **Preview Stage → Play**. The movie draws the sunrise at the top of the page. Click **HTML proof**, select *quiet* in **Draft** and type *busy*. Click **RTF proof**. The two versions now appear side by side. Each proof keeps the colors, the italic word and the underlined Harbour link at the time you clicked.

Both proofs use this sprite script. Set the **draft** parameter to the source text sprite and enable **useRTF** on just the second proof.

<!-- vn-script: print-desk v4 -->
```text
parameter draft as text
parameter useRTF as boolean

on spriteActivated
  if useRTF then
    set fieldRTF of sprite to fieldRTF(draft)
  else
    set fieldHTML of sprite to fieldHTML(draft)
  end if
end
```

**What the script copies.** `fieldHTML(id)` returns an HTML fragment and `fieldRTF(id)` returns an RTF document. Both read the field as it was when the handler started. The matching `set` command replaces the event sprite's text and inline attributes and moves the caret to the end. You can write to a read-only field. Other placements and the original in Cast stay unchanged. These functions never read your clipboard or open a file. Each encoded string must fit in 16,384 UTF-16 units, including markup.

**Move text by hand.** Select part of a Cast text or an editable Stage field. Copy or cut it, then paste into another. You can paste up to 64 UTF-16 units at once during playback. Each character passes through the destination's normal key handlers. If the script rejects a character, the next character keeps its own style. When the clipboard provides only plain text, the usual [selection rules](#select-and-replace-a-word) apply.

**Use a file.** Stop playback. Choose **Cast → Edit content → Text file…**. Export HTML or RTF, or choose **Replace from HTML or RTF…**. Import replaces the text in the draft. Check the preview before choosing **Save content**. This changes every sprite that uses this Cast text. For an earlier state after saving, use Undo.

Use UTF-8 HTML or RTF up to 1 MiB. Studio transfers text, line breaks, tabs, bold and italic, solid text color, size in whole pixels and internal link names. Source text can contain 16,384 UTF-16 units and up to 128 inline ranges. Matching formatting from the base text becomes explicit on transfer. The receiving sprite keeps its own alignment and background. Other editors may remove Studio link names. Web links keep their display text. Studio doesn't load images, run scripts, install fonts or reproduce page layout. Binary RTF data is unsupported.

### Reopen a locked title

In **New diagram → Studio examples → Proof sheet**, Draft and Proof share the same **Title** in Cast. Only Draft starts editable. Approve **Proof controls** and play. Click Proof to start typing there. Press **Enter** to lock that title. The other title stays editable. **Shift+Enter** locks both. Clicking a locked title runs `spriteActivated`, restores editing for that placement and puts the caret back where you left it.

<!-- vn-script: proof-sheet v4 -->
```text
on spriteActivated
  if fieldEditable(event.spriteId) == false then
    set editable of sprite to true
    set fieldFocus to event.spriteId
  end if
end

on spriteKey
  if event.phase == "down" and event.key == "Enter" then
    if event.shift then
      set editable of member to false
    else
      set editable of sprite to false
    end if
    stopEvent
  else
    pass
  end if
end
```

### Select and replace a word

Open **New diagram → Studio examples → Headline editor**. On **Headline**, review and allow **Swap word**. Choose **Preview Stage → Play**. The first Score span starts with *quiet* selected. Press Enter to replace it with *bright*. Press Enter again to switch back. Try typing your own word and pause to verify replay. The final word stays green even when the middle word changes length.

<!-- vn-script: swap-word v4 -->
```text
property lastWord as text = ""
property lastWeight as text = ""

on spriteEntered
  set fieldFocus to event.spriteId
  set fieldSelection of sprite to 2, 7
end

on spriteKey
  if event.phase == "down" and event.key == "Enter" then
    if event.repeat == false then
      local first as number = fieldStart(event.spriteId)
      set lastWord to selectedText(event.spriteId)
      set lastWeight to selectionStyle(event.spriteId, "fontWeight")
      if lastWord == "bright" then
        set selectedText of sprite to "quiet"
        set fieldSelection of sprite to first, first + 5
      else
        set selectedText of sprite to "bright"
        set fieldSelection of sprite to first, first + 6
      end if
    end if
    stopEvent
  else
    pass
  end if
end
```

**Work with ranges.** In `abcdefg`, offsets 2 and 5 select `cde`. The start counts from zero and the end is the first position after the selection. Use equal offsets to move the caret. For example, `set fieldSelection of sprite to 2, 2` followed by `set selectedText of sprite to "X"` inserts X before c. Replace a selection with `""` to delete it. Positions count UTF-16 units. The emoji in `a😀b` occupies offsets 1 through 3, so use 1 and 3 together.

**Read the selection.** `selectedText(id)` returns the selected string, or `""` at a caret. `selectionStyle(id, attribute)` reads `"fontWeight"`, `"fontStyle"`, `"fontSizePx"` or `"color"`. It returns text, including a number written as text for size and a lowercase hex color. A shared explicit value wins. Different values give `"mixed"` and an unspecified value gives `""`. This reads the saved character attributes and inline overrides. A theme can supply additional defaults on screen.

**Preserve formatting.** A replacement inherits the first selected character's styling and link name. At a caret, typing inherits the character on the left, or the first character at the start. Replacing the whole value with `set fieldText` clears inline styles and links and keeps the base style. All reads see the field as it was when the handler started. Changes run in order, so a replacement can use the selection set by the preceding command. To inspect the updated selection, read it in a later event.

**Choose the target.** The two write commands apply to the field that received the event. Setting a selection does not move keyboard focus. Use `set fieldFocus to event.spriteId` to give an editable field focus. Attach the example to a timed sprite so its `spriteEntered` handler runs when the Score span starts.

### Move a sprite along a rail

Choose **New diagram → Studio examples → Daylight slider**. In **Inspector → Behaviors**, review and allow the saved scripts on **Handle** and **Sun**. Select **Preview Stage** and **Play**. Drag the green handle beyond either end of the rail. The sun rises and falls, turning orange near the horizon. Focus the handle and use **Left** and **Right** to move by five percentage points. Hold **Shift** to move by one point. **Enter** or **Space** advances in quarter steps.

The first script belongs to **Handle**. Choose **Rail**, **Handle** and **Sun** for the three sprite parameters. Each is a required text parameter without a default. Studio saves the selected sprite ID, so renaming it is safe. The handle is 32 pixels wide. Subtracting 16 puts its center under your original grip. Resize **Rail** to change the travel distance.

<!-- vn-script: slide-handle v4 -->
```text
parameter rail as text
parameter handle as text
parameter sun as text
property grabOffset as number = 0

on spritePointer
  if event.phase == "down" and event.button == "primary" then
    set grabOffset to event.x - spriteX(handle) - 16
  end if
  if event.phase == "drag" and event.button == "primary" then
    local center as number = constrainH(rail, event.x - grabOffset)
    set x of sprite to center - 16
    local distance as number = center - spriteLeft(rail)
    local length as number = spriteRight(rail) - spriteLeft(rail)
    send "height" to sprite sun with round(distance * 100 / max(1, length))
  end if
end

on spriteKey
  if event.phase == "down" then
    local stride as number = 5
    if event.shift then
      set stride to 1
    end if
    local delta as number = 0
    if event.code == "ArrowLeft" then
      set delta to 0 - stride
    end if
    if event.code == "ArrowRight" then
      set delta to stride
    end if
    if delta != 0 then
      local length as number = spriteRight(rail) - spriteLeft(rail)
      local distance as number = spriteX(handle) + 16 - spriteLeft(rail)
      local level as number = max(0, min(100, round(distance * 100 / max(1, length)) + delta))
      set x of sprite to spriteLeft(rail) + round(level * length / 100) - 16
      send "height" to sprite sun with level
    end if
  end if
end

on spriteActivated
  if event.input != "pointer" and event.input != "touch" then
    local length as number = spriteRight(rail) - spriteLeft(rail)
    local distance as number = spriteX(handle) + 16 - spriteLeft(rail)
    local level as number = round(distance * 100 / max(1, length)) + 25
    if level > 100 then
      set level to 0
    end if
    set x of sprite to spriteLeft(rail) + round(level * length / 100) - 16
    send "height" to sprite sun with level
  end if
end
```

The script on **Sun** receives the height as a number from 0 to 100. Stage Y increases downwards, so subtracting the height lifts the sun.

<!-- vn-script: lift-sun v4 -->
```text
on spriteMessage
  if event.message == "height" and event.payloadType == "number" then
    set y of sprite to 132 - event.numberValue
    if event.numberValue < 30 then
      set color of sprite to "#ff8953"
    else
      set color of sprite to "#ffce62"
    end if
  end if
end
```

**Read the Stage.** `spriteX(rail)` and `spriteY(rail)` give the registration point. A bitmap or vector uses its shared Cast registration point unless that placement has its own pivot. The image center is the default. Other artwork uses its transformed top left unless you set a pivot. [Try both signal arms](/help/studio-templates/#signal-yard) to see how this works. `spriteLeft(rail)`, `spriteRight(rail)`, `spriteTop(rail)` and `spriteBottom(rail)` give the edges of the smallest horizontal rectangle enclosing all four transformed corners. Reads use rounded Stage pixels at the start of this handler. A later handler can see its changes. To reuse a new position within the same handler, keep it in a local variable.

**Limit movement.** `constrainH(rail, event.x)` returns a number between the left and right edges. Use `constrainV(rail, event.y)` for the vertical axis. These functions leave the artwork in place until you set its position. For a two-dimensional drag, use `set constraint of sprite to rail` on press, `set position of sprite to event.x, event.y` on drag and `clear constraint of sprite` on release or cancellation. The limit applies to the registration point on assignment and each move. Moving the rail alone does not tow the sprite.

**Check unexpected movement.** Use integer pixels from −1,000,000 to 1,000,000. The target must be active. A physics body, a position binding, a position track or a different script instance can already control movement. Open **Window → Behavior diagnostics → Trace** to see a conflict. Choose **Use event in trial** to inspect and vary the recorded bounds. A trial leaves the live film unchanged. Leaving the span or resetting the run clears its temporary movement.

### Move and resize a sprite with points and rectangles

Draw a rectangle and attach this version 4 script to its sprite. Press **Play**. Click the sprite to move it 12 pixels to the right. Hold **Shift** and click to grow it by 20 pixels horizontally and 10 vertically while keeping the top left fixed.

<!-- vn-script: move-and-resize v4 -->
```text
property nudge as point = point(12, 0)
on spritePointer
  if event.phase == "down" and event.button == "primary" then
    if event.shift then
      local area as rect = spriteRect(event.spriteId)
      set rect of sprite to rect(left(area), top(area), right(area) + 20, bottom(area) + 10)
    else
      set loc of sprite to spriteLoc(event.spriteId) + nudge
    end if
  end if
end
```

`spriteLoc(event.spriteId)` gives the registration point. `spriteRect(event.spriteId)` gives the horizontal and vertical bounds around the artwork, including perspective, flips, skew, rotation and scale. Both read the start of the handler. To measure a second sprite, bind a required text parameter to it and use `spriteRect(track)` or `spriteLoc(track)`.

| Task | Expression |
| --- | --- |
| Make a point | `point(30, 50)`. Use `locH(p)` for x and `locV(p)` for y. |
| Make a rectangle | `rect(10, 20, 70, 60)` takes left, top, right and bottom edges. You can also use `rect(point(10, 20), point(70, 60))`. This box is 60 pixels wide and 40 high. |
| Read edges and size | `left(area)`, `top(area)`, `right(area)`, `bottom(area)`, `width(area)` and `height(area)`. |
| Check containment | `inside(p, area)` includes the left and top edges and excludes the right and bottom. `inside(box, area)` checks whether the entire nonempty box fits. |
| Combine boxes | `intersect(a, b)` returns the overlap or `rect(0, 0, 0, 0)` if there is none. `union(a, b)` returns the smallest rectangle covering both nonempty regions. |
| Translate and scale | `offset(area, 12, -5)` shifts the box right and up. `map(p, source, target)` converts a point between two coordinate systems. Pass a rectangle to convert both corners. Give the source a positive width and height. |
| Show the value | `asText(p)` produces text such as `"point(30, 50)"`. It also accepts a rectangle. |

Add or subtract two points component by component. With an integer `n`, use `p + n`, `p - n`, `p * n` or `p / n` to change both coordinates. `n + p` and `n * p` work too. Division and mapping round to the nearest integer, with ties away from zero. Compare like values with `==` and `!=`.

Use `point` and `rect` for locals, properties, globals and function arguments or results. Initialize a property or global with literal coordinates. In a handler, use expressions to compute new values. The right edge must be at least the left edge, and the bottom at least the top. An empty rectangle can represent an empty intersection.

**Try a corner edit.** Draw a new rectangle and leave the rotation and pivot at their defaults. Drag the upper-left corner toward the center. `spriteLoc` follows that corner. The two adjacent corners still set the left and top bounds, so `spriteRect` stays the same. If you set a pivot, it stays fixed during this edit. Bitmap and vector registration points also stay fixed.

**Stage limits.** A sprite needs a positive width and height. Keep every assigned coordinate within ±1,000,000 pixels. Studio preserves rotation, scale, flips, skew and the relative positions of all four corners when fitting the requested bounds. At some angles a requested shape is impossible. A movement constraint can shift the registration point after resizing. Physics and bindings retain control of the properties they drive. Take [script control](#hold-a-sprite-while-the-score-advances) before resizing a sprite with position, rotation or scale keyframes.

## Navigate a presentation with the keyboard

Set up three Score frames numbered 0, 1 and 2. On each frame, show a different caption and add a **Wait** cue for a signal named `finish`. The presentation will wait on each page. In **Window → Code**, add this movie script. Review it, choose **Play** and focus Stage.

<!-- vn-script: key-slides v4 -->
```text
on movieKey
  if event.phase != "down" or event.repeat then pass
  case (the keyCode) of
    123: if event.frame > 0 then go to frame event.frame - 1
    124: if event.frame < 2 then go to frame event.frame + 1
    otherwise:
      case the key of
        "1", "r", "R": go to frame 0
        "2": go to frame 1
        "3": go to frame 2
        otherwise: put "Use the arrow keys or 1, 2, 3"
      end case
  end case
end
```

Press Right twice to reach the last caption. Right again keeps it on screen. Press Left to return one page, or **R** to return to the start. The first `if` ignores releases and automatic repeats. Codes 123 and 124 identify the left and right arrows. The second `case` checks the character when neither arrow matched. Press **Q** and open **Window → Message** to see the hint.

**Choose one branch.** Studio reads the expression after `case` once. It tries the labels in order and runs only the first matching branch. A comma lets several choices share one command. Put a single command after the colon or start the commands on the next line. End the last branch with `end case`. The optional `otherwise` runs when nothing matches. For symbols, write a label such as `#north:`. To write a comment, leave a space after the hash.

**Test different conditions.** Use `if` when the tests examine different values. To add clickable areas to the same presentation, paste this handler below the first one. This example uses a Stage 960 pixels wide.

<!-- vn-script: pointer-slides v4 -->
```text
on moviePointer
  if event.phase != "down" then pass
  if event.x < 320 then
    go to frame 0
  else if event.x < 640 then
    go to frame 1
  else
    go to frame 2
  end if
end
```

You can also put a short choice on one line, as in `if event.frame = 2 then put "End" else put "Next"`. The first `=` compares values. An assignment after `then` or `else` can change an existing variable. A name created inside one branch is local to that branch. To keep the result, initialize the variable before the choice.

## Repeat a command in Studio

Open **Window → Code**, add a movie script and open **Window → Message**. Review the script and press **Play**. The first loop counts down. The second visits odd channels and stops at channel 5. The last two loops add the scores and bring the total up to 12.

<!-- vn-script: repeat-steps v4 -->
```text
on startMovie
  repeat with step = 3 down to 1
    put step
  end repeat
  repeat with channel = 1 to 8
    if (channel mod 2) = 0 then next repeat
    if channel = 5 then exit repeat
    put "Channel" && channel
  end repeat
  total = 0
  repeat with points in [3, 5, 2]
    total = total + points
  end repeat
  repeat while total < 12
    total = total + 1
  end repeat
  put total
end
```

Look for `3`, `2`, `1`, `Channel 1`, `Channel 3` and `12`. Change `exit repeat` to `next repeat` to include channel 7.

| Form | How it works |
| --- | --- |
| `repeat 3` | Run the block three times. |
| `repeat with i = 1 to 3` | Count up by one, including 1 and 3. |
| `repeat with i = 3 down to 1` | Count down by one, including 3 and 1. |
| `repeat with item in items` | Visit each value in order. A property list gives you the values, including repeated entries. |
| `repeat while ready` | Check the condition before every pass. A false first test skips the block. |

**Stop or skip a pass.** Use `exit repeat` to leave the innermost loop. Use `next repeat` to skip the rest of the current pass. Both work on their own line or after `then` as shown above. Use `=` or `==` for equality inside an `if` or `repeat while` condition.

**Read the result.** A loop variable stays available until its surrounding block ends. After the example above, `put channel` in the same handler prints `5`. The interpreter reads the range or list once. Changing the list in the loop leaves the sequence of visits intact.

**Keep the movie responsive.** A loop can run up to 32 passes within the handler's 128 instructions. An early exit lets you search part of a larger range. The movie clock and input stay fixed during a handler. To wait for a click or one second to pass, use [Stage input and timers](#studio-timers-and-inactivity).

## Studio functions and collections

Choose **New diagram → Studio examples → Multiplication quiz** and open the **Score answers** script on **Result**. The two answer buttons send the text `"42"` or `"48"`. This script gives each answer a score, saves the answer by attempt number and compares the new score with the highest in the round.

<!-- vn-script: score-quiz v4 -->
```text
property scores as list of number = []
property answers as map of text = {}

function points(answer as text) as number
  local result as number = 0
  if answer == "42" then
    set result to 10
  end if
  return result
end function

on spriteMessage
  if count(scores) == 10 then
    set scores to []
    set answers to {}
  end if
  local scoreValue as number = points(event.message)
  set answers to put(answers, asText(count(scores) + 1), event.message)
  set scores to sorted(append(scores, scoreValue))
  if scoreValue == at(scores, count(scores)) and scoreValue > 0 then
    set color of sprite to "#167048"
  else
    set color of sprite to "#b3312c"
  end if
end
```

Declare a function before the first handler. Give each argument and the result a type. Every path must `return` a result of that type. A function can use its arguments, its own locals, built-ins, previously declared functions and itself. Pass event fields and properties as arguments. Keep changes to the sprite and its properties in the event handler. Press **Ctrl+Space** in the editor for suggestions.

For a single element type, use `list of` or `map of` followed by `number`, `decimal`, `text`, `boolean` or `symbol`. Map keys are text. For a mix of values or a list of named entries, [keep a player score](#keep-a-player-score). Initialize a list property with `[]` or a list of matching literals. Use `{}` for a map. Assign the result of a function to a variable or use a [list command](#change-a-list-and-keep-the-original) to update it. Existing copies keep their values. An attachment has its own properties and **Reset** starts it over.

| Task | Functions and rules |
| --- | --- |
| Keep a list | `append(items, value)` adds one entry. `sorted(items)` orders ascending. `at(items, 1)` reads the first entry. Check `count(items)` before indexing. |
| Look up a value | `put(table, key, value)` adds or replaces an entry. Use `has(table, key)` before `get(table, key)`. `keys(table)` returns a sorted list of keys. `count(table)` counts entries. |
| Format text | `concat(a, b)`, `lower(text)`, `upper(text)` and `asText(value)` return text. `count(text)` and `length(text)` count UTF-16 code units. Text sorts by UTF-16 code unit. |
| Read a formula | [Evaluate an expression in text](#evaluate-an-expression-in-text) with `value(text)`. Test an invalid result with `voidP`. |
| Calculate | Use `min(a, b)`, `max(a, b)`, `abs(value)` and `round(decimal)`. Try `sqrt(value)`, `power(base, exponent)`, `sin(angle)` and `cos(angle)` to [draw a dot on a circle](#draw-a-dot-on-a-circle). |
| Convert and test values | Use `float(value)`, `integer(value)` and `string(value)` to convert a value. Test its type with `floatP(value)` or `integerP(value)`. [Try these in a movie script](#measure-a-second-in-a-movie-script). |
| Draw a random number | `random(limit)` advances a shared sequence. `sample(seed, limit)` gives the same draw for the same two integers and leaves that sequence alone. [Repeat a die roll](#repeat-a-die-roll). |

Each collection allows up to 64 entries and 16,384 UTF-16 code units across keys, text and symbol names, including all nested entries. A function accepts up to 16 arguments. Expressions can nest 16 levels deep. A handler can make 32 calls including built-ins, with at most eight active user functions. Each `repeat` accepts 0–32 iterations. Statements, conditions, iterations, arithmetic operations, calls and entries copied by collection operations share the 128-instruction handler budget. A missing key, invalid position, division by zero or exceeded limit stops the handler and discards its pending effects and property changes.

### Sort stops on a sign

Use a symbol for a named choice such as `#Pier`. A symbol keeps its spelling when displayed. Equality, sorting and lookup ignore case, so `#Pier == #PIER` gives `true`. For text comparisons the usual text rules apply.

In Cast, create a text member reading **Next stop**. Place it on Stage at frame 0, select **Read-only** under **Playback editing** and add a **Wait for signal** cue named `finish` at frame 0. Attach this Studio v4 script to the text sprite. Review and allow the script, open **Window → Message**, then choose **Preview Stage → Play**.

<!-- vn-script: sort-stops v4 -->
```text
property stops as list of symbol = [#Pier, #Bay]
global nextStop as symbol = #Bay

function secondStop(route as list of symbol) as symbol
  return route.getAt(2)
end function

on spriteActivated
  if stops[1] == #Pier then
    sort stops
  else
    if stops.count == 2 then
      stops.add(#Lake)
    end if
  end if
  set nextStop to secondStop(stops)
  set fieldText of sprite to string(nextStop)
  put stops
  put nextStop
end
```

| Click the sign | What happens | Stage | Message |
| --- | --- | --- | --- |
| First click | `sort` puts Bay first and remembers the ordering for later clicks. | Pier | `[#Bay,#Pier]` then `#Pier` |
| Second click | `add` inserts Lake between Bay and Pier. | Lake | `[#Bay,#Lake,#Pier]` then `#Lake` |
| Further clicks | The list already has three stops, so the script leaves it alone. | Lake | The same two lines again |

The `stops` property belongs to this sprite attachment. The global `nextStop` can be read by another script that declares the same global with the same initial value. The function takes a list and returns one symbol. `put nextStop` prints the symbol with its `#`. `string(nextStop)` gives the sign its plain text.

| Try this in a handler | Result |
| --- | --- |
| `put symbol("Lake")` or `put "Lake".symbol` | `#Lake` |
| `put symbolP(#Lake)` or `put #Lake.symbolP` | `true` |
| `put stringP(#Lake)` | `false` |
| `put ilk(#Lake)` or `put #Lake.ilk` | `#symbol` |
| `put ilk([#Lake], #linearList)` | `true` |
| `put ilk(VOID)` | `#void` |

Start a symbol name with a letter or underscore, then use letters, numbers or underscores. The name can use up to 200 UTF-16 code units. For a label with spaces, use text. To turn a label like `"Lake"` into a symbol, leave out the `#` in the string passed to `symbol`.

### Read a symbol from a formula

In a new Studio v4 movie script, try this shorter way to create a route.

<!-- vn-script: read-stop v4 -->
```text
on startMovie
  route = []
  append route, #Bay
  route.addAt(2, "Pier".symbol)
  local label as symbol = value("route[2]")
  put label.symbolP
  put label.ilk
  put route.getPos(#PIER)
  put ilk(route, #linearList)
end
```

**Message** shows `true`, `#symbol`, `2` and `true`. The first insertion gives the new local `route` its type, `list of symbol`. This works with `route = []` or `route = list()` when the next statement inserts a value of a known type. Otherwise the empty list defaults to `list of number`. To start with a different type and add entries later, write an explicit declaration such as `local route as list of symbol = []`.

The formula reads the second stop with its symbol type intact. The search for `#PIER` finds `#Pier` at position 2.

### Change a list and keep the original

Attach this Studio v4 script to the movie. Review and allow it, open **Window → Message** and press **Play**.

<!-- vn-script: rank-bids v4 -->
```text
on startMovie
  local bids as list of number = list(12, 31, 12)
  local ranked as list of number = sorted(bids)
  ranked.deleteOne(12)
  ranked[1] = 18
  put bids
  put ranked
  put min(ranked) && max(ranked)
  put value("ranked[2]")
  put voidP(value("deleteAt ranked, 1"))
  put ranked.count
end
```

The first two lines show `[12,31,12]` and `[18,31]`. The function `sorted(bids)` returns a new list. The command `ranked.deleteOne(12)` removes just the first 12 from that copy. The next line replaces the remaining 12 with 18.

The next lines show `18 31` and `31`. The formula in `value` can read an entry. It cannot run the command `deleteAt`, so `voidP` prints `true` and the last line still shows `2`.

Use either `list(12, 31, 12)` or `[12, 31, 12]`. In a handler or function, `set bids to [12, 31, 12]` can introduce a local with an inferred type. Use an explicit type for a formula result, as in `local bids as list of number = value("[12,31]")`.

Positions start at **1**. In the following examples `items` is a list of numbers and `n` is a position.

| Task | Command | Equivalent form |
| --- | --- | --- |
| Add 9 at the end, or in order after sorting | `add items, 9` | `items.add(9)` |
| Always add 9 at the end | `append items, 9` | `items.append(9)` |
| Insert before the current entry | `addAt items, n, 9` | `items.addAt(n, 9)` |
| Replace an entry | `setAt items, n, 9` | `items[n] = 9` or `items.setAt(n, 9)` |
| Remove an entry at a position | `deleteAt items, n` | `items.deleteAt(n)` |
| Remove the first 9 if present | `deleteOne items, 9` | `items.deleteOne(9)` |
| Enable ordered insertion | `sort items` | `items.sort()` |

A command updates the named variable. For example, `append items, 9` changes `items`. The function `append(items, 9)` returns a new list, so you can keep both versions. `sort items` enables ordered insertion by `add`. `sorted(items)` returns an ordinary list in ascending order. `append`, `addAt` and `setAt` turn off ordered insertion. Deleting entries preserves the setting.

| What to read | Expressions |
| --- | --- |
| Count and entries | `items.count`, `count(items)`, `items[n]`, `getAt(items, n)`, `items.getLast()` |
| First matching position, or 0 if missing | `getPos(items, 9)`, `items.getOne(9)` |
| Where 9 would go after `sort items` | `findPosNear(items, 9)` gives the first position with a value at least 9, or the next position after the last entry. |
| Smallest and largest values in a list of numbers, decimals or text | `items.min()`, `max(items)` |
| Copy including the ordering setting | `duplicate(items)` or `items.duplicate()` |

`getLast`, `min` and `max` give `VOID` on an empty list. Reading or deleting a position outside the list stops the handler. Writing beyond the end with `setAt` or `addAt` fills intervening positions with zero, `false` or empty text according to the element type. A symbol list cannot have gaps.

### Keep a player score

A property list keeps related values together. For example, a player has a name, a score and a list of rounds. Use `propList` for the named entries. Use `list` for a sequence whose entries can have different types. Here the first round has a number and the second still has a text label.

Place a button on Stage at frame 0. Add a **Wait for signal** cue at frame 0 so you have time to click. Attach this Studio v4 script to the button. Review and allow it, open **Window → Message** and choose **Preview Stage → Play**.

<!-- vn-script: player-score v4 -->
```text
property player as propList = [#name:"Johan", #score:0, #rounds:[1,"two"]]

on spriteActivated
  player.score = player.score + 5
  player.rounds[1] = player.score
  put player
end
```

| Click | Message |
| --- | --- |
| First | `[#name:"Johan",#score:5,#rounds:[5,"two"]]` |
| Second | `[#name:"Johan",#score:10,#rounds:[10,"two"]]` |

`player.score`, `player[#score]` and `getProp(player, "SCORE")` read the same value. `player[2]` reads the value in the second position, which happens to be the score here. Positions start at **1**. Use brackets for names with spaces, like `player["home team"]`, and for names with a built-in meaning, like `player[#count]`. The expression `player.count` gives the number of entries.

Use `[:]` for an empty property list. To start an empty mixed list in a handler, write `local rounds as list = []`. Then you can use `append rounds, 10` followed by `append rounds, "pending"`. A declaration such as `local rounds as list of number = []` accepts only numbers.

### Keep two winners for the same medal

Property lists keep the order of the entries and allow repeated keys. Try a tie in a Studio v4 movie script. The first team corrects its score after you save a copy.

<!-- vn-script: medal-table v4 -->
```text
on startMovie
  local medals as propList = [:]
  addProp medals, #Gold, ["Blue", 42]
  medals.addProp(#Gold, ["Green", 42])
  local original as propList = duplicate(medals)
  medals["gold"][2] = 43
  put original
  put medals
  put medals.getPropAt(2)
  put value("medals[2][1]")
  put voidP(medals.getaProp(#Silver))
end
```

**Message** shows `[#Gold:["Blue",42],#Gold:["Green",42]]` and then `[#Gold:["Blue",43],#Gold:["Green",42]]`. The copy keeps the original scores. The last three lines show `#Gold`, `Green` and `true`. Key lookup ignores case and matches text and symbols by name. Reading or changing a key uses the first match. To reach the second winner, use `medals[2][1]` for the name and `medals[2][2]` for the score.

| Task | Example |
| --- | --- |
| Read an existing key | `medals.getProp(#Gold)` reads the first winner. A missing key stops the handler. |
| Check an optional key | `getaProp(medals, #Silver)` gives the value or `VOID`. `findPos(medals, #Silver)` gives the position or `VOID`, even when the stored value itself can be `VOID`. |
| Read by position | `getPropAt(medals, 2)` gives the key. `getAt(medals, 2)` gives the value. |
| Replace an existing entry | `setProp medals, #Gold, ["Blue", 43]` updates the first match. A missing key stops the handler. |
| Update or create | `setaProp medals, #Silver, ["Red", 40]` creates a silver entry if needed. |
| Always add an entry | `medals.addProp(#Gold, ["Yellow", 43])` adds another winner. |
| Remove an entry | `deleteProp medals, #Gold` removes the first match. A missing key leaves the list unchanged. |
| Sort by key | `sort medals` puts names in order. New entries go after any matching names. |

Each list can contain numbers, decimals, text, symbols, booleans, points, rectangles, dates, `VOID` and other lists. Use up to eight levels including the outer list. The whole structure shares the limit of 64 entries and 16,384 UTF-16 code units across text, keys and symbol names. In the player example the three named entries and two rounds count as five entries.

## Share code between scripts

Use a **Shared module** for a calculation that several scripts need. Use a **Parent script** when each object needs its own values. Both live in Cast. Only a script with an event handler takes an attachment.

In **Cast → New Cast script**, choose **Shared module** under **Script scope**. Name it **Points** and save this source.

<!-- vn-script: points-id v4 -->
```text
module
function points(n as number) as number
  return n * 2
end function
```

Create another Cast script named **Counter** and choose **Parent script**. Use **Shared script** to choose **Points**, enter `Points` as its module alias and click **Insert reference**. Studio inserts the saved ID in the `use` line. Keep that ID in place of the example's `points-id`.

<!-- vn-script: counter-id v4 -->
```text
parent
use "points-id" as Points
property total as number = 0

function bump(n as number) as number
  set total to total + Points.points(n)
  return total
end function
```

In **Window → Code**, choose **Movie** and **New Behavior**. Insert **Counter** twice, naming the instances `left` and `right`. Use the IDs inserted by the editor. Set an optional initial value in parentheses after the first ID.

<!-- vn-script: movie-id v4 -->
```text
instance left = new "counter-id"(total = 5)
instance right = new "counter-id"
property combined as number = 0

on movieStarted
  set combined to left.bump(1) + right.bump(2)
end
```

Choose **Save and attach → Review saved source**. Check all three scripts, choose **Allow reviewed sources** and enable the attachment. In **Window → Behavior diagnostics → Handler trial**, choose the movie script and run the trial. Look for `left.total` at 7, `right.total` at 4 and `combined` at 11. Each trial starts fresh. During playback, each attachment keeps its own values until Reset.

A module can use other modules. A parent method can also read and update its own properties. Declare imports before properties, globals, parameters and functions. Use at most 16 imports per script, counting a base parent. Write each alias once and call instance methods from event handlers. A parent instance can override scalar, `point` and `rect` properties with matching literal values. The attachment and its instances share the limit of 16 properties, including inherited properties. All calls share the handler's work limits.

Renaming a Cast script keeps its links intact. A changed source needs fresh review before playback. When copying a Cast collection, Studio includes referenced helpers, including complete references in drafts, and updates the IDs in the copied declarations. An offline Player contains only the saved scripts needed for its selected playback. It asks for approval separately.

## Extend a parent and share a counter

The two counters above keep separate totals. To count how often either one receives a call, extend **Counter** and store the number of calls in a shared variable.

In **Cast → New Cast script**, choose **Parent script** and name it **Tracked counter**. Start with `parent` on the first line. Choose **Counter** under **Base parent**. Keep the saved ID that Studio inserts in place of `counter-id`, add the rest of the code and save.

<!-- vn-script: tracked-id v4 -->
```text
parent extends "counter-id"
global hits as number = 0

function bump(n as number) as number
  set hits to hits + 1
  return ancestor.bump(n)
end function
```

The child inherits `total` and overrides `bump`. An override must keep the same number of arguments, their types in order and the result type. Each parent can extend one saved parent. Studio checks the chain for cycles. Inside the override, `ancestor.bump(n)` starts at the base parent and updates the current instance's own total.

In **Window → Code**, create a new **Movie** Behavior. Under **Shared script**, insert **Tracked counter** twice using **Instance name** `left` and `right`. Keep both inserted IDs in place of `tracked-id`.

<!-- vn-script: count-calls-id v4 -->
```text
instance left = new "tracked-id"
instance right = new "tracked-id"
global hits as number = 0
property observedHits as number = 0

on movieStarted
  call "bump", [left, right], 2
  call "bump", left, 3
  callAncestor "bump", right, 1
  set observedHits to hits
end
```

Choose **Save and attach**, review the saved scripts and enable the attachment. Open **Window → Behavior diagnostics → Handler trial** and run `movieStarted`. The original **Points** module doubles each input. The first call visits both counters. The last call goes straight to the base method, so it leaves `hits` unchanged.

| After the call | `left.total` | `right.total` | Shared `hits` |
| --- | --- | --- | --- |
| Both counters receive 2 | 4 | 4 | 2 |
| Left receives 3 | 10 | 4 | 3 |
| Right's base method receives 1 | 10 | 6 | 3 |

Check **Resulting properties** for `observedHits` at 3 and **Resulting globals** for `hits` at 3. Each trial starts from the declared values. To inspect playback, press **Play**, open **Window → Behavior diagnostics → Globals** and search for `hits`. The view shows values for the live or last run with its saved revision and tick.

### Choose how to call a method

Use `left.bump(1)` or `left.ancestor.bump(1)` in an expression when you need the returned value. The statements `call` and `callAncestor` discard it. Both accept a text expression for the method name and up to 16 arguments. Use a single instance name or write up to 16 instance names in brackets. Studio evaluates the name and arguments once and visits the receivers in the written order.

If a single receiver lacks the method, the handler fails. A bracketed list skips receivers that lack it. Even in a list, a matching method with the wrong argument count or types fails the handler. An evaluation error discards pending changes for the whole handler, including updates from earlier receivers. Check **Trace** for the call site and the failing script's location.

### Choose what to share

Use a property for each instance's private state. Use a global for information shared across attachments in one run. Declare each global at the top of every script that reads or writes it, using the same case, type and initial value. Conflicting declarations prevent playback. Handlers and parent methods can use globals. Modules stay stateless.

One run can share 16 distinct global names. Initialize `number`, `decimal`, `text`, `boolean` or `symbol` with a literal. For example, a sprite or parent script can keep its own distance with `property distance as decimal = 0.0` and share a speed with `global speed as decimal = 1.5`. For geometry use `point(0, 0)` or `rect(0, 0, 10, 10)`. Start a typed list with `[]` or matching literals such as `[#Bay, #Pier]`. For a [mixed list or property list](#keep-a-player-score), try `global rounds as list = [1, "pending"]` or `global players as propList = [:]`. Use `{}` for a map.

A fresh run or **Reset** starts from the declared values. Use `clearGlobals` on its own line in a handler or parent method to restore **all** globals during playback. Private properties keep their current values.

If you're coming from Director, Lingo could share globals across movies and `clearGlobals` set them to `VOID`. Studio limits globals to the current run and restores their typed defaults. Select a saved base with `parent extends` instead of assigning an ancestor at runtime. Use a quoted method name such as `"bump"` in a `call` statement. Studio v4 supports [symbols](#sort-stops-on-a-sign) such as `#bump` in expressions.

## Studio property ownership

**Inspector → Rendered properties** shows the projected values and their sources. Static values are the authored starting point. Physics owns linked geometry during a run. A saved animation track reserves its property in the active span unless a [script takes control of the channel](#hold-a-sprite-while-the-score-advances). A presentation binding reserves its property across the sprite's spans. Painting an exited sprite from `spriteExited` records a conflict in the trace. The project allows one binding per sprite property and rejects a binding on a property already animated or owned by its linked body. Retarget the binding, remove the competing track or change the value at its controlling source. A valid binding maps the live model or body value into a visual range. If the bound value is temporarily unavailable, Studio shows the sprite's authored value. [Bind a sprite to a model value](/help/studio-recipes/#bind-a-sprite-to-a-model-value)

## Studio clocks and replay

| Control | What happens |
| --- | --- |
| **Pause** | Stops the model clock, physics and live Score together at an ordered boundary. |
| **Hold Score** | Holds automatic frame advances. Queues and bodies keep moving, and matching signals can still arrive. |
| **Goto** and **Loop** | Move the Score cursor. Skipped frames run no cues. Entering the destination runs its cues and leaves the current model, body state and instance counters in place. |
| **Preview frame** | Samples the chosen authored frame with a frozen live snapshot, when one exists. Scrubbing skips handler dispatch. **Return to live Score** restores the paused live cursor. |
| **Start from preview** | Starts a new run at the confirmed Score frame. Model and physics initialize at tick zero using the chosen scenarios. The destination arrival dispatches on Play. |
| **Verify replay** | Rebuilds the paused or completed boundary from the exact capture and recorded inputs. A successful verification preserves that boundary for a later Play. |
| **Reset** | Returns to the captured inputs, initial model and body state, and initial Score position. Use **Stop run** followed by **Play** to capture a newer saved revision. |

Hold Score in the checkout recipe and watch the waiting queue drain. Pause stops the queue and the frame together. A colored sprite or an illustrative animation is part of the presentation. Check the published Work metric or physics values for the calculated result. [Try the queue hold](/help/studio-recipes/#hold-score-until-a-queue-condition)

## Print values with put

Choose **Window → Message** and keep the window beside Code or Stage. In Studio v4, attach this script to a frame in Score. Run the movie and watch that frame print two lines.

<!-- vn-script: print-frame v4 -->
```text
on frameEntered
  put "Arrived"
  put event.frame
end
```

You can use `put` in a movie, scene, Cast, sprite or frame handler and inside a function. **Message** shows the script, event, frame, visit, tick and source location. For a function call, it also shows the function name and the source module when available. To [edit text](#read-and-edit-text-chunks), add a destination after `into`, `before` or `after`. The function `put(map, key, value)` returns a new map.

### Inspect globals and locals

If a calculation looks wrong, put `showLocals` inside the function and again in the handler that calls it. Add `showGlobals` to see the values shared across the movie. Each command goes on its own line.

Try this Studio v4 movie script in a new movie. Review and allow the script, open **Window → Message** and press **Play**.

<!-- vn-script: show-variables v4 -->
```text
global score as number = 5

function points(visit as number) as number
  set answer to visit * 5
  showLocals
  return answer
end function

on startMovie
  set total to score + points(3)
  showLocals
  showGlobals
end
```

| Message | Where the value came from |
| --- | --- |
| `visit = 3` | The argument passed to `points` |
| `answer = 15` | The function’s local calculation |
| `total = 20` | The handler’s local sum after the function returned |
| `score = 5` | The shared score, which the calculation left unchanged |

Inside a function, `showLocals` lists the arguments first and then the visible local variables in declaration order. After the function returns, the handler sees only its own locals. To inspect an event field, attachment parameter or instance property, use `put` with its name, for example `put event.frame`.

During playback, `showGlobals` includes globals declared by other active scripts. An empty scope prints no lines. Each variable uses one **Put** row and counts toward the same output limit as `put`.

### Step through a script

Use **Window → Message → Debug** to see how a value changes while your movie is running. Try the [points example](#inspect-globals-and-locals) above. Save and review the movie script, allow it to run, then follow these steps.

1. Choose the script in **Debug script**. Click line **10**, `set total to score + points(3)`, then press **Play**. Studio stops **before** the assignment. The global `score` is 5. There is no `total` yet.
2. Choose **Step into**. The first statement of `points` is on line 4. In **Watch**, type `visit * 5` and press **Enter**. It shows 15. Use **Call stack** to inspect the line that called the function, then select `points` again.
3. Choose **Step over** to execute line 4. **Locals** now includes `answer = 15`. **Step out** returns to the handler and stops on line 11 with `total = 20`.
4. Choose **Continue** to run to the next breakpoint or the end of playback. Switch to **Run log** to see the four printed values.

Click an executable line again to remove its breakpoint. **Clear breakpoints** removes them all and leaves the current stop available for inspection. **Cancel debugging** clears breakpoints and resumes playback. **Reset** discards unfinished work and keeps your breakpoints for another run. Use **Stop run** to end playback. A breakpoint inside a call can interrupt **Step over** or **Step out**.

**What you see at a stop.** Debug shows the exact source captured at Play, including a shared script called by another handler. Switch **Call stack** to inspect a caller. **Show active statement** returns to the innermost call. Stage, Score and Run log keep their last published values until the pending changes finish. Use the frame, visit and tick shown in Debug to tell repeated visits apart. A breakpoint stays with that exact script text. If you edit the script, start a new run and set a breakpoint on the new text.

**Watch a value.** Select the eye next to a variable or enter a name such as `event.frame`, `global.score` or `local.total`. Expressions such as `visit * 5` use the selected call's values and the restricted [formula language](#evaluate-an-expression-in-text). An unavailable variable or invalid expression affects only that watch. A watch cannot run a command, call your script or poll a device. For a clock or device reading, assign it to a local in the script and stop on the following line.

Up to 64 breakpoints and 16 watches of 256 characters each stay in the open document session. They are private to the editor. Exported HTML and ZIP Players contain no debugger session. Continuing a long run may take a moment while Studio reconstructs its history. After the replay history limit, reset the run to use breakpoints again.

### Trace three visits to one frame

Use this example to see why a line runs more than once. Start with a Studio movie that has at least two frames. Place a Cast member named **Title** at frame 0. Leave frame 0 free of wait cues. Add a **Wait for signal** cue at frame 1 so the movie pauses there.

Attach this Studio v4 script to the movie. It asks for the name of each Cast member the first time it appears, along with the frame and movie name.

<!-- vn-script: trace-loads v4 -->
```text
on startMovie
  the traceLoad = 2
end
```

Attach the following script to **frame 0**. Review and allow both scripts, open **Window → Message** and start a fresh run.

<!-- vn-script: trace-visits v4 -->
```text
function points(visit as number) as number
  put visit
  return visit * 5
end function

on frameEntered
  the traceLogFile = "Run.txt"
  the trace = TRUE
  put points(event.arrivalOrdinal)
  the trace = FALSE
  the traceLogFile = EMPTY
end

on exitFrame
  if event.arrivalOrdinal < 3 then
    go to the frame
  end if
end
```

Look for **Cast load** with `Title`, frame 0 and the movie name. Then find **Frame 0 · Visit 1**. The first visit produces six lines from the frame script.

| Row | Text | What happened |
| --- | --- | --- |
| Trace | `put points(event.arrivalOrdinal)` | The handler starts evaluating its expression. |
| Trace | `put visit` | The function starts printing its argument. |
| Put | `1` | The argument is the first visit number. |
| Trace | `return visit * 5` | The function calculates five points per visit. |
| Put | `5` | The handler prints the returned value. |
| Trace | `the trace = FALSE` | Tracing stops after this line. |

On the first two exits, `go to the frame` sends the playhead back to frame 0. Look for **Visit 2** with values `2` and `10`, then **Visit 3** with `3` and `15`. The third exit lets the movie advance to frame 1. **Title** produces just one load entry for the run.

**Trace** shows each executed statement just before it runs. The same line can appear again on another visit or loop iteration. Skipped branches, standalone comments and block endings produce no rows. The trace settings apply across the movie. A new run or reset starts with statement tracing off, load level 0 and an empty log name.

**Cast load** is independent of statement tracing. Use `the traceLoad = 1` for names alone or `the traceLoad = 0` to switch it off. Level 2 adds the current frame and the movie name captured at startup. Studio counts the first placement of each authored Cast member, including untimed sprites at startup and members placed by a script. Turn on load tracing in `startMovie` to catch the first placements. Later visits never repeat an earlier load. The browser has no disk offsets to display.

### Save a named trace log

In **Message**, select **Run.txt** under **Trace log** and click **Save trace log**. You get a local text file containing the retained entries labeled `Run.txt`. The **Title** load happened before that label was set. Use **Copy messages** or **Save message log** to include all visible entries.

`the traceLogFile` gives new rows a label. A script cannot choose a disk location or start a download. Use a name of up to 128 UTF-16 code units without control characters such as tabs or line breaks. Assign `EMPTY` to stop labeling new entries. The earlier ones stay available until cleared or removed. Review the log before sharing it because it can contain script source and text entered by viewers.

The window keeps the latest 128 entries. **Clear messages** clears the view. A new run or reset starts a new log. Each handler, including all its function calls, can print 32 values and trace 32 statements. The 32 printed values include lines from `showLocals` and `showGlobals`. Each group allows 1,024 UTF-16 code units per entry and 4,096 in total. A notice identifies shortened output or removed entries. A failed evaluation publishes no partial output.

Open **Window → Behavior diagnostics → Trace** to inspect the event behind a visit. Choose **Use event in trial**, then expand **Trace settings at handler entry** to change tracing for that trial. **Handler trial** displays its own output separately and omits Cast loads. The standalone Player keeps the same trace settings and entries internally. Viewers never see the Message window.

### Try a command in Message

Open **Window → Message → Console**. Enter `2 + 3` and press **Enter** to see `5`. For a calculation that uses several lines, type **Shift+Enter** between lines or paste this block. Press **Enter** or choose **Run command**.

<!-- vn-console: laps v4 -->
```text
set laps to 2
set distance = float(7) / 2
put laps * distance
```

In Studio v4 you can write `set laps to 2`, `set laps = 2` or `laps = 2`. The first assignment creates a local in the current block and infers its type. In the console you can reuse top-level variables in later commands. Dedicated commands such as `set timeout to 100 ms` keep their usual meaning. If an imported script uses a global called `laps`, declare the same global to share it. Use `local laps as number = 2` in your handler to keep a separate count.

Try `(3 - laps) * distance` as a separate command. One lap remains, so the result is 3.5. A single expression prints its value automatically. Use `put` to print from a longer block. Type the body of a Studio v4 movie handler here. Use **Code** to define a handler, function or import.

- **Inspect a movie.** Pause playback. Enter `showGlobals` to see the movie's globals followed by your console variables. Enter `the frame`, `event.arrivalOrdinal` or `the time` to check the current frame, visit and movie clock. A movie global is read-only and takes precedence over a console variable with the same name until the run closes. Use [`showLocals` in a script](#inspect-globals-and-locals) to inspect a function or handler while it executes.
- **Test a change.** Try `the floatPrecision = 1`, then `put distance`. Settings and assignments made here stay in the local console. Stage and Score actions appear as **Preview only**. Switch to **Run log** to see the movie's own output or download a trace. Console entries stay out of those files and replay.
- **Edit a command.** Press **↑** or **↓** in a single-line prompt to recall one-line commands. Click a command in the history to edit a block. After an error, the prompt keeps your text and points to the reported line and column. The command leaves earlier variables and settings intact.
- **Start over.** **Clear console history** keeps your variables. `clearGlobals` clears the console variables. **Reset console** clears the variables, preferences, draft and history. Starting or stopping playback preserves this session. Switching documents starts a fresh one.

The console retains up to 50 submissions in memory. A command can contain up to 4,096 UTF-16 code units. The 16 console variables share 64 KiB of serialized storage. The console runs locally in the editor. Its history stays out of saved projects, Player downloads and the REST and MCP interfaces.

### Measure a second in a movie script

Open **Window → Message**. In **Code**, attach this Studio v4 script to the movie. Review and allow the script, then press **Play**. Choose a movie that runs for more than a second.

<!-- vn-script: measure-second v4 -->
```text
on startMovie
  put the frame
  put the time
  put the long date
  local half as decimal = float(7) / 2
  put concat("Half of 7 = ", string(half))
  put integer(half)
  put floatP(half)
  put integerP(half)
  start timer "check" after 1000 ms
end

on timer
  if event.timerName == "check" then
    put the ticks
    put the milliseconds
    put the timer
    startTimer
    put the timer
  end if
end
```

The first three lines in **Message** show the starting Score frame, local time and date. With compact decimal formatting, the next lines are `Half of 7 = 3.5`, `4`, `true` and `false`. After one second the four readings are `60`, `1000`, `60` and `0`.

| Read | What you get |
| --- | --- |
| `the frame` | The Score frame for this event. A jump can change the frame while elapsed time keeps increasing. |
| `the ticks` and `the milliseconds` | Whole sixtieths of a second and whole milliseconds since the run began. One second is 60 Director ticks, 1,000 milliseconds or 3,000 Studio ticks in `event.tick`. |
| `the timer` | Whole sixtieths of a second since the run began or the latest `startTimer`, whichever came later. |
| `the systemDate` | A [calendar date](#count-days-between-dates) with local seconds since midnight. |
| `the time` and `the date` | Localized text in short form. You can specify `short`, `long`, `abbreviated`, `abbrev` or `abbr` before either word. Try `the long time` for seconds and `the abbr date` for a shorter weekday and month. Abbreviated time uses the short format. |

Studio and Player capture the starting instant, locale and time zone when playback begins. The simulation clock advances the date and time. **Pause** freezes the clock, **Hold Score** lets it run and replay uses the original capture. Classic Director measured `the ticks` and `the milliseconds` from computer startup. Studio starts both at zero for each run.

`startTimer` resets `the timer` for every script in this run. It also restarts the counters for `lastClickTicks()`, `lastRollTicks()`, `lastKeyTicks()` and `lastEventTicks()`. These count in Studio ticks. [Named timers](#studio-timers-and-inactivity) such as `"check"` keep their schedules.

### Count days between dates

Use **Window → Message → Console** to try `put date(20240301) - date("20240228")`. The answer is `2`. February 2024 had 29 days. Change both years to 2023 and you get `1`.

For a return ticket, attach this script to the movie and start playback. Open **Window → Message → Run log** to see the outbound and return dates and the length of the trip.

<!-- vn-script: return-ticket v4 -->
```text
on startMovie
  set departure to date(2024, 2, 28)
  set arrival to departure + 2
  put departure
  put arrival
  put arrival - departure
  put arrival.month
end
```

The four lines show `date( 2024, 2, 28 )`, `date( 2024, 3, 1 )`, `2` and `3`. Try replacing `date(2024, 2, 28)` with `the systemDate` to leave today. Set a breakpoint on the first `put` in **Message → Debug** and watch `arrival - departure`.

- **Create a date.** `date(19980618)`, `date("19980618")` and `date(1998, 6, 18)` all mean June 18, 1998. Use eight digits for the compact forms. A string keeps leading zeroes for years below 1000.
- **Read the clock.** `the date` gives localized text. `the systemDate` gives a calendar day with `.year`, `.month`, `.day` and `.seconds`. Seconds count from local midnight. `put ilk(the systemDate, #date)` prints `true`.
- **Edit a copy.** After `d = date(20240228)`, try `d.day = 29` and `set d.seconds to 3600`. A constructed date has `VOID` seconds until assigned. Use `voidP(d.seconds)` to check. Print `d.seconds` separately to see the time. Changing a variable leaves the run clock untouched.
- **Calculate a stay.** Add or subtract whole days. Shifts preserve the assigned seconds. Comparisons and subtraction use the calendar day, even across a daylight saving change.
- **Check input.** Studio accepts real Gregorian dates in years 1–9999. A script stops on an impossible date such as February 29, 2023. For an expression typed by a viewer, `voidP(value("date(20230229)"))` returns `true`.

### Convert numbers and test their types

In classic Director, `7 / 2` gave the integer `3`. Studio v4 returns the decimal `3.5` for both `7 / 2` and `float(7) / 2`. A whole result such as `14 / 2` still has type `decimal`.

| Expression | Result |
| --- | --- |
| `float("7.5")` | A decimal. Both `float` and `integer` accept numbers, decimals and complete numeric text. |
| `integer(-2.5)` | `-3`. This rounds to the nearest integer with ties away from zero. The existing `round(-2.5)` gives `-2` because ties go toward positive infinity. |
| `floatP(7.0)` and `integerP(7.0)` | `true` and `false`. These check the expression's type. For `7` the results reverse. For `"7"` both give `false`. |
| `string(value)` | For a symbol, the name without `#`. For other values, the text you would see with `put`, including points, rectangles, dates, lists and maps. |

Use a decimal point in numeric text. Leading and trailing spaces, a sign and an exponent are allowed. For `float` and `integer`, empty text, trailing units such as `"7 kg"` and values outside the supported range cause a diagnostic and discard that handler's pending output and changes.

### Evaluate an expression in text

Use `value(text)` to calculate a formula or read a list stored as text. Attach this Studio v4 script to the movie. Review and allow the source, open **Window → Message** and press **Play**.

<!-- vn-script: read-expression v4 -->
```text
on startMovie
  the floatPrecision = 4
  local units as number = 3
  local formula as text = "units + 2 * 4"
  put value(formula)
  put value("the sqrt of" && "2.0")
  put value("penny")
  put voidP(value("penny"))
  put value("7 trailing") == VOID
  local names as text = "[" & QUOTE & "cat" & QUOTE & "," & SPACE & QUOTE & "dog" & QUOTE & "]"
  local pets as list of text = value(names)
  put pets
  if listP(pets) and stringP(at(pets, 1)) then
    put at(pets, 1) & TAB & length(at(pets, 1))
  end if
  put [1, 2, 3]
end
```

The first two lines show `11` and `1.4142`. The formula can read the local variable `units`. The `&&` operator inserts one space to form `the sqrt of 2.0`. Use `&` to join values directly.

The next three lines are `VOID`, `true` and `true`. Test for a missing result with `voidP` or `== VOID`. Quoted `"VOID"` is text. Studio requires one complete expression, so `7 trailing` gives `VOID`. Classic Director could keep the valid part before a syntax error.

The script builds the text `["cat", "dog"]` and reads it as a list. **Message** shows `["cat","dog"]`, then `cat` and its length `3` separated by a tab, then `[1,2,3]`. You can write a list directly in a script or read it from text. A typed list holds up to 64 integers, decimals, text values, booleans or [symbols](#sort-stops-on-a-sign) of one type. You can also use [mixed lists and property lists](#keep-a-player-score). For an empty list, supply a type or [insert the first entry immediately](#read-a-symbol-from-a-formula).

| Expression | Meaning |
| --- | --- |
| `QUOTE`, `SPACE`, `EMPTY` | A double quote, one space and an empty string. |
| `TAB`, `RETURN` | A horizontal tab and a line feed (LF). |
| `TRUE`, `FALSE` | The boolean values `true` and `false`. |
| `stringP(x)`, `listP(x)` | Test for text or a list. Studio's `listP` also returns true for maps, points and rectangles. |
| `length(text)` | Count UTF-16 code units. For example, `length("cat")` gives `3`. |

The expression can use variables and event fields visible at the call, read Studio clocks and use built-in math, text, list and geometry functions. Keep it on a single line. Statements, custom function calls, host operations and another `value` call inside the text give `VOID`. To [read a Stage field](#calculate-a-result-from-a-field), let the script read its contents first.

All `value` calls in a handler share a limit of 16,384 UTF-16 code units of input. Each expression uses one instruction for every four tokens or part thereof, plus the usual cost of the call and calculation. Exceeding a [running limit](#running-limits-and-diagnostics) stops the handler with a diagnostic.

### Read and edit text chunks

A chunk is a character, word, item or line of text. Use chunks to change one scene title in a list. Attach this Studio v4 script to the movie, review and allow it, open **Window → Message** and press **Play**.

<!-- vn-script: edit-titles v4 -->
```text
on startMovie
  local saved as text = the itemDelimiter
  set the itemDelimiter to "|"
  put "Intro|Lake Walk|Credits" into titles
  put the number of items in titles
  put "River" into word 1 of item 2 of titles
  put "Evening " before item 2 of titles
  put "!" after item 2 of titles
  put titles.item[2]
  put value("the last item of titles")
  the itemDelimiter = saved
end
```

**Message** shows `3`, `Evening River Walk!` and `Credits`. The first `put … into` creates a text variable named `titles` for this block. The next edit replaces just the word `Lake`. The space at the end of `"Evening "` separates the new word from `River`. Only the three statements without a destination print a message.

The separator starts as a comma and applies to the whole movie. The script saves it, uses a vertical bar and restores the previous value. Choose one Unicode character. For tab-separated data, use `set the itemDelimiter to TAB`.

| What you want | Expression |
| --- | --- |
| Characters 2 through 4 | `char 2 to 4 of title`, `title.char[2..4]` or `chars(title, 2, 4)` |
| First word in the second item | `word 1 of item 2 of titles` or `titles.item[2].word[1]` |
| Last line | `the last line of notes` |
| Number of words | `the number of words in title` or `title.word.count` |
| First matching position | `offset("fe", "Café")` gives `3`. A missing match gives `0`. |

Positions start at 1 and include both ends. Try any of `char`, `word`, `item` or `line` in a range. A read past the last chunk gives empty text. A range that extends past the end stops at the last chunk. Words are separated by whitespace. Lines follow explicit line breaks. Consecutive separators leave empty items.

Studio counts Unicode code points for `char` and `offset`. For example, `"A😀B".char.count` gives `3`. The expression `"A😀B".length` gives `4` because `length` counts UTF-16 code units.

For a sign that changes when clicked, place a text sprite reading `Café Luna` on Stage. In Inspector, set **Playback editing** to **Read-only**. Attach this script to the sprite. Review and allow it, then choose **Preview Stage → Play** and click the sign.

<!-- vn-script: open-sign v4 -->
```text
on spriteActivated
  if fieldText(event.spriteId) starts "cafe " then
    put "Open " before fieldText(event.spriteId)
    put "!" after fieldText(event.spriteId)
  end if
end
```

The sign now says `Open Café Luna!`. A second click leaves it alone because it starts with `Open`. As in Director on Macintosh, the operators `starts` and `contains` and the text function `offset` ignore case and accents. For an exact match within a string, use `contains("Café", "cafe")`, which returns `false`.

Use `fieldText(event.spriteId)` as a destination only for the current sprite's field. Insertions inherit the style and link name of the character on the left, or the first character at the start. Replacing a chunk inherits the first replaced character's style and link name.

### Delete a word and keep a link

In Cast, create a text member containing `Draft View map`. Select `View` and choose **Italic selection**. Select `map`, choose **Bold selection** and enter `Route` in **Link name**. Save the member and place it on Stage at frame 0. In Inspector, set **Playback editing** to **Read-only**. Add a **Wait for signal** cue at frame 0 with the signal name `finish` to keep the sign on screen.

Attach this Studio v4 script to the sprite. Review and allow it, then choose **Preview Stage → Play** and click the sign.

<!-- vn-script: publish-sign v4 -->
```text
on spriteActivated
  if fieldText(event.spriteId) starts "Draft " then
    delete word 1 of fieldText(event.spriteId)
    put "directions" into word 2 of fieldText(event.spriteId)
  end if
end
```

The first edit removes `Draft` and its following space. The second edit uses the updated text, so word 2 is now `map`. The sign reads *View* **directions**. The first word stays italic and the new word stays bold and underlined. Its internal link name is still `Route`. You can [read that name at a point](#find-a-link-at-a-fixed-point). A second click leaves the published sign unchanged.

Use `delete` on a chunk of a text variable or field. With the default comma separator and `red,green,blue` in `colors`, `delete colors.item[2]` gives `red,blue`. Starting from the same text, `put EMPTY into colors.item[2]` gives `red,,blue`, keeping the empty slot.

- Deleting a character removes only that character. Deleting a word also removes adjacent spaces or tabs on the right, or on the left if none follow. Adjacent line breaks stay in place.
- Deleting an item or line removes one following separator, or the preceding separator for the final item or line. Deleting a missing chunk does nothing.
- Field edits with `put` and `delete` move the caret to the end of the field. To leave it just after the inserted text, [replace the selection](#select-and-replace-a-word).

Replacing the entire field with `put "New sign" into fieldText(event.spriteId)` or `set fieldText of sprite to "New sign"` clears inline formatting and links. The base style stays in place.

### Choose how many decimal places to show

Attach this Studio v4 script to a new movie. Open **Window → Message**, review and allow the script, then press **Play**. The script calculates one square root, shows it at several precisions and restores the original setting.

<!-- vn-script: decimal-places v4 -->
```text
on startMovie
  local previous as number = the floatPrecision
  local root as decimal = sqrt(3.0)
  put previous
  put root
  the floatPrecision = 3
  put 7
  put 7.0
  put string(root)
  local values as list of decimal = []
  put append(values, 2.5)
  local labels as map of decimal = {}
  put string(put(labels, "x", 7.0))
  set the floatPrecision to 0
  put asText(root)
  set the floatPrecision to -3
  put (2.5).string
  the floatPrecision = 8
  put root
  set the floatPrecision to previous
end
```

| Setting | Lines in Message | Why |
| --- | --- | --- |
| Initial | `4`, `1.7321` | The first line shows the movie's precision. The second shows the root to four decimal places. |
| `3` | `7`, `7.000`, `1.732`, `[2.500]`, `{"x":7.000}` | Integers keep their usual form. Decimals display exactly three places, including entries in a list or map. |
| `0` | `2` | Round to the nearest whole number for display. |
| `-3` | `2.5` | Round to at most three places and drop trailing zeros. |
| `8` | `1.73205081` | The original root still has its precision. Calculations use the stored value. |

Any Studio event handler can set `the floatPrecision` to an integer from −15 through 15. Scripts share the setting for the run. It affects decimal text in `put`, `string(value)`, `value.string` and `asText(value)`. Use `put` or `string` for lists and maps.

If an active script or an imported script uses `the floatPrecision`, the movie starts each run at four decimal places. Movies that never use the property keep compact formatting, so `put 7.0` still prints `7`.

### Draw a dot on a circle

Attach this Studio v4 script to frame 7 in **Score**. Open **Window → Message**, review and allow the script, then press **Play**. The script draws a blue dot 40 pixels above the center point (100, 100).

<!-- vn-script: circle-dot v4 -->
```text
on frameEntered
  local turn as number = event.frame mod 4
  local angle as decimal = turn.float * PI / 2
  local dx as number = integer(40 * cos(angle))
  local dy as number = integer(40 * sin(angle))
  draw ellipse "dot" at 94 + dx, 94 + dy size 12, 12 color "#2279bc"
  put event.frame.integerP
  put turn
  put (power(dx, 2) + power(dy, 2)).sqrt
end
```

**Message** shows `true`, `3` and `40`. The frame is an integer, `7 mod 4` gives three quarter turns and the square root gives the distance from the center. Try attaching the same script to frames 4, 5 and 6. The dot moves clockwise from right to bottom to left, then reaches the top at frame 7. The drawing command places the top left of a 12-pixel box, so the script subtracts the dot's 6-pixel radius from 100.

Use `PI` for π. One full turn is `2 * PI` radians. For a square root, write `sqrt(x)`, `the sqrt of x` or `x.sqrt`. Put parentheses around a calculation before the dot, as in `(x * x + y * y).sqrt`. The dot calls the built-in directly, even if your script defines a function with the same name.

<!-- vn-registry: studio-numeric-suffixes -->
| Short form | What it does |
| --- | --- |
| `x.abs` | Return the absolute value with the same numeric type. |
| `x.atan` | Return the angle in radians whose tangent is `x`. |
| `x.cos` | Take the cosine of an angle in radians. |
| `x.exp` | Raise e to the power `x`. Use `power(base, exponent)` for a different base. |
| `x.float` | Convert to a decimal. |
| `x.floatP` | Check for a decimal. |
| `x.integer` | Round to the nearest integer, with ties away from zero. |
| `x.integerP` | Check for an integer. |
| `x.log` | Take the natural logarithm of a positive value. |
| `x.sin` | Take the sine of an angle in radians. |
| `x.sqrt` | Round the root for an integer, as in `sqrt(3)` → `2`. Use `sqrt(3.0)` for a decimal root around 1.732. A negative input gives zero of the same type. |
| `x.string` | Return the text shown by `put`. |
| `x.tan` | Take the tangent of an angle in radians. |

`power`, the trigonometric functions, `log` and `exp` accept integers and decimals and return decimals. For a negative base use a whole exponent. Zero raised to a negative exponent and results outside the finite range cause a diagnostic. The distance appears as `40` in compact format or `40.0000` with [four decimal places](#choose-how-many-decimal-places-to-show).

Studio evaluates these operators from the top row down. Use parentheses to change the order.

<!-- vn-registry: studio-precedence -->
| Operators | Studio v4 rules |
| --- | --- |
| `*`, `/`, `%`, `mod` | Multiplication, division and remainder. Numeric division always returns a decimal. Use `%` for two integers or two decimals. `mod` takes integers only. The remainder follows the sign of the first value, so `-7 mod 4` gives `-3`. Division and remainder require a nonzero divisor. |
| `+`, `-` | Addition and subtraction. As with multiplication, two integers give an integer. One or two decimal operands give a decimal. |
| `&`, `&&` | Join displayed values directly with `&` or insert one space with `&&`. |
| `==`, `!=`, `<`, `<=`, `>`, `>=`, `contains`, `starts` | Compare values of matching types. Use `contains` and `starts` to [search text](#read-and-edit-text-chunks). |
| `not` | Reverse a boolean or comparison. |
| `and`, `or` | Combine [boolean expressions](#boolean-expressions-in-studio) from left to right. |

### Repeat a die roll

Attach this Studio v4 script to the movie. Review and allow it, open **Window → Message** and press **Play**. The script rolls a die twice and repeats the second roll from a saved point.

<!-- vn-script: repeat-roll v4 -->
```text
on startMovie
  the randomSeed = 42
  put random(6)
  local saved as number = the randomSeed
  put random(6)
  set the randomSeed to saved
  put random(6)
end
```

Each line shows an integer from 1 through 6. The last two lines match because restoring `saved` makes the next call repeat the second roll. Consecutive rolls can also match by chance.

`random(limit)` accepts a positive integer up to 9,007,199,254,740,991 and includes both 1 and the limit. Each call advances `the randomSeed`, the current state shared by Studio scripts in the run. The state starts with the low 32 bits of the run seed. Both assignment forms work in any Studio event handler and accept integers from 0 through 4,294,967,295. For an independent draw with a fixed seed, use `sample(42, 6)`.

## Studio diagnostics and recovery

When playback pauses on a Behavior fault, choose **Inspect fault source** in the notice. Studio shows the saved revision used by the run and highlights the failing line in that revision's source. **Open target** selects the related sprite, span, frame, scene or movie attachment when it still has the same saved identity. Use **Reset faulted run** to rewind the reviewed capture, or **Stop faulted run** to start again from a corrected saved revision.

Open **Window → Behavior diagnostics** to filter the trace by source, target or event. **Inspect source** opens the captured revision at the recorded line and column. **Open target** selects the related sprite, span, frame, scene or movie when it still exists. **Handler trial** starts from the source's declared properties and proposes effects in isolation. Use a trace event or enter a test event to try the same parameters.

The local API reference lists **Evaluate one isolated Studio Behavior handler** under **Studio**. Send a saved definition or select the trace row from the published run snapshot to get the same trial result through REST or MCP.

| Symptom | Recovery |
| --- | --- |
| Unsupported language, project or Player version | Preserve the original file and use a build with the required host support. For a Player runtime mismatch, use the bundled runtime and original package files together. |
| Missing asset or property source | Restore the referenced original, or replace the Cast member's asset with a valid local file. For a missing binding source, choose an existing Work node or body and save. Review a new Player package after the repair. |
| Source or property conflict | Inspect the exact source position and target. Correct or disable a failing attachment. For a visual conflict, inspect **Rendered properties** and edit the controlling source. Stop and start a fresh run after saving. |
| Budget stop | Inspect the first offending action or cue. Reduce repeated work, or move a repeating jump to a later frame so each arrival has time to advance. **Reset** restores the reviewed capture. **Stop run** releases it so a corrected revision can start. |

A failed enabled-source check identifies its attachment before a run starts. Studio and Player also check known physics and Explore arguments at that point. For example, an impulse needs a dynamic body and a known Explore value must fit the saved control. Correct the reported binding or source position before starting again. Arguments derived from the event or instance state are checked during playback. A v4 evaluation or host fault pauses at the failing boundary and leaves the trace available. Core per-handler limits are the same [running limits](#running-limits-and-diagnostics) described above. Studio also caps Behavior dispatch at 256 handlers per tick and Score at 64 cue or marker jumps per tick. Behavior Score signals share the language's causal depth, per-tick and per-run proposal limits. Replay retains up to 16,384 external commands per reset in the live session.

## Examples

The version on each example identifies the parser to use. For version 1 simulation examples, attach the two definitions to compatible Work nodes and choose the referenced node and staffing resource on their respective bindings.

### Rename a connected card

**Version 1 · Editor.** Attach to the source card. Connect it to another card. The target becomes **Quality check**, or the binding's value of `nextName`. Undo restores the previous title and removes the connection together.

<!-- vn-script: rename-card v1 -->
```text
# Bind to the source card.
parameter nextName as text = "Quality check"

on connectionAdded
  rename event.target to nextName
end
```

### Signal when a queue crosses a threshold

**Version 1 · Process Simulator.** With the default threshold of 15, a rise from 15 to 16 sends **open checkout**. A rise from 16 to 17 sends nothing. Select a Work node as `receiver`.

<!-- vn-script: queue-threshold v1 -->
```text
parameter threshold as number = 15
parameter receiver as node

on queueChanged
  if queue.previousLength <= threshold and queue.length > threshold then
    send "open checkout" to node receiver
  end if
end
```

### Request a reserve slot

**Version 1 · Process Simulator.** Attach to the receiving Work node and select its ordinary staffing resource. The message **open checkout** proposes one reserve opening. The simulator checks whether the Work node can start the next waiting item.

<!-- vn-script: open-reserve v1 -->
```text
parameter staffing as resource

on "open checkout"
  open reserve slot using resource staffing
end
```

### Propose a title and status

**Version 2 · Editor.** A new connection sets **Standard review** and **in-progress** on the target. An `urgent` binding sets **Priority review** as its title. Undo restores both fields and removes the connection.

<!-- vn-script: title-and-status v2 -->
```text
parameter urgent as boolean = false
parameter nextStatus as text = "in-progress"

on connectionAdded
  local title as text = "Review"
  if urgent then
    set title to "Priority review"
  else
    set title to "Standard review"
  end if
  rename event.target to title
  set status of event.target to nextStatus
end
```

### Count queue increases and send later

**Version 2 · Process Simulator.** Each binding counts its own queue increases during a run. At the second increase it proposes **open checkout** for delivery three simulated seconds later. A falling queue leaves the count unchanged.

<!-- vn-script: delayed-counter v2 -->
```text
parameter receiver as node
parameter delay as number = 3
property increases as number = 0

on queueChanged
  if queue.length > queue.previousLength then
    set increases to increases + 1
    if increases == 2 then
      send "open checkout" to node receiver after delay
    end if
  end if
end
```

### Propose a bounded batch of messages

**Version 2 · Process Simulator.** A **batch ready** message proposes two **inspect item** sends by default. A binding can choose any count from 0 to 32. A zero count proposes no sends.

<!-- vn-script: counted-batch v2 -->
```text
parameter receiver as node
parameter count as number = 2

on "batch ready"
  repeat count
    send "inspect item" to node receiver
  end repeat
end
```

### Animate a Chart node in Score

**Version 3 · Manual workflow in Studio.** Start in **Blank Studio**. Go to **Cast → Behaviors → Open Behavior library → Reusable templates**. Choose **Animate a Chart node**, then **Copy as editable draft**. Check the code, choose **Activate source**, expand **Manual workflow** and choose **Run workflow**.

<!-- vn-script: animate-chart-node v3 -->
```text
on run
  create scene "Launch" frames 90
  create node "note" named "Lift off" at 40 60 as card
  place node card in scene "Launch" from 10 for 60 frames at 120 160 as "Fly in"
  keyframe "Fly in" at 0 position 120 160
  keyframe "Fly in" at 59 position 450 250
end
```

Check the proposed frames before choosing **Apply changes**. The first position is at scene frame 10 and the second at 69. In Score preview **Launch** at frames 9, 10, 40, 69 and 70. The card appears, moves between the two positions and leaves the Stage. Select **Return to live Score**. The scene, Chart node, Cast member, sprite, channel, span and position keys are ordinary editable objects. Use **Undo** once to remove them all. **Redo** restores them without running the script again.

- Give each new scene a unique name within this run. Use the same spelling later. Existing scenes and earlier runs are left intact.
- Use a node parameter or a node created in this workflow. Each placement gets its own name, sprite and channel. Placing the same node twice shares one Cast member. The span must fit entirely inside its scene.
- Give each position key an offset from the placement's first frame. For a 60-frame placement the offsets run from 0 to 59. Stage coordinates are pixels from the top left.
- **Cancel workflow** before applying leaves the project unchanged. If a line fails, fix the indicated line. If the diagram changed during review, run the workflow again. A movie's `on startMovie` and an exported Player cannot apply saved edits.

### Add a connected note and export the walkthrough

**Version 3 · Manual workflow.** Set up a node presentation first. In **Manual workflow**, select an existing card as `anchor`. The workflow shows the grid, adds a connected **Follow up** note and frames it with a rectangle. Its last action exports the configured node presentation.

<!-- vn-script: connected-note-workflow v3 -->
```text
parameter anchor as node

on run
  set diagram "grid" to true
  create node "note" named "Follow up" at 240 180 as followUp
  connect anchor to followUp
  draw rectangle from 220 160 to 470 320 color "#334455" width 3
  export video from "nodes"
end
```
