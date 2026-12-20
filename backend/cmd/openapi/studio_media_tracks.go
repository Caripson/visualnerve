package main

const studioTrackControlPolicy = "With capabilities.studioVideoTracks, send stage-track for an active video sprite during Play. Track 1 controls the picture, 2 the original sound and 3 through 18 the saved content.tracks in order. Disabling track 1 freezes only the picture. Enabling a sound or caption replaces the current selection of that kind. Disabling the current selection turns it off. State and replay are per sprite and do not rewrite Cast defaults."

func studioTrackNumber() object {
	return object{"type": "integer", "minimum": 1, "maximum": 18, "description": "One-based video track number. Choose a track that exists on this sprite."}
}

func studioTrackSelection(kind string) object {
	first := 2
	if kind == "text" {
		first = 3
	}
	return object{
		"type": "integer", "minimum": 0, "maximum": 18,
		"not":         object{"type": "integer", "minimum": 1, "maximum": first - 1},
		"description": "Zero means off. A positive number must identify an available " + kind + " track.",
	}
}

func studioMediaContent(schemas, cuePoints object) object {
	name := studioCuePointName()
	name["minLength"] = 1
	name["description"] = "Distinct, trimmed name of 1–80 UTF-16 units. No control characters or unpaired surrogates."
	cue := strictObject([]string{"startMs", "endMs", "text"}, object{
		"startMs": behaviorInteger(0), "endMs": behaviorInteger(1),
		"text": object{
			"type": "string", "minLength": 1, "maxLength": 512, "pattern": `\S`,
			"not":         object{"pattern": `[\x00-\x08\x0b-\x1f\x7f-\x9f]`},
			"description": "Plain caption text up to 512 UTF-16 units. Include visible text, use LF for line breaks, and omit unpaired surrogates. Tabs are allowed.",
		},
	})
	cue["description"] = "Source milliseconds from inclusive startMs to exclusive endMs. End after start and no later than the video's durationMs."
	schemas["StudioTextCue"] = cue
	schemas["StudioMediaTrack"] = object{"oneOf": []any{
		studioShape("audio", []string{"name", "assetId"}, object{"name": name, "assetId": studioUUID()}),
		studioShape("text", []string{"name", "cues"}, object{"name": name, "cues": object{
			"type": "array", "minItems": 1, "maxItems": 1000, "items": ref("StudioTextCue"),
			"description": "Ordered non-overlapping captions in video source time. Adjacent cues can share a boundary.",
		}}),
	}}
	audio, text := studioTrackSelection("audio"), studioTrackSelection("text")
	audio["default"], text["default"] = 2, 0
	content := studioShape("media", []string{"assetId"}, object{
		"directToStage": studioDirectToStage(),
		"assetId":       studioUUID(), "cuePoints": cuePoints, "audioTrack": audio, "textTrack": text,
		"tracks": object{
			"type": "array", "maxItems": 16, "items": ref("StudioMediaTrack"),
			"description": "Video only. Added tracks start at number 3. Audio tracks use existing audio asset UUIDs in this project. The complete assets and captions are included when sharing this member, even when off.",
		},
	})
	content["description"] = "Audio or video original. Only video members accept directToStage, tracks, audioTrack and textTrack. The picture is track 1. Track 2 is the original sound, including on a silent video. When omitted, playback uses original sound and captions are off."
	return content
}

func studioTrackControl() object {
	control := studioShape("stage-track", []string{"spriteId", "track", "enabled"}, object{
		"spriteId": studioUUID(), "track": studioTrackNumber(), "enabled": object{"type": "boolean"},
	})
	control["description"] = studioTrackControlPolicy
	return control
}

func addStudioTrackRuntimeSchemas(schemas object) {
	fields := object{
		"spriteId": studioUUID(), "castId": studioUUID(),
		"audioTrack": studioTrackSelection("audio"), "textTrack": studioTrackSelection("text"),
		"frozenTimeMs": behaviorInteger(0),
	}
	required := []string{"spriteId", "castId", "audioTrack", "textTrack"}
	state := strictObject(required, fields)
	state["description"] = "Live selection on one sprite. If frozenTimeMs is present, display the picture at that source millisecond while audio and captions follow the video clock."
	schemas["StudioVideoTracks"] = state
	sample := clone(fields)
	sample["timeMs"] = behaviorInteger(0)
	schemas["StudioMediaTrackSample"] = strictObject(append(required, "timeMs"), sample)
	schemas["StudioMediaTrackSample"].(object)["description"] = "Selection and source time in milliseconds at handler entry. Captured trials reuse these values from the original trace."
}
