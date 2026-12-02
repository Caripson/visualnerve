---
title: "Visual Nerve Script Language Reference"
summary: "Look up Behavior versions, syntax, types, events, actions, execution limits and runnable examples."
weight: 27
---

Visual Nerve Script is the language for **Behaviors**. A definition contains the source and its language version. A binding attaches a definition to a node and supplies that instance's parameters. Lingo inspired the handler blocks and reusable Behaviors. Visual Nerve Script defines its own syntax, node types and kinds of work a script can request.

## Language versions and host support

| Version | Language support | Where it runs |
| --- | --- | --- |
| 1 | Typed parameters, event handlers, conditions, target renaming, immediate messages and reserve requests | The local 2D editor and Process Simulator when the Behavior preview is available and enabled. |
| 2 | Version 1 features, plus `else`, typed locals, addition, instance properties, counted repeats, status changes and delayed messages | The local 2D editor and Process Simulator when the Behavior preview is available and enabled. |

Every definition keeps its stored version. A version 1 definition continues to use version 1 syntax and behavior. You can inspect source saved under a version the current app cannot execute. Such a definition reports an unsupported-version diagnostic at line 1, column 1. The language version is independent of the native diagram or workspace backup format version.

## Source and identifiers

Write one declaration, handler delimiter or statement per line. Indentation helps readability. The parser accepts LF, CRLF and CR line breaks. Blank lines are ignored. A `#` outside a quoted string starts a comment that runs through the end of the line.

Names and keywords are case-sensitive. Identifiers start with a Unicode letter or underscore and can continue with Unicode letters, numbers or underscores. Dots belong to the event fields listed below. A parameter, property or local name cannot use the language's reserved words. Version 1 reserves the type names, plus `parameter`, `as`, `on`, `end`, `if`, `then`, `and`, `rename`, `to`, `send`, `open`, `reserve`, `slot`, `using`, `true`, `false`, `event` and `queue`. Version 2 also reserves `local`, `else`, `set`, `property`, `repeat` and `after`.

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

Start a condition with `if CONDITION then` and close it with `end if`. A condition is a boolean expression or a comparison. Join conditions with `and`. In version 2, put an optional `else` on its own line before `end if`. The interpreter runs the selected branch. Both branches must be valid source.

Operators are listed from highest to lowest precedence.

<!-- vn-registry: precedence -->
| Operators | Versions | Evaluation |
| --- | --- | --- |
| `+` | 2 | Adds safe integers from left to right. Each intermediate result must be a safe integer. |
| `==`, `!=`, `<`, `<=`, `>`, `>=` | 1 and 2 | Equality and inequality compare values of the same type. Ordering comparisons require numbers. A comparison takes one expression on each side. |
| `and` | 1 and 2 | Evaluates conditions left to right and stops at the first false result. |

Version 2 supports `local NAME as TYPE = EXPRESSION` and `set NAME to EXPRESSION`. A local can use any of the five types. Its name becomes usable after its initializer, in the rest of the block and its nested blocks. Branches and repeat bodies have separate scopes. A local cannot shadow an in-scope name. Declared locals initialize on each handler invocation and, inside a repeat, on each iteration. Assignment requires the value's declared type.

In version 2, `repeat COUNT` and `end repeat` form a counted loop. The interpreter evaluates `COUNT` once before entering the loop. It must be an integer from 0 to 32. Zero skips the body. The compiler checks the body in every case. The eight-block nesting limit counts `if` and `repeat` together.

## Binding and execution lifecycle

A definition needs at least one handler. Start a handler with `on EVENT` and close it with `end`. Each named event and each exact quoted message name can occur once per definition. A definition can contain both editor and simulation handlers. On a given event, the host evaluates eligible, enabled bindings in their saved order and supplies the matching handler's event fields.

In the 2D editor preview, a manually created connection evaluates eligible bindings on the source card. Accepted title and status changes form one undoable edit with the connection. When proposals disagree on a field, that field keeps its former value and the trace shows the conflict. Opening, importing, API graph writes, reconnecting an existing edge, undo and redo do not start a handler. The preview runs in local diagrams outside active collaboration sessions.

The simulator captures active source, version, effective binding parameters and order, initial state, model and seed at the start of a run for replay. A scenario can override whether a binding participates and the values it receives. Unspecified values inherit from Baseline. Changing a definition or scenario affects later runs, while replay uses the original capture.

Version 2 adds `property NAME as TYPE = LITERAL` for simulation. Declare up to 16 properties before the handlers, using text, number or boolean initializers. A simulation handler reads the property by name and writes it with `set`. Each binding has independent state initialized at the start of each run. A successful handler commits its state before the host evaluates the proposed actions. A routine host denial, such as busy staff, retains the new state. An interpreter diagnostic discards that handler's writes and proposals. Editor handlers cannot read or write properties.

## Events and event fields

