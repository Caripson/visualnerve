package main

func studioPanoramaContent(schemas object, name object) object {
	data := clone(schemas["StudioImageData"].(object))
	data["maxLength"] = 4 * ((8<<20 + 2) / 3)
	data["description"] = "Canonical padded standard base64 of a self-contained QuickTime VR panorama movie up to 8 MiB. The browser converts supported cubic nodes, view angles and links into editable Cast content and verifies the local still images. No MOV file or external references are retained."
	schemas["StudioPanoramaData"] = data
	id := studioPanoramaID(1)
	pan := studioNumber(-180, 180)
	tilt := studioNumber(-90, 90)
	angle := studioNumber(0.1, 180)
	side := object{"type": "integer", "minimum": 64, "maximum": 2048}
	schemas["StudioPanoramaHotspot"] = strictObject([]string{"id", "name", "pan", "tilt", "width", "height", "targetNodeId"}, object{
		"id": id, "name": name, "pan": pan, "tilt": tilt, "width": angle, "height": angle, "targetNodeId": id, "disabled": object{"type": "boolean"},
	})
	schemas["StudioPanoramaHotspot"].(object)["description"] = "Angular rectangle centered on pan and tilt. Width and height in degrees. Its ID is unique within this node. The target must belong to this panorama."
	schemas["StudioPanoramaNode"] = strictObject([]string{"id", "name", "assetId", "pan", "tilt", "fieldOfView", "hotspots"}, object{
		"id": id, "name": name, "assetId": studioUUID(), "pan": pan, "tilt": tilt, "fieldOfView": studioNumber(20, 110), "hotspots": object{"type": "array", "maxItems": 64, "items": ref("StudioPanoramaHotspot")},
	})
	schemas["StudioPanoramaNode"].(object)["description"] = "One saved 2:1 full-sphere PNG or JPEG asset. Angles in degrees, pan increases to the right from the image center, tilt increases up. The field of view is vertical."
	return studioShape("panorama", []string{"widthPx", "heightPx", "startNodeId", "nodes"}, object{
		"widthPx": side, "heightPx": side, "startNodeId": id, "nodes": object{"type": "array", "minItems": 1, "maxItems": 32, "items": ref("StudioPanoramaNode")},
	})
}

var studioPanoramaEventKinds = []string{
	"spriteHotspotEnter", "spriteHotspotExit", "spriteHotspotClick", "spriteNodeEnter", "spriteNodeExit",
	"hotspotEnter", "hotspotExit", "hotspotClick", "nodeEnter", "nodeExit",
}

func studioPanoramaID(min int) object {
	return object{"type": "integer", "minimum": min, "maximum": 2147483647}
}

func studioPanoramaCamera() object {
	return object{
		"pan": studioNumber(-180, 180), "tilt": studioNumber(-90, 90), "fieldOfView": studioNumber(20, 110),
	}
}

func studioPanoramaControl() object {
	fields := studioPanoramaCamera()
	fields["spriteId"], fields["nodeId"] = studioUUID(), studioPanoramaID(1)
	fields["action"] = behaviorChoice("view", "hover", "click")
	fields["hotspotId"] = studioPanoramaID(0)
	control := studioShape("stage-panorama", []string{"spriteId", "nodeId", "action"}, fields)
	control["oneOf"] = []any{
		object{"properties": object{"action": behaviorChoice("view")}, "required": []string{"pan", "tilt", "fieldOfView"}, "maxProperties": 7},
		object{"properties": object{"action": behaviorChoice("hover")}, "required": []string{"hotspotId"}, "maxProperties": 5},
		object{"properties": object{"action": behaviorChoice("click"), "hotspotId": studioPanoramaID(1)}, "required": []string{"hotspotId"}, "maxProperties": 5},
	}
	control["description"] = "Use the displayed spriteId and nodeId in state.behaviors.panoramas. The node ID guards against stale input. Send all three camera angles in degrees for view. Hover uses hotspotId 0 to clear the current link. Click requires a positive link ID."
	return control
}

func addStudioPanoramaRuntimeSchemas(schemas object) {
	fields := studioPanoramaCamera()
	fields["spriteId"], fields["nodeId"] = studioUUID(), studioPanoramaID(1)
	fields["hotspotId"] = studioPanoramaID(0)
	fields["disabledHotspots"] = object{"type": "array", "maxItems": 64, "uniqueItems": true, "items": studioPanoramaID(1)}
	required := []string{"spriteId", "nodeId", "pan", "tilt", "fieldOfView", "hotspotId", "disabledHotspots"}
	state := strictObject(required, fields)
	state["description"] = "Run-local camera and links of one panorama sprite. Angles are in degrees. A hotspotId of zero means no active link."
	schemas["StudioPanoramaState"] = state
	sample := clone(fields)
	dimension := object{"type": "number", "minimum": 0, "exclusiveMinimum": true}
	sample["width"], sample["height"] = dimension, dimension
	sample["stageQuad"] = object{"type": "array", "minItems": 8, "maxItems": 8, "items": object{"type": "number"}}
	schemas["StudioPanoramaSample"] = strictObject(append(required, "width", "height", "stageQuad"), sample)
	schemas["StudioPanoramaSample"].(object)["description"] = "Handler-entry camera, local viewport dimensions and eight Stage coordinates in top-left, top-right, bottom-right, bottom-left order. Captured trials reuse these values from the selected trace."
}

// Constrain the optional fields shared by trace events and explicit trial events.
// A panorama variant carries the entire placement, node, link and camera context.
func addStudioPanoramaEventFields(schema object) (object, []any) {
	fields := schema["properties"].(object)
	for k, v := range studioPanoramaCamera() {
		fields[k] = v
	}
	fields["panoramaNode"], fields["targetNodeId"] = studioPanoramaID(1), studioPanoramaID(1)
	fields["hotspotId"] = studioPanoramaID(0)
	only := []string{"panoramaNode", "targetNodeId", "hotspotId", "pan", "tilt", "fieldOfView"}
	required := append([]string{"spriteId", "spanId", "bodyId", "castId"}, only...)
	target := object{"type": "string", "pattern": "\\S"}
	exclude := []any{object{"properties": object{"kind": behaviorChoice(studioPanoramaEventKinds...)}}}
	for _, field := range only {
		exclude = append(exclude, object{"required": []string{field}})
	}
	return object{"properties": object{"kind": behaviorChoice(studioPanoramaEventKinds...), "spriteId": target, "castId": target},
		"required": required, "maxProperties": len(schema["required"].([]string)) + len(required),
		"oneOf": []any{
			object{"properties": object{"kind": behaviorChoice("nodeEnter", "spriteNodeEnter"), "hotspotId": object{"enum": []int{0}}}},
			object{"properties": object{"kind": behaviorChoice("nodeExit", "spriteNodeExit")}},
			object{"properties": object{"kind": behaviorChoice("hotspotEnter", "hotspotExit", "hotspotClick", "spriteHotspotEnter", "spriteHotspotExit", "spriteHotspotClick"), "hotspotId": studioPanoramaID(1)}},
		},
	}, exclude
}
