package main

const studioGIFFrameLimit = 256
const studioGIFByteLimit = 8 << 20

func studioGIFIndex() object {
	return object{"type": "integer", "minimum": 0, "maximum": studioGIFFrameLimit - 1, "description": "Zero-based index into the shared Cast member's frames."}
}

func studioGIFContent(schemas object) object {
	data := clone(schemas["StudioImageData"].(object))
	data["maxLength"] = 4 * ((studioGIFByteLimit + 2) / 3)
	data["description"] = "Canonical padded standard base64 of one GIF87a or GIF89a file, up to 8,388,608 bytes before encoding. The browser decodes the complete file into composed PNG frames. Each saved PNG must fit 2 MiB, and unique images in the project must fit 8 MiB."
	schemas["StudioGifData"] = data
	schemas["StudioGifFrame"] = strictObject([]string{"assetId", "delayMs"}, object{
		"assetId":        studioUUID(),
		"delayMs":        object{"type": "integer", "minimum": 0, "maximum": 655350, "multipleOf": 10, "description": "GIF frame delay converted from hundredths of a second to milliseconds. Zero uses 100 ms in normal mode."},
		"paletteIndices": studioPaletteIndices(),
	})
	return studioShape("animatedGif", []string{"frames"}, object{
		"frames": object{
			"type": "array", "minItems": 1, "maxItems": studioGIFFrameLimit, "items": ref("StudioGifFrame"),
			"description": "Ordered composed frames. Each assetId must identify a PNG in the project. Every frame has the same width and height. The total is limited to 16 million pixels including repeated frames.",
		},
		"directToStage": studioDirectToStage(),
		"loopCount":     object{"type": "integer", "minimum": 0, "maximum": 65535, "description": "File loop extension. Omission plays once, zero repeats indefinitely and a positive value counts repeats after the initial play."},
	})
}

func studioGIFPlaybackChange(schemas object) object {
	mode := behaviorChoice("normal", "fixed", "lockStep")
	mode["description"] = "normal uses the file's frame delays. fixed uses fixedRate. Both advance during Score holds and waits. lockStep advances one image per Score frame. Defaults to normal."
	playback := strictObject(nil, object{
		"mode":       mode,
		"fixedRate":  object{"type": "integer", "minimum": 1, "maximum": 120, "default": 12, "description": "Images per second in fixed mode."},
		"startFrame": studioGIFIndex(),
		"loopCount":  object{"type": "integer", "minimum": 0, "maximum": 65536, "description": "Total plays for this sprite. Zero repeats indefinitely. Omit to use the file's loop extension."},
		"paused":     object{"type": "boolean", "default": false, "description": "Keep this placement on its startFrame."},
	})
	playback["description"] = "Optional per-sprite settings for animatedGif Cast members. Playback starts at frame zero unless startFrame selects another frame in the member."
	schemas["StudioGifPlayback"] = playback
	change := clone(playback)
	change["nullable"] = true
	change["description"] = "Replace the GIF playback settings for this sprite. Null removes all overrides. Omit gif to retain the current settings."
	return change
}