<!-- vn-registry: events -->
| Handler | Context | Compatible node | Readable fields |
| --- | --- | --- | --- |
| `on connectionAdded` | Editor | An editable source card for the new outgoing connection | `event.edgeId` (text), `event.source` (node), `event.target` (node) |
| `on queueChanged` | Simulation | A Work node whose waiting queue changed | `queue.previousLength` (number), `queue.length` (number) |
| `on "message name"` | Simulation | The Work node identified by the send action | `event.source` (node), `event.target` (node) |

Events expose only the fields listed in their row. The queue length counts waiting items. Queue fields describe the specific committed queue change, even if the simulator processes other events at that timestamp.

## Actions

A successful handler returns proposals in source order. The host applies graph validation, resource rules and permissions to those proposals. Each proposal includes its source position for tracing.

<!-- vn-registry: actions -->
| Action syntax | Versions | Events and context | Compatible target or resource |
| --- | --- | --- | --- |
| `rename target to title` | 1 and 2 | `connectionAdded` in the editor | The new connection's target card in the editor host. The title is text. |
| `set status of target to status` | 2 | `connectionAdded` in the editor | The new connection's target card. Choose `planned`, `in-progress`, `blocked`, `done` or empty text to clear. |
| `send "message name" to node target [after seconds]` | 1 for immediate sends. Version 2 adds `after seconds`. | `queueChanged` and quoted message handlers in simulation | A Work node referenced by its stable ID, including the sending Work node when explicitly selected. |
| `open reserve slot using resource staffing` | 1 and 2 | `queueChanged` and quoted message handlers in simulation | The Work node handling the queue change or message. The selected resource must satisfy its staffing configuration. |

Square brackets in the send row mark an optional clause. For reserve requests, the version 1 simulator preview opens one extra slot for the rest of the run and tries to start the next waiting item using normal staffing allocation. It supports a single one-unit staffing requirement on a Work node with ordinary resources, and checks schedules, available staff and the queue. An already-open slot or a Work node with autoscaling or infrastructure-specific staffing can decline the proposal.

## Messages, simulated time and order

A send names an explicit receiving node and a double-quoted message. Names match exactly, including case, and must contain non-whitespace content, exclude control characters and fit within 80 UTF-16 code units. A quoted handler receives only messages with that exact name.

Immediate sends are queued for the current simulated time. The simulator processes them after the current handler and normal dispatch. Equal-time Behavior work runs in engine sequence order. A receiver with no active matching handler is recorded in the trace.

In version 2, `after SECONDS` accepts an integer from 0 through 86,400 in simulated seconds. Omitting `after` and using `after 0` produce the same immediate proposal. Delayed deliveries follow due time, phase and enqueue sequence across senders. A normal run horizon includes messages due at the horizon. Drain mode continues into queued work and its follow-ups. Cancellation discards pending messages, and replay uses the same captured inputs to reproduce delivery order.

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
| Version 2 properties | 16 |
| Version 2 repeat count | 0–32 |
| Version 2 delay in seconds | 0–86,400 |

Each executed statement and evaluated conjunct counts as one instruction. Version 2 also counts each addition after the first operand and each repeat iteration, including an empty one. The simulator budget counts all sends from a handler together. Delivery can reach depth 16. A handler reached at depth 16 can run without sending another message. The simulator also caps pending messages at 4,096, accepted enqueues at 4,096 per run and deliveries at 128 per due timestamp. These checks are separate from the interpreter's send limits.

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

## Examples

The version on each example identifies the parser to use. For version 1 simulation examples, attach the two definitions to compatible Work nodes and choose the referenced node and staffing resource on their respective bindings.

### Rename a connected card

**Version 1 · Editor preview.** Attach to the source card. Connect it to another card. The target becomes **Quality check**, or the binding's value of `nextName`. Undo restores the previous title and removes the connection together.

<!-- vn-script: rename-card v1 -->
```text
# Bind to the source card.
parameter nextName as text = "Quality check"

on connectionAdded
  rename event.target to nextName
end
```

### Signal when a queue crosses a threshold

**Version 1 · Process Simulator preview.** With the default threshold of 15, a rise from 15 to 16 sends **open checkout**. A rise from 16 to 17 sends nothing. Select a Work node as `receiver`.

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

**Version 1 · Process Simulator preview.** Attach to the receiving Work node and select its ordinary staffing resource. The message **open checkout** proposes one reserve opening. The simulator checks whether the Work node can start the next waiting item.

<!-- vn-script: open-reserve v1 -->
```text
parameter staffing as resource

on "open checkout"
  open reserve slot using resource staffing
end
```

### Propose a title and status

**Version 2 · Editor preview.** A new connection sets **Standard review** and **in-progress** on the target. An `urgent` binding sets **Priority review** as its title. Undo restores both fields and removes the connection.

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

**Version 2 · Process Simulator preview.** Each binding counts its own queue increases during a run. At the second increase it proposes **open checkout** for delivery three simulated seconds later. A falling queue leaves the count unchanged.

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

**Version 2 · Process Simulator preview.** A **batch ready** message proposes two **inspect item** sends by default. A binding can choose any count from 0 to 32. A zero count proposes no sends.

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
