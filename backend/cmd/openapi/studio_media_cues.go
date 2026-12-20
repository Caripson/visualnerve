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

// Keep the event variants on one DTO for both live traces and explicit trials.
func addStudioMediaEventFields(schema object) {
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
	schema["oneOf"] = []any{
		object{"not": object{"anyOf": mediaOnly}},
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
	}
}
