package main

const studioBehaviorTrialPath = studioPath + "/behavior-trials"

func studioPointerCoordinate() object {
	return object{"type": "integer", "minimum": -1000000, "maximum": 1000000}
}

func studioPointerButton() object {
	return behaviorChoice("primary", "middle", "secondary", "none")
}

func studioPointerFields() object {
	coordinate := studioPointerCoordinate()
	index := object{"type": "integer", "minimum": 0, "maximum": 1000000}
	flag := object{"type": "boolean"}
	return object{
		"phase": ref("StudioPointerPhase"), "pointerType": behaviorChoice("mouse", "pen", "touch"),
		"button": studioPointerButton(), "x": coordinate, "y": coordinate,
		"shift": flag, "ctrl": flag, "alt": flag, "meta": flag,
		"charIndex": index, "wordIndex": index, "lineIndex": index,
	}
}

func studioPointerControl() object {
	fields := studioPointerFields()
	empty := object{"type": "string", "maxLength": 0}
	fields["spriteId"] = object{"oneOf": []any{studioUUID(), empty}}
	fields["hitSpriteId"] = fields["spriteId"]
	fields["inside"] = object{"type": "boolean"}
	revision := behaviorInteger(0)
	revision["description"] = "Optional on a positive editable field text hit. Pass state.behaviors.fields.revision for the displayed text. A future revision or text changed in this field returns 409. An invalid target or inconsistent indices return 422. If text changes after admission the event still arrives with zero indices."
	fields["observedRevision"] = revision
	schema := studioShape("stage-pointer", []string{"spriteId", "phase", "pointerType", "button", "x", "y", "shift", "ctrl", "alt", "meta"}, fields)
	schema["oneOf"] = []any{
		object{"not": object{"anyOf": []any{object{"required": []string{"inside"}}, object{"required": []string{"hitSpriteId"}}}}},
		object{"required": []string{"inside", "hitSpriteId"}, "properties": object{"inside": object{"enum": []bool{true}}}},
		object{"required": []string{"inside", "hitSpriteId"}, "properties": object{"inside": object{"enum": []bool{false}}, "hitSpriteId": empty}},
	}
	schema["anyOf"] = studioTextHitVariants(true)
	schema["description"] = "Live Stage observation. Use a sprite UUID or an empty string for the background. Keep spriteId on the original recipient through a drag. With capabilities.studioInputState, include hitSpriteId and inside together for the actual hit. A background hit uses an empty hitSpriteId with inside true. Outside Stage use an empty hitSpriteId with inside false. x and y are signed Stage pixels. A text glyph hit supplies one-based charIndex, wordIndex and lineIndex together. Use the UTF-16 offset plus one at the start of a non-whitespace character, count words separated by whitespace and count explicit line breaks only (CR, LF or CRLF). Otherwise omit all three indices or use three zeros. Input reservations return 409 at 3840 queued or recorded inputs for move, drag and within, 4064 for up, upOutside and cancel and 4032 for other phases. Reset clears the journal."
	return schema
}

// Pointer events allow three zeros for a miss. The retained input state omits them.
func studioTextHitVariants(pointer bool) []any {
	keys := []string{"charIndex", "wordIndex", "lineIndex"}
	var absent []any
	hit, miss := object{"spriteId": object{"minLength": 1}}, object{}
	for _, key := range keys {
		absent = append(absent, object{"required": []string{key}})
		hit[key] = object{"minimum": 1}
		miss[key] = object{"maximum": 0}
	}
	var variants []any
	if pointer {
		revision := object{"required": []string{"observedRevision"}}
		absent = append(absent, revision)
		variants = append(variants, object{"required": keys, "properties": miss, "not": revision})
	} else {
		hit["castId"] = object{"minLength": 1}
	}
	return append(variants, object{"not": object{"anyOf": absent}}, object{"required": keys, "properties": hit})
}

func studioInputState() object {
	coordinate := studioPointerCoordinate()
	index := object{"type": "integer", "minimum": 1, "maximum": 1000000}
	tick := behaviorInteger(0)
	id := object{"type": "string", "maxLength": 200, "pattern": `^$|\S`}
	schema := strictObject([]string{"x", "y", "inside", "button", "spriteId", "castId", "clickX", "clickY", "clickSpriteId", "clickCastId", "clickTick", "rollTick", "keyTick"}, object{
		"x": coordinate, "y": coordinate, "inside": object{"type": "boolean"}, "button": studioPointerButton(),
		"spriteId": id, "castId": id, "clickX": coordinate, "clickY": coordinate, "clickSpriteId": id, "clickCastId": id,
		"clickTick": tick, "rollTick": tick, "keyTick": tick,
		"charIndex": index, "wordIndex": index, "lineIndex": index,
	})
	schema["anyOf"] = studioTextHitVariants(false)
	empty := object{"maxLength": 0}
	present := object{"minLength": 1}
	schema["not"] = object{"anyOf": []any{
		object{"properties": object{"inside": object{"enum": []bool{false}}, "spriteId": present}},
		object{"properties": object{"spriteId": empty, "castId": present}},
		object{"properties": object{"spriteId": present, "castId": empty}},
		object{"properties": object{"clickSpriteId": empty, "clickCastId": present}},
		object{"properties": object{"clickSpriteId": present, "clickCastId": empty}},
	}}
	schema["description"] = "Current observed Stage position, held button and hit IDs, plus the last press position and IDs. Both IDs in a pair are empty together for no hit. Current IDs are empty outside the Stage. Only text hits include charIndex, wordIndex and lineIndex, all one-based with both current IDs. clickTick, rollTick and keyTick are absolute run ticks for the last press, movement and keyboard activity, from 0 through the current tick. Zero denotes the start before activity. A trial uses its event tick as the upper bound. There are 3000 ticks per second."
	return schema
}

func studioFieldOffset() object {
	return object{"type": "integer", "minimum": 0, "maximum": 16384, "description": "Zero-based UTF-16 offset. Must not divide a surrogate pair."}
}

func studioEditShortCutsSample() object {
	return object{"type": "boolean", "description": "Movie-wide cut, copy and paste permission at handler entry, included when the script reads it."}
}

func studioFrameTempo(description string) object {
	return object{"type": "number", "minimum": 1, "maximum": 3000, "description": description}
}

func studioTimerStartTick() object {
	return object{"type": "integer", "minimum": 0, "maximum": 9_007_199_254_740_991, "description": "Studio tick of the latest startTimer reset. Defaults to zero. A trial uses the value at handler entry, which cannot exceed event.tick."}
}

func studioRandomSeed(description string) object {
	return object{"type": "integer", "minimum": 0, "maximum": 4_294_967_295, "description": description}
}

func studioFloatPrecision(description string) object {
	return object{"type": "integer", "minimum": -15, "maximum": 15, "description": description}
}

