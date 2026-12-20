package main

import "slices"

var studioCuePassedKinds = []string{"spriteCuePassed", "castCuePassed", "frameCuePassed", "cuePassed"}
var studioMediaEndedKinds = []string{"spriteMediaEnded", "castMediaEnded", "frameMediaEnded", "mediaEnded"}
var studioMediaEventKinds = slices.Concat(studioCuePassedKinds, studioMediaEndedKinds)

func studioCuePointName() object {
	return object{
		"type": "string", "maxLength": 80,
		"not":         object{"pattern": `^\s|\s$|[\x00-\x1f\x7f-\x9f]`},
		"description": "Trimmed valid Unicode text up to 80 UTF-16 units. Empty names are allowed. Exclude C0 controls, DEL, C1 controls and unpaired surrogates.",
	}
}

func studioMediaCuePosition() object {
	position := strictObject([]string{"castId", "timeMs"}, object{
		"castId": studioUUID(), "timeMs": behaviorInteger(0),
		"channel": studioSoundChannel(), "spriteId": studioUUID(),
	})
	position["oneOf"] = []any{
		object{"required": []string{"channel"}},
		object{"required": []string{"spriteId"}},
	}
	position["description"] = "Source position in whole milliseconds at handler entry for a queried script sound channel or video sprite. Captured trials reuse these trace samples internally. A fresh trial uses the supplied media event's source position, otherwise no playback is assumed."
	return position
}

func studioMediaWaitTarget() object {
	target := behaviorChoice("audio", "video")
	target["description"] = "For audio, targetId is the Score audio clip UUID. For video, targetId is the Score span UUID."
	return target
}

func studioMediaWaitPoint() object {
	return object{
		"type": "integer", "minimum": 0, "maximum": 604800000,
		"description": "Absolute source time of a saved Cast cue point in milliseconds. The point must be at or after the current source position and before the trimmed end.",
	}
}

func studioMediaWaitAction() object {
	action := studioShape("waitMedia", []string{"target", "targetId"}, object{
		"target": studioMediaWaitTarget(), "targetId": studioUUID(),
		"cuePointMs": studioMediaWaitPoint(), "nextCue": object{"type": "boolean", "enum": []bool{true}}, "markerId": studioUUID(),
	})
	action["not"] = object{"required": []string{"cuePointMs", "nextCue"}}
	action["description"] = "With capabilities.studioMediaWaits, save at most one media wait per scene frame. Choose an active audio clip or video span. Set cuePointMs for a specific Cast cue or nextCue to true for the first cue at or after the current source position. Playback continues at 1× to the trimmed end if neither is supplied or no next cue remains. A signal wait at the same frame can release first. On release continue playback or jump to markerId."
	return action
}

func addStudioScoreMediaSchemas(schemas, score object) {
	id, tick := studioUUID(), behaviorInteger(0)
	wait := strictObject([]string{"cueId", "arrivalOrdinal", "target", "targetId", "castId", "fromTick", "untilTick", "sourceTick", "targetTick"}, object{
		"cueId": id, "arrivalOrdinal": behaviorInteger(1), "target": studioMediaWaitTarget(), "targetId": id, "castId": id,
		"fromTick": tick, "untilTick": tick, "sourceTick": tick, "targetTick": tick,
		"cuePointMs": studioMediaWaitPoint(), "nextCue": object{"type": "boolean", "enum": []bool{true}}, "markerId": id,
	})
	wait["description"] = "Media currently advancing at 1× while Score waits. At 3,000 ticks per second, fromTick and untilTick are the start and deadline on the run clock. sourceTick and targetTick are absolute positions in the original recording. A resolved nextCue can also include cuePointMs."
	schemas["StudioScoreMediaWait"] = wait
	score["mediaWait"] = ref("StudioScoreMediaWait")
	schemas["StudioScoreMediaOffset"] = strictObject([]string{"target", "targetId", "extraTicks"}, object{
		"target": studioMediaWaitTarget(), "targetId": id, "extraTicks": tick,
	})
	score["mediaOffsets"] = object{
		"type": "array", "items": ref("StudioScoreMediaOffset"),
		"description": "Additional playback accrued by each Score clip or span during a released media wait, at 3,000 ticks per second. Direct jumps clear these offsets.",
	}
}

