package main

import "visualnerve/internal/model"

const studioPath = "/diagrams/{diagramId}/studio"
const studioPlayerPreparePath = studioPath + "/player-packages/prepare"
const studioDuplicatePath = studioPath + "/duplicate"
const studioActionLimit = 32
const studioSpanRangeEditLimit = 256
const studioStageArrangementLimit = 256
const studioSpriteGroupLimit = 256
const studioImageByteLimit = 2 << 20
const studioImageEncodedLimit = 4 * ((studioImageByteLimit + 2) / 3)
const studioMediaByteLimit = 8 << 20
const studioMediaEncodedLimit = 4 * ((studioMediaByteLimit + 2) / 3)
const studioWorkspacePolicy = "Studio is available at https://app.visualnerve.com/ on releases built with VITE_VISUAL_NERVE_STUDIO_RELEASE=1. For staging use https://visualnerve.caripson.com/app/?studio=1 on an enabled build. For loopback development use VITE_VISUAL_NERVE_STUDIO_DEV=1 and ?studio=1. REST and MCP use the local loopback bridge, which must allow the exact browser origin."
const studioDevPolicy = studioWorkspacePolicy + " The connected private Studio workspace must be open and unlocked with accepted storage and the corresponding explicit MCP grant. Use this same path through REST or visual_nerve_request. Active collaboration rooms are excluded."

func studioUUID() object { return object{"type": "string", "format": "uuid"} }

func studioPaletteIndices() object {
	return object{
		"type": "array", "minItems": 1, "maxItems": 256,
		"items":       object{"type": "integer", "minimum": 0, "maximum": 255},
		"description": "Indexed PNG only. Supply one zero-based movie palette index per source PLTE entry, in file order. Repeated indices are allowed. Keep the original alpha and bytes. Use original colors for omitted mappings, missing movie slots or an absent or disabled movie palette.",
	}
}

func studioScenarioID() object {
	return object{"type": "string", "minLength": 1, "maxLength": 300, "description": "Stable saved simulation scenario ID. Omit for the default model."}
}

func studioNumber(minimum, maximum float64) object {
	return object{"type": "number", "minimum": minimum, "maximum": maximum}
}

func studioDirectToStage() object {
	return object{
		"type": "boolean", "default": false,
		"description": "Video or animated GIF only. Display all placements of this member in front of ordinary sprites, runtime sprites and script drawings, ignoring sprite opacity and ink. Keep relative order among direct members. The whole Stage still follows transitions.",
	}
}

func studioScoreChannelNumber() object {
	return object{"type": "integer", "minimum": 1, "maximum": 1000000, "description": "One-based position among saved Score channels in the current scene. Runtime sprites use a separate channel field numbered from 1 through 128."}
}

func studioPalettePoint() object {
	cycle := strictObject([]string{"first", "last", "intervalFrames"}, object{
		"first":          object{"type": "integer", "minimum": 0, "maximum": 254},
		"last":           object{"type": "integer", "minimum": 1, "maximum": 255},
		"intervalFrames": behaviorInteger(1), "reverse": object{"type": "boolean", "default": false},
	})
	cycle["description"] = "Rotate colors in the inclusive zero-based range of the target palette. The first index must be smaller than the last. Every intervalFrames, each color moves one slot forward and the last wraps to the first. Set reverse to rotate backward."
	point := strictObject([]string{"id", "sceneId", "frame", "castId"}, object{
		"id": studioUUID(), "sceneId": studioUUID(), "frame": behaviorInteger(0), "castId": studioUUID(),
		"fadeFrames": behaviorInteger(1), "cycle": cycle,
		"betweenMs": object{"type": "integer", "minimum": 1, "maximum": 3600000, "description": "Hold this frame while interpolating the palette for this many milliseconds on the run clock. Normal frame timing follows. Requires capabilities.studioPaletteTransitions."},
		"fadeVia":   behaviorChoice("black", "white"),
	})
	point["not"] = object{"anyOf": []any{
		object{"required": []string{"fadeFrames", "cycle"}},
		object{"required": []string{"betweenMs", "cycle"}},
		object{"required": []string{"fadeFrames", "betweenMs"}},
	}}
	point["anyOf"] = []any{
		object{"not": object{"required": []string{"fadeVia"}}},
		object{"required": []string{"fadeFrames"}, "properties": object{"fadeFrames": behaviorInteger(2)}},
		object{"required": []string{"betweenMs"}},
	}
	point["description"] = "Select a Cast palette at a scene frame until the next point or scene end. Supply at most one of fadeFrames, betweenMs and cycle. Omit all three to switch immediately. A frame fade must finish at frame + fadeFrames inside the scene and no later than the next point. A fade following a cycle starts with its colors at the preceding frame. With capabilities.studioPaletteTransitions either fade can pass through black or white at the midpoint using fadeVia. A frame fade with fadeVia requires at least two frames and reaches the intermediate color on the later middle frame for odd durations. Omit fadeVia for a direct fade."
	return point
}

