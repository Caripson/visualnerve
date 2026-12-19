package main

// Keep temporary artwork separate from Cast schemas. During a run an empty
// drawing is valid, and vertices, handles and stroke width are integers.
func studioVectorTrialEffects(schemas object, effect func(string, []string, object) object, color, channel, coordinate, dimension object) []any {
	name := studioRuntimeArtworkName("vector")
	axis := object{"type": "integer", "minimum": -32768, "maximum": 32768}
	size := object{"type": "integer", "minimum": 1, "maximum": 4096}
	stroke := object{"type": "integer", "minimum": 0, "maximum": 64}
	studioVectorGeometry(schemas, "StudioRuntimeVector", axis, 256)
	point := ref("StudioRuntimeVectorPoint")
	gradient := object{"start": color, "end": color, "angle": object{"type": "integer", "minimum": -360, "maximum": 360}}
	schemas["StudioVectorEffectFill"] = studioVectorFill(color, gradient, []string{"start", "end", "angle"})
	// The snapshot includes the full gradient, with a single cycle and no offset.
	gradient["cycles"] = object{"type": "integer", "enum": []int{1}}
	gradient["spread"] = object{"type": "integer", "enum": []int{100}}
	gradient["offsetX"] = object{"type": "integer", "enum": []int{0}}
	gradient["offsetY"] = object{"type": "integer", "enum": []int{0}}
	schemas["StudioRuntimeVectorFill"] = studioVectorFill(color, gradient, []string{"start", "end", "angle", "cycles", "spread", "offsetX", "offsetY"})
	schemas["StudioRuntimeVectorContent"] = studioShape("vector", []string{"intrinsicSize", "paths", "fill", "stroke", "strokeWidthPx"}, object{
		"intrinsicSize": strictObject([]string{"widthPx", "heightPx"}, object{"widthPx": size, "heightPx": size}),
		"paths":         object{"type": "array", "minItems": 0, "maxItems": 64, "items": ref("StudioRuntimeVectorPath")},
		"stroke":        color, "strokeWidthPx": stroke, "fill": ref("StudioRuntimeVectorFill"),
	})
	entry := strictObject([]string{"castId", "name", "content"}, object{
		"castId": studioUUID(), "name": name, "content": ref("StudioRuntimeVectorContent"),
	})
	entry["description"] = "One temporary vector. Match castId against runtimeSprites to find its placements. The name is independent of Cast and bitmap names. A new vector starts with empty paths, no fill and a one-pixel black stroke."
	schemas["StudioRuntimeVector"] = entry

	write := func(kind string, keys []string, fields object) object {
		fields["vector"] = name
		return effect(kind, append([]string{"vector"}, keys...), fields)
	}
	path := object{"type": "integer", "minimum": 1, "maximum": 64}
	index := object{"type": "integer", "minimum": 1, "maximum": 256}
	create := write("createVector", []string{"width", "height"}, object{"width": size, "height": size})
	create["description"] = "Create or reset the named vector. Replacing an existing entry retains its castId."
	duplicate := write("copyVector", []string{"source"}, object{"source": name})
	duplicate["description"] = "Copy the source to the destination named by vector. The copy can be edited independently."
	handle := write("setVectorHandle", []string{"path", "index", "side", "value"}, object{
		"path": path, "index": index, "side": behaviorChoice("in", "out"), "value": point,
	})
	handle["description"] = "Set the incoming or outgoing handle relative to this vertex. A zero offset clears the handle."
	place := write("placeVector", []string{"channel", "x", "y", "width", "height"}, object{
		"channel": channel, "x": coordinate, "y": coordinate, "width": dimension, "height": dimension,
	})
	place["description"] = "Place a vector with at least one path on a runtime sprite channel. Later edits update all placements of that vector."
	return []any{
		create, duplicate,
		write("addVectorPath", []string{"start", "end"}, object{"start": point, "end": point}),
		write("addVectorPoint", []string{"path", "value"}, object{"path": path, "value": point}),
		write("deleteVectorPoint", []string{"path", "index"}, object{"path": path, "index": index}),
		write("setVectorPoint", []string{"path", "index", "value"}, object{"path": path, "index": index, "value": point}),
		handle,
		write("setVectorClosed", []string{"path", "closed"}, object{"path": path, "closed": object{"type": "boolean"}}),
		write("setVectorStroke", []string{"color", "width"}, object{"color": color, "width": stroke}),
		write("setVectorFill", []string{"fill"}, object{"fill": ref("StudioVectorEffectFill")}),
		place,
	}
}
