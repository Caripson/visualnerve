package main

func studioWaitDevice() object {
	return behaviorChoice("pointer", "key")
}

func studioInputWaitAction() object {
	action := studioShape("waitInput", nil, object{"device": studioWaitDevice(), "markerId": studioUUID()})
	action["description"] = "With capabilities.studioInputWaits, wait for a Stage click or key press. Omit device to accept either. A frame accepts one waitInput and one waitTime alongside signal and media waits. The first release closes all cue waits for this visit. Continue playback or jump to markerId."
	return action
}

func studioTimeWaitAction() object {
	action := studioShape("waitTime", []string{"durationMs"}, object{
		"durationMs": object{"type": "integer", "minimum": 1, "maximum": 3600000},
		"markerId":   studioUUID(),
	})
	action["description"] = "With capabilities.studioInputWaits, wait for durationMs milliseconds on the run clock, then resume frame timing or jump to markerId. Hold lets the timer advance. Pause freezes it. The first release closes every cue wait on that visit."
	return action
}

func addStudioScoreWaitSchemas(schemas, score object) {
	fields := object{"cueId": studioUUID(), "arrivalOrdinal": behaviorInteger(1), "fromTick": behaviorInteger(0), "markerId": studioUUID()}
	input := clone(fields)
	input["device"] = studioWaitDevice()
	schemas["StudioScoreInputWait"] = strictObject([]string{"cueId", "arrivalOrdinal", "fromTick"}, input)
	schemas["StudioScoreInputWait"].(object)["description"] = "Pending Stage input. An omitted device accepts either a click or a key press. fromTick is the opening tick on the run clock."
	score["inputWait"] = ref("StudioScoreInputWait")
	fields["untilTick"] = behaviorInteger(0)
	schemas["StudioScoreTimeWait"] = strictObject([]string{"cueId", "arrivalOrdinal", "fromTick", "untilTick"}, fields)
	schemas["StudioScoreTimeWait"].(object)["description"] = "Pending timer, with its start and deadline in run ticks at 3,000 ticks per second."
	score["timeWait"] = ref("StudioScoreTimeWait")
	palette := strictObject([]string{"pointId", "arrivalOrdinal", "fromTick", "untilTick"}, object{
		"pointId": studioUUID(), "arrivalOrdinal": behaviorInteger(1), "fromTick": behaviorInteger(0), "untilTick": behaviorInteger(1),
	})
	palette["description"] = "Timed palette change on the current visit. Read fromTick and untilTick at 3,000 run ticks per second. It runs independently of cue waits. Automatic frame timing starts once both the transition and any cue waits have finished. Pause freezes the transition. Hold lets it finish."
	schemas["StudioScorePaletteWait"] = palette
	score["paletteWait"] = ref("StudioScorePaletteWait")
}

// The revision guards admission across Reset. Replay already starts in the
// recorded generation and uses the arrival ordinal to identify the visit.
func studioWaitInput(control bool) object {
	required := []string{"device", "arrivalOrdinal"}
	fields := object{"device": studioWaitDevice(), "arrivalOrdinal": behaviorInteger(1)}
	if control {
		required = append(required, "resetRevision")
		fields["resetRevision"] = behaviorInteger(0)
	}
	wait := studioShape("wait-input", required, fields)
	if control {
		wait["description"] = "Release an observed Score waitInput cue. Read arrivalOrdinal from state.score.inputWait and resetRevision from the same run response. A pending Reset or changed revision returns 409 before queuing. The worker ignores inputs for a different visit or device."
	}
	return wait
}

func addStudioScoreWaitTraceFields(trace object) {
	fields := trace["properties"].(object)
	fields["target"], fields["targetId"], fields["castId"] = studioMediaWaitTarget(), studioUUID(), studioUUID()
	fields["cuePointMs"] = studioMediaWaitPoint()
	fields["timeMs"] = behaviorInteger(0)
	fields["timeMs"].(object)["description"] = "Source position at mediaReady, rounded to the nearest millisecond."
	fields["device"] = studioWaitDevice()
	fields["pointId"] = studioUUID()

	// Only mediaReady carries source details. A marker jump is a separate arrival.
	media := []string{"target", "targetId", "castId", "timeMs", "cuePointMs"}
	withAny := func(keys ...string) object {
		var fields []any
		for _, field := range keys {
			fields = append(fields, object{"required": []string{field}})
		}
		return object{"anyOf": fields}
	}
	trace["oneOf"] = []any{
		object{
			"properties": object{"kind": behaviorChoice("mediaReady")},
			"required":   []string{"cueId", "target", "targetId", "castId", "timeMs"},
			"not":        withAny("via", "device", "outcome", "pointId"),
		},
		object{
			"properties": object{"kind": behaviorChoice("waitInput")},
			"required":   []string{"device", "outcome"},
			"not":        withAny(append(media, "via", "pointId")...),
			"oneOf": []any{
				object{"properties": object{"outcome": behaviorChoice("matched")}, "required": []string{"cueId"}},
				object{"properties": object{"outcome": behaviorChoice("ignored")}, "not": object{"required": []string{"cueId"}}},
			},
		},
		object{
			"properties": object{"kind": behaviorChoice("timeReady")},
			"required":   []string{"cueId"},
			"not":        withAny(append(media, "via", "device", "outcome", "pointId")...),
		},
		object{
			"properties": object{"kind": behaviorChoice("paletteReady")},
			"required":   []string{"pointId"},
			"not":        withAny(append(media, "via", "device", "outcome", "cueId", "markerId")...),
		},
		object{
			"properties": object{"kind": object{"not": behaviorChoice("mediaReady", "timeReady", "waitInput", "paletteReady")}},
			"not":        withAny(append(media, "device", "pointId")...),
		},
	}
	trace["anyOf"] = []any{
		object{"properties": object{"via": object{"not": behaviorChoice("media", "input", "time")}}},
		object{"properties": object{"kind": behaviorChoice("arrival")}, "required": []string{"cueId", "markerId"}},
	}
}