func studioTransitionPoint() object {
	offset := object{"type": "number", "minimum": 0, "maximum": 100, "exclusiveMaximum": true}
	size := object{"type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 100}
	area := strictObject([]string{"x", "y", "width", "height"}, object{
		"x": offset, "y": offset, "width": size, "height": size,
	})
	area["description"] = "Optional rectangle in percentages of the Stage from the upper left. Use the saved dimensions or 1280 by 720 when no frame is saved. Both x + width and y + height must be at most 100. Outside the area the incoming picture appears immediately. Omit for the entire Stage."
	direction := behaviorChoice("left", "right", "up", "down")
	direction["description"] = "Direction of travel for wipe or push only. Defaults to left."
	point := strictObject([]string{"id", "sceneId", "frame", "durationFrames", "kind"}, object{
		"id": studioUUID(), "sceneId": studioUUID(), "frame": behaviorInteger(0),
		"durationFrames": object{"type": "integer", "minimum": 1, "maximum": 9007199254740991,
			"description": "Number of frame intervals from the start to the included finishing frame. The transition must finish within the scene."},
		"kind":      behaviorChoice("fadeIn", "fadeOut", "dissolve", "wipe", "push"),
		"direction": direction, "area": area, "from": ref("StudioPosition"),
	})
	point["description"] = "Fade in or out over the Stage background. With capabilities.studioPictureTransitions, dissolve, wipe and push can also specify area and from. The outgoing picture is the saved artwork at from.sceneId and from.frame, without running scripts or physics. Omit from for the previous frame of the same scene, or an empty Stage at frame zero. An explicit source in another scene adds that scene and its dependencies to Player when transitions are enabled."
	point["oneOf"] = []any{
		object{"properties": object{"kind": behaviorChoice("fadeIn", "fadeOut")}, "not": object{"anyOf": []any{
			object{"required": []string{"direction"}}, object{"required": []string{"area"}}, object{"required": []string{"from"}},
		}}},
		object{"properties": object{"kind": behaviorChoice("dissolve")}, "not": object{"required": []string{"direction"}}},
		object{"properties": object{"kind": behaviorChoice("wipe", "push")}},
	}
	return point
}

func studioShape(kind string, required []string, fields object) object {
	fields["kind"] = behaviorChoice(kind)
	return strictObject(append([]string{"kind"}, required...), fields)
}

func addStudioExploreSchemas(schemas object) {
	label := object{"type": "string", "pattern": `\S`, "minLength": 1}
	text := object{"type": "string"}
	boolean := object{"type": "boolean"}
	quantityInputs := func(value, step object) object {
		return object{"oneOf": []any{
			studioShape("number", []string{"initial", "min", "max", "step"}, object{
				"initial": value, "min": value, "max": value, "step": step,
			}),
			studioShape("choice", []string{"initial", "options"}, object{
				"initial": value, "options": object{"type": "array", "minItems": 1, "items": strictObject([]string{"label", "value"}, object{"label": label, "value": value})},
			}),
		}}
	}
	control := func(kind, targetId string, input object) object {
		return strictObject([]string{"id", "label", "help", "unit", "target", "input"}, object{
			"id": studioUUID(), "label": label, "help": text, "unit": text,
			"target": studioShape(kind, []string{targetId}, object{targetId: studioUUID()}), "input": input,
		})
	}
	rate := object{"type": "number", "minimum": 0}
	rateStep := object{"type": "number", "minimum": 0, "exclusiveMinimum": true}
	schemas["StudioExploreControl"] = object{"oneOf": []any{
		control("edge-enabled", "edgeId", studioShape("boolean", []string{"initial"}, object{"initial": boolean})),
		control("source-rate", "nodeId", quantityInputs(rate, rateStep)),
		control("work-capacity", "nodeId", quantityInputs(behaviorInteger(0), behaviorInteger(1))),
	}, "description": "One control per typed simulation target. Number values use increments measured from min. Choice values are distinct and initial must equal a saved option. Deleting a target retains its control for author repair."}
	schemas["StudioExploreValue"] = object{"oneOf": []any{boolean, rate}, "description": "The saved Explore control further determines the value type, bounds, increments and choices."}
}

func addStudioPropertyBindingSchemas(schemas object) {
	id := studioUUID()
	number := object{"type": "number"}
	workMetric := behaviorChoice("queueLength", "busy", "capacity", "utilization", "completed")
	workMetric["description"] = "Current queue length, busy units, capacity, utilization as a fraction from 0 to 1, or completed work count."
	bodyMetric := behaviorChoice("xM", "yM", "rotationRad", "xMps", "yMps", "angularRadps", "speedMps")
	bodyMetric["description"] = "World position and rotation, linear or angular velocity, or the magnitude of linear velocity in metres per second."
	schemas["StudioPropertyBindingSource"] = object{"oneOf": []any{
		studioShape("work", []string{"nodeId", "metric"}, object{
			"nodeId": object{"type": "string", "minLength": 1, "maxLength": 300, "pattern": `\S`},
			"metric": workMetric,
		}),
		studioShape("body", []string{"bodyId", "metric"}, object{
			"bodyId": id,
			"metric": bodyMetric,
		}),
	}, "description": "A read-only numeric metric from a saved Process Simulator Work node or Stage physics body."}
	point := strictObject([]string{"xPx", "yPx"}, object{"xPx": number, "yPx": number})
	color := object{"type": "string", "pattern": `^#[0-9a-fA-F]{6}$`}
	target := func(kind string, value object) object {
		return studioShape(kind, []string{"from", "to"}, object{"from": value, "to": value})
	}
	schemas["StudioPropertyBindingTarget"] = object{"oneOf": []any{
		target("position", point),
		target("color", color),
		target("rotation", number),
		target("scale", object{"type": "number", "minimum": 0, "exclusiveMinimum": true}),
		target("opacity", studioNumber(0, 1)),
	}, "description": "The sprite property and its values at the minimum and maximum source readings. Use world pixels for position, radians for rotation and a multiplier for scale. Color drives the fill or tint."}
	binding := strictObject([]string{"id", "spriteId", "source", "min", "max", "target"}, object{
		"id": id, "spriteId": id, "source": ref("StudioPropertyBindingSource"),
		"min": number, "max": number, "target": ref("StudioPropertyBindingTarget"),
	})
	binding["description"] = "The source range requires finite min and max with min less than max. Read the captured metric, clamp it to that range and interpolate the presentation value. A sprite can have one binding per property. An unavailable source displays the authored value. Player preparation requires sources for every retained binding."
	schemas["StudioPropertyBinding"] = binding
}

func studioBehaviorScope() object {
	return behaviorChoice("sprite", "frame", "movie", "scene", "cast")
}

func studioBehaviorEventKinds() object {
	kinds := []string{"moviePrepared", "movieStarted", "movieStopped",
		"scenePrepared", "sceneEntered", "sceneExited", "framePrepared", "frameEntered", "frameExited",
		"spriteEntered", "spriteStep", "spriteExited", "spriteActivated", "spriteMessage", "castMessage", "frameMessage", "movieMessage",
		"spriteContact", "spriteContactBegin", "spriteContactImpact", "spriteContactEnd", "timer", "spriteTimer", "timeOut",
		"primaryPointer", "spritePointer", "castPointer", "framePointer", "moviePointer",
		"primaryKey", "spriteKey", "castKey", "frameKey", "movieKey"}
	kinds = append(kinds, studioMediaEventKinds...)
	return behaviorChoice(append(kinds, studioPanoramaEventKinds...)...)
}

func addStudioTextSchemas(schemas, color, background object) {
	attributes := object{
		"color": color, "fontSizePx": studioNumber(6, 192),
		"fontWeight": behaviorChoice("normal", "bold"), "fontStyle": behaviorChoice("normal", "italic"),
	}
	style := clone(attributes)
	style["background"] = background
	style["textAlign"] = behaviorChoice("left", "center", "right")
	schemas["StudioTextStyle"] = strictObject(nil, style)

	base := strictObject(nil, attributes)
	base["minProperties"] = 1
	base["description"] = "Explicit base character attributes of the text field. Omit when all attributes are inherited."
	schemas["StudioFieldStyle"] = base

	// Static Cast text can be longer than a live field. In both cases each
	// range must fit the actual string, including the field's 16,384-unit cap.
	run := clone(attributes)
	run["fontSizePx"] = object{"type": "integer", "minimum": 6, "maximum": 192}
	run["start"], run["end"] = behaviorInteger(0), behaviorInteger(1)
	run["link"] = object{
		"type": "string", "minLength": 1, "maxLength": 128,
		"not":         object{"pattern": `^\s|\s$|[\x00-\x1f\x7f]`},
		"description": "Internal name for pointInHyperlink and pointToLink. Use 1 to 128 UTF-16 units with no surrounding whitespace, C0 controls or DEL. Only text runs carry a link. Reading it never opens a URL or triggers an external action.",
	}
	span := strictObject([]string{"start", "end"}, run)
	span["minProperties"] = 3
	span["description"] = "Override at least one base attribute or supply a link on a nonempty range of text. Use zero-based UTF-16 offsets with an exclusive end. Neither offset can split a surrogate pair."
	schemas["StudioTextRun"] = span
	schemas["StudioTextRuns"] = object{
		"type": "array", "minItems": 1, "maxItems": 128, "items": ref("StudioTextRun"),
		"description": "Sorted, non-overlapping ranges within valid Unicode text with LF line breaks. Omit runs for plain text.",
	}
}

func addStudioSchemas(schemas object) {
	addStudioCastCollectionSchemas(schemas)
	addStudioProjectTransferSchemas(schemas)
	addStudioBehaviorTrialSchemas(schemas)
	schemas["StudioDate"] = strictObject([]string{"year", "month", "day"}, object{
		"year":    object{"type": "integer", "minimum": 1, "maximum": 9999},
		"month":   object{"type": "integer", "minimum": 1, "maximum": 12},
		"day":     object{"type": "integer", "minimum": 1, "maximum": 31},
		"seconds": object{"type": "integer", "minimum": 0, "maximum": 86399, "description": "Local seconds since midnight. Omitted on dates constructed with date() until assigned. Midnight is zero."},
	})
	schemas["StudioDate"].(object)["description"] = "A valid Gregorian calendar date. The day must exist in the given month and year. The systemDate includes seconds from the playback clock. Comparisons and differences use calendar days."
	addStudioListSchemas(schemas)
	text, number, boolean := object{"type": "string"}, object{"type": "number"}, object{"type": "boolean"}
	schemas["StudioBehaviorScalar"] = object{"oneOf": []any{text, number, boolean}}
	list := object{
		"type": "array", "maxItems": 64, "items": ref("StudioBehaviorScalar"),
		"anyOf": []any{behaviorArray(text), behaviorArray(number), behaviorArray(boolean)},
	}
	// A top-level date or geometry can have exactly the same fields as a numeric map.
	// Use a single object alternative to keep oneOf unambiguous.
	schemas["StudioBehaviorPropertyValue"] = object{
		"description": "A Studio property or global. The script declaration distinguishes number from decimal, text from symbol and dates and geometry from numeric maps. Symbols serialize as identifier strings without the leading #. A date follows StudioDate with year, month, day and optional seconds. Points use x and y. Rectangles use left, top, right and bottom. Both serialize as objects with safe integer values. Typed lists and text-keyed maps hold one declared scalar type. Text values and map keys together may use up to 16,384 UTF-16 code units per collection. A typed list is an array until the sort command enables ordered insertion by add. It then uses an object whose only field is the sorted array. A map key named sorted still holds a scalar. Mixed lists and property lists use tagged entries that preserve the key and value types, nesting and duplicate property names.",
		"oneOf": []any{text, number, boolean, list,
			object{
				"type": "object", "maxProperties": 64, "additionalProperties": ref("StudioBehaviorScalar"),
				"anyOf": []any{
					object{"type": "object", "additionalProperties": text},
					object{"type": "object", "additionalProperties": number},
					object{"type": "object", "additionalProperties": boolean},
				},
			},
			strictObject([]string{"sorted"}, object{"sorted": list}),
			ref("StudioMixedList"), ref("StudioPropertyList"),
		},
	}
	schemas["StudioBehaviorProperties"] = object{"type": "object", "maxProperties": 16, "additionalProperties": ref("StudioBehaviorPropertyValue")}
	name := object{"type": "string", "minLength": 1}
	id, revision, frame := studioUUID(), behaviorInteger(1), behaviorInteger(0)
	signal := object{"type": "string", "minLength": 1, "maxLength": 80, "description": "Nonblank printable name, matched exactly."}
	position := strictObject([]string{"sceneId", "frame"}, object{"sceneId": id, "frame": frame})
	schemas["StudioPosition"] = position
	frameDimension := object{"type": "integer", "minimum": 1, "maximum": 8192}
	stageFrame := strictObject([]string{"widthPx", "heightPx", "background"}, object{
		"widthPx": frameDimension, "heightPx": frameDimension,
		"background": object{"type": "string", "pattern": `^(transparent|#[0-9A-Fa-f]{6})$`},
	})
	stageFrame["description"] = "Authored Stage frame in world pixels with its top-left corner at (0, 0)."
	schemas["StudioStageFrame"] = stageFrame
	stageFrameInput := clone(stageFrame)
	stageFrameInput["nullable"] = true
	stageFrameInput["description"] = "Stage frame to save, or null to restore a freely fitted Stage."
	schemas["StudioAssetMetadata"] = strictObject([]string{"id", "formatVersion", "mime", "encoding", "byteLength", "widthPx", "heightPx", "sha256"}, object{
		"id": id, "formatVersion": object{"type": "integer", "enum": []int{1}}, "mime": behaviorChoice("image/png", "image/jpeg", "image/webp"),
		"encoding": behaviorChoice("base64"), "byteLength": behaviorInteger(1), "widthPx": behaviorInteger(1), "heightPx": behaviorInteger(1),
		"sha256": object{"type": "string", "pattern": "^[0-9a-f]{64}$"},
	})
	// Spell out the four symbols. Repeating a group with {4} overflows
	// V8's regexp stack on 8 MiB GIF and media uploads.
	schemas["StudioImageData"] = object{
		"type": "string", "format": "byte", "minLength": 4, "maxLength": studioImageEncodedLimit,
		"pattern":     `^([A-Za-z0-9+/][A-Za-z0-9+/][A-Za-z0-9+/][A-Za-z0-9+/])*([A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?$`,
		"not":         object{"pattern": `[^A-Za-z0-9+/=]`},
		"description": "Canonical padded RFC 4648 standard base64 of the original PNG, JPEG or WebP bytes. Supply 1 to 2,097,152 decoded bytes without a data URL or whitespace. The browser detects MIME from the bytes, verifies PNG chunk checksums and decodes the raster before storing it. The entire batch must also fit the separate 32 MiB transport envelope.",
	}
	mediaMetadata := object{
		"id": id, "formatVersion": object{"type": "integer", "enum": []int{1}},
		"encoding": behaviorChoice("base64"), "byteLength": object{"type": "integer", "minimum": 1, "maximum": studioMediaByteLimit},
		"durationMs": behaviorInteger(1), "sha256": object{"type": "string", "pattern": "^[0-9a-f]{64}$"},
	}
	mediaRequired := []string{"id", "formatVersion", "encoding", "byteLength", "durationMs", "sha256", "mime"}
	audioMetadata, videoMetadata := clone(mediaMetadata), clone(mediaMetadata)
	audioFormats := []string{"audio/wav", "audio/mpeg", "audio/ogg", "audio/flac"}
	videoFormats := []string{"video/mp4", "video/webm"}
	audioMetadata["mime"] = behaviorChoice(audioFormats...)
	videoMetadata["mime"] = behaviorChoice(videoFormats...)
	videoSide := object{"type": "integer", "minimum": 1, "maximum": 4096}
	videoMetadata["widthPx"], videoMetadata["heightPx"] = videoSide, videoSide
	schemas["StudioMediaAssetMetadata"] = object{"oneOf": []any{
		studioShape("audio", mediaRequired, audioMetadata),
		studioShape("video", append(append([]string{}, mediaRequired...), "widthPx", "heightPx"), videoMetadata),
	}}
	mediaData := clone(schemas["StudioImageData"].(object))
	mediaData["maxLength"] = studioMediaEncodedLimit
	mediaData["description"] = "Canonical padded RFC 4648 standard base64 of the original WAV, MP3, single-stream Ogg Vorbis or Opus, native FLAC, MP4 or WebM, at most 8,388,608 decoded bytes. Omit data URLs and whitespace. Check capabilities.studioAudioFormats for recognized audio types. The local browser checks the declared MIME against the original bytes and must be able to decode the recording. With capabilities.studioMediaCueReads, only WAV import copies embedded cue points to the Cast member. Replacement keeps existing cue points or reads them from a new WAV when none are saved. The complete batch must fit the separate 32 MiB transport envelope."
	schemas["StudioMediaData"] = mediaData
	schemas["StudioMediaCuePoint"] = strictObject([]string{"name", "timeMs"}, object{
		"name":   studioCuePointName(),
		"timeMs": object{"type": "integer", "minimum": 0, "maximum": 604800000},
	})
	mediaCuePoints := object{
		"type": "array", "minItems": 0, "maxItems": 256, "items": ref("StudioMediaCuePoint"),
		"description": "Cue points belong to the Cast member. Supply strictly increasing source positions in whole milliseconds, each less than the referenced asset's durationMs. Position in this array determines the one-based cuePointNumber.",
	}
	hexColor := object{"type": "string", "pattern": `^#[0-9a-fA-F]{6}$`}
	shapeColor := object{"type": "string", "pattern": `^(transparent|#[0-9a-fA-F]{6})$`}
	addStudioTextSchemas(schemas, hexColor, shapeColor)
	schemas["StudioShapeStyle"] = strictObject(nil, object{
		"fill": shapeColor, "stroke": shapeColor, "strokeWidthPx": studioNumber(0, 64),
	})
	positive := object{"type": "number", "minimum": 0, "exclusiveMinimum": true}
	schemas["StudioShapeIntrinsicSize"] = strictObject([]string{"widthPx", "heightPx"}, object{
		"widthPx": positive, "heightPx": positive,
	})
	schemas["StudioShapeIntrinsicSize"].(object)["description"] = "Original dimensions of a reusable Cast shape, vector, text or button. Required for vectors. Each new placement uses the Cast width or height when that dimension is omitted. Individual sprite resizing leaves the Cast dimensions intact. Older members without intrinsicSize keep their existing placement defaults."
	pointAxis := studioNumber(-8, 9)
	registration := strictObject([]string{"x", "y"}, object{"x": pointAxis, "y": pointAxis})
	registration["description"] = "Fractions of width and height from the top left. (0,0) is top left, (0.5,0.5) is center, (1,1) is bottom right. Each coordinate accepts finite values from -8 through 9, including points outside the artwork. An image or vector member's content.regPoint defaults to center. A sprite pivot overrides the member's point for one placement."
	schemas["StudioRegistrationPoint"] = registration
	schemas["StudioCastMember"] = strictObject([]string{"id", "name", "content"}, object{
		"id": id, "name": name, "content": object{"oneOf": []any{
			studioShape("asset", []string{"assetId"}, object{
				"assetId": id, "regPoint": ref("StudioRegistrationPoint"),
				"paletteIndices": studioPaletteIndices(),
			}),
			studioMediaContent(schemas, mediaCuePoints),
			studioShape("shape", []string{"shape"}, object{
				"shape": behaviorChoice("rectangle", "ellipse"), "style": ref("StudioShapeStyle"),
				"intrinsicSize": ref("StudioShapeIntrinsicSize"),
			}),
			studioShape("text", []string{"text"}, object{
				"editable": object{"type": "boolean", "description": "Declare a field per sprite. True allows typing and false keeps the field read-only. If omitted, the member is a static label until one sprite has an override. All its placements then count as fields and inherit read-only access unless overridden. Changing this setting clears saved overrides for all sprites of the member. Up to 64 field sprites in total, including read-only fields. Initial field text must be valid Unicode with LF breaks and at most 16,384 UTF-16 units."},
				"autoTab":  object{"type": "boolean", "description": "Only with editable true. Defaults to true for navigation by Score channel. False inserts Tab."},
				"text":     text, "style": ref("StudioTextStyle"), "runs": ref("StudioTextRuns"), "intrinsicSize": ref("StudioShapeIntrinsicSize"),
			}),
			studioShape("button", []string{"text"}, object{
				"text":          object{"type": "string", "pattern": `\S`, "description": "Nonblank visible button label."},
				"action":        studioShape("goto", []string{"markerId"}, object{"markerId": id}),
				"intrinsicSize": ref("StudioShapeIntrinsicSize"),
			}),
			studioShape("chartNode", nil, object{}),
			studioFilmLoopContent(),
			studioVectorContent(schemas, hexColor),
			studioGIFContent(schemas),
			studioPanoramaContent(schemas, name),
			studioShape("palette", []string{"colors"}, object{
				"colors": object{"type": "array", "minItems": 2, "maxItems": 256, "uniqueItems": true, "items": hexColor,
					"description": "Ordered #RRGGBB entries, distinct ignoring case. Use the Cast member as a base palette or Score palette target."},
			}),
		}},
	})
	dimensions := object{"xPx": number, "yPx": number, "widthPx": positive, "heightPx": positive}
	schemas["StudioPlacement"] = strictObject([]string{"xPx", "yPx"}, dimensions)
	schemas["StudioPlacement"].(object)["description"] = "Each explicit placement dimension takes precedence on its axis. A video placement defaults to the saved original dimensions, scaled proportionally to fit within 480 by 480 pixels. A Film Loop defaults to the width and height of its bounds. A GIF defaults to the dimensions of its frames. A panorama defaults to its saved viewport dimensions."
	transform := clone(dimensions)
	transform["rotationRad"] = number
	transform["flipH"] = object{"type": "boolean", "description": "Reflect the artwork horizontally in local coordinates."}
	transform["flipV"] = object{"type": "boolean", "description": "Reflect the artwork vertically in local coordinates."}
	transform["skewDeg"] = studioNumber(-21474836.48, 21474836.47)
	transform["skewDeg"].(object)["description"] = "Skew angle in degrees after local flips and before rotation. Positive angles tilt the top to the right. At 90 degrees the artwork is edge-on, invisible and cannot be hit."
	schemas["StudioSpriteCorner"] = strictObject([]string{"x", "y"}, object{
		"x": studioNumber(-16, 17), "y": studioNumber(-16, 17),
	})
	transform["quad"] = object{
		"type": "array", "minItems": 4, "maxItems": 4, "uniqueItems": true, "items": ref("StudioSpriteCorner"),
		"description": "Perspective destinations for the top left, top right, bottom right and bottom left corners. Each x,y pair is a fraction of the original sprite width and height from its top left. Use a strictly convex clockwise outline in Stage coordinates (y down). Each successive pair of edges must have a cross product of at least 0.0001. Perspective precedes flips, skew, rotation and scale. Omit in saved geometry for an undistorted rectangle.",
	}
	savedTransform := strictObject([]string{"xPx", "yPx", "widthPx", "heightPx", "rotationRad"}, transform)
	savedTransform["description"] = "Saved sprite geometry, including Film Loop layers. Missing flip flags default to false and missing skew to zero. Flips and skew act about the registration point or pivot. The physics collider remains rigid."
	savedSpriteColor := clone(hexColor)
	savedSpriteColor["description"] = "The saved fill or tint for this sprite. The current frame can use a color from a binding, animation or Behavior."
	// OpenAPI 3.0 needs nullable on the containing type and on exactly one
	// branch of oneOf for a patch with an explicit null to match.
	ink := func(patch bool) object {
		blend := studioShape("blend", nil, object{})
		maskColorMode := behaviorChoice("rgb")
		maskColorMode["description"] = "Use capabilities.studioSpriteColorInk to opt into RGB mask tinting. Omit for the original luminance mask."
		choices := []any{
			studioShape("mask", []string{"castId"}, object{"castId": id, "colorMode": maskColorMode}),
			studioShape("backgroundTransparent", []string{"color"}, object{"color": hexColor}),
			studioShape("notCopy", nil, object{}),
			blend,
		}
		for _, effect := range []struct{ kind, description string }{
			{"transparent", "Bitwise AND of the source and backdrop channels."},
			{"reverse", "Bitwise XOR of the inverted source and backdrop channels."},
			{"ghost", "Bitwise OR of the inverted source and backdrop channels."},
			{"notTransparent", "Bitwise AND of the inverted source and backdrop channels."},
			{"notReverse", "Bitwise XOR of the source and backdrop channels."},
			{"notGhost", "Bitwise OR of the source and backdrop channels."},
			{"addPin", "Add source to backdrop, limiting each channel to 255."},
			{"add", "Add source to backdrop, wrapping each channel modulo 256."},
			{"subtractPin", "Subtract source from backdrop, limiting each channel to a minimum of zero."},
			{"subtract", "Subtract source from backdrop, wrapping each channel modulo 256."},
			{"lightest", "Take the greater source or backdrop value for each channel."},
			{"darkest", "Take the lesser source or backdrop value for each channel."},
		} {
			choice := studioShape(effect.kind, nil, object{})
			choice["description"] = effect.description
			choices = append(choices, choice)
		}
		for _, effect := range []struct{ kind, description string }{
			{"lighten", "Brighten each channel as its background value decreases, then add the foreground."},
			{"darken", "Map each channel from the foreground at black to the background at white."},
		} {
			choice := studioShape(effect.kind, []string{"foreground", "background"}, object{"foreground": hexColor, "background": hexColor})
			choice["description"] = effect.description + " Requires capabilities.studioSpriteColorInk. Black foreground and white background preserve the original colors. Keeps PNG alpha and the box hit area."
			choices = append(choices, choice)
		}
		result := object{"type": "object", "oneOf": choices}
		if patch {
			result["nullable"], blend["nullable"] = true, true
			result["description"] = "Replace the complete sprite ink, clearing active Matte. Omit ink to keep it. Null clears ink only. Enabling Matte clears ink."
		} else {
			result["description"] = "Ink for a sprite or Film Loop layer. Blend uses sprite opacity. Other inks require static PNG artwork throughout the span. Mask takes the UUID of a separate PNG Cast member. Black reveals, white hides and intermediate tones retain partial opacity. Background Transparent hides an exact RGB color before tint. Not Copy inverts RGB and preserves alpha. Effects that combine RGB with the backdrop require capabilities.studioSpriteBackdropInk and keep the normal box hit area."
		}
		return result
	}
	schemas["StudioSpriteInk"] = ink(false)
	inkConflict := object{
		"required": []string{"matte", "ink"},
		"properties": object{
			"matte": object{"type": "boolean", "enum": []bool{true}},
			"ink":   object{"type": "object"},
		},
	}
	vectorDirect := object{
		"type": "boolean", "default": false,
		"description": "Vector placements only. Show this sprite above composited sprites and drawings without applying its opacity or ink. Other placements of the same vector keep their own mode. In a Film Loop the foreground is local to the loop.",
	}
	trails := object{"type": "boolean", "default": false, "description": "Leave a visual trail behind this sprite during live playback. Applies to every span, independently of Ink and Matte. Supported on shapes, images, text, buttons, vectors, Chart sprites and whole Film Loops. Unavailable for video, animated GIFs and panoramas. Requires capabilities.studioSpriteTrails."}
	matte := object{"type": "boolean", "default": false, "description": "Shapes and static PNG images only. Use the shape outline or nonwhite PNG pixels with nonzero alpha. A mask supports up to 8192 merged rectangles including holes. When both sprites use Matte, Mask or Background Transparent, intersects and within use the visible contours. Otherwise they compare transformed boxes."}
	schemas["StudioSprite"] = strictObject([]string{"id", "castId", "name", "transform", "opacity"}, object{
		"id": id, "castId": id, "name": name, "nodeId": behaviorID(), "bodyId": id, "locked": boolean, "trails": trails, "matte": matte, "ink": ref("StudioSpriteInk"),
		"directToStage": vectorDirect,
		"pivot":         ref("StudioRegistrationPoint"),
		"filmLoop":      ref("StudioSpriteFilmLoop"),
		"gif":           ref("StudioGifPlayback"),
		"editable":      object{"type": "boolean", "description": "Text sprites only. Override the Cast default for field entry during playback. False keeps a read-only field. Omission inherits the Cast setting. This is independent of the geometry lock."},
		"color":         savedSpriteColor,
		"transform":     savedTransform, "opacity": studioNumber(0, 1),
	})
	schemas["StudioSprite"].(object)["not"] = inkConflict
	changeFields := clone(transform)
	changeFields["quad"].(object)["nullable"] = true
	transformChanges := strictObject(nil, changeFields)
	transformChanges["minProperties"] = 1
	transformChanges["description"] = "Update only the supplied transform fields. Set quad to null to remove perspective, flipH or flipV to false to remove a reflection and skewDeg to zero to remove skew. Unlock the sprite before changing geometry or include locked false in the same patch."
	spriteColorChange := clone(hexColor)
	spriteColorChange["nullable"] = true
	spriteColorChange["description"] = "Set a saved per-sprite fill on a shape or tint on an image or video. Null clears the saved color and omission preserves it. This change leaves the shared Cast content intact."
	spriteCastChange := clone(id)
	spriteCastChange["description"] = "Choose another compatible visual Cast member for this sprite. The sprite, its geometry, Score placements, keyframes and Behavior attachments keep their identities."
	spriteNodeChange := clone(id)
	spriteNodeChange["nullable"] = true
	spriteNodeChange["description"] = "Link this sprite to a saved Chart node. Null clears the link when the resulting Cast member is not Chart artwork. Omission preserves the link. Geometry, Score placements, keyframes and Behaviors stay with the sprite."
	pivotChange := clone(registration)
	pivotChange["nullable"] = true
	pivotChange["description"] = "Set both coordinates to choose the point this sprite rotates and scales around. Null restores the Cast point or default geometry. Omission preserves the pivot, even when changing Cast members. Unlock the sprite before changing its pivot or include locked false in the same patch."
	spriteChanges := strictObject(nil, object{
		"name": name, "locked": boolean, "opacity": studioNumber(0, 1), "transform": transformChanges,
		"directToStage": object{"type": "boolean", "description": "Vector placements only. Set true for the foreground, false to composite. Omit to keep the value when switching between vectors. Switching to another type clears it."},
		"pivot":         pivotChange,
		"gif":           studioGIFPlaybackChange(schemas),
		"ink":           ink(true),
		"trails":        object{"type": "boolean", "description": "True enables Trails for this sprite, except on video, animated GIFs and panoramas. False clears the flag. Omit to keep the current setting. Ink and Matte are independent."},
		"matte":         object{"type": "boolean", "description": "Enable or disable Matte on a shape or PNG placement. True clears Ink. Omission preserves the setting unless the edit selects Ink or unsupported Cast content."},
		"editable":      object{"type": "boolean", "nullable": true, "description": "Set true for an editable text field or false for a read-only field. Null restores the Cast default. Omitting editable preserves the override unless castId changes."},
		"color":         spriteColorChange, "castId": spriteCastChange, "nodeId": spriteNodeChange,
	})
	spriteChanges["minProperties"] = 1
	spriteChanges["not"] = inkConflict
	schemas["StudioSpriteChanges"] = spriteChanges
	spriteGroupChanges := strictObject(nil, object{"locked": boolean, "opacity": studioNumber(0, 1)})
	spriteGroupChanges["minProperties"] = 1
	schemas["StudioSpriteGroupChanges"] = spriteGroupChanges
	schemas["StudioScene"] = strictObject([]string{"id", "name", "frameCount"}, object{"id": id, "name": name, "frameCount": behaviorInteger(1)})
	schemas["StudioChannel"] = strictObject([]string{"id", "sceneId", "name"}, object{"id": id, "sceneId": id, "name": name})
	spanEndFrame := behaviorInteger(1)
	sourceOffset := behaviorInteger(0)
	sourceOffset["description"] = "Source time skipped before a video, Film Loop or animated GIF span starts, in Score frames. For GIFs this counts 30 frames per second in normal and fixed modes and one source image per frame in lockStep mode. A new span starts at zero by default. Omit on span.upsert to keep an existing offset or send zero to clear it. Frame edits use this offset to preserve playback when splitting a span."
	moveable := object{"type": "boolean", "default": false, "description": "Allow direct Stage dragging during playback of this span. New spans default to false. An existing span keeps its setting when span.upsert omits moveable."}
	frameScale := object{"type": "number", "minimum": 0, "exclusiveMinimum": true, "default": 1}
	schemas["StudioCastFrame"] = strictObject([]string{"frame", "castId"}, object{
		"frame": frame, "castId": id, "widthScale": frameScale, "heightScale": frameScale,
	})
	schemas["StudioCastFrame"].(object)["description"] = "At a zero-based frame relative to the span start, show this project's shape or image Cast member until the next entry or the end of the span. Before the first entry the sprite uses its base castId. Optional positive widthScale and heightScale multiply the base dimensions around the same center for this entry only. Each defaults to 1. Custom dimensions are unavailable on sprites with a physics body."
	schemas["StudioSpan"] = strictObject([]string{"id", "channelId", "spriteId", "firstFrame", "endFrame"}, object{
		"id": id, "channelId": id, "spriteId": id, "firstFrame": frame, "endFrame": spanEndFrame,
		"moveable": moveable,
		"castFrames": object{
			"type": "array", "minItems": 0, "maxItems": 256, "uniqueItems": true, "items": ref("StudioCastFrame"),
			"description": "Use strictly increasing relative frames from 0 through endFrame minus firstFrame minus 1. The base and replacements may mix shapes and images. Matte requires PNG for every image. All inks except Blend require static PNG artwork on every exposure. A Mask must use a separate Cast member. Replacing a source with JPEG or WebP clears Matte on affected sprites. Each member uses the sprite's display box and its own registration point unless the sprite overrides it with pivot. In span.upsert omit castFrames to keep existing switches, send [] to clear or supply a replacement list together with the new range.",
		},
		"mediaVolume":        object{"type": "number", "minimum": 0, "maximum": 1, "description": "Volume for a video span. A new span defaults to 1. An existing span keeps its volume when an update omits this field."},
		"sourceOffsetFrames": sourceOffset,
	})
	schemas["StudioAudioClip"] = strictObject([]string{"id", "sceneId", "castId", "name", "firstFrame", "endFrame", "volume"}, object{
		"id": id, "sceneId": id, "castId": id, "name": name, "firstFrame": frame, "endFrame": spanEndFrame, "volume": studioNumber(0, 1),
		"offsetFrames": behaviorInteger(0),
	})
	schemas["StudioAudioClip"].(object)["description"] = "Named Score audio track for an audio Cast member. Start is inclusive and end is exclusive. The clip must fit its saved scene. Optional offsetFrames skips that many source frames at 30 frames per second before playback and defaults to zero. The offset plus clip length must fit a safe integer."
	schemas["StudioSpanRangeEdit"] = strictObject([]string{"spanId", "channelId", "firstFrame", "endFrame"}, object{
		"spanId": id, "channelId": id, "firstFrame": frame, "endFrame": spanEndFrame,
	})
	schemas["StudioMarker"] = strictObject([]string{"id", "sceneId", "name", "frame"}, object{"id": id, "sceneId": id, "name": name, "frame": frame})
	tempoPoint := strictObject([]string{"id", "sceneId", "frame"}, object{
		"id": id, "sceneId": id, "frame": frame,
		"rate": object{"type": "number", "enum": []float64{0.25, 0.5, 1, 1.25, 2, 4},
			"description": "Preset multiplier relative to 30 frames per second. A scene starts at 1× until its first point."},
		"fps": studioFrameTempo("With capabilities.studioTempoFps, set a custom Score speed in frames per second. Fractions are supported."),
	})
	tempoPoint["oneOf"] = []any{
		object{"required": []string{"rate"}},
		object{"required": []string{"fps"}},
	}
	tempoPoint["description"] = "Supply exactly one of rate or fps. The speed applies to the automatic interval after this frame and continues until the next tempo point in the same scene."
	schemas["StudioTempoPoint"] = tempoPoint
	schemas["StudioPalettePoint"] = studioPalettePoint()
	schemas["StudioTransitionPoint"] = studioTransitionPoint()
	schemas["StudioChartBinding"] = strictObject([]string{"id", "nodeId", "trigger", "action"}, object{
		"id": id, "nodeId": id, "trigger": behaviorChoice("activate"),
		"action": studioShape("goto", []string{"markerId"}, object{"markerId": id}),
	})
	schemas["StudioExplainScoreTarget"] = object{"oneOf": []any{
		strictObject([]string{"mode", "markerId"}, object{"mode": behaviorChoice("continue"), "markerId": id}),
		strictObject([]string{"mode", "markerId"}, object{
			"mode": behaviorChoice("reset"), "markerId": id,
			"scenarioId": studioScenarioID(),
			"physicsScenarioId": object{"type": "string", "format": "uuid", "nullable": true,
				"description": "Select a saved starting body set for this reset. Use null to activate all bodies or omit the field to use the current playback selection."},
		}),
	}}
	explainStep := strictObject([]string{"id", "title", "instruction", "nodeIds", "edgeIds", "pauseForExperiment"}, object{
		"id": id, "title": object{"type": "string", "pattern": `\S`, "minLength": 1, "maxLength": 200},
		"instruction": object{"type": "string", "maxLength": 12000}, "pauseForExperiment": boolean,
		"nodeIds": uuidList(20000), "edgeIds": uuidList(20000), "view": ref("StoryboardView"),
		"score": ref("StudioExplainScoreTarget"),
		"exploreControlIds": object{
			"type": "array", "maxItems": 20000, "uniqueItems": true, "items": id,
			"description": "Ordered saved Explore control UUIDs in this project. An explicit empty list shows no step controls. Omission preserves legacy behavior. Studio shows no selected step controls and Player uses the export's reviewed controls. An explicit list in Player intersects with that export selection.",
		},
	})
	explainStep["description"] = "Authored Explain step. Both Chart object lists may be empty for Stage-only content. Missing Chart references are retained for repair. A Score target must reference a saved marker. Saved Explore control references count toward the project's 100,000 Explain references."
	schemas["StudioExplainStep"] = explainStep
	addStudioExploreSchemas(schemas)
	schemas["StudioCueAction"] = object{"oneOf": []any{
		studioShape("goto", []string{"markerId"}, object{"markerId": id}),
		studioShape("loop", []string{"markerId"}, object{"markerId": id}),
		studioShape("wait", []string{"signal"}, object{"signal": signal, "markerId": id}),
		studioMediaWaitAction(), studioInputWaitAction(), studioTimeWaitAction(),
	}}
	schemas["StudioCue"] = strictObject([]string{"id", "sceneId", "frame", "action"}, object{"id": id, "sceneId": id, "frame": frame, "action": ref("StudioCueAction")})
	property := behaviorChoice("position", "scale", "rotation", "color", "opacity")
	easing := behaviorChoice("linear", "ease-in", "ease-out", "ease-in-out")
	easing["description"] = "Progress curve from this key to the next key in time. New keys default to linear. An upsert without easing retains an existing key's curve."
	curvature := studioNumber(0, 2)
	curvature["description"] = "Position path curvature, including fractional values. Zero is straight, 1 normal and 2 extreme. Easing controls timing separately."
	positionTween := strictObject([]string{"curvature"}, object{
		"curvature":     curvature,
		"continuous":    object{"type": "boolean", "default": false, "description": "Join the tangents at the ends of a path whose first and last positions coincide."},
		"smoothChanges": object{"type": "boolean", "default": false, "description": "Account for unequal frame spacing to smooth the speed through keys, including on straight segments."},
	})
	positionTween["description"] = "Path settings for a position track only. Keys without a curvature override inherit the track's curvature. A track without settings defaults to straight segments."
	schemas["StudioPositionTween"] = positionTween
	keyCurvature := clone(curvature)
	keyCurvature["description"] = "On a position key only, override curvature from this key to the next one. Omit in keyframe.upsert to retain a saved override. Clear with track.positionTween."
	schemas["StudioKeyframe"] = strictObject([]string{"id", "frame", "value"}, object{
		"id": id, "frame": object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "Frame offset relative to the span start."}, "value": object{"oneOf": []any{
			number, text, strictObject([]string{"xPx", "yPx"}, object{"xPx": number, "yPx": number}),
		}, "description": "Value type follows property: Stage position, positive scale, signed rotation in radians, hex color or fractional opacity from 0 to 1."},
		"easing": easing, "curvature": keyCurvature,
	})
	track := strictObject([]string{"id", "spanId", "property", "keyframes"}, object{
		"id": id, "spanId": id, "property": property, "keyframes": behaviorArray(ref("StudioKeyframe")),
		"positionTween":    ref("StudioPositionTween"),
		"reversedSampling": object{"type": "boolean", "enum": []bool{true}, "description": "A reversed track holds its first key before that key and uses the sprite's current authored value after its last key. Keys and easing still describe increasing Score frames."},
	})
	positionOnly := object{"properties": object{"property": behaviorChoice("position")}}
	noCurvature := object{"not": object{"required": []string{"curvature"}}}
	track["anyOf"] = []any{
		positionOnly,
		object{"not": object{"required": []string{"positionTween"}}, "properties": object{"keyframes": behaviorArray(noCurvature)}},
	}
	schemas["StudioTrack"] = track
	upsertKey := behaviorAction("keyframe.upsert", []string{"spanId", "property", "keyframe"}, object{"spanId": id, "property": property, "keyframe": ref("StudioKeyframe")})
	upsertKey["anyOf"] = []any{positionOnly, object{"properties": object{"keyframe": noCurvature}}}
	schemas["StudioMotionTake"] = strictObject([]string{"spanId", "positions"}, object{
		"spanId": id,
		"positions": object{
			"type": "array", "minItems": 1, "maxItems": 3600,
			"items":       strictObject([]string{"xPx", "yPx"}, object{"xPx": number, "yPx": number}),
			"description": "One absolute Stage position per consecutive Score frame, beginning at the action's firstFrame.",
		},
	})
	segmentCurvature := clone(curvature)
	segmentCurvature["nullable"] = true
	segmentCurvature["description"] = "Set an outgoing position segment's curvature, or send null to inherit the track setting."
	schemas["StudioPositionSegmentEdit"] = strictObject([]string{"keyframeId", "curvature"}, object{"keyframeId": id, "curvature": segmentCurvature})
	scriptSource := behaviorText(16384)
	scriptSource["description"] = "Studio v4 script. In a handler or function, set total to score + 5 and total = score + 5 both infer a local variable from the expression when total is a new name. An existing writable variable is updated in its own scope."
	schemas["StudioDefinitionInput"] = strictObject([]string{"id", "name", "version", "source"}, object{
		"id": behaviorID(), "name": behaviorText(120), "version": object{"type": "integer", "enum": []int{4}}, "source": scriptSource,
	})
	schemas["StudioDefinitionRecord"] = object{"allOf": []any{
		ref("BehaviorDefinition"), object{"properties": object{"version": object{"type": "integer", "enum": []int{4}}}},
	}}
	parameters := object{"type": "object", "maxProperties": 32, "additionalProperties": object{"oneOf": []any{
		behaviorText(4096), number, boolean,
	}}, "description": "Overrides for the attached Studio v4 source. Decimals are valid for parameters declared as decimal. Parameters declared as number require a safe integer."}
	binding := object{"id": id, "definitionId": behaviorID(), "enabled": boolean, "parameters": parameters}
	bindingKeys := []string{"id", "definitionId", "enabled", "parameters"}
	schemas["StudioBindingInput"] = strictObject(bindingKeys, binding)
	castBinding := clone(binding)
	castBinding["castId"] = id
	schemas["StudioCastBinding"] = strictObject(append(append([]string{}, bindingKeys...), "castId"), castBinding)
	sceneBinding := clone(binding)
	sceneBinding["sceneId"] = id
	schemas["StudioSceneBinding"] = strictObject(append(append([]string{}, bindingKeys...), "sceneId"), sceneBinding)
	schemas["StudioMovieBinding"] = strictObject(bindingKeys, clone(binding))
	spriteBinding, frameBinding := clone(binding), clone(binding)
	spriteBinding["spriteId"] = id
	spriteBinding["spanId"] = object{"type": "string", "format": "uuid", "description": "Optional saved span for sprite-scope execution. The span must belong to spriteId."}
	frameBinding["sceneId"], frameBinding["frame"] = id, frame
	schemas["StudioSpriteBinding"] = strictObject(append(append([]string{}, bindingKeys...), "spriteId"), spriteBinding)
	schemas["StudioFrameBinding"] = strictObject(append(append([]string{}, bindingKeys...), "sceneId", "frame"), frameBinding)

	addStudioPhysicsSchemas(schemas)
	addStudioPropertyBindingSchemas(schemas)
	sprites := behaviorArray(ref("StudioSprite"))
	sprites["description"] = "Saved sprite instances in back-to-front layer order, before applying optional Score ordering to active timed sprites."
	effects := object{
		"type": "array", "uniqueItems": true, "minItems": 0, "maxItems": 6,
		"items":       behaviorChoice("cues", "frameCode", "tempo", "palette", "transition", "audio"),
		"description": "All Score effects to switch off across the project. Send [] to enable every effect.",
	}
	savedEffects := clone(effects)
	savedEffects["minItems"] = 1
	savedEffects["description"] = "Disabled Score effects in this project. Omitted when all effects are enabled. The authored data stays available for inspection and editing."
	layerOrder := behaviorChoice("sprite", "score")
	layerOrder["description"] = "Stage drawing order. Sprite uses the saved sprite order. Score sorts active timed sprites within their saved slots, with later channels in front. Untimed sprites retain their slots. An omitted setting uses sprite order for compatibility. New Studio projects use score order."
	project := strictObject([]string{"schemaVersion", "assets", "cast", "sprites", "scenes", "channels", "spans"}, object{
		"schemaVersion": object{"type": "integer", "enum": []int{1}}, "assets": behaviorArray(ref("StudioAssetMetadata")),
		"cast": behaviorArray(ref("StudioCastMember")), "sprites": sprites,
		"scenes": behaviorArray(ref("StudioScene")), "channels": behaviorArray(ref("StudioChannel")), "spans": behaviorArray(ref("StudioSpan")),
		"stageFrame": ref("StudioStageFrame"), "stageLayerOrder": layerOrder, "disabledScoreEffects": savedEffects,
		"mediaAssets": behaviorArray(ref("StudioMediaAssetMetadata")), "audioClips": behaviorArray(ref("StudioAudioClip")),
		"markers": behaviorArray(ref("StudioMarker")), "cues": behaviorArray(ref("StudioCue")), "tracks": behaviorArray(ref("StudioTrack")),
		"tempoPoints":   behaviorArray(ref("StudioTempoPoint")),
		"paletteCastId": id, "palettePoints": behaviorArray(ref("StudioPalettePoint")),
		"transitionPoints":  behaviorArray(ref("StudioTransitionPoint")),
		"chartBindings":     behaviorArray(ref("StudioChartBinding")),
		"propertyBindings":  behaviorArray(ref("StudioPropertyBinding")),
		"explainSteps":      object{"type": "array", "maxItems": 1000, "items": ref("StudioExplainStep"), "description": "Authored step order with at most 100,000 total Chart object and Explore control references."},
		"exploreControls":   behaviorArray(ref("StudioExploreControl")),
		"behaviorInstances": behaviorArray(ref("StudioSpriteBinding")), "frameBehaviors": behaviorArray(ref("StudioFrameBinding")),
		"castBehaviors":  behaviorArray(ref("StudioCastBinding")),
		"movieBehaviors": behaviorArray(ref("StudioMovieBinding")), "sceneBehaviors": behaviorArray(ref("StudioSceneBinding")),
		"physics": ref("StudioPhysicsWorld"), "bodies": behaviorArray(ref("StudioPhysicsBody")),
		"physicsScenarios": object{"type": "array", "maxItems": 64, "items": ref("StudioPhysicsScenario")},
	})
	project["nullable"] = true
	project["anyOf"] = []any{
		object{"required": []string{"paletteCastId"}},
		object{"properties": object{"palettePoints": object{"maxItems": 0}}},
	}
	project["description"] = "Saved Studio v1 project without original image, audio or video bytes, or null until Studio is enabled on this diagram."
	schemas["StudioProjectRecord"] = project
	schemas["StudioDocument"] = strictObject([]string{"diagramId", "baseVersion", "project", "definitions", "capabilities"}, object{
		"diagramId": id, "baseVersion": revision, "project": ref("StudioProjectRecord"), "definitions": behaviorArray(ref("StudioDefinitionRecord")), "activeRunId": id,
		"capabilities": ref("StudioAuthoringCapabilities"), "preparedPlayerPackage": ref("StudioPreparedPlayerPackage"),
	})
	copyName := object{"type": "string", "minLength": 1, "maxLength": 500, "pattern": `\S`, "description": "Nonblank diagram name. The browser trims surrounding whitespace."}
	schemas["StudioDuplicateInput"] = strictObject([]string{"baseVersion", "name"}, object{
		"baseVersion": revision, "name": copyName,
	})
	schemas["StudioDuplicateResult"] = strictObject([]string{"diagramId", "baseVersion", "name"}, object{
		"diagramId": id, "baseVersion": revision, "name": copyName,
	})
	material := strictObject(nil, object{
		"massKg": studioNumber(0.001, 10000), "restitution": studioNumber(0, 1), "friction": studioNumber(0, 10), "linearDamping": studioNumber(0, 100),
	})
	material["minProperties"] = 1
	material["description"] = "Mass and linear damping apply only to dynamic circle bodies."
	schemas["StudioBehaviorTarget"] = object{
		"oneOf": []any{
			strictObject([]string{"spriteId"}, object{"spriteId": id}),
			strictObject([]string{"spanId"}, object{"spanId": id}),
			ref("StudioPosition"),
			strictObject([]string{"movie"}, object{"movie": object{"type": "boolean", "enum": []bool{true}}}),
			strictObject([]string{"sceneId"}, object{"sceneId": id}),
			strictObject([]string{"castId"}, object{"castId": id}),
		},
		"description": "Select one sprite, saved Score span, Cast member (castId, including audio members for scripted media events), absolute scene frame, movie (movie true) or whole scene (sceneId without frame). A span binding derives its sprite from the saved span and follows that span when moved.",
	}
	remove := func(kind, key, cleanup string) object {
		action := behaviorAction(kind, []string{key}, object{key: id})
		action["description"] = cleanup + " Returns the requested UUID as id, including when the target is already absent."
		return action
	}
	removeDefinition := behaviorAction("behavior.definition.remove", []string{"definitionId"}, object{"definitionId": behaviorID()})
	removeDefinition["description"] = "Delete a Studio v4 Behavior definition and all its saved sprite, span, Cast member, frame, scene, movie and native bindings in the same edit. A shared script referenced by another source or draft must be unlinked before removal. A surviving Behavior with an event comparison using a removed sender attachment ID returns 422 STUDIO_BEHAVIOR_DEFINITION_IN_USE at the definition's indexed path. Retarget or detach the dependent Behavior first, including earlier in the same ordered batch. Returns the requested definition ID. An absent definition is a no-op. A native definition or unsupported Studio project is rejected."
	removeBinding := behaviorAction("behavior.binding.remove", []string{"target", "bindingId"}, object{"target": ref("StudioBehaviorTarget"), "bindingId": id})
	removeBinding["description"] = "Detach the requested Studio Behavior from its saved sprite, span, Cast member, frame, scene or movie. A surviving Behavior with an event comparison using the removed sender attachment ID returns 422 STUDIO_BEHAVIOR_BINDING_IN_USE at the attachment's indexed path. Retarget or detach the dependent Behavior first, including earlier in the same ordered batch. Returns the requested binding ID. An absent attachment at the given target is a no-op."
	spriteOrder := behaviorChoice("forward", "backward", "front", "back")
	spriteOrder["description"] = "Move one layer toward the front or back, or move to the frontmost or backmost layer."
	reorderSprite := behaviorAction("sprite.reorder", []string{"spriteId", "order"}, object{"spriteId": id, "order": spriteOrder})
	reorderSprite["description"] = "Change the saved back-to-front sprite order in either Stage layer-order mode. A move at the requested boundary is a no-op and returns the sprite ID. An unknown sprite ID returns 422. Changed order is part of the undoable batch. Existing captures retain their drawing order."
	arrangeSprites := behaviorAction("sprite.arrange", []string{"operation", "spriteIds"}, object{
		"operation": behaviorChoice("align-middle", "distribute-centers"),
		"spriteIds": object{
			"type": "array", "minItems": 2, "maxItems": studioStageArrangementLimit, "uniqueItems": true, "items": id,
			"description": "Distinct saved sprites visible in the selected Stage sample. Distribute centers requires at least three sprites.",
		},
		"position":          ref("StudioPosition"),
		"animationsEnabled": object{"type": "boolean", "default": true, "description": "Sample the saved animation tracks at position. False uses authored geometry. Without position this option has no effect."},
	})
	arrangeSprites["description"] = "Arrange an authored Stage selection. Align middle places the sprites' vertical centers at the midpoint of the selection's rendered bounds. Distribute centers spaces their horizontal centers between the two outer centers. Supply the saved Score scene and frame as position to include timed sprites active there. Omit position to arrange only untimed sprites in their authored poses. Locked sprites, position bindings and active span position keyframes prevent the whole edit. The command returns the diagram UUID as id. A changed arrangement is one undoable edit and leaves existing run captures intact. An unchanged arrangement is a no-op."
	updateSpriteGroup := behaviorAction("sprite.group.update", []string{"spriteIds", "changes"}, object{
		"spriteIds": object{
			"type": "array", "minItems": 2, "maxItems": studioSpriteGroupLimit, "uniqueItems": true, "items": id,
			"description": "Distinct saved sprites. A sprite can be included regardless of visibility or Score position.",
		},
		"changes": ref("StudioSpriteGroupChanges"),
	})
	updateSpriteGroup["description"] = "Set the opacity or geometry lock of several saved sprites together. A saved opacity binding or Score opacity track on any selected sprite rejects the whole opacity edit. The geometry lock affects geometry and can be changed independently. One batch saves one undoable edit and returns the diagram UUID as id. Existing captures keep their settings. An unchanged edit is a no-op."
	preferredChannelID, newChannelID := studioUUID(), studioUUID()
	preferredChannelID["description"] = "An existing channel in sceneId. If occupied at frame, use the first free channel in that scene."
	newChannelID["description"] = "An optional fresh UUID for the new channel if all existing channels are occupied."
	stillDuration := behaviorInteger(1)
	stillDuration["description"] = "Requested initial duration in frames for still artwork. The next span or scene end may shorten it. Video and Film Loop placements use their source duration. Animated GIFs use their own playback settings."
	place := behaviorAction("sprite.place", []string{"spriteId", "castId", "position"}, object{
		"spriteId": id, "castId": id, "position": ref("StudioPlacement"), "name": name, "nodeId": behaviorID(),
		"directToStage": vectorDirect,
		"gif":           ref("StudioGifPlayback"),
		"trails":        trails, "matte": matte, "ink": ref("StudioSpriteInk"), "pivot": ref("StudioRegistrationPoint"),
	})
	place["not"] = inkConflict
	placeAtPlayhead := behaviorAction("sprite.placeAtPlayhead", []string{"spriteId", "castId", "position", "sceneId", "frame", "spanId"}, object{
		"spriteId": id, "castId": id, "position": ref("StudioPlacement"), "sceneId": id,
		"directToStage": vectorDirect,
		"gif":           ref("StudioGifPlayback"),
		"frame":         frame, "spanId": id, "preferredChannelId": preferredChannelID, "newChannelId": newChannelID,
		"stillDurationFrames": stillDuration, "name": name, "nodeId": behaviorID(), "moveable": moveable, "trails": trails, "matte": matte, "ink": ref("StudioSpriteInk"), "pivot": ref("StudioRegistrationPoint"),
	})
	placeAtPlayhead["not"] = inkConflict
	placeAtPlayhead["description"] = "Place a new visual Cast sprite at a frame in an existing Score scene with the same automatic channel, timing, and saved layer order as drawing or dropping artwork on Stage. Save the sprite and span together using the supplied fresh UUIDs. Use the preferred channel when available, otherwise the first available channel, otherwise create a channel. End at the next placement or scene end, capped by the requested still duration or the source's playback duration. Return the sprite id, spanId and actual channelId. Fresh ID conflicts return 409 STUDIO_ID_CONFLICT."
	scheduleAtPlayhead := behaviorAction("sprite.scheduleAtPlayhead", []string{"spriteId", "sceneId", "frame", "spanId"}, object{
		"spriteId": id, "sceneId": id, "frame": frame, "spanId": id,
		"preferredChannelId": preferredChannelID, "newChannelId": newChannelID, "stillDurationFrames": stillDuration,
		"moveable":            moveable,
		"allowAdditionalSpan": object{"type": "boolean", "default": false, "description": "Allow a new nonoverlapping placement of an existing timed sprite. A further still-artwork placement defaults to 30 frames, capped by the next placement or scene end."},
	})
	scheduleAtPlayhead["description"] = "Place an existing sprite in Score with the same channel, duration and saved Stage layer order as Add to Score in Inspector. Supply the saved sprite UUID, saved scene and frame, and a fresh span UUID. To add a placement for a timed sprite, set allowAdditionalSpan to true. Existing spans, sprite identity, Cast and transform are preserved. An unknown sprite, a timed sprite without opt-in, or a request inside another span of that sprite in the same scene returns 422. Fresh ID conflicts return 409 STUDIO_ID_CONFLICT. Return the sprite id, spanId and actual channelId. Use span.upsert for an explicit range edit."
	setEffects := behaviorAction("scoreEffects.set", []string{"disabled"}, object{"disabled": effects})
	setEffects["description"] = "Replace the project-wide list of disabled Score effects without deleting entries. cues bypasses saved cues. frameCode skips frame-bound scripts while other script scopes remain active. tempo bypasses tempo points. palette preserves original RGB colors and bypasses timed palette changes. transition skips transitions. audio silences Score audio clips and bypasses media waits targeting those clips. Marker references, video sound and script sound channels are unaffected. Send [] to re-enable everything. Returns the diagram UUID."
	setLayerOrder := behaviorAction("stageLayerOrder.set", []string{"order"}, object{"order": layerOrder})
	setLayerOrder["description"] = "Set the project-wide Stage layer order for authoring, export and future captures. Returns the diagram UUID. An unchanged effective order is a no-op. Existing runs and prepared Player packages keep the order of their capture."
	moveChannel := behaviorAction("channel.move", []string{"channelId", "index"}, object{
		"channelId": id,
		"index":     object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "Zero-based position in the saved channel's scene."},
	})
	moveChannel["description"] = "Move a channel within its own Score scene. The channel and its spans keep their UUIDs. Simultaneous sprite entry and exit events in new runs follow the new channel order. Active runs keep their captured order. An unchanged position is a no-op. An out-of-range index or unknown channel returns 422. The result id is the channel UUID."
	spanRangeAction := func(kind string) object {
		return behaviorAction(kind, []string{"sceneId", "edits"}, object{
			"sceneId": id,
			"edits": object{"type": "array", "minItems": 1, "maxItems": studioSpanRangeEditLimit, "items": ref("StudioSpanRangeEdit"),
				"description": "Each spanId must appear once. The existing span and its target channel must belong to sceneId."},
		})
	}
	updateSpanRanges := spanRangeAction("span.ranges.update")
	updateSpanRanges["description"] = "Replace the listed Score ranges together and validate the final scene. The start frame is inclusive and the end frame is exclusive. Each end must be after its start and within the saved scene. Invalid ranges, duplicate span IDs and unknown targets return 422. Spans keep their identities, keyframe tracks and Cast frame offsets. Trimming a Cast frame out of range rejects the edit. The result id is the scene UUID. Identical ranges are a no-op. Changed ranges join the undoable batch, and existing run captures retain their saved ranges."
	scaleSpanRanges := spanRangeAction("span.ranges.scale")
	scaleSpanRanges["description"] = "Replace the listed Score ranges and proportionally retime their span-relative keyframes in the same edit. Frame offsets map between the first and last included frames and round to the nearest frame, with ties rounded up. A key on a one-frame source span stays at offset zero. Track and keyframe IDs, values and easing stay intact. Cast switches scale by the ratio of new span length to old span length, rounding ties up. If this would hide an image or two keys of one track map to the same frame, the batch returns 422 STUDIO_KEYFRAME_COLLISION. The result id is the scene UUID. Identical ranges are a no-op. Existing run captures retain their saved timing."
	selectedSpanIDs := object{"type": "array", "minItems": 1, "maxItems": studioSpanRangeEditLimit, "uniqueItems": true, "items": id}
	copySpans := behaviorAction("span.copy", []string{"spanIds", "sceneId", "channelId", "frame"}, object{
		"spanIds": selectedSpanIDs,
		"sceneId": id, "channelId": id, "frame": frame,
	})
	copySpans["description"] = "Copy saved spans from one scene to a channel and frame in the same project. Align the earliest frame and topmost selected channel with the destination cell. Preserve the relative placement, duration, Cast frames, keyframes, media volume and attachments. Use fresh IDs while sharing Cast originals and independent model and physics objects. A collision, range error or unresolvable reference rejects the whole edit. The result id is the first new span and spanIds lists all new spans. Read the resulting IDs before using them in later commands."
	reverseSpans := behaviorAction("span.reverse", []string{"spanIds", "sceneId"}, object{"spanIds": selectedSpanIDs, "sceneId": id})
	reverseSpans["description"] = "Mirror the selected span ranges across their combined time window and their keyframes across each span. Reverse held Cast images with their durations. The result must fit the limit of 256 Cast switches per span. Channels, span and key IDs, durations, source media direction and attachments stay as authored. Ease-in and ease-out exchange roles, and the forward and reversed tracks produce mirrored visual samples. The final ranges are validated as one edit. An overlap rejects the edit with 422. Result id is the scene UUID."
	alignedSpanIDs := clone(selectedSpanIDs)
	alignedSpanIDs["minItems"] = 2
	separation, exposure := behaviorInteger(0), behaviorInteger(1)
	separation["description"] = "Extra frames of linear motion between consecutive poses. The Cast member changes when the next pose starts."
	exposure["description"] = "Number of frames to hold each pose. Omit to keep the duration of each source span."
	spaceToTime := behaviorAction("span.spaceToTime", []string{"sceneId", "spanIds", "separation"}, object{
		"sceneId": id, "spanIds": alignedSpanIDs, "separation": separation, "exposure": exposure,
	})
	spaceToTime["description"] = "Space to Time converts 2–256 still poses on adjacent channels starting together in one scene into an animation in ascending Score channel order. Choose unlocked shapes or images with one span each, no physics, tracks, Cast changes or property bindings. Match chart links, matte, ink, trails, pivot and moveable settings. The destination must be free of other spans. Resolve Behavior dependencies on placements that would be removed before converting. The first span and sprite keep their IDs. The other selected spans and sprites are removed. Channels and Cast members stay in place. The scene grows as needed. The result id is the retained span UUID. Read the updated project for generated track and keyframe IDs."
	recordMotion := behaviorAction("span.recordMotion", []string{"sceneId", "firstFrame", "takes"}, object{
		"sceneId": id, "firstFrame": frame,
		"keySpacing": object{"type": "integer", "minimum": 1, "maximum": 3600, "default": 1,
			"description": "Save a key every N frames from the first frame, always including the last frame and existing position keys. Supply every input frame even when spacing exceeds 1."},
		"takes": object{"type": "array", "minItems": 1, "maxItems": 256, "uniqueItems": true, "items": ref("StudioMotionTake"),
			"description": "Supply distinct span IDs, equal lengths of 1–3600 frames per span and at most 20,000 positions in total."},
	})
	recordMotion["description"] = "Record position keys on one or more unlocked non-video sprites in one scene. The zero-based scene frame firstFrame must be inside every target span. The spans and scene grow as needed. Overlap and ownership conflicts reject the entire batch. Existing keys retain IDs, easing and curvature. Keys outside the take stay intact. The result id is the first supplied span UUID. Read the saved project for new track and key IDs."
	tweenChange := clone(positionTween)
	tweenChange["nullable"] = true
	tweenChange["description"] = "Replace the position track settings. Null removes the track settings and leaves per-key overrides in place."
	setTween := behaviorAction("track.positionTween", []string{"trackId", "tween"}, object{
		"trackId": id, "tween": tweenChange,
		"segments": object{"type": "array", "uniqueItems": true, "items": ref("StudioPositionSegmentEdit"),
			"description": "Optionally edit outgoing segments in the same action. Supply each keyframe ID from this track at most once. Unlisted overrides stay intact."},
	})
	setTween["description"] = "Set position path curvature and optional segment overrides on a saved position track. Easing is independent. The result id is the track UUID."
	setTempoPoint := behaviorAction("tempo.upsert", []string{"point"}, object{"point": ref("StudioTempoPoint")})
	setTempoPoint["description"] = "Create or replace a Score tempo point by ID. Choose one preset rate or, with capabilities.studioTempoFps, a numeric fps from 1 to 3000. Each scene frame can have one point. A duplicate position returns 422 STUDIO_TEMPO_FRAME_IN_USE. Existing captures retain their tempo. Tempo controls only automatic Score arrivals."
	setPalette := behaviorAction("palette.set", nil, object{"castId": id})
	setPalette["description"] = "Select the project's base Cast palette. Original RGB colors matching a base entry use the same index in the active palette. Unmatched colors and missing indices keep the original RGB. Omit castId to clear the base after removing all palette points. Clearing a required base returns 422 STUDIO_INVALID. Returns the diagram UUID."
	setPalettePoint := behaviorAction("palette.upsert", []string{"point"}, object{"point": ref("StudioPalettePoint")})
	setPalettePoint["description"] = "Create or replace a complete palette point by ID. Set a base palette first. Choose an immediate switch, a frame fade, a timed fade or a cycle. A duplicate position returns 422 STUDIO_PALETTE_FRAME_IN_USE. An invalid palette reference, cycle range or fade duration returns 422 STUDIO_INVALID. Returns the point UUID."
	setTransitionPoint := behaviorAction("transition.upsert", []string{"point"}, object{"point": ref("StudioTransitionPoint")})
	setTransitionPoint["description"] = "Create or replace a complete Stage transition on the Score timeline by ID. Overlapping transitions in one scene return 422 STUDIO_TRANSITION_OVERLAP. Fades keep their final opacity until another transition or scene. Dissolve blends two pictures, wipe reveals the new picture and push slides both pictures. The model and clocks are unchanged. Existing captures retain their transition track."
	setPropertyBinding := behaviorAction("propertyBinding.upsert", []string{"binding"}, object{"binding": ref("StudioPropertyBinding")})
	setPropertyBinding["description"] = "Create or edit a read-only sprite property binding by UUID. An unknown Work node or physics body returns 422 STUDIO_INVALID. Duplicate targets and overlap with physics transform ownership or an animation track return 422 STUDIO_PROPERTY_BINDING_CONFLICT. Reusing an ID on a different sprite returns 409 STUDIO_ID_CONFLICT. The result id is the binding UUID. Existing run captures keep their saved bindings."
	enablePhysics := behaviorAction("physics.enable", []string{"spriteId"}, object{"spriteId": id, "bodyId": id})
	enablePhysics["description"] = "Enable physics on a saved shape, image, vector, animated GIF or panorama sprite and return its body UUID. GIFs and panoramas use a rectangular image collider. With capabilities.physicsEnableBodyId, supply an optional bodyId to reference the body in later actions in the same batch. Omitting the ID or supplying the matching linked ID preserves an existing link. A different existing link or a body ID already in the project returns 409 STUDIO_ID_CONFLICT. Use physics.link to share a saved body explicitly."
	linkedBodyID := studioUUID()
	linkedBodyID["nullable"] = true
	setPhysicsLink := behaviorAction("physics.link", []string{"spriteId", "bodyId"}, object{"spriteId": id, "bodyId": linkedBodyID})
	setPhysicsLink["description"] = "Link a saved Stage sprite to an existing physics body in the same project. An explicit null detaches only the sprite. Its saved transform is retained as a visual offset while linked, and body and collider records are preserved. An incompatible transform track or property binding fails validation. The result id is the sprite UUID. Repeating the same link is a no-op. Existing runs retain their captured links."
	mediaMime := behaviorChoice(append(audioFormats, videoFormats...)...)
	createChartNode := behaviorAction("chartNode.create", []string{"nodeId", "nodeType", "title", "x", "y"}, object{
		"nodeId": id, "nodeType": behaviorChoice(model.NodeTypes...),
		"title": object{"type": "string", "minLength": 1, "maxLength": 1000, "pattern": `\S`},
		"x":     studioNumber(-1e8, 1e8), "y": studioNumber(-1e8, 1e8),
	})
	createChartNode["description"] = "Create a Chart node with editor defaults at chart coordinates x and y. The title is trimmed. An existing nodeId returns 409 STUDIO_ID_CONFLICT. Reuse this UUID as nodeId in a later sprite.placeAtPlayhead action with a chartNode Cast member and separate Stage coordinates."
	paletteChoices := []any{
		strictObject([]string{"mode"}, object{"mode": behaviorChoice("original")}),
		strictObject([]string{"mode"}, object{"mode": behaviorChoice("index")}),
		strictObject([]string{"mode"}, object{"mode": behaviorChoice("nearest")}),
		strictObject([]string{"mode", "paletteId", "name", "useAsMovie"}, object{
			"mode": behaviorChoice("import"), "paletteId": id, "name": name, "useAsMovie": object{"type": "boolean"},
		}),
	}
	schemas["StudioImagePaletteChoice"] = object{"oneOf": paletteChoices, "description": "Use original to clear the mapping. With a movie palette, index keeps source slot numbers and nearest chooses the lowest movie index at minimum squared RGB distance for each source color. Import creates a new Cast palette at paletteId with at least two distinct RGB entries in first-occurrence order. With useAsMovie true, select it as the movie palette and map this member to its slots. False preserves both the movie palette and the image mapping."}
	setImagePalette := behaviorAction("cast.image.palette", []string{"castId", "choice"}, object{
		"castId": id, "choice": ref("StudioImagePaletteChoice"),
	})
	setImagePalette["description"] = "With capabilities.studioIndexedPng, choose how a static indexed PNG in Cast uses the movie palette. This can follow cast.image.import in the same batch. Read content.paletteIndices on the image member. Updating the original in Paint or replacing it with different bytes clears the mapping. Returns the image Cast member UUID."
	depth := object{
		"oneOf":       []any{object{"type": "integer", "enum": []int{1, 2, 4, 8}}, behaviorChoice("rgba")},
		"description": "Indexed PNG bit depth or rgba for full color. An indexed depth uses the first 2, 4, 16 or 256 available movie palette slots, respectively. Nearest RGB uses squared distance with the lowest index winning ties.",
	}
	dither := object{"type": "boolean", "description": "Use Floyd–Steinberg error diffusion for indexed colors. Set false for rgba."}
	convertImage := behaviorAction("cast.image.convert", []string{"castId", "name", "depth", "dither", "trimWhite"}, object{
		"castId": id, "name": name, "sourceCastId": id, "data": ref("StudioImageData"),
		"depth": depth, "dither": dither,
		"trimWhite": object{"type": "boolean", "description": "Remove fully opaque white outer rows and columns. A completely white image keeps its dimensions."},
	})
	convertImage["oneOf"] = []any{
		object{"required": []string{"sourceCastId"}},
		object{"required": []string{"data"}},
	}
	convertImage["not"] = object{"properties": object{
		"depth": behaviorChoice("rgba"), "dither": object{"type": "boolean", "enum": []bool{true}},
	}}
	convertImage["description"] = "With capabilities.studioBitmapConversion, create a new PNG Cast member at a fresh castId. Supply either original data or a static image sourceCastId. The command reads the source before palette mapping and leaves it and its sprites unchanged. Indexed output follows the selected movie palette via content.paletteIndices. Each distinct color and alpha pair needs its own PNG slot. If they do not fit, increase the depth or choose rgba. Returns the new Cast UUID and stored PNG assetId."
	convertGIF := strictObject([]string{"mode", "depth", "dither", "trimWhite"}, object{
		"mode": behaviorChoice("convert"), "depth": depth, "dither": dither,
		"trimWhite": object{"type": "boolean", "description": "Remove only outer rows and columns that are opaque white in every composed frame. All frames share one crop. A completely white animation keeps its dimensions."},
	})
	convertGIF["not"] = convertImage["not"]
	schemas["StudioGifImageOptions"] = object{
		"oneOf":       append(paletteChoices, convertGIF),
		"description": "With capabilities.studioGifPalettes, choose original (default) to retain composed colors. Import creates a Cast palette at a fresh paletteId from 2–256 distinct RGB entries in first occurrence order, global table then local tables, including unused entries. Set useAsMovie true to select it and map the frames. With an existing movie palette, index follows each pixel's source slot and nearest takes the lowest slot at minimum squared RGB distance. Exact mappings require at most 256 PNG entries per composed frame. Use convert to save new pixels at one depth across the animation. All modes preserve frame delays and loops.",
	}
	upsertCast := behaviorAction("cast.upsert", []string{"member"}, object{"member": ref("StudioCastMember")})
	upsertCast["description"] = "Create or replace shared Cast content by member UUID. With capabilities.studioPalettes, use kind palette and an ordered colors array to create a palette for Score. Palettes cannot be placed as sprites. For an image or vector, supply content.regPoint to set its registration point. Omitting it restores the center. For media, supply content.cuePoints with the existing assetId when capabilities.studioMediaCues is true. For videos with capabilities.studioVideoTracks, supply content.tracks, content.audioTrack and content.textTrack. For videos and animated GIFs with capabilities.studioDirectToStage, set content.directToStage to choose the foreground. Preserve the full content on every edit. Use the existing assetId to reuse an image or media original from the saved baseVersion, including after an earlier Cast replacement or removal in the same batch. A superseded original is released if the final Cast has no reference to it. Project size limits are checked per action."
	updateSprite := behaviorAction("sprite.update", []string{"spriteId", "changes"}, object{"spriteId": id, "changes": ref("StudioSpriteChanges")})
	updateSprite["description"] = "Edit one saved sprite. Set changes.color to a six-digit hex value for a shape fill or image or video tint. Use null to clear the saved sprite color. Omission preserves it. A malformed color returns 422 STUDIO_INVALID_INPUT. Setting a color on unsupported Cast content returns 422 STUDIO_INVALID_ACTION. Existing runs use their capture."
	actions := []any{
		upsertCast,
		behaviorAction("cast.remove", []string{"castId"}, object{"castId": id}),
		behaviorAction("cast.image.import", []string{"castId", "name", "data"}, object{"castId": id, "name": name, "data": ref("StudioImageData")}),
		behaviorAction("cast.image.replace", []string{"castId", "data"}, object{"castId": id, "data": ref("StudioImageData")}),
		setImagePalette, convertImage,
		behaviorAction("cast.panorama.import", []string{"castId", "name", "data"}, object{"castId": id, "name": name, "data": ref("StudioPanoramaData")}),
		behaviorAction("cast.gif.import", []string{"castId", "name", "data"}, object{"castId": id, "name": name, "data": ref("StudioGifData"), "imageOptions": ref("StudioGifImageOptions")}),
		behaviorAction("cast.media.import", []string{"castId", "name", "mime", "data"}, object{"castId": id, "name": name, "mime": mediaMime, "data": ref("StudioMediaData")}),
		behaviorAction("cast.media.replace", []string{"castId", "mime", "data"}, object{"castId": id, "mime": mediaMime, "data": ref("StudioMediaData")}),
		place,
		placeAtPlayhead,
		scheduleAtPlayhead,
		updateSprite,
		reorderSprite,
		arrangeSprites,
		remove("sprite.remove", "spriteId", "Remove the sprite, its Score spans and keyframes, its presentation property bindings and its sprite Behavior bindings. Its Cast member, assets, Chart node and independent physics body are retained. A surviving Behavior with this sprite as a message recipient or with an event comparison using a removed sprite, span or sender attachment ID returns 422 STUDIO_SPRITE_IN_USE."),
		behaviorAction("scene.upsert", []string{"scene"}, object{"scene": ref("StudioScene")}),
		behaviorAction("scene.move", []string{"sceneId", "index"}, object{"sceneId": id, "index": object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "Zero-based position in the authored scene order."}}),
		remove("scene.remove", "sceneId", "Remove the Score scene and its timeline. Saved marker references and surviving Behavior event comparisons that use a removed scene, span or sender attachment ID return 422 STUDIO_SCENE_IN_USE."),
		behaviorAction("channel.upsert", []string{"channel"}, object{"channel": ref("StudioChannel")}),
		remove("channel.remove", "channelId", "Remove the Score channel, its spans, their keyframes and span-scoped Behavior bindings. A surviving Behavior event comparison using a removed span or sender attachment ID returns 422 STUDIO_CHANNEL_IN_USE."),
		behaviorAction("span.upsert", []string{"span"}, object{"span": ref("StudioSpan")}),
		updateSpanRanges,
		scaleSpanRanges,
		remove("span.remove", "spanId", "Remove the Score span, its keyframes and span-scoped Behavior bindings. A surviving Behavior event comparison using the span or a removed sender attachment ID returns 422 STUDIO_SPAN_IN_USE."),
		behaviorAction("audioClip.upsert", []string{"clip"}, object{"clip": ref("StudioAudioClip")}),
		remove("audioClip.remove", "clipId", "Remove the Score audio placement and retain its Cast member and original."),
		behaviorAction("stageFrame.set", []string{"frame"}, object{"frame": stageFrameInput}),
		behaviorAction("marker.upsert", []string{"marker"}, object{"marker": ref("StudioMarker")}),
		behaviorAction("marker.remove", []string{"markerId"}, object{"markerId": id}),
		behaviorAction("chartBinding.set", []string{"nodeId", "markerId"}, object{"nodeId": id, "markerId": id}),
		behaviorAction("chartBinding.remove", []string{"nodeId"}, object{"nodeId": id}),
		setPropertyBinding,
		remove("propertyBinding.remove", "bindingId", "Remove the saved read-only sprite property binding."),
		behaviorAction("explainStep.upsert", []string{"step"}, object{"step": ref("StudioExplainStep")}),
		behaviorAction("explainStep.move", []string{"stepId", "index"}, object{"stepId": id, "index": object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "Zero-based position in the authored Explain order."}}),
		behaviorAction("explainStep.remove", []string{"stepId"}, object{"stepId": id}),
		behaviorAction("exploreControl.upsert", []string{"control"}, object{"control": ref("StudioExploreControl")}),
		remove("exploreControl.remove", "controlId", "Remove a saved Explore control. An Explain step or a known target in an attached Studio Behavior causes 422 STUDIO_EXPLORE_CONTROL_IN_USE. Retarget or remove those references first. These changes can be sent together in one ordered authoring batch."),
		behaviorAction("cue.upsert", []string{"cue"}, object{"cue": ref("StudioCue")}),
		setTempoPoint,
		remove("tempo.remove", "pointId", "Remove the saved Score tempo point. The preceding point applies from that frame, or the default rate applies if there is no preceding point."),
		setPalette, setPalettePoint,
		remove("palette.remove", "pointId", "Remove a palette point. The preceding point applies, or the base palette before the first point in a scene."),
		setTransitionPoint,
		remove("transition.remove", "pointId", "Remove the saved Stage transition from Score."),
		behaviorAction("cue.remove", []string{"cueId"}, object{"cueId": id}),
		upsertKey,
		behaviorAction("keyframe.remove", []string{"trackId", "keyframeId"}, object{"trackId": id, "keyframeId": id}),
		setTween,
		behaviorAction("behavior.definition.upsert", []string{"scope", "definition"}, object{"scope": behaviorChoice("sprite", "frame", "movie", "scene", "cast", "module", "parent"), "definition": ref("StudioDefinitionInput")}),
		removeDefinition,
		behaviorAction("behavior.binding.upsert", []string{"target", "binding"}, object{"target": ref("StudioBehaviorTarget"), "binding": ref("StudioBindingInput")}),
		removeBinding,
		enablePhysics,
		setPhysicsLink,
		behaviorAction("physics.body.update", []string{"bodyId", "changes"}, object{"bodyId": id, "changes": ref("StudioPhysicsBodyChanges")}),
		remove("physics.body.remove", "bodyId", "Remove the saved body, detach all sprite links and remove it from saved physics scenarios in the same edit. A presentation property binding that reads the removed body remains saved and displays the authored value. Visual instances and existing run captures are preserved. A known command target or event identity comparison referencing the body or its collider in an attached Behavior returns 422 STUDIO_BODY_IN_USE."),
		behaviorAction("physics.world.update", []string{"changes"}, object{"changes": ref("StudioPhysicsWorldChanges")}),
		behaviorAction("physics.scenario.upsert", []string{"scenario"}, object{"scenario": ref("StudioPhysicsScenario")}),
		remove("physics.scenario.remove", "scenarioId", "Remove the saved physics scenario. A referencing Explain reset step returns 422 STUDIO_PHYSICS_SCENARIO_IN_USE. Retarget or remove that step first. Existing runs continue with their original capture."),
		behaviorAction("physics.material.update", []string{"spriteId", "changes"}, object{"spriteId": id, "changes": material}),
		behaviorAction("physics.gravity.update", []string{"gravityMps2"}, object{"gravityMps2": studioNumber(0, 100)}),
		copySpans,
		reverseSpans,
		spaceToTime,
		recordMotion,
		setLayerOrder,
		setEffects,
		moveChannel,
		updateSpriteGroup,
	}
	actions = append(actions, studioFilmLoopActions(schemas, dimensions, layerOrder)...)
	actions = append(actions, studioScoreFrameActions()...)
	actions = append(actions, createChartNode)
	schemas["StudioAction"] = object{"oneOf": actions}
	actionNames := make([]string, 0, len(actions))
	for _, action := range actions {
		properties := action.(object)["properties"].(object)
		actionNames = append(actionNames, properties["type"].(object)["enum"].([]string)[0])
	}
	schemas["StudioAuthoringCapabilities"] = strictObject([]string{"authoringActions", "maxBatchActions", "validateBatch", "preparePlayerPackage", "spriteActivation", "spanBehaviorBindings"}, object{
		"authoringActions":         object{"type": "array", "uniqueItems": true, "items": behaviorChoice(actionNames...)},
		"maxBatchActions":          object{"type": "integer", "enum": []int{studioActionLimit}},
		"validateBatch":            object{"type": "boolean"},
		"duplicateProject":         object{"type": "boolean", "description": "The connected browser can create a private Studio diagram copy from a saved baseVersion."},
		"castCollections":          object{"type": "boolean", "description": "The connected browser supports listing, saving, previewing and importing encrypted Cast collections."},
		"projectTransfers":         object{"type": "boolean", "description": "The connected browser supports chunked native Studio project import and export."},
		"behaviorTrials":           object{"type": "boolean", "description": "The connected browser can evaluate an isolated Studio Behavior trial from a saved or captured source."},
		"preparePlayerPackage":     object{"type": "boolean"},
		"spriteActivation":         object{"type": "boolean", "description": "The connected browser supports the sprite-activate run control."},
		"chartActivation":          object{"type": "boolean", "description": "The connected browser supports the chart-activate run control."},
		"explainPlayback":          object{"type": "boolean", "description": "The connected browser supports opening and navigating Studio Explain through the presentation routes."},
		"replacePreview":           object{"type": "boolean", "description": "The connected browser can atomically replace a non-running Studio run from its exact published Score preview."},
		"replaceReady":             object{"type": "boolean", "description": "The connected browser can atomically replace an exact Ready Score run and keep its captured run options."},
		"scoreSignalResetRevision": object{"type": "boolean", "description": "The connected browser accepts a resetRevision guard with an observed Score signal arrivalOrdinal."},
		"scoreTransport":           object{"type": "boolean", "description": "The connected browser accepts step-forward, step-backward, loop-range and clear-loop controls on a live Score."},
		"physicsEnableBodyId":      object{"type": "boolean", "description": "The connected browser accepts an optional stable bodyId when enabling physics in an authoring batch."},
		"exploreAdmission":         object{"type": "boolean", "description": "The connected browser waits for worker admission of explore-set and includes acceptedExploreTick on success."},
		"decimalExploreValues":     object{"type": "boolean", "description": "Studio v4 scripts accept decimal literals and declared decimal parameters or locals as Explore values."},
		"studioScriptInheritance":  object{"type": "boolean", "description": "Studio v4 parent scripts may extend a saved parent by ID, override typed methods and use ancestor, call and callAncestor."},
		"studioGlobals":            object{"type": "boolean", "description": "Studio v4 scripts can share up to 16 typed globals per run. Trials start with fresh values. Reset and clearGlobals restore declared defaults."},
		"studioSharedScripts":      object{"type": "boolean", "description": "Studio v4 accepts reusable module and parent definitions. Save dependencies first. Only event scripts can be attached or tried. Every reachable saved source requires local approval before playback."},
		"studioLifecycle":          object{"type": "boolean", "description": "Studio v4 supports movie and scene bindings, frame preparation and exit, and a sprite step on each Score arrival."},
		"studioDrawings":           object{"type": "boolean", "description": "Studio v4 handlers can draw rectangles, ellipses and lines above sprites and erase drawings by name. Use on startMovie as a case-insensitive alias for on movieStarted. Close with end or end startMovie. The event kind remains movieStarted."},
		"studioRuntimeSprites":     object{"type": "boolean", "description": "Studio v4 handlers can place Cast shapes, vectors, still images and text on numbered runtime channels, set angle, visibility, layer and text, or remove a placement. Read spriteChannel(event.spriteId) from sampled sprite geometry. Check studioRuntimeGifs for animated members."},
		"studioRuntimeVectors":     object{"type": "boolean", "description": "Studio v4 handlers can create, edit, copy and place temporary named vector artwork with Bézier paths. Path and vertex indices start at one. Isolated trials start with no vectors."},
		"studioRuntimeBitmaps":     object{"type": "boolean", "description": "Studio v4 handlers can create named RGBA bitmaps, draw or fill shapes, set and read pixels with getPixel, copy pixels with an optional alpha mask and share the image across runtime sprites. A trial starts with an empty collection."},
		"studioScorePuppets":       object{"type": "boolean", "description": "Studio v4 handlers can pin the active placement and sampled pose of a saved Score channel. Use puppetSprite 1, true or set puppet of sprite to true for the event sprite. False releases the channel at the live frame."},
		"studioSpriteRegistration": object{"type": "boolean", "description": "Image and vector Cast members can define content.regPoint. Any visual sprite can set pivot. For images and vectors spriteLoc reports the transform center, where the effective point stays fixed. On other artwork an explicit pivot sets the fixed point within the unrotated coordinate system and spriteLoc reports that point."},
		"studioSpriteTransforms":   object{"type": "boolean", "description": "Use sprite.update changes.transform with flipH, flipV or skewDeg for an individual sprite. Film Loop layers use the same transform. Physics body poses keep their original rigid format."},
		"studioSpriteTrails":       object{"type": "boolean", "description": "Set trails on sprite.place or sprite.placeAtPlayhead, or set changes.trails on sprite.update. Export a live run snapshot with animations enabled to include visible trails. Run state responses omit the internal trail history."},
		"studioSpriteInk":          object{"type": "boolean", "description": "Set per-sprite ink in sprite.place, sprite.placeAtPlayhead and sprite.update. Set changes.ink to null to remove it."},
		"studioSpriteBackdropInk":  object{"type": "boolean", "description": "The connected browser can combine static PNG sprites with the artwork behind them using per-channel logical, arithmetic and min/max Ink effects."},
		"studioSpriteColorInk":     object{"type": "boolean", "description": "The connected browser supports Lighten and Darken with explicit foreground and background colors, and Mask with colorMode set to rgb. All require static PNG artwork on every exposure."},
		"studioSpriteQuad":         object{"type": "boolean", "description": "Use sprite.update changes.transform.quad to set all four perspective corners or null to reset them. Film Loop layers can also include a saved quad."},
		"studioVectorShapes":       object{"type": "boolean", "description": "Use cast.upsert with kind vector for reusable open and closed Bézier paths, a shared stroke and solid or gradient fills."},
		"studioCastFrames":         object{"type": "boolean", "description": "Use span.upsert with span.castFrames to switch among saved shapes and images on one Score sprite. Preview, frame export and Player use the active artwork."},
		"studioSpriteHits":         object{"type": "boolean", "description": "Studio v4 supports intersects(a, b) and within(a, b) for pairs of sprite UUIDs. Use event.spriteId or bound parameters. Trace and trial spriteHits record the observed pairs."},
		"studioGeometryValues":     object{"type": "boolean", "description": "Studio v4 supports point and rect values, spriteLoc and spriteRect reads from spriteGeometry, and setting the event sprite's loc or rect."},
		"studioMoveableSprites":    object{"type": "boolean", "description": "Score spans can allow direct dragging during playback. In Studio v4 read moveableSprite(event.spriteId) and spriteConstraint(event.spriteId). Use set moveableSprite of sprite to enabled or set moveableSprite of channel 2 to true."},
		"studioFunctions":          object{"type": "boolean", "description": "Studio v4 scripts support typed functions, nested expressions and typed lists and maps. Attachment parameters remain scalar."},
		"decimalPhysicsVectors":    object{"type": "boolean", "description": "Studio v4 scripts accept decimal literals and declared decimal parameters or locals in impulse, force and velocity vectors and optional angular velocity."},
		"scheduleAdditionalSpan":   object{"type": "boolean", "description": "The connected browser accepts allowAdditionalSpan on sprite.scheduleAtPlayhead for an existing timed sprite."},
		"stageFrameExport":         object{"type": "boolean", "description": "The connected browser can render Studio Stage frame export jobs."},
		"spanBehaviorBindings":     object{"type": "boolean", "description": "The connected browser supports the spanId target in Behavior binding commands."},
		"behaviorFaultPause":       object{"type": "boolean", "description": "A Studio v4 Behavior fault pauses the run with a structured diagnostic and requires Reset or Stop."},
		"studioMessagePayloads":    object{"type": "boolean", "description": "Studio v4 sprite messages accept one optional typed scalar. Inspect payload on trial events, effects and run traces."},
		"studioMessageArguments":   object{"type": "boolean", "description": "Sprite messages can carry 2–16 typed scalar arguments instead of one payload. Argument indices start at 1."},
		"studioSpriteMotion":       object{"type": "boolean", "description": "Studio v4 can read Stage geometry, move the event sprite and set or clear a movement constraint. Captured geometry is available in trace and trials."},
		"studioFieldFormats":       object{"type": "boolean", "description": "VNS 4 fieldHTML(id) and fieldRTF(id) read formatted field text at handler entry. Set fieldHTML or fieldRTF of sprite to text. Trials propose setFieldText with decoded text and optional runs. Formatted strings are limited to 16,384 UTF-16 units."},
		"studioRichPaste":          object{"type": "boolean", "description": "Include runs on stage-field insert with input paste to preserve inline styles and links. Offsets refer to the pasted text."},
		"studioEditableFields":     object{"type": "boolean", "description": "Edit text per sprite during playback. Use stage-field to focus, select, blur, cut or insert. Observe state.behaviors.fields."},
		"studioFieldScroll":        object{"type": "boolean", "description": "VNS 4 scrollTop(target), scrollByLine, scrollByPage and set scrollTop for one field sprite. Observe the rendered layout and manual scrolling with stage-field-scroll when state.behaviors.observeFieldScroll is true."},
		"studioBooleanExpressions": object{"type": "boolean", "description": "VNS 4 supports typed comparisons and grouped boolean expressions in handlers and functions. Use not for a comparison or boolean term. The and and or operators evaluate left to right with short-circuiting."},
		"studioFieldMetrics":       object{"type": "boolean", "description": "VNS 4 reads lineCount(id), lineHeight(id, n), pageHeight(id), linePosToLocV(id, n) and locVToLinePos(id, y) from the layout at handler entry. Count visual lines from one. Use unscrolled CSS pixels for y. Supply n and y as integers from -8000000 to 8000000. Missing or out-of-range data returns -1 for linePosToLocV and zero otherwise."},
		"studioTextPoints":         object{"type": "boolean", "description": "VNS 4 locToCharPos(id, point) finds the nearest character inside the field in local pixels. charPosToLoc(id, n) returns the unscrolled bottom left corner of the character in whole local pixels. For Stage points use pointToChar, pointToWord, pointToLine, pointToParagraph, pointToItem, pointInHyperlink or pointToLink with the same arguments. Indices start at one. Both line and paragraph count hard breaks. A miss returns -1, false or empty text. Links are inert text run names."},
		"studioTextHits":           object{"type": "boolean", "description": "VNS 4 reads the observed Stage text hit with mouseChar(), mouseWord(), mouseLine() and mouseItem(). Use select mouseWord or another text unit on a field. Inspect state.behaviors.itemDelimiter and inputState."},
		"studioTextChunks":         object{"type": "boolean", "description": "VNS 4 reads, counts and edits char, word, item and line chunks in text. Positions start at one and ranges include both ends. Use put with into, before or after to edit a text variable or fieldText(event.spriteId) in a sprite handler. A bare name after into can introduce a local text variable. Item chunks use the movie itemDelimiter. Captured trials can override the entry delimiter."},
		"studioRichTextChunks":     object{"type": "boolean", "description": "VNS 4 put and delete preserve inline styles and internal links when editing a range of fieldText(event.spriteId). Use delete on a chunk of a text variable or field. A missing chunk has no effect on deletion. Trials propose setFieldText with the complete result and optional runs."},
		"studioLingoBranches":      object{"type": "boolean", "description": "Studio v4 supports case … of with comma-separated labels, optional otherwise and end case. Only the first matching branch runs. Scripts can use single-line if … then and else if chains."},
		"studioLingoLoops":         object{"type": "boolean", "description": "Studio v4 supports repeat with (to, down to or in), repeat while, next repeat and exit repeat. Each loop can execute at most 32 iterations."},
		"studioListCommands":       object{"type": "boolean", "description": "VNS 4 supports symbols and typed linear list commands add, append, addAt, setAt, deleteAt, deleteOne and sort. Positions start at one. Use getAt(words, 1) or words[1] to read a value. After sort, add maintains the order across events. Symbol values in properties and globals omit the leading # in JSON."},
		"studioPropertyLists":      object{"type": "boolean", "description": "VNS 4 supports ordered property lists with text or symbol keys, mixed lists, and nested reads and writes. Entries carry typed values and retain duplicate keys. Positions start at one."},
		"studioEditShortCuts":      object{"type": "boolean", "description": "VNS 4 scripts can read editShortCutsEnabled() and set editShortCutsEnabled to false or true for all Stage fields in a run. Inspect state.behaviors.editShortCutsEnabled."},
		"studioSpriteEditability":  object{"type": "boolean", "description": "Override a text member's editable setting with sprite.update changes.editable. In Studio v4 read fieldEditable(id). In sprite events use set editable of sprite to enabled for the current span or set editable of member to enabled for all fields sharing the Cast member during this run."},
		"studioTextRuns":           object{"type": "boolean", "description": "Cast text and editable fields support inline character styles. Studio v4 scripts can read, select and replace the selected text."},
		"studioKeyboardEvents":     object{"type": "boolean", "description": "Studio v4 can capture focused Stage key down and up, repeat, modifiers and cancellation. Read keyTargets, heldCodes and the last press in state.behaviors."},
		"studioLingoKeyHandlers":   object{"type": "boolean", "description": "VNS 4 supports on keyDown and on keyUp in sprite, Cast, frame and movie scripts. Trials keep spriteKey, castKey, frameKey or movieKey and set phase to down or up. Live sprite and Cast delivery of these forms requires an editable text field. Scripts can read the controlDown, the commandDown, the shiftDown and the optionDown."},
		"studioKeyNavigation":      object{"type": "boolean", "description": "VNS 4 primaryKey, spriteKey, castKey, frameKey and movieKey handlers can navigate Score with go to frame, go to the frame, go loop or go to marker. Trials propose gotoScoreFrame, loopScoreMarker or gotoScoreMarker."},
		"studioLingoKeys":          object{"type": "boolean", "description": "VNS 4 reads the latest character with the key, the keyPressed or keyPressed() and the numeric Director code with the keyCode (-1 if unavailable). Test held keys by character, numeric code or physical code with keyPressed(\"a\"), keyPressed(0) or keyPressed(\"KeyA\"). Each handler reads a fixed keyboard snapshot, including inside repeat."},
		"studioPrimaryScripts":     object{"type": "boolean", "description": "VNS 4 can select or disconnect a reviewed movie handler independently for each pointer and keyboard press and release. Inspect state.behaviors.primaryScripts and state.inputs[].flushed. A trial shows setPrimaryScript and flushInputEvents effects without changing playback."},
		"studioInputState":         object{"type": "boolean", "description": "Studio v4 can read the last Stage hit, pointer position, held button, press origin and elapsed input ticks from other scripts. Inspect state.behaviors.inputState, observePointer and observeKeyActivity. Captured trials can reuse an inputState snapshot."},
		"studioPanoramaScripts":    object{"type": "boolean", "description": "VNS 4 controls individual live panorama cameras and links. Read state.behaviors.panoramas and use stage-panorama controls for view, hover and click input."},
		"studioPanoramas":          object{"type": "boolean", "description": "Use cast.panorama.import for a supported QuickTime VR movie or cast.upsert for a panorama referencing saved 2:1 images. Each sprite navigates independently."},
		"studioAnimatedGifs":       object{"type": "boolean", "description": "Use cast.gif.import to save an animatedGif Cast member and reuse it across sprites. Set gif on sprite.place or sprite.placeAtPlayhead, or replace changes.gif on sprite.update. Live state.score.gifFrames lists active sprite IDs, zero-based image indices and playback status. VNS 4 supports pause gif sprite, resume gif sprite, rewind gif sprite and set gifFrame of sprite."},
		"studioRuntimeGifs":        object{"type": "boolean", "description": "Studio v4 place sprite can use a uniquely named animated GIF in Cast. Each runtime channel plays from the placement tick with the file delays and loop count. Target a runtime channel number (1–128) with pause gif sprite, resume gif sprite, rewind gif sprite or set gifFrame of sprite. Match state.score.gifFrames and state.behaviors.runtimeSprites by spriteId."},
		"studioGifPalettes":        object{"type": "boolean", "description": "Use optional imageOptions on cast.gif.import to import a palette, map GIF colors or convert every frame. Read optional paletteIndices on each animatedGif content.frames entry."},
		"studioAudioFormats": object{
			"type": "array", "uniqueItems": true, "minItems": 1, "maxItems": len(audioFormats), "items": behaviorChoice(audioFormats...),
			"description": "Canonical audio MIME types recognized for Cast import and replacement. If absent, use audio/wav only. Use audio/mpeg for MP3, audio/ogg for one Vorbis or Opus stream and audio/flac for native FLAC. Playback also depends on the local browser decoder. Try studio-keyboard (Color keys) to hear MP3, Ogg Vorbis, Ogg Opus and FLAC on Stage.",
		},
		"studioVectorDirectToStage": object{"type": "boolean", "description": "Set directToStage on a vector sprite with sprite.place, sprite.placeAtPlayhead or sprite.update. VNS 4 can read or change the mode of a saved vector sprite or an occupied runtime vector channel."},
		"studioDirectToStage":       object{"type": "boolean", "description": "Use content.directToStage on a video or animated GIF. VNS 4 can read and override the shared mode during playback."},
		"studioVideoTracks":         object{"type": "boolean", "description": "Video Cast members support alternate audio, timed text and per-sprite VNS 4 and stage-track controls."},
		"studioMediaTransport":      object{"type": "boolean", "description": "VNS 4 controls video sprites and eight independent sound channels. Read state.behaviors.media for logical playback."},
		"studioMediaRanges":         object{"type": "boolean", "description": "VNS 4 supports source ranges on video sprites in sixtieths of a second and on individual played or queued sounds in milliseconds."},
		"studioMediaCues":           object{"type": "boolean", "description": "Cast media supports cuePoints. Script-controlled sounds and video sprites emit VNS 4 cue and end events. Use signal score in a handler to release a matching Score wait."},
		"studioMediaCueReads":       object{"type": "boolean", "description": "WAV import reads embedded cue points. In VNS 4, cuePointCount, cuePointNames and cuePointTimes read Cast cues by unique literal member name. Lists return up to 64 values starting at an optional one-based index. mostRecentCuePoint and isPastCuePoint read a sound channel or video sprite at handler entry. Captured trials reuse trace samples."},
		"studioInputWaits":          object{"type": "boolean", "description": "The browser supports waitInput and waitTime Score cues and the visit-specific wait-input control."},
		"studioMediaWaits":          object{"type": "boolean", "description": "A waitMedia Score cue can wait for an active audio clip or video span to reach a Cast cue point or its trimmed end without a script."},
		"studioSoundMix":            object{"type": "boolean", "description": "VNS 4 supports stereo pan and timed volume fades on each script sound channel. Try studio-night-mix (Night mix) and inspect state.behaviors.media.sounds for the current level, pan, pendingPan and fade."},
		"studioScoreEffects":        object{"type": "boolean", "description": "Set project-wide playback switches with scoreEffects.set and read project.disabledScoreEffects. Omission enables all channels."},
		"studioBitmapConversion":    object{"type": "boolean", "description": "Create a full-color or indexed PNG copy with cast.image.convert, optional dithering and white margin removal."},
		"studioIndexedPng":          object{"type": "boolean", "description": "Import a static indexed PNG's palette or map its colors with cast.image.palette. Inspect content.paletteIndices on the image Cast member."},
		"studioPalettes":            object{"type": "boolean", "description": "Save Cast palettes with cast.upsert, select the base with palette.set and edit Score palette changes, fades and cycles with palette.upsert and palette.remove."},
		"studioPaletteTransitions":  object{"type": "boolean", "description": "Use betweenMs for a timed palette change on one frame. Use fadeVia with fadeFrames or betweenMs to fade through black or white."},
		"studioPictureTransitions":  object{"type": "boolean", "description": "Use dissolve, wipe or push in transition.upsert with an optional source frame and Stage area. Wipe and push also support a direction of travel."},
		"studioTempoFps":            object{"type": "boolean", "description": "Score tempo points accept a custom fps from 1 to 3000, including fractions. Presets continue to use rate."},
		"studioScoreTransport":      object{"type": "boolean", "description": "VNS 4 scripts can hold, play and step the Score, read frameTempo() and override the playback rate with puppetTempo. Runtime only."},
		"studioLingoClock":          object{"type": "boolean", "description": "VNS 4 reads the frame, the milliseconds, the ticks, the timer and local date and time. Use startTimer to reset the elapsed timer."},
		"studioDateObjects":         object{"type": "boolean", "description": "VNS 4 supports date() values, day arithmetic, calendar comparisons and the systemDate with local seconds since midnight from the captured clock."},
		"studioNumericConversions":  object{"type": "boolean", "description": "VNS 4 supports float, integer and string conversions and the floatP and integerP type predicates."},
		"studioMath":                object{"type": "boolean", "description": "VNS 4 supports arithmetic with numbers and decimals, integer mod, PI, sqrt, power, sin, cos, tan, atan, exp and log."},
		"studioRandom":              object{"type": "boolean", "description": "VNS 4 handlers share a replayable script random stream. Read or set the randomSeed and use random(limit) to draw a whole number from 1 through limit."},
		"studioFloatPrecision":      object{"type": "boolean", "description": "VNS 4 handlers can read and set the floatPrecision to format decimal output with put and string. Calculations retain their precision."},
		"studioValueExpressions":    object{"type": "boolean", "description": "VNS 4 value(text) evaluates a single supported VNS expression. Test for invalid text with voidP(value(text)). Join text with & or insert a space with &&."},
		"studioDecimalState":        object{"type": "boolean", "description": "VNS 4 scripts can declare finite decimal properties and globals. Runs and trials retain numeric values independently of decimal display precision."},
		"studioFrameNavigation":     object{"type": "boolean", "description": "VNS 4 exitFrame, sprite activation and Stage pointer scripts can choose a zero-based frame or loop to the nearest marker at or before the current frame. An explicit step or jump can leave a repeating frame."},
		"studioPlayContinuations":   object{"type": "boolean", "description": "VNS 4 play marker can suspend a handler with up to 64 KiB of local values and loop list snapshots and resume it on return, including inside a repeat."},
		"studioPlaySequences":       object{"type": "boolean", "description": "VNS 4 play marker and play done can call and return from sequences within the captured project."},
		"studioPointerEvents":       object{"type": "boolean", "description": "Studio v4 supports stage-pointer observations with Stage coordinates, pointer phases, modifiers, text hits and primary, sprite, Cast, frame and movie handlers."},
		"studioTimerObjects":        object{"type": "boolean", "description": "Studio v4 scripts can inspect named timers in registration order, set a custom handler and target a movie-owned child instance. Supply timers at handler entry in isolated trials."},
		"studioTimers":              object{"type": "boolean", "description": "Studio v4 supports named one-shot and repeating timers, a separate inactivity timeout, and the stage-activity input. Inspect state.behaviors.timers and state.behaviors.inactivity."},
		"studioLingoTimeouts":       object{"type": "boolean", "description": "Studio v4 exposes the 60 Hz movie inactivity clock, reset flags, script pause and named timeOut handlers. Inspect state.behaviors.timeoutState and trial setTimeoutProperty effects."},
		"studioMessagePropagation":  object{"type": "boolean", "description": "Custom messages reach sprite scripts, the Cast member, the current frame and the movie. Use pass or stopEvent to control forwarding. Trace and trial results report explicit propagation."},
		"studioMessageOutput":       object{"type": "boolean", "description": "Studio v4 handlers and functions can use put expression. A successful behavior trial can return its own output. Bridge run snapshots omit local Message history."},
		"studioShowVariables":       object{"type": "boolean", "description": "Studio v4 showGlobals prints the globals in the current evaluation. showLocals prints the current function arguments and visible locals. Each name = value line uses the put output budget. A trial returns its own output only."},
		"studioScriptTrace":         object{"type": "boolean", "description": "Studio v4 supports the trace, traceLoad and traceLogFile properties. Trial output can include traced statements. Live Message history, trace files and load records stay in the connected browser."},
		"studioMessageBroadcast":    object{"type": "boolean", "description": "Studio v4 can send to all active sprite listeners in Score order. An optional into clause reports whether any targeted sprite currently listens."},
		"studioMessageGroups":       object{"type": "boolean", "description": "Studio v4 can send one message to an ordered group of 1–16 saved sprite parameters."},
		"studioMessages":            object{"type": "boolean", "description": "Reviewed Studio v4 Behaviors can send messages to saved sprites on the simulation clock."},
		"spriteHighlights":          object{"type": "boolean", "description": "Reviewed Studio v4 Behaviors can show temporary Stage outlines on the simulation clock."},

		"stageFrameExportAnimationToggle": object{"type": "boolean", "description": "The connected browser accepts animationsEnabled on Studio Stage frame export jobs."},
	})
	schemas["StudioCommandBatch"] = strictObject([]string{"baseVersion", "actions"}, object{
		"baseVersion": revision, "actions": object{"type": "array", "minItems": 1, "maxItems": studioActionLimit, "items": ref("StudioAction")},
	})
	resultID, assetID := behaviorID(), studioUUID()
	placedSpanID, placedChannelID := studioUUID(), studioUUID()
	resultID["description"] = "Stable ID of the authored entity. Image import, replacement, cast.image.convert and cast.image.palette return the image Cast member UUID. Score span copy returns the first new span UUID. Score frame edits return the destination scene UUID. Space to Time returns the retained span UUID. Sprite arrangement, group update, palette.set and scoreEffects.set return the diagram UUID."
	assetID["description"] = "For an image import, replacement or conversion, the actual stored asset UUID. Identical originals can reuse an existing asset."
	placedSpanID["description"] = "New Score span UUID returned by sprite.placeAtPlayhead or sprite.scheduleAtPlayhead."
	placedChannelID["description"] = "Actual Score channel UUID used by sprite.placeAtPlayhead or sprite.scheduleAtPlayhead."
	schemas["StudioCommandResult"] = strictObject([]string{"diagramId", "baseVersion", "results"}, object{
		"diagramId": id, "baseVersion": revision,
		"results": behaviorArray(strictObject([]string{"type", "id"}, object{
			"type": text, "id": resultID, "trackId": id, "assetId": assetID,
			"spanId": placedSpanID, "channelId": placedChannelID,
			"spanIds":                object{"type": "array", "minItems": 1, "maxItems": studioSpanRangeEditLimit, "items": id, "description": "New Score span UUIDs from span.copy or filmLoop.restore. A copy sorts the results by start frame then by channel."},
			"audioClipIds":           object{"type": "array", "maxItems": studioFilmLoopItemLimit, "items": id, "description": "New audio clip UUIDs from filmLoop.restore, empty for a silent source."},
			"rewrittenBehaviorCount": object{"type": "integer", "minimum": 1, "description": "Number of separate Behavior definitions written by span.copy to retarget source literals. Their copied attachments start disabled for review. Omitted when no definitions were rewritten."},
		})),
	})
	schemas["StudioCommandValidation"] = strictObject([]string{"diagramId", "baseVersion", "actionCount"}, object{
		"diagramId": id, "baseVersion": revision, "actionCount": object{"type": "integer", "minimum": 1, "maximum": studioActionLimit},
	})
	addStudioRunSchemas(schemas, signal)
	addStudioPlayerSchemas(schemas, signal)
	addStudioFrameExportSchemas(schemas)
}

