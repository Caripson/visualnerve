package main

// Property names can repeat and a symbol and a string can have the same
// spelling. Keep keys, values and their order instead of using a JSON map.
func addStudioListSchemas(schemas object) {
	text := behaviorText(16384)
	symbol := object{"type": "string", "minLength": 1, "maxLength": 200, "description": "A symbol name without its leading hash."}
	integer := behaviorInteger(-9007199254740991)
	tagged := func(kind string, value object) object {
		return strictObject([]string{"type", "value"}, object{"type": behaviorChoice(kind), "value": value})
	}
	schemas["StudioListKey"] = object{"oneOf": []any{tagged("text", text), tagged("symbol", symbol)}}
	schemas["StudioListItem"] = object{"oneOf": []any{
		tagged("number", integer), tagged("decimal", object{"type": "number"}),
		tagged("text", text), tagged("symbol", symbol),
		tagged("boolean", object{"type": "boolean"}), tagged("void", behaviorChoice("VOID")),
		tagged("point", strictObject([]string{"x", "y"}, object{"x": integer, "y": integer})),
		tagged("rect", strictObject([]string{"left", "top", "right", "bottom"}, object{"left": integer, "top": integer, "right": integer, "bottom": integer})),
		tagged("date", ref("StudioDate")),
		tagged("list", ref("StudioMixedList")), tagged("propList", ref("StudioPropertyList")),
	}}
	list := func(kind string, entry object) object {
		shape := strictObject([]string{"kind", "ordered", "entries"}, object{
			"kind":    behaviorChoice(kind),
			"ordered": object{"type": "boolean", "description": "When true, new items are inserted in sort order."},
			"entries": object{"type": "array", "maxItems": 64, "items": entry},
		})
		shape["description"] = "A VNS 4 list in positional order. The entire tree allows 64 entries, eight list levels including the root and 16,384 UTF-16 code units across text, keys and symbol names."
		return shape
	}
	schemas["StudioMixedList"] = list("list", strictObject([]string{"item"}, object{"item": ref("StudioListItem")}))
	schemas["StudioPropertyList"] = list("propList", strictObject([]string{"key", "item"}, object{"key": ref("StudioListKey"), "item": ref("StudioListItem")}))
}
