package main

const studioFilmLoopFrameLimit = 3600
const studioFilmLoopItemLimit = 256

func studioFilmLoopContent() object {
	return studioShape("filmLoop", []string{"source", "bounds", "loop", "audio", "framing"}, studioFilmLoopFields())
}

func studioFilmLoopFields() object {
	return object{
		"source": ref("StudioFilmLoopSource"), "bounds": ref("StudioFilmLoopBounds"),
		"loop": object{"type": "boolean"}, "audio": object{"type": "boolean"},
		"framing": behaviorChoice("scale", "crop", "center"),
	}
}

func studioFilmLoopActions(schemas object, dimensions, layerOrder object) []any {
	id, frame := studioUUID(), behaviorInteger(0)
	name := object{"type": "string", "pattern": `\S`}
	bounds := strictObject([]string{"xPx", "yPx", "widthPx", "heightPx"}, clone(dimensions))
	bounds["description"] = "Source rectangle in Stage pixels. Both dimensions must be finite and positive."
	schemas["StudioFilmLoopBounds"] = bounds

	// Scoped IDs let every placement reuse one captured Score and the outer Cast.
	items := func(kind string, min int) object {
		return object{"type": "array", "minItems": min, "maxItems": studioFilmLoopItemLimit, "items": ref(kind)}
	}
	scene := object{"allOf": []any{ref("StudioScene"), object{"properties": object{
		"frameCount": object{"type": "integer", "minimum": 1, "maximum": studioFilmLoopFrameLimit},
	}}}}
	tracks := behaviorArray(ref("StudioTrack"))
	tracks["maxItems"] = 5 * studioFilmLoopItemLimit
	source := strictObject([]string{"scene", "channels", "sprites", "spans", "tracks", "audioClips", "stageLayerOrder"}, object{
		"scene": scene, "channels": items("StudioChannel", 1), "sprites": items("StudioSprite", 1),
		"spans": items("StudioSpan", 1), "tracks": tracks, "audioClips": items("StudioAudioClip", 0), "stageLayerOrder": layerOrder,
	})
	source["description"] = "A single Score scene starting at frame zero. IDs are local except for Cast references to shapes, vectors, images, static text or audio originals in the parent project. Each sprite and channel must occur in a span. Maximum 3,600 frames and 20,000 summed span frames. Nested loops, interactive fields, video, animated GIFs, chart links, physics and moveable spans are unsupported."
	schemas["StudioFilmLoopSource"] = source

	playback := strictObject(nil, object{
		"startFrame": object{"type": "integer", "minimum": 0, "maximum": studioFilmLoopFrameLimit - 1, "description": "Zero-based starting frame within the Film Loop source. Omit for frame zero."},
		"loop":       object{"type": "boolean"}, "audio": object{"type": "boolean"},
	})
	playback["description"] = "Playback overrides for a Film Loop sprite only. Omitted loop and audio settings inherit the Cast member's values. Across all Film Loop sprites the project permits up to 4,096 local sprites and audio clips combined, including at most 256 audio clips."
	schemas["StudioSpriteFilmLoop"] = playback
	settings := clone(playback)
	settings["nullable"] = true
	settings["description"] = "Replace this sprite's playback overrides. Null clears all overrides."

	captureFields := studioFilmLoopFields()
	delete(captureFields, "source")
	delete(captureFields, "bounds")
	captureFields["name"] = name
	captureFields["sceneId"] = id
	captureFields["firstFrame"] = frame
	captureFields["endFrame"] = behaviorInteger(1)
	spanIDs := uuidList(studioFilmLoopItemLimit)
	spanIDs["minItems"] = 1
	captureFields["spanIds"] = spanIDs
	captureFields["audioClipIds"] = uuidList(studioFilmLoopItemLimit)
	captureFields["loop"].(object)["default"] = true
	captureFields["audio"].(object)["default"] = true
	captureFields["framing"].(object)["default"] = "scale"
	capture := behaviorAction("filmLoop.capture", []string{"name", "sceneId", "spanIds", "firstFrame", "endFrame"}, captureFields)
	capture["description"] = "Capture a saved Score range as a new Film Loop Cast member. The first frame is inclusive and the end exclusive. Playback defaults to scale, loop and audio enabled. Only listed audioClipIds are included. The original scene stays editable. The result id is the new Cast UUID. Read it before placing the loop with sprite.placeAtPlayhead."
	restore := behaviorAction("filmLoop.restore", []string{"castId", "sceneId", "firstFrame"}, object{"castId": id, "sceneId": id, "firstFrame": frame})
	restore["description"] = "Restore the local Score to editable channels at firstFrame in the destination scene. Keep shared Cast references and generate new placement IDs. The result id is the first new span UUID. Read spanIds and audioClipIds for the entire restoration."
	changes := studioFilmLoopFields()
	changes["name"] = name
	patch := strictObject(nil, changes)
	patch["minProperties"] = 1
	schemas["StudioFilmLoopChanges"] = patch
	update := behaviorAction("filmLoop.update", []string{"castId", "changes"}, object{"castId": id, "changes": ref("StudioFilmLoopChanges")})
	update["description"] = "Update shared Film Loop settings. Supply the entire source or bounds when replacing either field. A new source recomputes the bounds unless supplied in the same update. The result id is the Cast UUID."
	sprite := behaviorAction("sprite.filmLoop", []string{"spriteId", "settings"}, object{"spriteId": id, "settings": settings})
	sprite["description"] = "Replace or clear playback overrides for one Film Loop sprite. Other placements keep their settings. The result id is the sprite UUID."
	return []any{capture, restore, update, sprite}
}