func addStudioPhysicsSchemas(schemas object) {
	id := studioUUID()
	threshold := studioNumber(0, 1000000)
	solverStep := object{"type": "integer", "enum": []int{50}}
	worldChanges := strictObject(nil, object{"gravityMps2": studioNumber(0, 100), "impactThresholdNs": threshold})
	worldChanges["minProperties"] = 1
	schemas["StudioPhysicsWorldChanges"] = worldChanges
	schemas["StudioPhysicsWorld"] = strictObject([]string{"id", "pixelsPerMetre", "gravityMps2"}, object{
		"id": id, "pixelsPerMetre": studioNumber(1, 1000), "gravityMps2": studioNumber(0, 100),
		"engine": behaviorChoice("planck@1.4.2"), "stepTicks": solverStep, "impactThresholdNs": threshold,
	})
	schemas["StudioPhysicsScenario"] = strictObject([]string{"id", "name", "initialBodyIds"}, object{
		"id": id, "name": object{"type": "string", "minLength": 1, "maxLength": 120},
		"initialBodyIds": object{"type": "array", "maxItems": 64, "uniqueItems": true, "items": id,
			"description": "The saved bodies active at tick zero. An empty list starts with all bodies absent. All captured definitions are available to runtime add commands."},
	})
	x, y, rotation := studioNumber(-10000, 10000), studioNumber(-10000, 10000), studioNumber(-10000, 10000)
	x["description"] = "Horizontal world position in metres."
	y["description"] = "Vertical world position in metres, with positive Y upwards."
	rotation["description"] = "Counterclockwise rotation in radians."
	poseFields := object{"xM": x, "yM": y, "rotationRad": rotation}
	schemas["StudioBodyPose"] = strictObject([]string{"xM", "yM", "rotationRad"}, poseFields)
	poseChanges := strictObject(nil, poseFields)
	poseChanges["minProperties"] = 1
	poseChanges["description"] = "Move and rotate the saved physics body and all linked sprite projections as one edit, preserving their offsets. If a resulting sprite transform falls outside the supported geometry, the whole edit fails. Existing run captures are preserved."
	schemas["StudioBodyPoseChanges"] = poseChanges
	velocity := studioNumber(-100, 100)
	velocityFields := object{"xMps": velocity, "yMps": velocity, "angularRadps": velocity}
	schemas["StudioBodyVelocity"] = strictObject([]string{"xMps", "yMps", "angularRadps"}, velocityFields)
	bits := object{"type": "integer", "minimum": 0, "maximum": 65535}
	filter := object{"categoryBits": bits, "maskBits": bits, "sensor": object{"type": "boolean"}}
	schemas["StudioPhysicsCollision"] = strictObject([]string{"categoryBits", "maskBits"}, filter)
	common := object{"id": id, "pose": ref("StudioBodyPose"), "restitution": studioNumber(0, 1), "friction": studioNumber(0, 10), "collision": ref("StudioPhysicsCollision")}
	colliderSize := studioNumber(0.01, 100)
	circle := object{"radiusM": colliderSize}
	box := object{"widthM": colliderSize, "heightM": colliderSize}
	circleWithID, boxWithID := clone(circle), clone(box)
	circleWithID["id"], boxWithID["id"] = id, id
	common["collider"] = object{"oneOf": []any{
		studioShape("circle", []string{"id", "radiusM"}, circleWithID),
		studioShape("rectangle", []string{"id", "widthM", "heightM"}, boxWithID),
	}}
	dynamic, static, kinematic := clone(common), clone(common), clone(common)
	dynamic["type"], static["type"] = behaviorChoice("dynamic"), behaviorChoice("static")
	kinematic["type"], kinematic["velocity"] = behaviorChoice("kinematic"), ref("StudioBodyVelocity")
	dynamic["massKg"], dynamic["velocity"] = studioNumber(0.001, 10000), ref("StudioBodyVelocity")
	dynamic["linearDamping"], dynamic["angularDamping"] = studioNumber(0, 100), studioNumber(0, 100)
	schemas["StudioPhysicsBody"] = object{"oneOf": []any{
		strictObject([]string{"id", "type", "pose", "restitution", "friction", "collider", "massKg", "velocity", "linearDamping", "angularDamping"}, dynamic),
		strictObject([]string{"id", "type", "pose", "restitution", "friction", "collider"}, static),
		strictObject([]string{"id", "type", "pose", "restitution", "friction", "collider", "velocity"}, kinematic),
	}}
	changes := strictObject(nil, object{
		"type":      behaviorChoice("dynamic", "static", "kinematic"),
		"pose":      ref("StudioBodyPoseChanges"),
		"collider":  object{"oneOf": []any{studioShape("circle", nil, circle), studioShape("rectangle", nil, box)}},
		"collision": strictObject(nil, filter), "velocity": strictObject(nil, velocityFields),
		"massKg": dynamic["massKg"], "linearDamping": dynamic["linearDamping"], "angularDamping": dynamic["angularDamping"],
		"restitution": common["restitution"], "friction": common["friction"],
	})
	changes["minProperties"] = 1
	schemas["StudioPhysicsBodyChanges"] = changes
	schemas["StudioPhysicsCommand"] = object{"oneOf": []any{
		studioShape("impulse", []string{"bodyId", "x", "y"}, object{"bodyId": id, "x": studioNumber(-10000, 10000), "y": studioNumber(-10000, 10000)}),
		studioShape("force", []string{"bodyId", "x", "y"}, object{"bodyId": id, "x": studioNumber(-100000, 100000), "y": studioNumber(-100000, 100000)}),
		studioShape("velocity", []string{"bodyId", "x", "y"}, object{"bodyId": id, "x": velocity, "y": velocity, "angularRadps": velocity}),
		strictObject([]string{"kind", "bodyId"}, object{"kind": behaviorChoice("add", "remove"), "bodyId": id}),
		studioShape("force-start", []string{"bodyId", "forceId", "x", "y"}, object{"bodyId": id, "forceId": id, "x": studioNumber(-100000, 100000), "y": studioNumber(-100000, 100000)}),
		studioShape("force-stop", []string{"bodyId", "forceId"}, object{"bodyId": id, "forceId": id}),
	}}
}