func studioPuppetTempo() object {
	return object{"type": "number", "minimum": 0, "maximum": 3000, "not": object{"type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 1, "exclusiveMaximum": true}, "description": "Use 1 to 3000 frames per second. Zero returns to the saved Score lane."}
}

func studioItemDelimiter(description string) object {
	return object{"type": "string", "minLength": 1, "maxLength": 1, "pattern": `^[^\x00-\x08\x0a-\x1f\x7f-\x9f]+$`, "description": description + " Use one Unicode scalar. Tab is the only allowed control character."}
}

func studioItemDelimiterSample() object {
	return studioItemDelimiter("Movie item delimiter at handler entry, included when the script reads it.")
}

func fieldScrollPixels(minimum int, description string) object {
	return object{"type": "integer", "minimum": minimum, "maximum": 8000000, "description": description}
}

func studioFieldScrollControl() object {
	control := studioShape("stage-field-scroll", []string{"spriteId", "top", "observedRevision", "scrollRevision"}, object{
		"spriteId":         studioUUID(),
		"top":              fieldScrollPixels(0, "Current vertical offset in local CSS pixels, no greater than the layout's maxTop."),
		"observedRevision": behaviorInteger(0), "scrollRevision": behaviorInteger(0),
		"layout": ref("StudioFieldLayout"),
	})
	control["description"] = "Send during Play when state.behaviors.observeFieldScroll is true. Copy observedRevision from state.behaviors.fields.revision and scrollRevision from this placement. Include layout on first measurement and after reflow. If state.behaviors.fields.observeTextPoints is true, include both glyphs and box in each layout. For a manual scroll, omit layout once scrollMeasured is true. A fresh layout, invalidation or applied script command advances scrollRevision. A manual offset alone keeps the current revision. Stale observations return 409 and invalid measurements return 422."
	return control
}

func studioFieldControl() object {
	revision := behaviorInteger(0)
	revision["description"] = "For cut only. Pass state.behaviors.fields.revision from the displayed selection. A future revision or an edit to this field since that revision returns 409. An edit after admission cancels removal."
	control := studioShape("stage-field", []string{"spriteId", "action"}, object{
		"spriteId": studioUUID(), "action": behaviorChoice("focus", "select", "blur", "cut", "insert"),
		"start": studioFieldOffset(), "end": studioFieldOffset(), "observedRevision": revision,
		"input": behaviorChoice("paste", "composition"),
		"text":  object{"type": "string", "minLength": 1, "maxLength": 64, "description": "Printable text, LF or Tab, up to 64 UTF-16 units. Each character passes through the key handlers before insertion."},
		"runs": object{
			"type": "array", "minItems": 1, "maxItems": 64, "items": ref("StudioTextRun"),
			"description": "Only for insert with input paste. Use sorted, non-overlapping ranges within the pasted text. Accepted characters keep their own inline styles and links. Uncovered characters use the field base style without a link. Omit runs to inherit formatting at the destination. A default rich paste exceeding 16,384 UTF-16 units or 128 runs in the destination returns 422.",
		},
	})
	control["maxProperties"] = 6
	control["oneOf"] = []any{
		object{"maxProperties": 5, "required": []string{"start", "end"}, "properties": object{"action": behaviorChoice("focus", "select", "blur", "cut")}},
		object{"maxProperties": 5, "required": []string{"text", "input"}, "properties": object{"action": behaviorChoice("insert")}},
		object{"required": []string{"start", "end", "observedRevision"}, "properties": object{"action": behaviorChoice("cut")}},
		object{"required": []string{"text", "input", "runs"}, "properties": object{"action": behaviorChoice("insert"), "input": behaviorChoice("paste")}},
	}
	control["description"] = "Target an editable field. Use start and end for focus, select, blur or cut. Cut requires a matching nonempty selection. A scripted Delete handler can prevent removal. Insert replaces the current selection on the focused sprite and requires text and input. When state.behaviors.editShortCutsEnabled is false, cut and insert with input paste return 409. Input composition remains available. The API never accesses the system clipboard."
	return control
}

func studioKeyFields() object {
	flag := object{"type": "boolean"}
	return object{
		"key":    object{"type": "string", "maxLength": 32, "description": "Single printable character or recognized key name. Space is a single space. Empty on cancel."},
		"code":   object{"type": "string", "maxLength": 32, "description": "Physical key code such as KeyA, ArrowRight or NumpadEnter. Empty on cancel."},
		"repeat": flag, "shift": flag, "ctrl": flag, "alt": flag, "meta": flag,
	}
}

func studioKeyControl() object {
	fields := studioKeyFields()
	fields["spriteId"] = object{"oneOf": []any{studioUUID(), object{"type": "string", "maxLength": 0}}}
	fields["phase"] = ref("StudioKeyPhase")
	control := studioShape("stage-key", []string{"spriteId", "phase", "key", "code", "repeat", "shift", "ctrl", "alt", "meta"}, fields)
	control["description"] = "Use an exact keyTargets entry on a live run. Only down can repeat. A repeated down or an up requires a held physical code. Cancel releases all codes at once with empty spriteId, key and code and all flags false. The journal reserves release capacity and rejects excess inputs with 409."
	return control
}

func timerText() object {
	return object{
		"type": "string", "minLength": 1, "maxLength": 80, "pattern": `\S`,
		"not":         object{"pattern": `[\x00-\x1f\x7f-\x9f]`},
		"description": "A nonblank, case-sensitive timer or handler name. Up to 80 UTF-16 units without control characters.",
	}
}

func primaryScriptName() object {
	name := timerText()
	delete(name, "minLength")
	name["pattern"] = `^$|\S`
	name["description"] = "One case-sensitive handler name of up to 80 UTF-16 units without control characters. Use an empty string to disconnect this phase, or primaryPointer or primaryKey to restore the matching unnamed handler."
	return name
}

func timerInstance() object {
	return object{
		"type": "string", "minLength": 1, "maxLength": 200, "pattern": `^[\p{L}_][\p{L}\p{N}_]*$`,
		"description": "Child instance alias local to its movie binding.",
	}
}

func withTimerTarget(schema object) object {
	fields := schema["properties"].(object)
	fields["handler"] = timerText()
	fields["instance"] = timerInstance()
	fields["spriteId"] = studioUUID()
	schema["not"] = object{"required": []string{"spriteId", "instance"}}
	schema["anyOf"] = []any{
		object{"not": object{"required": []string{"instance"}}},
		object{"required": []string{"handler"}},
	}
	schema["description"] = "Omit both spriteId and instance for the movie. Default handlers are timer and spriteTimer. A child instance requires an explicit handler method."
	return schema
}

func studioTimerSnapshot(senderID, senderSpriteID object) object {
	return withTimerTarget(strictObject([]string{"name", "periodMs", "dueTick", "iteration", "repeating", "persistent", "senderBindingId", "senderSpriteId"}, object{
		"name": timerText(), "periodMs": ref("StudioTimerPeriod"), "dueTick": behaviorInteger(1),
		"iteration": object{"type": "integer", "minimum": 1, "maximum": 10001, "description": "One-based ordinal of the next callback. Live runs stop at the 10,000 firing limit."},
		"repeating": object{"type": "boolean"}, "persistent": object{"type": "boolean"},
		"senderBindingId": senderID, "senderSpriteId": senderSpriteID,
	}))
}

func withStudioEventFields(schema object) object {
	fields := schema["properties"].(object)
	for key, field := range studioPointerFields() {
		fields[key] = field
	}
	for key, field := range studioKeyFields() {
		fields[key] = field
	}
	// Key phases are a subset of the shared event phase enumeration.
	fields["timerName"] = timerText()
	fields["handler"] = timerText()
	schema["anyOf"] = []any{
		object{"not": object{"required": []string{"handler"}}},
		object{"properties": object{"kind": behaviorChoice("timer", "spriteTimer", "timeOut", "primaryPointer", "primaryKey")}},
	}
	fields["instance"] = timerInstance()
	fields["periodMs"] = ref("StudioTimerPeriod")
	fields["dueTick"] = behaviorInteger(1)
	fields["iteration"] = behaviorInteger(1)
	fields["repeating"] = object{"type": "boolean"}
	fields["persistent"] = object{"type": "boolean"}
	fields["activity"] = ref("StudioTimeoutActivity")
	addStudioPlaybackEventFields(schema)
	return schema
}

func withStudioMessageData(schema object) object {
	fields := schema["properties"].(object)
	fields["payload"] = ref("StudioMessagePayload")
	fields["args"] = ref("StudioMessageArguments")
	schema["not"] = object{"required": []string{"payload", "args"}}
	return schema
}

func studioRuntimeArtworkName(artwork string) object {
	return object{
		"type": "string", "minLength": 1, "maxLength": 80, "pattern": `^\S(?:[\s\S]*\S)?$`,
		"not":         object{"pattern": `[\x00-\x1f\x7f-\x9f]`},
		"description": "Trimmed case-sensitive name of a temporary " + artwork + ". Up to 80 UTF-16 units without C0 or C1 controls.",
	}
}

func studioBitmapSize() object {
	return object{"type": "integer", "minimum": 1, "maximum": 256}
}

func addStudioBehaviorTrialSchemas(schemas object) {
	id, revision, count, ordinal := studioUUID(), behaviorInteger(1), behaviorInteger(0), behaviorInteger(1)
	text, number, boolean := object{"type": "string"}, object{"type": "number"}, object{"type": "boolean"}
	explicitID := object{"type": "string", "minLength": 1, "maxLength": 16384, "description": "A saved or explicit test identifier."}
	optionalID := object{"type": "string", "maxLength": 16384}
	scope := studioBehaviorScope()
	location := ref("StudioBehaviorTrialLocation")
	signal := object{"type": "string", "minLength": 1, "maxLength": 80}
	values := object{"type": "object", "additionalProperties": object{"oneOf": []any{text, number, boolean}}}

	schemas["StudioClock"] = strictObject([]string{"epochMs", "locale", "timeZone"}, object{
		"epochMs":  object{"type": "integer", "minimum": -8_640_000_000_000_000, "maximum": 8_640_000_000_000_000 - 315_360_000_000, "description": "Unix milliseconds at Studio tick zero. The upper bound reserves ten years for playback. A trial at a later tick must also fit within the JavaScript Date range."},
		"locale":   object{"type": "string", "minLength": 1, "maxLength": 128, "description": "Supported BCP 47 locale for local date and time formatting."},
		"timeZone": object{"type": "string", "minLength": 1, "maxLength": 64, "pattern": `^[A-Za-z][A-Za-z0-9._+/-]*$`, "description": "Supported IANA time zone name, such as Europe/Stockholm or UTC."},
	})
	schemas["StudioClock"].(object)["description"] = "Playback origin sampled once per run. Date and time advance with the simulation at 3,000 ticks per second. Captured trials reuse the sample. Saved trials without a supplied clock sample local time at trial start when needed."

	payloadVariant := func(tag string, value object) object {
		return strictObject([]string{"type", "value"}, object{"type": behaviorChoice(tag), "value": value})
	}
	schemas["StudioMessagePayload"] = object{"oneOf": []any{
		payloadVariant("text", object{"type": "string", "maxLength": 16384}),
		payloadVariant("number", object{"type": "integer", "minimum": -9007199254740991, "maximum": 9007199254740991}),
		payloadVariant("decimal", number),
		payloadVariant("boolean", boolean),
	}}
	schemas["StudioMessageArguments"] = object{"type": "array", "minItems": 2, "maxItems": 16, "items": ref("StudioMessagePayload"), "description": "Ordered arguments. Text values together may use up to 16,384 UTF-16 code units. Use payload for a single argument."}
	schemas["StudioMessageListeners"] = object{"type": "array", "maxItems": 500, "uniqueItems": true, "items": id, "description": "Active listener UUIDs at handler entry in delivery order. Saved trials default to an empty list. Captured trials reuse the recorded list unless overridden."}
	coordinate := object{"type": "integer", "minimum": -1000000, "maximum": 1000000}
	schemas["StudioSpriteGeometry"] = strictObject([]string{"spriteId", "x", "y", "left", "top", "right", "bottom"}, object{
		"spriteId": id, "x": coordinate, "y": coordinate, "left": coordinate, "top": coordinate, "right": coordinate, "bottom": coordinate,
		"channel":      object{"type": "integer", "minimum": 0, "maximum": 128, "default": 0, "description": "Value returned by spriteChannel(id). Zero or omission identifies an authored sprite. Values 1–128 identify runtime channels."},
		"moveable":     object{"type": "boolean", "default": false, "description": "Effective moveableSprite(id) at handler entry."},
		"constraintId": object{"type": "string", "format": "uuid", "description": "Target sprite UUID returned by spriteConstraint(id). Omit when unconstrained. The reader then returns an empty string."},
	})
	schemas["StudioSpriteGeometrySamples"] = object{"type": "array", "maxItems": 17, "items": ref("StudioSpriteGeometry"), "description": "One sample per distinct sprite UUID for up to 16 parameters plus event.spriteId. The same sample supplies spriteLoc, spriteRect and the individual coordinates. Supply Stage registration coordinates and ordered bounding edges in whole pixels at handler entry. Captured trials reuse recorded reads unless overridden. For a Stage background event, spriteChannel(event.spriteId) returns zero without a sample."}
	schemas["StudioSpriteHit"] = strictObject([]string{"firstId", "secondId", "intersects", "within", "matte"}, object{
		"firstId": id, "secondId": id,
		"intersects": object{"type": "boolean", "description": "The two sprites overlap or touch."},
		"within":     object{"type": "boolean", "description": "The first sprite lies entirely inside the second, including its boundary."},
		"matte":      object{"type": "boolean", "description": "True when each sprite uses Matte, Mask or Background Transparent. Otherwise the test uses transformed boxes."},
	})
	schemas["StudioSpriteHits"] = object{
		"type": "array", "maxItems": 32, "uniqueItems": true, "items": ref("StudioSpriteHit"),
		"description": "One observation per distinct ordered (firstId, secondId) pair. Reversing the IDs is a separate pair. A sprite can be compared with itself. Trials use captured or supplied observations independently of spriteGeometry.",
	}
	schemas["StudioBehaviorTrialLocation"] = strictObject([]string{"line", "column"}, object{
		"line": ordinal, "column": ordinal,
	})
	logName := func(minimum int) object {
		return object{"type": "string", "minLength": minimum, "maxLength": 128, "pattern": `^[^\x00-\x1f]*$`, "description": "A browser-local log name using up to 128 UTF-16 code units without C0 controls. An empty traceLogFile disables logging by name. No file system access."}
	}
	schemas["StudioScriptTraceSettings"] = strictObject([]string{"trace", "traceLoad", "traceLogFile"}, object{
		"trace":        object{"type": "boolean", "description": "Print the source of each statement before execution."},
		"traceLoad":    object{"type": "integer", "enum": []int{0, 1, 2}, "description": "Movie load tracing level. Load records stay in the browser and are omitted from isolated trials."},
		"traceLogFile": logName(0),
	})
	schemas["StudioScriptTraceSettings"].(object)["description"] = "Movie-wide script tracing settings. Defaults are false, zero and an empty log name. Run state reports current settings. A trace row records the settings at handler entry. In a trial, provide traceSettings to override that entry state. The result can include the entry settings and nextTraceSettings after execution."
	schemas["StudioBehaviorTrialOutput"] = strictObject([]string{"line", "column", "text"}, object{
		"line": ordinal, "column": ordinal,
		"text":         object{"type": "string", "maxLength": 1024, "description": "Displayed value from put, showGlobals or showLocals, or a traced source statement. Up to 1,024 UTF-16 code units."},
		"category":     object{"type": "string", "enum": []string{"statement"}, "description": "A statement appears before it executes. Omitted for printed values, including showGlobals and showLocals rows."},
		"logFile":      logName(1),
		"functionName": behaviorText(200),
		"sourceId":     object{"type": "string", "maxLength": 200, "description": "Source module ID for a statement inside imported code."},
	})
	schemas["StudioTimerPeriod"] = object{"type": "integer", "minimum": 1, "maximum": 86400000, "description": "Milliseconds on the run clock. One millisecond is three Studio ticks."}
	schemas["StudioTrialTimerSnapshot"] = studioTimerSnapshot(explicitID, optionalID)
	schemas["StudioTrialTimers"] = object{
		"type": "array", "maxItems": 128, "items": ref("StudioTrialTimerSnapshot"),
		"description": "Active timers at handler entry in registration order. Names must be unique. For a saved trial the list defaults to empty. A captured trial uses the recorded list unless overridden. Entries never schedule work.",
	}
	schemas["StudioTimeoutActivity"] = behaviorChoice("both", "keyboard", "pointer", "none")
	timeoutKeys := []string{"timeoutLength", "timeoutLapsed", "timeoutMouse", "timeoutKeyDown", "timeoutPlay", "timeoutScript", "pauseState"}
	timeoutHandler := primaryScriptName()
	timeoutHandler["description"] = "One reviewed movie timeOut handler name or the empty string for ordinary timeOut delivery. No source text is executed."
	timeoutFields := object{
		"timeoutLength":  object{"type": "integer", "minimum": 1, "maximum": 5184000, "description": "Inactivity interval in 60 Hz ticks. Defaults to 10800."},
		"timeoutLapsed":  object{"type": "integer", "minimum": 0, "maximum": 5184000, "description": "Elapsed inactivity in 60 Hz ticks. Starts at zero."},
		"timeoutMouse":   object{"type": "boolean", "description": "Pointer presses reset elapsed inactivity. Defaults to true."},
		"timeoutKeyDown": object{"type": "boolean", "description": "Key presses reset elapsed inactivity. Defaults to true."},
		"timeoutPlay":    object{"type": "boolean", "description": "Allow inactivity to advance during a script pause. Defaults to false."},
		"timeoutScript":  timeoutHandler,
		"pauseState":     object{"type": "boolean", "description": "True during a script pause. Score Hold alone leaves this flag false. The transport Pause control freezes the run."},
	}
	schemas["StudioTimeoutState"] = strictObject(timeoutKeys, timeoutFields)
	schemas["StudioTimeoutState"].(object)["description"] = "Movie inactivity clock with studioLingoTimeouts. The live view reports current values. Trace rows and trials sample these properties at handler entry. Supply a complete snapshot to override a captured trial."
	fieldText := object{"type": "string", "maxLength": 16384, "description": "Valid Unicode with LF line breaks, at most 16,384 UTF-16 units."}
	layout := strictObject([]string{"lineTops", "height", "maxTop"}, object{
		"glyphs": object{"type": "array", "minItems": 0, "maxItems": 5 * 16384,
			"items":       object{"type": "number", "minimum": -8000000, "maximum": 8000000, "multipleOf": 1.0 / 64},
			"description": "Flat groups of five numbers in increasing character order. Each group gives the zero-based UTF-16 offset, left, top, right and bottom. Skip CR and LF. Use character boundaries and positive-area rectangles in unscrolled field-local CSS pixels including padding, rounded to 1/64 pixel. Supply box with glyphs."},
		"box": object{"type": "array", "minItems": 6, "maxItems": 6, "items": studioNumber(0, 8000000),
			"description": "Field width, height, clientLeft, clientTop, clientWidth and clientHeight in untransformed CSS pixels. Use positive sizes. The client area must fit the field within one pixel of rounding. Supply glyphs with box."},
		"lineTops": object{"type": "array", "minItems": 1, "maxItems": 16385, "uniqueItems": true,
			"items":       fieldScrollPixels(0, "Top of a rendered line in local CSS pixels."),
			"description": "Start with zero and strictly increase at each soft wrap or hard break, including blank lines. Allow at most one more entry than UTF-16 units of field text. The final offset must be less than maxTop plus height. Each run can log up to 2,097,152 numbers across lineTops and glyphs combined."},
		"height":         fieldScrollPixels(1, "Visible text height in local CSS pixels, excluding padding."),
		"maxTop":         fieldScrollPixels(0, "Maximum vertical offset in local CSS pixels, from scrollHeight minus clientHeight."),
		"lastLineHeight": fieldScrollPixels(1, "Rendered height of the last visual line in local CSS pixels. If omitted, lineHeight uses height plus maxTop minus the final line top when maxTop is positive, otherwise zero."),
	})
	layout["anyOf"] = []any{
		object{"not": object{"anyOf": []any{object{"required": []string{"glyphs"}}, object{"required": []string{"box"}}}}},
		object{"required": []string{"glyphs", "box"}},
	}
	schemas["StudioFieldLayout"] = layout
	schemas["StudioFieldValue"] = strictObject([]string{"spriteId", "text", "start", "end"}, object{
		"stageQuad": object{"type": "array", "minItems": 8, "maxItems": 8, "items": studioNumber(-8000000, 8000000),
			"description": "Four Stage corners at handler entry in the order of the field’s local top-left, top-right, bottom-right and bottom-left. Each pair is x then y. The corners must form a strictly convex quadrilateral. Reflections are allowed. Stage point readers need this placement. locToCharPos uses field-local coordinates."},
		"spriteId": explicitID, "text": fieldText, "start": studioFieldOffset(), "end": studioFieldOffset(),
		"scrollTop":      fieldScrollPixels(0, "Current vertical offset of this placement. The VNS 4 scrollTop(target) reader uses its value at handler entry, defaulting to zero."),
		"scrollRevision": behaviorInteger(0),
		"layout":         ref("StudioFieldLayout"),
		"scrollMeasured": object{"type": "boolean", "description": "True once the worker has received a layout for the current text. Refresh after reflow."},
		"editable":       object{"type": "boolean", "default": true, "description": "Effective field entry permission. False preserves text and selection while the field is read-only. Studio v4 fieldEditable(id) returns this boolean."},
		"style":          ref("StudioFieldStyle"), "runs": ref("StudioTextRuns"),
	})
	schemas["StudioFieldValue"].(object)["description"] = "A trace or trial can include the field layout at handler entry. When supplying layout, omit scrollMeasured or set it to true, keep scrollTop at most layout.maxTop and include at most the field's UTF-16 length plus one line top. Live snapshots refer to the accepted layout through fields.scrollLayouts."
	fieldState := object{"focus": object{"type": "string", "minLength": 1, "maxLength": 16384, "description": "Sprite ID, score for normal Stage focus, or disabled to suspend field entry."},
		"values": object{"type": "array", "maxItems": 64, "items": ref("StudioFieldValue"), "description": "One value per sprite, with ordered selection offsets and exclusive end. In trace rows only fields read by the handler are retained."},
	}
	schemas["StudioFieldState"] = strictObject([]string{"focus", "values"}, fieldState)
	runtimeFields := clone(fieldState)
	runtimeFields["values"] = object{"type": "array", "maxItems": 128, "items": ref("StudioFieldValue"), "description": "One value per sprite, with at most 64 declared fields plus 64 ordinary text placements measured for point readers."}
	runtimeFields["pointOnlyIds"] = object{"type": "array", "maxItems": 64, "uniqueItems": true, "items": studioUUID(), "description": "Sprite IDs of ordinary Cast text placements in values that are measured for point queries only. They are read-only and cannot receive editing focus."}
	runtimeFields["revision"] = count
	runtimeFields["observeTextPoints"] = object{"type": "boolean", "description": "When true, report glyphs and box on measured stage-field-scroll layouts. Text point readers use these bounds and the current scroll offset."}
	runtimeFields["scrollLayouts"] = object{
		"type": "array", "minItems": 1, "maxItems": 128,
		"items":       object{"type": "integer", "minimum": 0, "maximum": 4096},
		"description": "Present after the first accepted layout. One entry per field in the same order as values. Zero means unmeasured. A positive entry is the one-based sequence in state.inputs of the accepted stage-field-scroll layout for that field.",
	}
	schemas["StudioFieldSnapshot"] = strictObject([]string{"focus", "values", "revision"}, runtimeFields)
	schemas["StudioKeyPhase"] = behaviorChoice("down", "up", "cancel")
	schemas["StudioKeyboardState"] = strictObject([]string{"heldCodes", "lastKey", "lastCode"}, object{
		"commandModifier": object{"type": "string", "enum": []string{"ctrl", "meta"},
			"description": "With studioLingoKeyHandlers, a trial can select which modifier the commandDown reads. The default is meta on Apple platforms and ctrl elsewhere. Preserve this value from a trace when repeating a handler on another device."},
		"heldCodes": object{"type": "array", "maxItems": 32, "uniqueItems": true, "items": object{"type": "string", "minLength": 1, "maxLength": 32}},
		"heldKeys": object{"type": "array", "maxItems": 32, "items": object{"type": "string", "minLength": 1, "maxLength": 32},
			"description": "With studioLingoKeys, supply one delivered key value per heldCodes entry in the same order. Each value is a printable character or recognized key name. Values can repeat. The entry for lastCode, if held, must equal lastKey. If omitted, only a held lastCode has a known character."},
		"lastKey":  object{"type": "string", "maxLength": 32},
		"lastCode": object{"type": "string", "maxLength": 32},
	})
	schemas["StudioKeyboardState"].(object)["description"] = "Physical codes currently held in press order and the latest down key and code. Last values are both empty before a press. Trace and trial snapshots include the current event's change."
	schemas["StudioInputState"] = studioInputState()
	slots := []string{"mouseDownScript", "mouseUpScript", "keyDownScript", "keyUpScript"}
	primaryScripts := object{}
	for _, slot := range slots {
		primaryScripts[slot] = primaryScriptName()
	}
	schemas["StudioPrimaryScripts"] = strictObject(slots, primaryScripts)
	schemas["StudioPrimaryScripts"].(object)["description"] = "Current movie-wide Stage handlers for pointer and keyboard presses and releases. mouseUpScript includes upOutside. Other phases still use the unnamed primary handlers. Reset restores the defaults."
	schemas["StudioPointerPhase"] = behaviorChoice("down", "up", "upOutside", "enter", "leave", "move", "drag", "cancel", "doubleClick", "within")
	schemas["StudioBehaviorTrialEvent"] = withStudioEventFields(withStudioMessageData(strictObject([]string{"kind", "sceneId", "frame", "tick", "arrivalOrdinal"}, object{
		"kind":    studioBehaviorEventKinds(),
		"sceneId": explicitID, "frame": count, "tick": count, "arrivalOrdinal": count,
		"spriteId": optionalID, "castId": optionalID, "spanId": optionalID, "bodyId": optionalID, "input": ref("StudioSpriteActivationInput"),
		"message": signal, "senderSpriteId": optionalID, "senderBindingId": explicitID,
		"colliderId": explicitID, "otherBodyId": explicitID, "otherColliderId": explicitID, "contactId": explicitID,
		"contactKind": behaviorChoice("begin", "impact", "end"), "normalImpulseMilliNs": count,
	})))
	schemas["StudioBehaviorTrialEvent"].(object)["description"] = "One event for the selected scope. Supply spriteId and spanId on sprite events, input on activation, and message, senderSpriteId and senderBindingId on message events. Only spriteMessage, castMessage, frameMessage and movieMessage accept a typed payload or an ordered args array. All four include spriteId and spanId. The last three also require castId. Contact events require body and collider pairs. Begin, Impact and End also require contactId, contactKind and normalImpulseMilliNs. Non-impact impulse is zero. An empty span identifies an untimed sprite. Timers require periodMs, dueTick and iteration. For timer and spriteTimer also supply timerName, repeating, persistent, senderBindingId and senderSpriteId. Supply handler for a named timer, spriteTimer, timeOut, primaryPointer or primaryKey callback. Omit it for an unnamed handler. Use instance only for movie-scope child methods on timer, moviePrepared, movieStarted, movieStopped, framePrepared or frameExited. Use activity for timeOut. For pointer events supply phase, pointerType, button, x, y, shift, ctrl, alt, meta and charIndex, wordIndex and lineIndex (zero when no glyph is hit). Include spriteId, castId, spanId and bodyId, empty where inapplicable. Only primaryPointer, framePointer and moviePointer can have an empty spriteId and castId for the Stage background. For keyboard events supply phase down, up or cancel, key, code, repeat and the four modifier flags, plus all four target IDs. Only primaryKey, frameKey and movieKey allow the Stage background. For media events supply castId, spriteId, spanId, bodyId, mediaKind, channel and timeMs. Audio has empty spriteId, spanId and bodyId and can target Cast, frame or movie handlers. Video requires a spriteId and can also target sprite handlers. Only cue events require cuePointNumber and cuePointName. Omit both on end events. Panorama events require spriteId, castId, spanId, bodyId, panoramaNode, targetNodeId, hotspotId, pan, tilt and fieldOfView. Use hotspotId zero on node entry or a scripted node exit."

	schemas["StudioBehaviorTrialSavedSelector"] = studioShape("saved", []string{"baseVersion", "definitionId", "scope"}, object{
		"baseVersion": revision, "definitionId": behaviorID(), "scope": scope,
	})
	schemas["StudioBehaviorTrialCapturedSelector"] = studioShape("captured", []string{"runId", "snapshotId", "traceIndex"}, object{
		"runId": id, "snapshotId": count, "traceIndex": count,
	})
	schemas["StudioBehaviorTrialInput"] = strictObject([]string{"source"}, object{
		"source":               object{"oneOf": []any{ref("StudioBehaviorTrialSavedSelector"), ref("StudioBehaviorTrialCapturedSelector")}},
		"fields":               ref("StudioFieldState"),
		"editShortCutsEnabled": object{"type": "boolean", "description": "Set movie-wide field clipboard permission at handler entry in this trial only. Omit to use the captured value if recorded, otherwise true."},
		"frameTempo":           studioFrameTempo("Live tempo at handler entry. Defaults to the captured rate or 30 fps."),
		"clock":                ref("StudioClock"),
		"timerStartTick":       studioTimerStartTick(),
		"randomSeed":           studioRandomSeed("Script random seed at handler entry for this trial. Omit to use the captured seed or 1 if none was recorded. Zero is a valid seed."),
		"traceSettings":        ref("StudioScriptTraceSettings"),
		"timeoutState":         ref("StudioTimeoutState"),
		"floatPrecision":       studioFloatPrecision("Override decimal display precision at handler entry. Omit to use the captured value or the movie default. Scripts that use the property start with 4 places. Movies without it keep compact formatting."),
		"authoredFrameTempo":   studioFrameTempo("Saved tempo to restore on puppetTempo 0. Defaults to the captured rate or 30 fps."),
		"itemDelimiter":        studioItemDelimiter("Override the delimiter at handler entry for this trial. Omit to use the recorded value or a comma."),
		"event":                ref("StudioBehaviorTrialEvent"), "parameters": values, "listenerSpriteIds": ref("StudioMessageListeners"), "spriteGeometry": ref("StudioSpriteGeometrySamples"), "spriteHits": ref("StudioSpriteHits"), "keyboard": ref("StudioKeyboardState"), "timers": ref("StudioTrialTimers"),
		"inputState": ref("StudioInputState"),
	})
	schemas["StudioBehaviorTrialInput"].(object)["description"] = "Supply a complete event for a saved source. A captured selector uses the selected trace event and captured attachment parameters when those fields are omitted. An explicit parameters map supplies the complete set of overrides. For input readers, inputState supplies a complete snapshot independent of the delivery target. Omit it on a captured source to reuse the recorded values."

	sourceFields := object{
		"baseVersion": revision, "definitionId": behaviorID(), "name": text, "scope": scope,
		"version": object{"type": "integer", "enum": []int{4}}, "source": behaviorText(32768),
	}
	sourceKeys := []string{"baseVersion", "definitionId", "name", "scope", "version", "source"}
	schemas["StudioBehaviorTrialSavedSource"] = studioShape("saved", sourceKeys, clone(sourceFields))
	sourceFields["runId"], sourceFields["snapshotId"], sourceFields["traceIndex"] = id, count, count
	sourceFields["instanceId"], sourceFields["traceLocation"] = id, location
	sourceFields["resumedFromLine"] = object{"type": "integer", "minimum": 1, "description": "The captured event came from a resumed handler. Its isolated trial starts at handler entry without saved locals."}
	schemas["StudioBehaviorTrialCapturedSource"] = studioShape(
		"captured", append(sourceKeys, "runId", "snapshotId", "traceIndex", "instanceId", "traceLocation"), sourceFields,
	)
	schemas["StudioBehaviorTrialPhysics"] = object{"oneOf": []any{
		strictObject([]string{"kind", "bodyId"}, object{"kind": behaviorChoice("add", "remove"), "bodyId": text}),
		strictObject([]string{"kind", "bodyId", "x", "y"}, object{"kind": behaviorChoice("impulse", "force"), "bodyId": text, "x": number, "y": number}),
		studioShape("velocity", []string{"bodyId", "x", "y"}, object{"bodyId": text, "x": number, "y": number, "angularRadps": number}),
	}}
	effect := func(kind string, keys []string, fields object) object {
		fields["line"], fields["column"] = ordinal, ordinal
		return studioShape(kind, append([]string{"line", "column"}, keys...), fields)
	}
	setTimeout := effect("setTimeout", []string{"periodMs", "activity"}, object{"periodMs": ref("StudioTimerPeriod"), "activity": ref("StudioTimeoutActivity")})
	// Only the two independent reset flags can select neither input.
	setTimeout["not"] = object{"properties": object{"activity": behaviorChoice("none")}}
	setTimeoutProperty := effect("setTimeoutProperty", []string{"property", "value"}, object{
		"property": behaviorChoice(timeoutKeys...),
		"value":    object{"oneOf": []any{object{"type": "integer", "minimum": 0, "maximum": 5184000}, boolean, timeoutHandler}},
	})
	var assignments []any
	for _, key := range timeoutKeys {
		assignments = append(assignments, object{"properties": object{"property": behaviorChoice(key), "value": timeoutFields[key]}})
	}
	setTimeoutProperty["anyOf"] = assignments
	setTimeoutProperty["description"] = "Assign one movie inactivity property. The pause and continue commands write pauseState. A trial only proposes these changes."
	move := effect("setSpritePosition", []string{"spriteId"}, object{"spriteId": explicitID, "x": coordinate, "y": coordinate})
	move["anyOf"] = []any{object{"required": []string{"x"}}, object{"required": []string{"y"}}}
	move["description"] = "One or both registration coordinates before live constraints, ownership and span checks. Setting loc supplies both coordinates."
	resize := effect("setSpriteRect", []string{"spriteId", "left", "top", "right", "bottom"}, object{
		"spriteId": explicitID, "left": coordinate, "top": coordinate, "right": coordinate, "bottom": coordinate,
	})
	resize["description"] = "Set the event sprite's rectangle in Stage pixels. Require right > left and bottom > top."
	constraint := effect("setSpriteConstraint", []string{"spriteId"}, object{"spriteId": explicitID, "targetId": id})
	constraint["description"] = "Constrain this sprite to the target bounds. An omitted targetId clears the constraint."
	selection := effect("setFieldSelection", []string{"spriteId", "start", "end"}, object{
		"spriteId": explicitID, "start": studioFieldOffset(), "end": studioFieldOffset(),
	})
	selection["description"] = "Select a range on the event sprite's text field, including a read-only field. Use ordered offsets within the text, with an exclusive end. Equal offsets place the caret."
	replaceField := effect("setFieldText", []string{"spriteId", "text"}, object{
		"spriteId": explicitID, "text": fieldText, "runs": ref("StudioTextRuns"),
	})
	replaceField["description"] = "Replace the event sprite's field text and move the caret to the end. VNS 4 fieldHTML and fieldRTF assignments produce decoded text and optional inline runs with styles or internal link names. With studioRichTextChunks, partial edits by put and delete return the complete text with updated runs. Using put into or set fieldText for the whole field clears inline formatting. Plain text omits runs. The field keeps its base style. No raw markup is applied."
	replaceSelection := effect("setSelectedText", []string{"spriteId", "text"}, object{"spriteId": explicitID, "text": fieldText})
	replaceSelection["description"] = "Replace just the selection, preserving surrounding formatting. Empty text deletes a selection. An empty selection inserts at the caret."
	spriteEditable := effect("setSpriteEditable", []string{"spriteId", "editable"}, object{"spriteId": explicitID, "editable": boolean})
	spriteEditable["description"] = "Sprite events only. Set field entry for the event sprite during its current span."
	memberEditable := effect("setMemberEditable", []string{"spriteId", "editable"}, object{"spriteId": explicitID, "editable": boolean})
	memberEditable["description"] = "Sprite events only. Set field entry for all fields sharing the event sprite's Cast member for this run."
	drawingName := object{
		"type": "string", "minLength": 1, "maxLength": 80, "pattern": `\S`,
		"not":         object{"pattern": `[\x00-\x1f\x7f-\x9f]`},
		"description": "Nonblank name shared by all handlers in the run. Up to 80 UTF-16 units without control characters.",
	}
	drawingColor := object{"type": "string", "pattern": `^#[0-9a-fA-F]{6}$`}
	dimension := object{"type": "integer", "minimum": 1, "maximum": 100000}
	filledShape := func(kind string) object {
		return effect(kind, []string{"name", "x", "y", "width", "height", "color"}, object{
			"name": drawingName, "x": coordinate, "y": coordinate, "width": dimension, "height": dimension, "color": drawingColor,
		})
	}
	schemas["StudioDrawRectangle"] = filledShape("drawRectangle")
	schemas["StudioDrawEllipse"] = filledShape("drawEllipse")
	schemas["StudioDrawLine"] = effect("drawLine", []string{"name", "x", "y", "x2", "y2", "width", "color"}, object{
		"name": drawingName, "x": coordinate, "y": coordinate, "x2": coordinate, "y2": coordinate,
		"width": object{"type": "integer", "minimum": 1, "maximum": 128}, "color": drawingColor,
	})
	schemas["StudioDrawing"] = object{
		"oneOf":       []any{ref("StudioDrawRectangle"), ref("StudioDrawEllipse"), ref("StudioDrawLine")},
		"description": "Coordinates and dimensions are whole Stage pixels. For a filled shape x and y locate the top left of its bounding box. For a line x and y give the start, x2 and y2 the end, and width the stroke width. Line and column identify the source statement.",
	}
	eraseDrawing := effect("eraseDrawing", []string{"name"}, object{"name": drawingName})
	eraseDrawing["description"] = "Remove the named drawing if present. An unknown name leaves the layer unchanged."

	channel := object{"type": "integer", "minimum": 1, "maximum": 128}
	angle := object{"type": "integer", "minimum": -360, "maximum": 360, "description": "Rotation in whole degrees."}
	runtimeOffset := studioNumber(-1000000, 1000000)
	runtimeOffset["description"] = "Unrotated top-left transform offset in Stage pixels. A registration-point move can produce a fractional value."
	schemas["StudioRuntimeSprite"] = strictObject([]string{"spriteId", "castId", "channel", "x", "y", "width", "height", "angle", "visible", "layer"}, object{
		"spriteId": id, "castId": id, "channel": channel, "x": runtimeOffset, "y": runtimeOffset, "width": studioLiveDimension(), "height": studioLiveDimension(),
		"angle": angle, "visible": boolean, "layer": channel, "text": fieldText,
		"directToStage": object{"type": "boolean", "default": false, "description": "Foreground setting for a runtime vector placement. Changing to different artwork clears it."},
	})
	schemas["StudioRuntimeSprite"].(object)["description"] = "A placement owned by the run. Its castId identifies a saved Cast member or temporary artwork in runtimeBitmaps or runtimeVectors. Placing the same source again on this channel keeps its spriteId, angle, visibility, layer, text and Direct to Stage mode. A different source starts with a new spriteId, zero angle, visible and layer equal to channel."
	member := object{"type": "string", "minLength": 1, "maxLength": 16384, "pattern": `\S`, "description": "A literal quoted name matching exactly one Cast shape, vector, bitmap image, animated GIF (with studioRuntimeGifs) or text member. The entire script is limited to 16,384 UTF-16 units."}
	directMember := clone(member)
	directMember["description"] = "A literal quoted name identifying exactly one video or animated GIF member."
	placeSprite := effect("placeSprite", []string{"channel", "member", "x", "y", "width", "height"}, object{
		"channel": channel, "member": member, "x": coordinate, "y": coordinate, "width": dimension, "height": dimension,
	})
	bitmapName, bitmapSize := studioRuntimeArtworkName("RGBA bitmap"), studioBitmapSize()
	bitmapColor := object{"type": "string", "pattern": `^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$`, "description": "RGB or RGBA hex. Omitted alpha means opaque. The effect retains the supplied case."}
	offset := object{"type": "integer", "minimum": -256, "maximum": 256}
	pixel := object{"type": "integer", "minimum": 0, "maximum": 255, "description": "Zero-based coordinate inside the named bitmap."}
	createBitmap := effect("createBitmap", []string{"bitmap", "width", "height"}, object{
		"bitmap": bitmapName, "width": bitmapSize, "height": bitmapSize,
	})
	createBitmap["description"] = "Create a transparent image or clear and resize the existing one under the same name. All placements keep the same castId."
	paintBitmap := effect("paintBitmap", []string{"bitmap", "shape", "filled", "x", "y", "width", "height", "color"}, object{
		"bitmap": bitmapName, "shape": behaviorChoice("rectangle", "ellipse"), "filled": boolean, "x": offset, "y": offset, "width": bitmapSize, "height": bitmapSize, "color": bitmapColor,
	})
	paintBitmap["description"] = "Paint a solid shape when filled is true or a one-pixel outline otherwise. Clip to the bitmap."
	setPixel := effect("setPixel", []string{"bitmap", "x", "y", "color"}, object{
		"bitmap": bitmapName, "x": pixel, "y": pixel, "color": bitmapColor,
	})
	copyPixels := effect("copyPixels", []string{"source", "bitmap", "x", "y"}, object{
		"source": bitmapName, "bitmap": bitmapName, "x": offset, "y": offset, "mask": bitmapName,
	})
	copyPixels["description"] = "Copy the whole source into the destination bitmap at x,y. Clip to the destination. An optional mask uses the alpha channel of an image the size of the source."
	placeBitmap := effect("placeBitmap", []string{"channel", "bitmap", "x", "y", "width", "height"}, object{
		"channel": channel, "bitmap": bitmapName, "x": coordinate, "y": coordinate, "width": dimension, "height": dimension,
	})
	placeBitmap["description"] = "Place this temporary bitmap on a runtime sprite channel in Stage pixels. Every sprite with this source sees subsequent pixel edits."
	removeSprite := effect("removeSprite", []string{"channel"}, object{"channel": channel})
	removeSprite["description"] = "Release this runtime channel. Removing an empty channel has no effect."
	puppetSprite := effect("puppetSprite", []string{"enabled"}, object{"scoreChannel": studioScoreChannelNumber(), "enabled": boolean})
	puppetSprite["description"] = "Pin an occupied Score channel or release it. An omitted scoreChannel targets the event sprite's saved placement. Releasing an existing empty channel has no effect."
	setSpriteMoveable := effect("setSpriteMoveable", []string{"enabled"}, object{"scoreChannel": studioScoreChannelNumber(), "enabled": boolean})
	setSpriteMoveable["description"] = "Allow or disable direct dragging for the active placement on a saved Score channel. Omit scoreChannel for the event sprite."
	startTime, stopTime := studioMovieRange()
	startTimeMs, endTimeMs := studioSoundRange()
	soundEffect := func(kind string) object {
		return effect(kind, []string{"channel", "member"}, object{
			"channel": studioSoundChannel(), "member": text, "startTimeMs": startTimeMs, "endTimeMs": endTimeMs,
		})
	}
	effects := []any{
		move, constraint,
		effect("setSpriteOpacity", []string{"spriteId", "percent"}, object{"spriteId": explicitID, "percent": object{"type": "integer", "minimum": 0, "maximum": 100}}),
		effect("setFieldFocus", []string{"targetId"}, object{"targetId": explicitID}),
		replaceField, selection, replaceSelection,
		effect("setSpriteColor", []string{"spriteId", "color"}, object{"spriteId": explicitID, "color": text}),
		effect("highlightSprite", []string{"spriteId", "color", "durationTicks"}, object{"spriteId": explicitID, "color": text, "durationTicks": ordinal}),
		effect("physics", []string{"command"}, object{"command": ref("StudioBehaviorTrialPhysics")}),
		effect("setExploreControl", []string{"controlId", "value"}, object{"controlId": text, "value": object{"oneOf": []any{boolean, number}}}),
		effect("signalScore", []string{"signal"}, object{"signal": signal}),
		effect("puppetTempo", []string{"fps"}, object{"fps": studioPuppetTempo()}),
		effect("holdScore", nil, object{}),
		effect("playScore", nil, object{}),
		effect("stepScoreForward", nil, object{}),
		effect("stepScoreBackward", nil, object{}),
		effect("setMovieRate", []string{"spriteId", "rate"}, object{"spriteId": explicitID, "rate": object{"type": "number", "minimum": 0, "maximum": 16, "not": object{"type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 0.0625, "exclusiveMaximum": true}}}),
		effect("setMovieTime", []string{"spriteId", "time"}, object{"spriteId": explicitID, "time": object{"type": "integer", "minimum": 0, "maximum": 36288000, "description": "Sixtieths of a second. Playback clamps to the active source range."}}),
		effect("setSpriteDirectToStage", []string{"spriteId", "enabled"}, object{"spriteId": explicitID, "enabled": boolean}),
		effect("setChannelDirectToStage", []string{"channel", "enabled"}, object{"channel": channel, "enabled": boolean}),
		effect("setDirectToStage", []string{"member", "enabled"}, object{
			"member":  directMember,
			"enabled": boolean,
		}),
		effect("setTrackEnabled", []string{"spriteId", "track", "enabled"}, object{"spriteId": explicitID, "track": studioTrackNumber(), "enabled": boolean}),
		soundEffect("playSound"), soundEffect("queueSound"),
		effect("pauseSound", []string{"channel"}, object{"channel": studioSoundChannel()}),
		effect("resumeSound", []string{"channel"}, object{"channel": studioSoundChannel()}),
		effect("stopSound", []string{"channel"}, object{"channel": studioSoundChannel()}),
		effect("setSoundVolume", []string{"channel", "volume"}, object{"channel": studioSoundChannel(), "volume": studioNumber(0, 1)}),
		effect("setSoundLoop", []string{"channel", "enabled"}, object{"channel": studioSoundChannel(), "enabled": boolean}),
		effect("setSoundMute", []string{"channel", "enabled"}, object{"channel": studioSoundChannel(), "enabled": boolean}),
		withStudioMessageData(effect("spriteSend", []string{"name", "spriteId"}, object{"name": signal, "spriteId": id, "delayTicks": ordinal})),
		withStudioMessageData(effect("spriteBroadcast", []string{"name", "spriteIds"}, object{"name": signal, "spriteIds": object{"type": "array", "uniqueItems": true, "maxItems": 128, "items": id}, "delayTicks": ordinal})),
		effect("gotoScoreMarker", []string{"markerId"}, object{"markerId": id}),
		effect("gotoScoreFrame", []string{"frame"}, object{"frame": object{"type": "integer", "minimum": 0, "description": "Zero-based frame in the event scene. Live playback checks the scene length."}}),
		effect("loopScoreMarker", nil, object{}),
		effect("playScoreMarker", []string{"markerId"}, object{"markerId": id}),
		effect("playDone", nil, object{}),
		effect("resetElapsedTimer", nil, object{}),
		effect("setRandomSeed", []string{"seed"}, object{"seed": studioRandomSeed("New seed for the movie-wide script random stream.")}),
		effect("setFloatPrecision", []string{"precision"}, object{"precision": studioFloatPrecision("New movie-wide display precision. Positive values keep trailing zeros, zero rounds to a whole number and negative values trim trailing zeros after rounding to the specified number of places.")}),
		withTimerTarget(effect("startTimer", []string{"name", "periodMs", "repeating", "persistent"}, object{"name": timerText(), "periodMs": ref("StudioTimerPeriod"), "repeating": boolean, "persistent": boolean})),
		effect("setTimerHandler", []string{"name", "handler"}, object{"name": timerText(), "handler": timerText()}),
		effect("setTimerPeriod", []string{"name", "periodMs"}, object{"name": timerText(), "periodMs": ref("StudioTimerPeriod")}),
		effect("cancelTimer", []string{"name"}, object{"name": timerText()}),
		setTimeout,
		effect("cancelTimeout", nil, object{}),
		effect("setPrimaryScript", []string{"slot", "handler"}, object{"slot": behaviorChoice(slots...), "handler": primaryScriptName()}),
		effect("flushInputEvents", nil, object{}),
		spriteEditable, memberEditable,
		ref("StudioDrawRectangle"), ref("StudioDrawEllipse"), ref("StudioDrawLine"), eraseDrawing,
		createBitmap, paintBitmap, setPixel, copyPixels, placeBitmap,
		placeSprite, removeSprite,
		effect("setSpriteAngle", []string{"channel", "angle"}, object{"channel": channel, "angle": angle}),
		effect("setSpriteVisible", []string{"channel", "visible"}, object{"channel": channel, "visible": boolean}),
		effect("setSpriteLayer", []string{"channel", "layer"}, object{"channel": channel, "layer": channel}),
		effect("setSpriteText", []string{"channel", "text"}, object{"channel": channel, "text": fieldText}),
		puppetSprite, setSpriteMoveable, resize,
		effect("setEditShortCutsEnabled", []string{"enabled"}, object{"enabled": boolean}),
		effect("scrollByLine", []string{"spriteId", "amount"}, object{"spriteId": explicitID, "amount": fieldScrollPixels(-8000000, "Signed number of visual lines. Positive scrolls down, negative scrolls up.")}),
		effect("scrollByPage", []string{"spriteId", "amount"}, object{"spriteId": explicitID, "amount": fieldScrollPixels(-8000000, "Signed number of pages of visible lines. Positive scrolls down, negative scrolls up.")}),
		effect("setScrollTop", []string{"spriteId", "amount"}, object{"spriteId": explicitID, "amount": fieldScrollPixels(-8000000, "Absolute vertical offset in CSS pixels. Playback clamps the offset to the measured range.")}),
		effect("setItemDelimiter", []string{"delimiter"}, object{"delimiter": studioItemDelimiter("Proposed movie-wide item delimiter.")}),
	}
	effects = append(effects, studioVectorTrialEffects(schemas, effect, drawingColor, channel, coordinate, dimension)...)
	fadeDuration := object{"type": "integer", "minimum": 1, "maximum": 604800000, "description": "Fade duration in whole milliseconds. The trial reports 1000 when the script omits the duration."}
	effects = append(effects,
		effect("setSoundPan", []string{"channel", "pan"}, object{"channel": studioSoundChannel(), "pan": studioSoundPan()}),
		effect("fadeInSound", []string{"channel", "durationMs"}, object{"channel": studioSoundChannel(), "durationMs": fadeDuration}),
		effect("fadeOutSound", []string{"channel", "durationMs"}, object{"channel": studioSoundChannel(), "durationMs": fadeDuration}),
		effect("fadeSoundTo", []string{"channel", "volume", "durationMs"}, object{"channel": studioSoundChannel(), "volume": studioNumber(0, 1), "durationMs": fadeDuration}),
		effect("setMovieStartTime", []string{"spriteId", "time"}, object{"spriteId": explicitID, "time": startTime}),
		effect("setMovieStopTime", []string{"spriteId", "time"}, object{"spriteId": explicitID, "time": stopTime}),
		effect("setPan", []string{"spriteId", "value"}, object{"spriteId": explicitID, "value": studioNumber(-180, 180)}),
		effect("setTilt", []string{"spriteId", "value"}, object{"spriteId": explicitID, "value": studioNumber(-90, 90)}),
		effect("setFieldOfView", []string{"spriteId", "value"}, object{"spriteId": explicitID, "value": studioNumber(20, 110)}),
		effect("setPanoramaNode", []string{"spriteId", "value"}, object{"spriteId": explicitID, "value": studioPanoramaID(1)}),
		effect("enableHotspot", []string{"spriteId", "hotspotId", "enabled"}, object{"spriteId": explicitID, "hotspotId": studioPanoramaID(1), "enabled": boolean}),
		effect("cancelNavigation", nil, object{}),
		effect("pauseGif", []string{"spriteId"}, object{"spriteId": explicitID}),
		effect("resumeGif", []string{"spriteId"}, object{"spriteId": explicitID}),
		effect("rewindGif", []string{"spriteId"}, object{"spriteId": explicitID}),
		effect("setGifFrame", []string{"spriteId", "frame"}, object{"spriteId": explicitID, "frame": studioGIFIndex()}),
		effect("pauseChannelGif", []string{"channel"}, object{"channel": channel}),
		effect("resumeChannelGif", []string{"channel"}, object{"channel": channel}),
		effect("rewindChannelGif", []string{"channel"}, object{"channel": channel}),
		effect("setChannelGifFrame", []string{"channel", "frame"}, object{"channel": channel, "frame": studioGIFIndex()}),
		setTimeoutProperty,
	)
	schemas["StudioBehaviorTrialEffect"] = object{"oneOf": effects}
	schemas["StudioBehaviorTrialDiagnostic"] = strictObject([]string{"code", "message", "line", "column"}, object{
		"code":    behaviorChoice("version", "syntax", "type", "context", "binding", "limit"),
		"message": text, "line": ordinal, "column": ordinal,
	})
	schemas["StudioBehaviorTrialSuccess"] = strictObject([]string{"ok", "event", "parameters", "initialProperties", "properties", "effects", "handler"}, object{
		"ok": object{"type": "boolean", "enum": []bool{true}}, "event": ref("StudioBehaviorTrialEvent"), "parameters": values,
		"suspendedAtLine":      object{"type": "integer", "minimum": 1, "description": "The trial proposed a sequence call and stopped before the rest of the handler. Continue in live playback."},
		"listenerSpriteIds":    ref("StudioMessageListeners"),
		"fields":               ref("StudioFieldState"),
		"editShortCutsEnabled": studioEditShortCutsSample(),
		"itemDelimiter":        studioItemDelimiterSample(),
		"frameTempo":           studioFrameTempo("Live frames per second at handler entry."),
		"clock":                ref("StudioClock"),
		"timerStartTick":       studioTimerStartTick(),
		"randomSeed":           studioRandomSeed("Script random seed at handler entry. Use this seed to repeat the trial."),
		"nextRandomSeed":       studioRandomSeed("Final script random seed when the handler draws a random number or sets the seed. Pass this as randomSeed to continue the stream in another trial."),
		"traceSettings":        ref("StudioScriptTraceSettings"),
		"timeoutState":         ref("StudioTimeoutState"),
		"floatPrecision":       studioFloatPrecision("Decimal display precision at handler entry, included when used or supplied."),
		"nextTraceSettings":    ref("StudioScriptTraceSettings"),
		"nextFloatPrecision":   studioFloatPrecision("Final decimal display precision when the handler assigns the property. Pass it as floatPrecision to continue in another trial."),
		"authoredFrameTempo":   studioFrameTempo("Saved frames per second at handler entry."),
		"spriteGeometry":       ref("StudioSpriteGeometrySamples"), "spriteHits": ref("StudioSpriteHits"), "keyboard": ref("StudioKeyboardState"), "timers": ref("StudioTrialTimers"),
		"inputState":  ref("StudioInputState"),
		"propagation": behaviorChoice("pass", "stopEvent"),
		"output": object{
			"type": "array", "minItems": 1, "maxItems": 64, "items": ref("StudioBehaviorTrialOutput"),
			"description": "Trial output in execution order. Each category has its own limit of 32 entries and 4,096 UTF-16 code units, for up to 32 printed values shared by put, showGlobals and showLocals, plus 32 statement traces. Absent when the handler produced no output. Excludes load records and live logs.",
		},
		"outputTruncated": object{"type": "boolean", "enum": []bool{true}, "description": "Present when a value was clipped or an output entry was omitted."},
		"initialGlobals":  ref("StudioBehaviorProperties"), "globals": ref("StudioBehaviorProperties"),
		"initialProperties": ref("StudioBehaviorProperties"), "properties": ref("StudioBehaviorProperties"), "effects": behaviorArray(ref("StudioBehaviorTrialEffect")), "handler": location,
	})
	schemas["StudioBehaviorTrialFailure"] = strictObject([]string{"ok", "stage", "diagnostic"}, object{
		"ok": object{"type": "boolean", "enum": []bool{false}}, "stage": behaviorChoice("compile", "event", "parameters", "handler", "evaluate"),
		"diagnostic": ref("StudioBehaviorTrialDiagnostic"), "path": text,
	})
	schemas["StudioBehaviorTrial"] = strictObject([]string{"diagramId", "source", "result"}, object{
		"diagramId": id,
		"source":    object{"oneOf": []any{ref("StudioBehaviorTrialSavedSource"), ref("StudioBehaviorTrialCapturedSource")}},
		"result":    object{"oneOf": []any{ref("StudioBehaviorTrialSuccess"), ref("StudioBehaviorTrialFailure")}},
	})
}
