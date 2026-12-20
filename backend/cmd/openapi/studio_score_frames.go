package main

func studioScoreFrameActions() []any {
	id := studioUUID()
	frame := behaviorInteger(0)
	channels := object{
		"type": "array", "minItems": 1, "uniqueItems": true, "items": id,
		"description": "Contiguous sprite channels in source scene order. Omit both channelIds and effects to select whole frames. Supplying either list selects only the named lanes.",
	}
	effects := object{
		"type": "array", "minItems": 1, "maxItems": 6, "uniqueItems": true,
		"items":       behaviorChoice("markers", "cue", "frameCode", "tempo", "transition", "audio"),
		"description": "Effect lanes in the source scene. Omit both effects and channelIds to select whole frames. Supplying either list selects only the named lanes.",
	}
	const duration = " Whole-frame shifts change scene length. Shifting selected lanes alone keeps the existing length unless more space is needed. Trimming complex curves can generate up to 20,000 sampled keyframes per edit. The result id is the destination scene UUID."

	insert := behaviorAction("frames.insert", []string{"sceneId", "frame", "count"}, object{
		"sceneId": id, "frame": frame, "count": behaviorInteger(1), "channelIds": channels, "effects": effects,
	})
	insert["description"] = "Insert count frames immediately after the zero-based frame. Extend still sprites and their tweens on selected channels. Move later material right. Audio, video and Film Loop spans crossing the insertion split around a gap and resume at the next source frame." + duration

	remove := behaviorAction("frames.delete", []string{"sceneId", "firstFrame", "endFrame"}, object{
		"sceneId": id, "firstFrame": frame, "endFrame": behaviorInteger(1), "channelIds": channels, "effects": effects,
		"shift": object{"type": "boolean", "default": true, "description": "Close the gap. Set false to clear the range and leave later material in place."},
	})
	remove["description"] = "Delete a nonempty interval from firstFrame inclusive to endFrame exclusive. Frames are zero-based. Deleting all frames leaves one empty frame. Unresolved references reject the entire batch." + duration

	paste := behaviorAction("frames.copy", []string{"sceneId", "firstFrame", "endFrame", "targetSceneId", "targetFrame"}, object{
		"sceneId": id, "firstFrame": frame, "endFrame": behaviorInteger(1), "channelIds": channels, "effects": effects,
		"targetSceneId": id, "targetFrame": frame,
		"targetChannelId": object{"type": "string", "format": "uuid", "description": "First destination channel for an explicit channelIds selection. Defaults to the same channel position in the target scene. Whole frames start at the first channel."},
		"shift":           object{"type": "boolean", "default": true, "description": "Insert space at targetFrame. Set targetFrame to the destination frame count to append. Set shift to false to overwrite an interval that fits in the existing scene."},
	})
	paste["not"] = object{"required": []string{"targetChannelId"}, "not": object{"required": []string{"channelIds"}}}
	paste["description"] = "Copy the source interval, including partial spans, from firstFrame inclusive to endFrame exclusive. Paste starting at targetFrame in the same project. Frames are zero-based. Whole-frame copies add missing destination channels in source order. Invalid references reject the entire batch." + duration
	return []any{insert, remove, paste}
}