func studioDuration() object {
	return object{"type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 315360000}
}

func studioQueueSignals(signal, closeReserveNodeID object) object {
	return strictObject([]string{"upper", "lower", "upSignal", "downSignal"}, object{
		"upper": behaviorInteger(1), "lower": behaviorInteger(0), "upSignal": signal, "downSignal": signal, "closeReserveNodeId": closeReserveNodeID,
	})
}

func studioLiveDimension() object {
	return object{"type": "number", "minimum": 0, "exclusiveMinimum": true, "maximum": 2000000,
		"description": "Transform dimension in pixels. Resizing a scaled or rotated sprite can produce fractional dimensions."}
}

func studioSoundChannel() object {
	return object{"type": "integer", "minimum": 1, "maximum": 8, "description": "Script sound channel, independent of Score channels and runtime sprite channels."}
}

func studioSoundPan() object {
	return object{"type": "integer", "minimum": -100, "maximum": 100, "description": "Whole pan steps from -100 (left) through 0 (center) to 100 (right)."}
}

func studioMovieRange() (start, stop object) {
	start = object{"type": "integer", "minimum": 0, "maximum": 36288000, "description": "Inclusive video source position in whole sixtieths of a second. Defaults to zero."}
	stop = object{"type": "integer", "minimum": 1, "maximum": 36288000, "description": "Exclusive video source position in whole sixtieths of a second. Must follow startTime. Defaults to the end of the source."}
	return start, stop
}

func studioSoundRange() (start, end object) {
	start = object{"type": "integer", "minimum": 0, "maximum": 604800000, "description": "Inclusive sound source position in whole milliseconds. Defaults to zero."}
	end = object{"type": "integer", "minimum": 1, "maximum": 604800000, "description": "Exclusive sound source position in whole milliseconds. Must follow startTimeMs. Defaults to the end of the source."}
	return start, end
}

func studioScriptMedia() object {
	seconds := object{"type": "number", "minimum": 0}
	startTime, stopTime := studioMovieRange()
	video := strictObject([]string{"spriteId", "movieTime", "movieRate", "timeSeconds", "status", "revision"}, object{
		"spriteId": studioUUID(), "movieTime": behaviorInteger(0), "movieRate": studioNumber(0, 16),
		"startTime": startTime, "stopTime": stopTime,
		"timeSeconds": seconds, "status": behaviorChoice("playing", "paused", "ended"), "revision": behaviorInteger(0),
	})
	fade := strictObject([]string{"from", "to", "startTick", "endTick"}, object{
		"from": studioNumber(0, 1), "to": studioNumber(0, 1),
		"startTick": behaviorInteger(0), "endTick": behaviorInteger(1),
	})
	fade["description"] = "Active channel volume fade. The run clock counts 3,000 ticks per second. It advances during Score Hold and waits, even on a paused, stopped or muted channel. Pausing the run freezes the fade. An explicit volume change ends it immediately."
	volume := studioNumber(0, 1)
	volume["description"] = "Current channel level, including progress through an active fade."
	pendingPan := studioSoundPan()
	pendingPan["description"] = "The most recent pan requested during the active fade. It takes effect when the fade finishes or an explicit volume change interrupts it."
	startTimeMs, endTimeMs := studioSoundRange()
	queueRanges := object{
		"type": "array", "maxItems": 32,
		"items":       strictObject(nil, object{"startTimeMs": startTimeMs, "endTimeMs": endTimeMs}),
		"description": "When present, one source range per queued Cast UUID in queue order. An empty object plays the full source. If omitted, all queued sounds play their full source.",
	}
	sound := strictObject([]string{"channel", "status", "queue", "volume", "pan", "muted", "loop", "timeSeconds", "revision"}, object{
		"channel": studioSoundChannel(), "castId": studioUUID(), "timeSeconds": seconds,
		"startTimeMs": startTimeMs, "endTimeMs": endTimeMs, "queueRanges": queueRanges,
		"status": behaviorChoice("playing", "paused", "stopped", "ended"), "revision": behaviorInteger(0),
		"queue":  object{"type": "array", "maxItems": 32, "items": studioUUID()},
		"volume": volume, "pan": studioSoundPan(), "pendingPan": pendingPan, "fade": fade,
		"muted": object{"type": "boolean"}, "loop": object{"type": "boolean"},
	})
	media := strictObject([]string{"videos", "sounds"}, object{
		"videos": behaviorArray(video),
		"tracks": object{"type": "array", "minItems": 1, "items": ref("StudioVideoTracks"), "description": "Per-sprite overrides. For other videos read the saved Cast selections, defaulting to audioTrack 2 and textTrack 0."},
		"sounds": object{"type": "array", "maxItems": 8, "items": sound},
	})
	media["description"] = "Live media controlled by scripts and per-sprite track selections. Logical status advances with the run clock during Score Hold or waits. Browser autoplay permission and monitor gain are separate. movieTime counts whole sixtieths of a second. Positions are relative to the original source even when a range is selected. Queued sounds are Cast UUIDs in playback order. Revision changes on explicit seeks or restarts and on queue and loop boundaries."
	return media
}

func addStudioRunSchemas(schemas object, signal object) {
	id, count, ordinal := studioUUID(), behaviorInteger(0), behaviorInteger(1)
	text, number, boolean := object{"type": "string"}, object{"type": "number"}, object{"type": "boolean"}
	png := clone(schemas["StudioImageData"].(object))
	png["description"] = "Current RGBA bitmap encoded as PNG in standard padded base64, without a data URL prefix."
	schemas["StudioRuntimeBitmap"] = strictObject([]string{"castId", "name", "width", "height", "pngBase64"}, object{
		"castId": id, "name": studioRuntimeArtworkName("RGBA bitmap"), "width": studioBitmapSize(), "height": studioBitmapSize(), "pngBase64": png,
	})
	schemas["StudioRuntimeBitmap"].(object)["description"] = "A temporary image shared across handlers. Match castId against runtimeSprites to find its placements. Images can also exist without a placement."
	spriteReference := object{"oneOf": []any{id, object{"type": "string", "maxLength": 0}}}
	schemas["StudioSpriteActivationInput"] = behaviorChoice("pointer", "touch", "keyboard", "api")
	activationInput := ref("StudioSpriteActivationInput")
	status := behaviorChoice("paused", "running", "completed", "failed")
	projection := object{"position": ref("StudioPosition"), "activeSpanIds": behaviorArray(id), "activeSpriteIds": behaviorArray(id)}
	schemas["StudioScoreProjection"] = strictObject([]string{"position", "activeSpanIds", "activeSpriteIds"}, projection)
	schemas["StudioScoreProjection"].(object)["description"] = "Scrubbing previews the authored placements at the requested position, independently of live Score channel pins."
	schemas["StudioScoreFault"] = strictObject([]string{"code", "message"}, object{
		"code": behaviorChoice("invalid-marker", "cue-hop-limit", "tick-overflow", "behavior-limit", "sequence-limit"), "message": text, "markerId": id, "cueId": id,
		"behavior": ref("StudioBehaviorFault"),
	})
	score := clone(projection)
	score["gifFrames"] = object{
		"type": "array", "items": strictObject([]string{"spriteId", "frame", "status"}, object{"spriteId": id, "frame": studioGIFIndex(), "status": behaviorChoice("playing", "paused", "ended")}),
		"description": "Current image for each active animated GIF sprite. Each placement can show a different frame of the same Cast member. With studioRuntimeGifs, match spriteId against state.behaviors.runtimeSprites for run-only placements.",
	}
	rangeFields := object{"sceneId": id, "firstFrame": count, "endFrame": ordinal}
	rangeRequired := []string{"sceneId", "firstFrame", "endFrame"}
	loopRange := strictObject(rangeRequired, rangeFields)
	loopRange["description"] = "Active playback loop in the captured scene. firstFrame is zero-based and inclusive. endFrame is exclusive."
	score["loopRange"] = loopRange
	score["scriptTempoFps"] = studioFrameTempo("Live script override in frames per second. Omitted while the saved Score tempo is in control.")
	score["sequenceDepth"] = object{"type": "integer", "minimum": 1, "maximum": 32, "description": "Number of pending play returns. Omitted when none are pending. Reset clears them. Replay rebuilds them."}
	score["tick"], score["arrivalOrdinal"], score["started"], score["held"] = count, count, boolean, boolean
	score["waits"] = behaviorArray(strictObject([]string{"cueId", "signal", "arrivalOrdinal"}, object{"cueId": id, "signal": signal, "markerId": id, "arrivalOrdinal": ordinal}))
	addStudioScoreMediaSchemas(schemas, score)
	addStudioScoreWaitSchemas(schemas, score)
	score["nextBoundaryTick"], score["fault"] = count, ref("StudioScoreFault")
	schemas["StudioScoreState"] = strictObject([]string{"position", "activeSpanIds", "activeSpriteIds", "tick", "arrivalOrdinal", "started", "held", "waits"}, score)
	schemas["StudioScoreState"].(object)["description"] = "Live Score position. activeSpanIds and activeSpriteIds reflect the effective placements, including channels pinned by puppetSprite."
	schemas["StudioScoreTraceRow"] = strictObject([]string{"tick", "sequence", "position", "arrivalOrdinal", "kind"}, object{
		"tick": count, "sequence": ordinal, "position": ref("StudioPosition"), "arrivalOrdinal": count,
		"kind": behaviorChoice("arrival", "cue", "signal", "control", "tempo", "spriteActivation", "error", "mediaReady", "waitInput", "timeReady", "paletteReady"),
		"fps":  studioPuppetTempo(),
		"via":  behaviorChoice("start", "automatic", "next", "goto", "loop", "signal", "step-forward", "step-backward", "range-loop", "play", "return", "frame", "marker-loop", "media", "input", "time"), "markerId": id, "cueId": id,
		"enteredSpanIds": behaviorArray(id), "exitedSpanIds": behaviorArray(id), "action": ref("StudioCueAction"),
		"signal": signal, "outcome": behaviorChoice("matched", "ignored", "handled", "inactive"), "control": behaviorChoice("hold", "resume"), "fault": ref("StudioScoreFault"),
		"spriteId": id, "input": activationInput,
		"chartActivation": strictObject([]string{"nodeId", "bindingId"}, object{"nodeId": id, "bindingId": id}),
	})
	addStudioScoreWaitTraceFields(schemas["StudioScoreTraceRow"].(object))
	schemas["StudioMediaCuePosition"] = studioMediaCuePosition()
	schemas["StudioBehaviorEvent"] = withStudioEventFields(withStudioMessageData(strictObject([]string{"kind", "sceneId", "frame", "tick", "arrivalOrdinal"}, object{
		"kind":    studioBehaviorEventKinds(),
		"sceneId": id, "frame": count, "tick": count, "arrivalOrdinal": count, "spriteId": spriteReference, "castId": spriteReference, "spanId": spriteReference,
		"bodyId": spriteReference, "colliderId": id, "otherBodyId": id, "otherColliderId": id, "input": activationInput,
		"contactId": text, "contactKind": behaviorChoice("begin", "impact", "end"), "normalImpulseMilliNs": count,
		"message": signal, "senderSpriteId": spriteReference, "senderBindingId": id,
	})))
	schemas["StudioBehaviorMessageTrace"] = withStudioMessageData(strictObject([]string{"name", "recipientSpriteId", "senderSpriteId", "senderBindingId", "sequence", "sentTick", "dueTick", "outcome"}, object{
		"name": signal, "recipientSpriteId": id, "senderSpriteId": spriteReference, "senderBindingId": id,
		"sequence": ordinal, "sentTick": count, "dueTick": count,
		"outcome": behaviorChoice("queued", "beyond-horizon", "inactive", "unhandled", "handled", "faulted"),
	}))
	schemas["StudioBehaviorFault"] = strictObject([]string{"instanceId", "definitionId", "name", "event", "line", "column", "message"}, object{
		"instanceId": id, "definitionId": behaviorID(), "name": text, "event": ref("StudioBehaviorEvent"),
		"line": ordinal, "column": ordinal, "message": text,
	})
	highlightEnd := behaviorInteger(1)
	highlightEnd["description"] = "Exclusive tick on the simulation clock. The outline disappears at this tick or when the sprite leaves its active span."
	schemas["StudioSpriteHighlight"] = strictObject([]string{"spriteId", "spanId", "instanceId", "color", "untilTick"}, object{
		"spriteId": id, "spanId": spriteReference, "instanceId": id,
		"color": object{"type": "string", "pattern": "^#[0-9a-fA-F]{6}$"}, "untilTick": highlightEnd,
	})
	schemas["StudioTimerSnapshot"] = studioTimerSnapshot(id, spriteReference)
	schemas["StudioInactivitySnapshot"] = strictObject([]string{"periodMs", "dueTick", "iteration", "activity"}, object{
		"periodMs": ref("StudioTimerPeriod"), "dueTick": ordinal, "iteration": ordinal, "activity": ref("StudioTimeoutActivity"),
	})
	schemas["StudioInactivitySnapshot"].(object)["description"] = "One shared inactivity deadline. A 60 Hz interval uses exactly 50 run ticks per script tick and reports periodMs rounded up. Activity none means neither input resets the clock."
	schemas["StudioPuppetChannel"] = strictObject([]string{"scoreChannel", "channelId", "sceneId", "spanId", "spriteId", "frame"}, object{
		"scoreChannel": studioScoreChannelNumber(), "channelId": id, "sceneId": id, "spanId": id, "spriteId": id, "frame": count,
	})
	schemas["StudioPuppetChannel"].(object)["description"] = "The saved placement pinned across Score gaps and replacements. Frame is the zero-based frame within the scene where the pose was sampled. Physics and property bindings retain ownership."
	positionOwner := clone(spriteReference)
	positionOwner["description"] = "Owning script instance UUID or an empty string for a direct drag without a script owner. A scripted constraint retains its owner's UUID."
	spritePosition := strictObject([]string{"spriteId", "spanId", "instanceId", "xPx", "yPx"}, object{
		"spriteId": id, "spanId": spriteReference, "instanceId": positionOwner, "xPx": number, "yPx": number,
		"widthPx": studioLiveDimension(), "heightPx": studioLiveDimension(), "constraintId": id,
	})
	spritePosition["description"] = "Live top-left transform offsets. A size override from set rect of sprite adds widthPx and heightPx together."
	// OpenAPI 3.0 has no dependentRequired. Reject exactly one supplied dimension.
	spritePosition["not"] = object{"oneOf": []any{object{"required": []string{"widthPx"}}, object{"required": []string{"heightPx"}}}}
	delimiter := studioItemDelimiter("Movie-wide delimiter for item chunks, mouseItem(), pointToItem() and select mouseItem. Reset restores a comma.")
	delimiter["default"] = ","
	addStudioPanoramaRuntimeSchemas(schemas)
	addStudioTrackRuntimeSchemas(schemas)
	schemas["StudioDirectToStage"] = strictObject([]string{"castId", "enabled"}, object{
		"castId": id, "enabled": object{"type": "boolean"},
	})
	schemas["StudioSpriteDirectToStage"] = strictObject([]string{"spriteId", "enabled"}, object{
		"spriteId": id, "enabled": object{"type": "boolean"},
	})
	sample := strictObject([]string{"spriteId", "enabled"}, object{
		"spriteId": id, "enabled": object{"type": "boolean"},
		"channel": object{"type": "integer", "minimum": 1, "maximum": 128},
		"member":  object{"type": "string", "minLength": 1, "maxLength": 16384, "pattern": `\S`},
		"vector":  studioRuntimeArtworkName("vector"),
	})
	sample["description"] = "At handler entry, a saved vector sprite has only spriteId and enabled. A runtime sprite also identifies its channel and exactly one source, a Cast member or temporary vector."
	sample["oneOf"] = []any{
		object{"maxProperties": 2},
		object{"required": []string{"channel", "member"}},
		object{"required": []string{"channel", "vector"}},
	}
	schemas["StudioSpriteDirectToStageSample"] = sample
	schemas["StudioRuntimeGifSample"] = strictObject([]string{"channel", "spriteId", "castId"}, object{
		"channel":  object{"type": "integer", "minimum": 1, "maximum": 128},
		"spriteId": id, "castId": id,
	})
	schemas["StudioRuntimeGifSample"].(object)["description"] = "At handler entry, a GIF placement needed by the handler. A captured trial uses this read-only sample even after the channel has changed."
	schemas["StudioBehaviorRunProjection"] = strictObject([]string{"spriteOpacity", "spriteColor", "instanceProperties", "trace"}, object{
		"moveableSprites":     object{"type": "array", "minItems": 1, "uniqueItems": true, "items": id, "description": "Sprite UUIDs currently eligible for direct dragging on Stage. Omitted while empty. Read spritePosition for the resulting offsets."},
		"media":               studioScriptMedia(),
		"spriteDirectToStage": object{"type": "array", "minItems": 1, "items": ref("StudioSpriteDirectToStage"), "description": "Live overrides of saved vector placements. Use the saved sprite setting for other placements. Runtime channels report their mode in runtimeSprites."},
		"directToStage":       object{"type": "array", "minItems": 1, "items": ref("StudioDirectToStage"), "description": "Live overrides shared by all placements of each video or animated GIF. Use the saved member default for any absent castId."},
		"panoramas":           behaviorArray(ref("StudioPanoramaState")),
		"puppetChannels":      object{"type": "array", "minItems": 1, "maxItems": 1000000, "items": ref("StudioPuppetChannel"), "description": "Pinned placements in ascending scoreChannel order. Omitted while empty. Release, scene exit and Reset clear pins. Release resumes the current Score frame, including keyframes and default field editability. Field text edits persist on release."},
		"spritePosition":      behaviorArray(spritePosition),
		"spriteOpacity": behaviorArray(strictObject([]string{"spriteId", "spanId", "instanceId", "percent"}, object{
			"spriteId": id, "spanId": spriteReference, "instanceId": id, "percent": object{"type": "integer", "minimum": 0, "maximum": 100},
		})),
		"spriteColor": behaviorArray(strictObject([]string{"spriteId", "spanId", "instanceId", "color"}, object{
			"spriteId": id, "spanId": spriteReference, "instanceId": id, "color": object{"type": "string", "pattern": "^#[0-9a-fA-F]{6}$"},
		})),
		"spriteHighlights":     behaviorArray(ref("StudioSpriteHighlight")),
		"drawings":             object{"type": "array", "minItems": 1, "maxItems": 256, "items": ref("StudioDrawing"), "description": "Active drawings in paint order above composited sprites and below Direct to Stage sprites. Omitted while empty. Drawing an existing name replaces it in place. All handlers in this run share the same layer. Live SVG and PNG exports include these drawings."},
		"runtimeSprites":       object{"type": "array", "minItems": 1, "maxItems": 128, "items": ref("StudioRuntimeSprite"), "description": "Occupied runtime channels in ascending layer order, then ascending channel order. Omitted while empty. Composited placements appear above ordinary authored sprites and below script drawings. Direct to Stage vectors and members are in the foreground, including in SVG and PNG exports of this run."},
		"runtimeVectors":       object{"type": "array", "minItems": 1, "maxItems": 8, "items": ref("StudioRuntimeVector"), "description": "Temporary named vectors, omitted when empty. Up to 256 points per vector and 1,024 points in total. The run allows 65,536 units of vector work per tick. Reset clears the vectors and replay rebuilds them."},
		"runtimeBitmaps":       object{"type": "array", "minItems": 1, "maxItems": 8, "items": ref("StudioRuntimeBitmap"), "description": "Temporary named RGBA bitmaps, omitted when empty. The run allows 65,536 pixels in total and 262,144 pixel operations per tick. Reset clears them. Replay rebuilds them from source and inputs."},
		"timers":               object{"type": "array", "maxItems": 128, "items": ref("StudioTimerSnapshot"), "description": "Named timers in deadline order. Due tick and iteration describe the next callback. Persistent timers freeze on Stop. Reset clears every timer."},
		"timerStartTick":       studioTimerStartTick(),
		"randomSeed":           studioRandomSeed("Current movie-wide script random seed, included once used. The script stream starts from the run seed and advances independently of simulation draws."),
		"floatPrecision":       studioFloatPrecision("Current movie-wide decimal display precision when enabled. The initial value is 4. Movies that never use the property keep compact formatting."),
		"traceSettings":        ref("StudioScriptTraceSettings"),
		"inactivity":           ref("StudioInactivitySnapshot"),
		"timeoutState":         ref("StudioTimeoutState"),
		"keyTargets":           object{"type": "array", "items": spriteReference, "description": "Explicit Stage keyboard targets. An empty string represents the Stage background."},
		"fields":               ref("StudioFieldSnapshot"),
		"itemDelimiter":        delimiter,
		"editShortCutsEnabled": object{"type": "boolean", "default": true, "description": "Movie-wide permission for cut, copy and paste on Stage fields. False leaves selection, ordinary typing and composition available. Reset restores true."},
		"keyboard":             ref("StudioKeyboardState"),
		"inputState":           ref("StudioInputState"),
		"primaryScripts":       ref("StudioPrimaryScripts"),
		"observeFieldScroll":   object{"type": "boolean", "description": "True when the movie uses field scrolling, rendered line metrics or text point queries. Hosts report each visible field's line positions and manual scroll offset for deterministic replay."},
		"observePointer":       object{"type": "boolean", "description": "Capture the observed Stage hit separately from the pointer recipient."},
		"observeKeyActivity":   object{"type": "boolean", "description": "Stage keyboard activity can update the input clock without collecting the typed key."},
		"pointerTargets":       object{"type": "array", "items": spriteReference, "description": "Sprite IDs with pointer handlers or active direct dragging. An empty string includes every captured sprite and the Stage background."},
		"pointerPhases":        behaviorArray(ref("StudioPointerPhase")),
		"globals":              ref("StudioBehaviorProperties"),
		"instanceProperties": behaviorArray(strictObject([]string{"instanceId", "values"}, object{
			"instanceId": id, "spriteId": id, "spanId": spriteReference, "values": ref("StudioBehaviorProperties"),
		})),
		"trace": behaviorArray(strictObject([]string{"instanceId", "definitionId", "name", "event", "outcome", "line", "column"}, object{
			"instanceId": id, "definitionId": behaviorID(), "name": text, "event": ref("StudioBehaviorEvent"),
			"outcome": behaviorChoice("handled", "applied", "conflict", "error"), "detail": text, "line": ordinal, "column": ordinal,
			"resumedFromLine":            object{"type": "integer", "minimum": 1, "description": "Source line of the play marker call that suspended this handler. Its event preserves the calling frame and uses the tick and arrival ordinal of the return."},
			"inputState":                 ref("StudioInputState"),
			"mediaCuePositions":          behaviorArray(ref("StudioMediaCuePosition")),
			"spriteDirectToStageSamples": behaviorArray(ref("StudioSpriteDirectToStageSample")),
			"runtimeGifSamples":          behaviorArray(ref("StudioRuntimeGifSample")),
			"directToStageSamples":       object{"type": "array", "items": ref("StudioDirectToStage"), "description": "Member modes observed at handler entry for captured trials. Replaying a trial uses these values, even when the handler changed the mode."},
			"mediaTrackSamples":          behaviorArray(ref("StudioMediaTrackSample")),
			"panoramaSamples":            behaviorArray(ref("StudioPanoramaSample")),
			"itemDelimiter":              studioItemDelimiterSample(),
			"frameTempo":                 studioFrameTempo("Observed frames per second at handler entry."),
			"clock":                      ref("StudioClock"),
			"timerStartTick":             studioTimerStartTick(),
			"randomSeed":                 studioRandomSeed("Script random seed at handler entry. Captured trials use it to repeat the same draws."),
			"floatPrecision":             studioFloatPrecision("Decimal display precision at handler entry, recorded when used so captured trials can reproduce the output."),
			"traceSettings":              ref("StudioScriptTraceSettings"),
			"timeoutState":               ref("StudioTimeoutState"),
			"authoredFrameTempo":         studioFrameTempo("Saved Score rate in frames per second at handler entry."),
			"editShortCutsEnabled":       studioEditShortCutsSample(),
			"message":                    ref("StudioBehaviorMessageTrace"), "listenerSpriteIds": ref("StudioMessageListeners"), "spriteGeometry": ref("StudioSpriteGeometrySamples"), "spriteHits": ref("StudioSpriteHits"), "keyboard": ref("StudioKeyboardState"), "fields": ref("StudioFieldState"),
			"propagation":  behaviorChoice("pass", "stopEvent"),
			"timerOutcome": behaviorChoice("inactive", "unhandled", "limit"),
			"timers":       object{"type": "array", "maxItems": 128, "items": ref("StudioTimerSnapshot"), "description": "Named timers in registration order at handler entry for captured trials."},
		})),
	})
	physicsEventTick := clone(count)
	physicsEventTick["description"] = "Logical run tick when the solver step ran. Paused Explore edits can delay this step on the run timeline."
	contactRows := behaviorArray(strictObject([]string{"id", "tick", "kind", "bodyAId", "colliderAId", "bodyBId", "colliderBId"}, object{
		"id": text, "tick": physicsEventTick, "kind": behaviorChoice("begin", "impact", "end"),
		"bodyAId": id, "colliderAId": id, "bodyBId": id, "colliderBId": id,
		"normalImpulseNs": object{"type": "number", "minimum": 0},
	}))
	contactRows["maxItems"] = 512
	physicsCommands := behaviorArray(strictObject([]string{"tick", "sequence", "source", "command"}, object{
		"tick": physicsEventTick, "sequence": ordinal, "source": behaviorChoice("user", "behavior", "runtime"), "command": ref("StudioPhysicsCommand"),
		"reason": behaviorChoice("pause", "scene-change"),
	}))
	physicsCommands["maxItems"] = 512
	activeForces := behaviorArray(strictObject([]string{"bodyId", "forceId", "x", "y"}, object{
		"bodyId": id, "forceId": id, "x": studioNumber(-100000, 100000), "y": studioNumber(-100000, 100000),
	}))
	activeForces["maxItems"] = 64
	physicsSolverTick := clone(count)
	physicsSolverTick["description"] = "Elapsed solver time in ticks. Each fixed step adds 50. It stays frozen when Explore advances only the paused model."
	schemas["StudioPhysicsRunProjection"] = strictObject([]string{"tick", "engine", "stepTicks", "impactThresholdNs", "bodies", "contacts", "commands", "heldForces"}, object{
		"tick": physicsSolverTick, "bodies": behaviorArray(strictObject([]string{"id", "pose", "velocity"}, object{
			"id": id, "pose": strictObject([]string{"xM", "yM", "rotationRad"}, object{"xM": number, "yM": number, "rotationRad": number}),
			"velocity": strictObject([]string{"xMps", "yMps", "angularRadps"}, object{"xMps": number, "yMps": number, "angularRadps": number}),
		})),
		"contacts": contactRows, "commands": physicsCommands, "engine": behaviorChoice("planck@1.4.2"),
		"heldForces": activeForces,
		"stepTicks":  object{"type": "integer", "enum": []int{50}}, "impactThresholdNs": studioNumber(0, 1000000),
	})
	signalArrival := clone(ordinal)
	signalArrival["description"] = "Optional arrival ordinal from state.score.waits in the current playback since Reset. The worker ignores the signal if that occurrence is no longer waiting."
	scoreSignal := studioShape("signal", []string{"signal"}, object{"signal": signal, "arrivalOrdinal": signalArrival})
	transport := strictObject([]string{"kind"}, object{"kind": behaviorChoice("step-forward", "step-backward", "clear-loop")})
	transport["description"] = "Step a started, paused Score immediately, wrapping within its active loop. Use clear-loop to release an active playback loop."
	loop := studioShape("loop-range", rangeRequired, clone(rangeFields))
	loop["description"] = "Enter firstFrame and repeat up to but excluding endFrame in a captured scene. Requires 0 ≤ firstFrame < endFrame ≤ frameCount. Applies to this run only."
	intent := object{"oneOf": []any{
		strictObject([]string{"kind"}, object{"kind": behaviorChoice("hold", "resume", "next")}),
		transport, loop,
		studioShape("goto", []string{"markerId"}, object{"markerId": id}),
		scoreSignal, studioWaitInput(false),
		studioShape("chart-activate", []string{"nodeId"}, object{"nodeId": id}),
		studioShape("stage-activity", []string{"input"}, object{"input": behaviorChoice("pointer", "keyboard")}),
		studioPointerControl(), studioKeyControl(), studioFieldControl(), studioFieldScrollControl(), studioPanoramaControl(), studioTrackControl(),
		studioShape("sprite-activate", []string{"spriteId", "input"}, object{"spriteId": id, "input": activationInput}),
		studioShape("explore-set", []string{"controlId", "value"}, object{"controlId": id, "value": ref("StudioExploreValue")}),
		studioShape("physics-command", []string{"command"}, object{"command": ref("StudioPhysicsCommand")}),
	}}
	explainMarkerOrdinal := clone(ordinal)
	explainMarkerOrdinal["description"] = "Admission ordinal of an executed named Explain jump within the current playback since Reset. The ordinal survives a deferred jump. The input's tick is its actual execution boundary."
	inputs := object{"type": "array", "maxItems": 4096, "items": strictObject([]string{"tick", "sequence", "intent"}, object{
		"tick": count, "sequence": ordinal, "intent": intent,
		"flushed":              object{"type": "boolean", "enum": []bool{true}, "description": "A script discarded this queued Stage input with flushInputEvents() before delivery. Replay retains its place in the journal."},
		"chartActivation":      strictObject([]string{"nodeId", "bindingId", "markerId"}, object{"nodeId": id, "bindingId": id, "markerId": id}),
		"explainMarkerOrdinal": explainMarkerOrdinal,
	}), "description": "Ordered viewer and Score inputs, including Stage inputs marked flushed before delivery. Pending input count is separate. Reset clears this journal."}
	exploreChanges := behaviorArray(strictObject([]string{"tick", "sequence", "controlId", "value", "source"}, object{
		"tick": count, "sequence": ordinal, "controlId": id, "value": ref("StudioExploreValue"), "source": behaviorChoice("user", "behavior"),
	}))
	exploreChanges["maxItems"] = 512
	schemas["StudioExploreRunState"] = strictObject([]string{"values", "pendingValues", "edgeEnabled", "changes"}, object{
		"values":        object{"type": "object", "additionalProperties": ref("StudioExploreValue"), "description": "Current values keyed by saved Explore control UUID."},
		"pendingValues": object{"type": "object", "additionalProperties": ref("StudioExploreValue"), "description": "Accepted values queued for a model boundary, keyed by control UUID."},
		"edgeEnabled":   object{"type": "object", "additionalProperties": object{"type": "boolean"}, "description": "Enabled state keyed by canonical simulation connection UUID."},
		"changes":       exploreChanges,
	})
	schemas["StudioRunState"] = strictObject([]string{"status", "tick", "horizonTick", "model", "score", "trace", "inputs", "pendingInputs"}, object{
		"status": status, "tick": count, "horizonTick": count, "model": ref("SimulationState"), "score": ref("StudioScoreState"),
		"trace": behaviorArray(ref("StudioScoreTraceRow")), "inputs": inputs, "pendingInputs": count, "preview": ref("StudioScoreProjection"), "message": text,
		"behaviors": ref("StudioBehaviorRunProjection"), "physics": ref("StudioPhysicsRunProjection"),
		"explore": ref("StudioExploreRunState"), "behaviorFault": ref("StudioBehaviorFault"),
	})
	schemas["StudioRunState"].(object)["description"] = "At a local debugger stop, an editor-started run reports paused with the last published movie state. Breakpoints, call stacks and watches stay in the editor. Play, live inputs, preview changes, replay and run replacement return 409 until the author continues. Reset or Stop discards the unfinished work. Runs started through REST or MCP ignore editor breakpoints."
	schemas["StudioReplayVerification"] = strictObject([]string{"version", "tick", "commandCount", "inputCount"}, object{
		"version":      object{"type": "integer", "enum": []int{1}},
		"tick":         count,
		"commandCount": object{"type": "integer", "minimum": 1, "maximum": 16384},
		"inputCount":   object{"type": "integer", "minimum": 0, "maximum": 4096},
	})
	schemas["StudioReplayVerification"].(object)["description"] = "The run reconstructed the captured state at this logical tick with the same model, Score, physics, Behavior, sprite trails and input history."
	schemas["StudioRun"] = strictObject([]string{"id", "diagramId", "baseVersion", "seed", "durationSeconds", "status"}, object{
		"id": id, "diagramId": id, "baseVersion": ordinal, "status": behaviorChoice("paused", "running", "completed", "failed", "stopped"),
		"seed": count, "durationSeconds": studioDuration(), "scenarioId": studioScenarioID(), "state": ref("StudioRunState"), "error": text,
		"physicsScenarioId":   id,
		"snapshotId":          object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "Identifies the published state in this response for a Stage frame export, Score preview replacement or Ready Score replacement."},
		"resetRevision":       object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "The published reset generation of this live run. Read it with snapshotId for an exact Ready replacement, state.score.waits for an observed signal, or state.score.inputWait for a wait-input control."},
		"lastReplay":          ref("StudioReplayVerification"),
		"acceptedPhysicsTick": object{"type": "integer", "minimum": 50, "multipleOf": 50, "description": "Fixed solver tick selected for the accepted control. The executed control and contacts use the actual logical run tick, which can be later after a paused Explore edit."},
		"acceptedActivationTick": object{"type": "integer", "minimum": 0, "maximum": 9007199254740991,
			"description": "On an accepted Stage input, video track control, panorama control or Chart activation response, the scheduled tick selected by the worker."},
		"acceptedExploreTick": object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "multipleOf": 3,
			"description": "On an accepted explore-set response, the model boundary selected by the worker. May be zero."},
	})
	snapshotID := behaviorInteger(0)
	snapshotID["description"] = "Read snapshotId and state.preview.position from the same Studio run response."
	replacement := strictObject([]string{"runId", "snapshotId"}, object{"runId": id, "snapshotId": snapshotID})
	replacement["description"] = "The exact published Score preview of the current non-running run for this diagram. Supply start with its sceneId and frame."
	schemas["StudioPreviewReplacement"] = replacement
	readyReplacementInput := strictObject([]string{"runId", "snapshotId", "resetRevision"}, object{
		"runId": id, "snapshotId": behaviorInteger(0), "resetRevision": behaviorInteger(0),
	})
	readyReplacementInput["description"] = "The ID, snapshot and reset generation from one published Ready Score run response. That run supplies the retained execution options."
	schemas["StudioReadyReplacement"] = readyReplacementInput
	start := object{
		"oneOf":       []any{strictObject([]string{"markerId"}, object{"markerId": id}), ref("StudioPosition")},
		"description": "Saved starting marker or exact scene and frame. The new model and physics start at tick zero. Reset returns to this Score position.",
	}
	duration := studioDuration()
	duration["description"] = "Run duration in seconds. An explicit duration takes precedence over the simulation model default. If both are absent, Studio estimates the duration from the Score. This estimate is at least 60 seconds when an active wait or waitInput cue has no timer or media deadline on the same frame in the same scene."
	runInput := strictObject([]string{"baseVersion"}, object{
		"baseVersion": ordinal, "seed": count,
		"durationSeconds": duration, "scenarioId": studioScenarioID(),
		"physicsScenarioId": object{"type": "string", "format": "uuid", "description": "Saved physics scenario. Omit to start every saved body. The simulation scenario can be selected independently."},
		"start":             start,
		"replacePreview":    ref("StudioPreviewReplacement"),
		"replaceReady":      ref("StudioReadyReplacement"),
		"queueSignals":      studioQueueSignals(signal, id),
		"useModelBehaviors": boolean,
	})
	runInput["oneOf"] = []any{
		object{"not": object{"anyOf": []any{
			object{"required": []string{"replacePreview"}}, object{"required": []string{"replaceReady"}},
		}}},
		object{
			"required": []string{"replacePreview", "start"},
			"not":      object{"required": []string{"replaceReady"}}, "properties": object{"start": ref("StudioPosition")},
		},
		strictObject([]string{"baseVersion", "replaceReady"}, object{
			"baseVersion": ordinal, "start": start, "replaceReady": ref("StudioReadyReplacement"),
		}),
	}
	schemas["StudioRunInput"] = runInput
	replay := strictObject([]string{"kind"}, object{"kind": behaviorChoice("replay")})
	replay["description"] = "Rebuild and verify the current paused or completed run in isolation using its original capture and recorded commands. The equivalent runtime takes over only after verification. Close any live Score preview first."
	signalReset := behaviorInteger(0)
	signalReset["description"] = "Read this generation from the same Studio run response as the arrival ordinal. Requires arrivalOrdinal. A pending Reset or a different generation returns 409 before the input is queued."
	signalControl := studioShape("signal", []string{"signal"}, object{"signal": signal, "arrivalOrdinal": signalArrival, "resetRevision": signalReset})
	signalControl["anyOf"] = []any{
		object{"not": object{"required": []string{"resetRevision"}}},
		object{"required": []string{"arrivalOrdinal"}},
	}
	schemas["StudioRunControl"] = object{"oneOf": []any{
		strictObject([]string{"kind"}, object{"kind": behaviorChoice("play", "pause", "reset", "stop", "hold", "resume", "next", "leave-preview")}),
		transport, loop,
		replay,
		studioShape("goto", []string{"markerId"}, object{"markerId": id}),
		signalControl, studioWaitInput(true),
		studioPointerControl(), studioKeyControl(), studioFieldControl(), studioFieldScrollControl(), studioPanoramaControl(), studioTrackControl(),
		studioShape("sprite-activate", []string{"spriteId"}, object{"spriteId": id}),
		studioShape("chart-activate", []string{"nodeId"}, object{"nodeId": id}),
		studioShape("stage-activity", []string{"input"}, object{"input": behaviorChoice("pointer", "keyboard")}),
		studioShape("preview", []string{"position"}, object{"position": ref("StudioPosition")}),
		studioShape("explore-set", []string{"controlId", "value"}, object{"controlId": id, "value": ref("StudioExploreValue")}),
		studioShape("physics-command", []string{"command"}, object{"command": ref("StudioPhysicsCommand")}),
	}}
}

