package main

// Saved artwork permits fractional coordinates. Script-created vectors use
// integer positions and a smaller point budget, with the same path topology.
func studioVectorGeometry(schemas object, prefix string, coordinate object, maxVertices int) {
	point := strictObject([]string{"x", "y"}, object{"x": coordinate, "y": coordinate})
	point["description"] = "A pair of artwork pixel coordinates. Incoming and outgoing Bézier handles are relative to their vertex. An omitted handle has zero offset."
	schemas[prefix+"Point"] = point
	vertex := strictObject([]string{"x", "y"}, object{
		"x": coordinate, "y": coordinate, "in": ref(prefix + "Point"), "out": ref(prefix + "Point"),
	})
	vertex["description"] = "Position in the original artwork's pixel coordinates, measured from the top left. A segment uses the first vertex's out handle and the next vertex's in handle."
	schemas[prefix+"Vertex"] = vertex
	path := strictObject([]string{"closed", "vertices"}, object{
		"closed":   object{"type": "boolean"},
		"vertices": object{"type": "array", "minItems": 2, "maxItems": maxVertices, "items": ref(prefix + "Vertex")},
	})
	path["not"] = object{"properties": object{
		"closed": object{"type": "boolean", "enum": []bool{true}}, "vertices": object{"type": "array", "maxItems": 2},
	}}
	path["description"] = "Use at least two vertices on an open path or three on a closed path. Only closed paths receive the shared even-odd fill."
	schemas[prefix+"Path"] = path
}

// The wire format of a trial gradient contains fewer fields than a full
// snapshot. Reuse the same four discriminators and color rules in both.
func studioVectorFill(color, gradient object, required []string) object {
	return object{"oneOf": []any{
		studioShape("none", nil, object{}),
		studioShape("solid", []string{"color"}, object{"color": color}),
		studioShape("linear", required, clone(gradient)),
		studioShape("radial", required, clone(gradient)),
	}}
}

func studioVectorContent(schemas, color object) object {
	studioVectorGeometry(schemas, "StudioVector", studioNumber(-32768, 32768), 1024)
	fill := studioVectorFill(color, object{
		"start": color, "end": color, "angle": studioNumber(-360, 360),
		"cycles": object{"type": "integer", "minimum": 1, "maximum": 16},
		"spread": studioNumber(1, 100), "offsetX": studioNumber(-100, 100), "offsetY": studioNumber(-100, 100),
	}, []string{"start", "end", "angle", "cycles", "spread", "offsetX", "offsetY"})
	fill["description"] = "Gradient angles are clockwise degrees from left to right. A radial gradient ignores the angle. Spread is a percentage of the full gradient. Offsets shift its center by percentages of the artwork width and height. Cycles repeat the start-to-end colors within the spread."
	schemas["StudioVectorFill"] = fill
	content := studioShape("vector", []string{"intrinsicSize", "paths", "fill", "stroke", "strokeWidthPx"}, object{
		"intrinsicSize": ref("StudioShapeIntrinsicSize"), "regPoint": ref("StudioRegistrationPoint"),
		"paths": object{"type": "array", "minItems": 1, "maxItems": 64, "items": ref("StudioVectorPath")},
		"fill":  ref("StudioVectorFill"), "stroke": color, "strokeWidthPx": studioNumber(0, 64),
	})
	content["description"] = "A shared Cast vector with at most 2,048 vertices across all paths. A zero stroke width hides the stroke. Placement uses the intrinsic dimensions and shared registration point unless overridden. Film Loops can include vectors. Matte, Cast frame switches and sprite colors are unsupported."
	return content
}
