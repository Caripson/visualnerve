package main

func studioPanoramaContent(schemas object, name object) object {
	data := clone(schemas["StudioImageData"].(object))
	data["maxLength"] = 4 * ((8<<20 + 2) / 3)
	data["description"] = "Canonical padded standard base64 of a self-contained QuickTime VR panorama movie up to 8 MiB. The browser converts supported cubic nodes, view angles and links into editable Cast content and verifies the local still images. No MOV file or external references are retained."
	schemas["StudioPanoramaData"] = data
	id := object{"type": "integer", "minimum": 1, "maximum": 2147483647}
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