func addStudioPlayerSchemas(schemas object, signal object) {
	id, stableID := studioUUID(), behaviorID()
	selectionIDs := object{"type": "array", "uniqueItems": true, "items": stableID}
	queueSignals := studioQueueSignals(signal, object{
		"type": "string", "minLength": 1, "maxLength": 300,
		"description": "Stable saved Work node ID. Reserve closure requires useModelBehaviors.",
	})
	queueSignals["description"] = "Uses distinct signal names and an upper threshold greater than the lower threshold."
	schemas["StudioPlayerSelection"] = strictObject([]string{"sceneIds", "explainStepIds", "controlIds"}, object{
		"sceneIds": selectionIDs, "explainStepIds": selectionIDs, "controlIds": selectionIDs,
		"nodeIds": object{"type": "array", "uniqueItems": true, "items": stableID,
			"description": "Additional saved Chart nodes to include. Their parents, click actions and destination scenes are retained when needed."},
		"edgeIds": object{"type": "array", "uniqueItems": true, "items": stableID,
			"description": "Additional saved Chart connections to include. Each selected connection also retains its endpoints."},
		"scenarioIds": object{"type": "array", "uniqueItems": true, "items": studioScenarioID(),
			"description": "Additional saved model scenarios available in Free play. The named run default and Base are available automatically. Included Explain steps can retain model scenarios for their own use."},
		"physicsScenarioIds": object{"type": "array", "maxItems": 64, "uniqueItems": true, "items": id,
			"description": "Additional saved physics scenarios the audience may select. The named run default is always included."},
	})
	schemas["StudioPlayerRunOptions"] = strictObject([]string{"seed", "durationSeconds"}, object{
		"seed": behaviorInteger(0), "durationSeconds": studioDuration(), "scenarioId": studioScenarioID(),
		"physicsScenarioId": object{"type": "string", "format": "uuid", "description": "Saved physics scenario to use when Player opens. Omit to start every body."},
		"start": object{"oneOf": []any{
			strictObject([]string{"markerId"}, object{"markerId": stableID}),
			strictObject([]string{"sceneId", "frame"}, object{"sceneId": stableID, "frame": behaviorInteger(0)}),
		}},
		"queueSignals":      queueSignals,
		"useModelBehaviors": object{"type": "boolean"},
	})
	schemas["StudioPlayerPackageInput"] = strictObject([]string{"baseVersion", "selection", "options"}, object{
		"baseVersion": behaviorInteger(1), "selection": ref("StudioPlayerSelection"), "options": ref("StudioPlayerRunOptions"),
	})
	summary := strictObject([]string{"id", "diagramId", "baseVersion", "archiveBytes", "runtimeId"}, object{
		"id": id, "diagramId": id, "baseVersion": behaviorInteger(1), "archiveBytes": behaviorInteger(1),
		"runtimeId": object{"type": "string", "pattern": "^[0-9a-f]{64}$", "description": "Lowercase SHA-256 identity of the packaged Player runtime."},
	})
	summary["description"] = "Metadata for a transient Player package prepared in the connected Studio tab. The archive and source bytes stay in that tab."
	schemas["StudioPreparedPlayerPackage"] = summary
}