func addStudioScoreMediaTraceFields(trace object) {
	fields := trace["properties"].(object)
	fields["target"], fields["targetId"], fields["castId"] = studioMediaWaitTarget(), studioUUID(), studioUUID()
	fields["cuePointMs"] = studioMediaWaitPoint()
	fields["timeMs"] = behaviorInteger(0)
	fields["timeMs"].(object)["description"] = "Source position at mediaReady, rounded to the nearest millisecond."

	// Only mediaReady carries source details. A marker jump is a separate arrival.
	var sourceFields []any
	for _, field := range []string{"target", "targetId", "castId", "timeMs", "cuePointMs"} {
		sourceFields = append(sourceFields, object{"required": []string{field}})
	}
	trace["oneOf"] = []any{
		object{
			"properties": object{"kind": behaviorChoice("mediaReady")},
			"required":   []string{"cueId", "target", "targetId", "castId", "timeMs"},
			"not":        object{"required": []string{"via"}},
		},
		object{
			"properties": object{"kind": object{"not": behaviorChoice("mediaReady")}},
			"not":        object{"anyOf": sourceFields},
		},
	}
	trace["anyOf"] = []any{
		object{"properties": object{"via": object{"not": behaviorChoice("media")}}},
		object{"properties": object{"kind": behaviorChoice("arrival")}, "required": []string{"cueId", "markerId"}},
	}
}

// Keep the event variants on one DTO for both live traces and explicit trials.
func addStudioPlaybackEventFields(schema object) {
	fields := schema["properties"].(object)
	fields["mediaKind"] = behaviorChoice("audio", "video")
	fields["channel"] = object{"type": "integer", "minimum": 0, "maximum": 1000000, "description": "Sound channel 1–8 or one-based Score channel position in the scene for a video sprite. Zero identifies an untimed video."}
	fields["timeMs"] = behaviorInteger(0)
	fields["timeMs"].(object)["description"] = "Source position in whole milliseconds at the cue point or playback end."
	fields["cuePointNumber"] = object{"type": "integer", "minimum": 1, "maximum": 256}
	fields["cuePointName"] = studioCuePointName()

	// Media fields cannot be supplied on other events.
	mediaOnly := []any{object{"properties": object{"kind": behaviorChoice(studioMediaEventKinds...)}}}
	for _, field := range []string{"mediaKind", "channel", "timeMs", "cuePointNumber", "cuePointName"} {
		mediaOnly = append(mediaOnly, object{"required": []string{field}})
	}
	required := []string{"spriteId", "spanId", "bodyId", "castId", "mediaKind", "channel", "timeMs"}
	baseSize := len(schema["required"].([]string)) + len(required)
	empty := object{"type": "string", "maxLength": 0}
	target := object{"type": "string", "pattern": `\S`}
	panorama, panoramaOnly := addStudioPanoramaEventFields(schema)
	schema["oneOf"] = []any{
		object{"not": object{"anyOf": append(mediaOnly, panoramaOnly...)}},
		object{
			"required": required, "properties": object{"castId": target},
			"oneOf": []any{
				object{"properties": object{"kind": behaviorChoice(studioCuePassedKinds...)}, "required": []string{"cuePointNumber", "cuePointName"}, "maxProperties": baseSize + 2},
				object{"properties": object{"kind": behaviorChoice(studioMediaEndedKinds...)}, "maxProperties": baseSize},
			},
			"anyOf": []any{
				object{"properties": object{
					"mediaKind": behaviorChoice("audio"), "channel": object{"type": "integer", "minimum": 1, "maximum": 8},
					"spriteId": empty, "spanId": empty, "bodyId": empty,
					"kind": object{"not": behaviorChoice("spriteCuePassed", "spriteMediaEnded")},
				}},
				object{"properties": object{"mediaKind": behaviorChoice("video"), "spriteId": target}},
			},
		},
		panorama,
	}
}