func addStudioPaths(add func(string, string, string, string, string, string), paths object) {
	runs, run := studioPath+"/runs", studioPath+"/runs/{runId}"
	commands := studioPath + "/commands"
	validation := commands + "/validate"
	imageErrors := "Malformed original base64 returns 422 STUDIO_INVALID_INPUT. Invalid raster or media content returns 422 STUDIO_INVALID_ACTION. Both identify actions.N.data."
	panoramaPolicy := "With capabilities.studioPanoramaScripts, send stage-panorama during live Play using spriteId and nodeId from state.behaviors.panoramas. Use action view with pan, tilt and fieldOfView in degrees, hover with a hotspotId (0 clears), or click with a positive hotspotId. The acceptedActivationTick acknowledges input. A stale node, disabled link or hidden link has no effect. Invalid IDs and angles return 422. Paused, preview and inactive placements return 409."
	activationPolicy := "With capabilities.studioEditableFields send stage-field focus, select, blur or cut with a sprite ID and ordered start and end offsets. Use stage-key for typing or stage-field insert with text and input paste or composition. With capabilities.studioRichPaste, only paste accepts runs. Use 1 to 64 sorted, non-overlapping ranges relative to the pasted text. With capabilities.studioEditShortCuts, check state.behaviors.editShortCutsEnabled. While false, cut and paste return 409 and composition still works. Field values and input history are visible to permitted run readers. With capabilities.studioKeyboardEvents send stage-key during Play to an exact keyTargets entry. Keep the physical code stable from down through repeat and up. Use cancel with empty spriteId, key and code and false flags to release all held keys. Read acceptedActivationTick and state.behaviors.keyboard. When capabilities.studioPointerEvents is true, use stage-pointer during live playback for captured sprite or background observations. Read state.behaviors.pointerTargets and pointerPhases. All five Studio v4 pointer handlers can use go to marker target with a text parameter bound to a Score marker ID. To navigate on release inside the button, check for the up phase and primary button. See studio-postcards. With capabilities.studioInputState, send hitSpriteId and inside together for a separate pointer hit. Use stage-activity with input keyboard for observeKeyActivity without the key or code. With capabilities.studioTextHits, include charIndex, wordIndex and lineIndex together for a field glyph. Pass observedRevision from fields.revision to reject stale hits with 409. With capabilities.studioFieldScroll and state.behaviors.observeFieldScroll, stage-field-scroll records rendered line positions and manual scroll offsets during Play. Send observedRevision from fields.revision and scrollRevision from the field. When capabilities.studioTextPoints and state.behaviors.fields.observeTextPoints are true, include glyphs and box on each new layout. With capabilities.studioMoveableSprites, send primary down, drag and up or upOutside to the same entry in state.behaviors.moveableSprites. A cancel restores the starting position. This returns acceptedActivationTick. When capabilities.studioTimers is true and an inactivity timeout tracks a matching input during playback, send stage-activity with input pointer or keyboard to postpone its deadline. This returns acceptedActivationTick. Send sprite-activate with a captured sprite UUID to queue Stage activation. The response includes acceptedActivationTick. The worker records input as api. Unknown sprites and sprites without a captured Stage action return 422. Score preview and terminal runs return 409. A sprite that becomes inactive by the selected boundary records an inactive outcome and applies no effect."
	chartActivationPolicy := "When capabilities.chartActivation is true, send chart-activate with a saved nodeId UUID to queue its captured Chart binding at a Score boundary. The response includes acceptedActivationTick. The executed input records nodeId, bindingId and markerId under state.inputs[].chartActivation. The Score arrival trace also identifies the captured binding. An invalid UUID or a node with no captured binding returns 422. A Score preview, terminal run or Behavior fault returns 409. A paused run queues the activation until Play."
	explorePolicy := "When capabilities.exploreAdmission is true, explore-set waits for the worker and returns acceptedExploreTick, the selected model boundary. The applied input appears in state.inputs and state.explore.changes. A paused run processes the model boundary and pauses again. Physics steps and contacts stay paused until Play. An authored Score retains its cursor, cues, Hold and waits as Explore applies the value. Play resumes with the remaining frame interval. A pending Explain jump and its requested pause also wait for Play and use the actual execution boundary in state.inputs. A Ready Score opens one tick after the last admitted Ready Explore edit. Invalid control values return 422. A Score preview, terminal run, Behavior fault or unavailable model boundary returns 409."
	scoreTransportPolicy := "When capabilities.scoreTransport is true, step-forward and step-backward move a started, paused Score at the next legal tick. Both wrap inside an active loop. Send loop-range with sceneId, firstFrame and exclusive endFrame to enter and repeat captured frames, including from Ready. Send clear-loop to release an active loop. Loop changes leave paused runs paused and apply on the next eligible boundary during playback. Reset and jumps outside the range clear state.score.loopRange. Invalid ranges return 422. Preview, queued user input while paused, stepping beyond a scene or clearing an inactive loop return 409."
	scorePolicy := "Hold, resume, next, goto, signal and wait-input return success after the worker queues the Score input. With capabilities.studioInputWaits, wait-input requires device, arrivalOrdinal and resetRevision. Read the ordinal from state.score.inputWait and the revision from the same run response. A changed revision returns 409. A device or visit mismatch records an ignored outcome. These inputs leave both clocks frozen during a global pause and apply on an eligible boundary after Play. Read state.pendingInputs for the queue count and state.inputs for executed inputs. Goto requires a marker from the captured revision and returns 422 before queuing if the marker is absent. A Reset awaiting publication returns 409 before queuing any of these inputs. When capabilities.scoreSignalResetRevision is true, use the run's resetRevision from the same response as the wait's arrivalOrdinal to guard an observed signal across Reset. A mismatched guard returns 409 without queuing the signal. A pending or active Score preview, terminal run, full input queue or unavailable input boundary returns 409 and preserves the run and its existing input queue."
	playPolicy := "Play waits for worker confirmation. Play and replay return 409 while Reset awaits publication of the rebuilt run. A completed or failed run returns 409 for Play and keeps its published snapshot and replay. Reset that run or start a new one to play again. An active Score preview returns 409 and retains the preview and snapshotId. Send leave-preview to return to the same run before Play."
	previewPolicy := "Preview and leave-preview return the published projection and snapshotId after the active simulation boundary settles. Preview samples the captured Score without running its cues. A newer preview change can supersede an earlier pending request with 409."
	pausePolicy := "Pause returns the published paused or terminal run and snapshotId after the active simulation boundary settles. A newer Play, Pause, Explain or Reset can interrupt a pending Pause with 409."
	ordinaryStart := "A stale baseVersion returns 409 VERSION_CONFLICT. An ordinary start returns the same code before starting the worker if a save changes its captured inputs, including the project name or a Chart label linked to Stage artwork. Viewport changes and edits to Chart-only notes preserve the admitted capture. A competing start or existing live run for the same project, including one in another tab, returns 409 STUDIO_RUN_ACTIVE."
	previewReplacement := "When capabilities.replacePreview is true, supply replacePreview:{runId,snapshotId} and start:{sceneId,frame} matching that run response's state.preview.position. Read baseVersion from the current saved Studio document. The existing run must be non-running. A stale revision or run, changed snapshot or Score preview, or an active start candidate returns 409. Preparation retains the existing run. The browser rechecks Read + write and the saved revision before committing the new run. The replacement starts paused at tick zero and receives a new run ID. Pre-commit failure leaves the still-authorized previous preview available."
	readyReplacement := "When capabilities.replaceReady is true, use replaceReady:{runId,snapshotId,resetRevision} with the current saved baseVersion. Read the token from one published paused Score run with state.score.started false, no preview and no queued input. Use start:{markerId}, start:{sceneId,frame} or omit start for the first scene at frame zero. The Ready run supplies seed, duration, simulation scenario, physics scenario, queue configuration and useModelBehaviors. The request accepts no run option overrides or replacePreview. A changed Ready boundary, queued input, an old control awaiting worker confirmation, or a competing control or start returns 409. Like preview replacement, it retains the existing run until the new worker confirms its starting position and the browser rechecks authority and revision."
	add("GET", studioPath, "Read the Studio project and current revision", "", "StudioDocument", "200")
	add("POST", commands, "Commit one ordered Studio authoring batch", "StudioCommandBatch", "StudioCommandResult", "200")
	add("POST", validation, "Validate an ordered Studio authoring batch without saving", "StudioCommandBatch", "StudioCommandValidation", "200")
	add("POST", studioDuplicatePath, "Duplicate a saved Studio diagram", "StudioDuplicateInput", "StudioDuplicateResult", "201")
	add("POST", studioBehaviorTrialPath, "Evaluate one isolated Studio Behavior handler", "StudioBehaviorTrialInput", "StudioBehaviorTrial", "200")
	add("GET", studioCastCollectionsPath, "List the local Cast collection catalog", "", "StudioCastCollectionCatalog", "200")
	add("POST", studioCastCollectionsPath, "Save a Cast selection to the local collection catalog", "StudioCastCollectionCreate", "StudioCastCollectionSummary", "201")
	add("POST", studioCastCollectionPreviewPath, "Preview an import from a saved Cast collection", "StudioCastCollectionSelection", "StudioCastCollectionPreview", "200")
	add("POST", studioCastCollectionImportPath, "Import a selection from a saved Cast collection", "StudioCastCollectionImport", "StudioCastCollectionImportResult", "201")
	add("POST", studioPlayerPreparePath, "Prepare a Player package for local Studio review", "StudioPlayerPackageInput", "StudioPreparedPlayerPackage", "200")
	add("POST", runs, "Start a paused Studio worker at a saved revision", "StudioRunInput", "StudioRun", "201")
	add("GET", run, "Inspect the current Studio run projection", "", "StudioRun", "200")
	add("POST", run+"/controls", "Send a command to the existing Studio worker", "StudioRunControl", "StudioRun", "200")
	addStudioFrameExportPaths(add, paths)
	addStudioProjectTransferPaths(add, paths)
	for path, policy := range map[string]string{
		studioBehaviorTrialPath:         "Read only or Read + write. Discover with capabilities.behaviorTrials. Choose a saved definition and baseVersion or the zero-based traceIndex from an exact published run snapshot. The evaluator starts with fresh properties and returns the selected source, handler location and proposed effects or a language diagnostic. The trial uses the same isolated evaluator as Studio Behavior diagnostics. Omit the operation ID. A stale saved revision returns 409 VERSION_CONFLICT. A stale run snapshot returns 409 STUDIO_TRIAL_SNAPSHOT_CONFLICT. A missing saved revision returns 428 VERSION_REQUIRED. Execution in a live run requires separate explicit approval.",
		studioPath:                      "Read only or Read + write. The browser returns a current baseVersion, Studio v4 definitions, capabilities and the active run ID if present. Discover supported action types, batch validation, Player package preparation, Stage frame export and its animation choice, Explain playback, Stage sprite and Chart activation, Explore input admission, exact Score preview and Ready replacement, and Behavior fault pause support in capabilities. If a package is awaiting review for this diagram, preparedPlayerPackage contains its summary. Original image bytes are omitted from this projection.",
		commands:                        "Read + write. Apply one batch atomically at baseVersion. Reuse an existing asset by ID, or use cast.image.import or cast.media.import to verify and save original bytes and cast.image.replace or cast.media.replace to update a Cast member. Use cast.image.convert to create a full-color or indexed PNG from a file or Cast image. The result identifies the member and deduplicated asset. Use cast.gif.import with castId, name and GIF data to save a single member referencing shared PNG frames. Its result id identifies the member. " + imageErrors + " Saving definitions or bindings does not approve their execution. Retry an identical batch with the same operation ID.",
		validation:                      "Read + write. Validate the ordered batch, including any original image, audio or video bytes, against the current saved baseVersion using the commit rules. " + imageErrors + " Return the checked revision and action count without saving a revision, applying a run input or reserving an operation receipt. Omit the operation ID. A later commit checks the revision again.",
		studioDuplicatePath:             "Read + write. When capabilities.duplicateProject is true, create a private diagram copy from a saved baseVersion and the supplied name. The browser verifies original media and remaps internal references with the same import transaction as Studio's Duplicate diagram action. The response identifies the newly saved diagram and version. A missing baseVersion returns 428 VERSION_REQUIRED. A stale baseVersion, including during original verification, returns 409 VERSION_CONFLICT. An identical retry with the same retained operation ID returns the same copy.",
		studioCastCollectionsPath:       "When capabilities.castCollections is true, GET with either read grant lists workspace-local collections and their saved member and Behavior IDs. The catalog response contains metadata. POST with Read + write saves a named selection from the source diagram at baseVersion into the encrypted workspace. Choose at least one entry across memberIds and behaviorIds. A duplicate name returns 409. An identical retry with the retained operation ID returns the original collection.",
		studioCastCollectionPreviewPath: "Read + write. At the destination baseVersion, report the proposed import names, source markers for linked buttons, available destination markers and known or dynamic Behavior references. Choose at least one entry. Omit the operation ID. The import operation checks the destination revision and validates the selected entries and mappings before saving.",
		studioCastCollectionImportPath:  "Read + write. Copy a selection at the destination baseVersion with fresh Cast and Behavior IDs, shared original reuse and a destination marker for each linked button. Choose at least one entry. The result identifies the new IDs and saved destination revision. The editor records one Undo entry on the open destination. Copied Behaviors require local source review. Reuse an identical request with the same retained operation ID to recover the result. A missing revision returns 428 VERSION_REQUIRED, a stale revision returns 409 VERSION_CONFLICT, and invalid mappings return 422.",
		studioPlayerPreparePath:         "Read + write. Prepare a Player ZIP from the saved baseVersion and the specified scenes, Explain steps, Explore controls and run options. Use selection.nodeIds and selection.edgeIds to include additional saved Chart objects, including both endpoints of selected connections. A selected Explain step that has a saved Chart view requires Chart content when the source has Chart nodes. Use selection.scenarioIds for additional saved model scenarios available in Free play alongside Base and the named options.scenarioId. A selected Explain step can retain its own Reset scenario for that step. The published selection supports up to 500 enabled Studio Behavior attachments across sprites, spans, Cast members, frames, scenes and movies. Invalid published bindings, invalid scenario, physics or Explore arguments, or excess attachments return 422. A playable package that configures queue-driven reserve closing also returns 422 if Base or a published model scenario lacks enabled native Behaviors. The browser keeps one prepared ZIP in this Studio tab. A successful new preparation replaces it. A different preparation already in progress returns 409 STUDIO_PLAYER_PREPARATION_BUSY. A stale baseVersion returns 409 VERSION_CONFLICT. A missing baseVersion returns 428 VERSION_REQUIRED. An identical retry with the same retained operation ID returns the original summary. The response includes metadata only. In Studio, open Window, then Review prepared Player package for audience preview or download. The owner can download the ZIP or choose Download HTML for a single offline file. archiveBytes always refers to the ZIP. Preparation does not save an authored revision or publish the package.",
		runs:                            "Read + write. Pin the saved model, seed, Studio project, reviewed sources and Stage labels. Enabled Studio scripts and requested ordinary model Behaviors require exact local review. Before reserving a worker, validate each enabled Studio v4 attachment in its sprite, span, Cast member, frame, scene or movie scope, including known physics and Explore arguments. A capture supports up to 500 such attachments total. Invalid source, parameters, known host arguments or excess attachments return 422 with STUDIO_BEHAVIOR_INVALID_SOURCE, STUDIO_BEHAVIOR_INVALID_PARAMETERS or STUDIO_BEHAVIOR_BINDING_LIMIT and an indexed issue path. For a known host argument the path specifies its direct parameter or the definition reference, with the source position. The new worker starts paused. " + ordinaryStart + " " + previewReplacement + " " + readyReplacement + " Retrying an identical start with the same retained operation ID through HTTP or MCP returns the original response.",
		run:                             "Read only or Read + write. Poll this live browser-owned run for updated model, Score, Behavior and optional physics projections. snapshotId identifies the published state for Stage frame export and exact Score preview replacement when supported. Read snapshotId and resetRevision together for a Ready Score replacement. A v4 runtime fault reports paused status and state.behaviorFault with the exact event, binding and source location.",
		run + "/controls":               "Read + write. Bind commands to this live run ID. Controls affect this worker only and do not write an authored revision. Reset starts the captured inputs paused, waits for publication of the rebuilt run and interrupts older live commands still awaiting dispatch or confirmation with 409. New Score, Explore, physics and Chart or Stage activation inputs return 409 until Reset publishes the rebuilt run. The editor discards queued Chart and Stage activations from before publication of that reset. An interrupted input may have affected the prior playback state. Stop removes the run from the live projection and discards queued Stage and Chart activations and Explore changes for this project. A stopped Explain experiment keeps its selected step paused while it remains open. A replay request returns 409 for a concurrent verification or after a new live command interrupts it. A visible tab returns 504 after 30 seconds without verification progress or a result. Play, Pause, Score, activation, Explore, physics, preview and Reset requests return 504 if Worker confirmation is missing after 10 seconds. The request may have taken effect. Inspect the current run state and original operation receipt before submitting a fresh operation. Once a Behavior fault is visible, Play and live inputs return 409 until Reset or Stop. Read-only preview remains available. " + playPolicy + " " + pausePolicy + " " + previewPolicy + " " + scorePolicy + " " + scoreTransportPolicy + " " + activationPolicy + " " + panoramaPolicy + " " + studioTrackControlPolicy + " " + chartActivationPolicy + " " + explorePolicy + " An identical retry with the same retained operation ID returns the original response, including the accepted tick when present, without dispatching the control again.",
	} {
		for _, raw := range paths[path].(object) {
			op := raw.(object)
			op["description"] = studioDevPolicy + " " + policy
			op["tags"] = []string{"Studio"}
			op["x-visual-nerve-studio-required"] = true
			responses := op["responses"].(object)
			sizeLimit := "Studio project or command limit exceeded"
			if path == commands || path == validation {
				sizeLimit = "Studio image exceeds 2 MiB (STUDIO_IMAGE_TOO_LARGE), audio or video exceeds 8 MiB (STUDIO_MEDIA_TOO_LARGE), dimensions exceed the raster limits (STUDIO_INVALID_ACTION), or the project media budget or another Studio authoring limit was exceeded (STUDIO_LIMIT)"
			}
			for code, description := range map[string]string{
				"403": "Local source review, workspace permission or private-project requirement not met",
				"404": "Studio endpoint unavailable, diagram missing or requested live run unavailable",
				"405": "Method unsupported for this Studio endpoint",
				"413": sizeLimit,
			} {
				responses[code] = object{"description": description, "content": object{"application/json": object{"schema": ref("Error")}}}
			}
		}
	}
}
