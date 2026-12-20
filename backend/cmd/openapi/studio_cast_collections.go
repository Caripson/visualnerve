package main

const studioCastCollectionsPath = studioPath + "/cast-collections"
const studioCastCollectionPreviewPath = studioCastCollectionsPath + "/{collectionId}/preview"
const studioCastCollectionImportPath = studioCastCollectionsPath + "/{collectionId}/import"

func addStudioCastCollectionSchemas(schemas object) {
	id := studioUUID()
	name := object{"type": "string", "minLength": 1}
	collectionName := object{"type": "string", "minLength": 1, "maxLength": 120, "pattern": `\S`}
	revision := behaviorInteger(1)
	memberIDs := object{"type": "array", "uniqueItems": true, "items": id}
	behaviorIDs := object{"type": "array", "uniqueItems": true, "items": behaviorID()}
	selection := []string{"baseVersion", "memberIds", "behaviorIds"}
	input := object{"baseVersion": revision, "memberIds": memberIDs, "behaviorIds": behaviorIDs}

	create := clone(input)
	create["name"] = collectionName
	schemas["StudioCastCollectionCreate"] = strictObject(append([]string{"name"}, selection...), create)
	schemas["StudioCastCollectionSelection"] = strictObject(selection, input)
	submission := clone(input)
	submission["markerTargets"] = object{"type": "object", "additionalProperties": id, "description": "Map each selected button with a source Score marker to a saved destination Score marker UUID. Keys are the collection Cast UUIDs of those buttons. Other keys are rejected."}
	schemas["StudioCastCollectionImport"] = strictObject(selection, submission)

	schemas["StudioCastCollectionMember"] = strictObject([]string{"id", "name", "kind"}, object{
		"id": id, "name": name, "kind": behaviorChoice("asset", "media", "shape", "text", "button", "chartNode", "filmLoop", "vector", "animatedGif", "panorama", "palette"),
	})
	schemas["StudioCastCollectionBehavior"] = strictObject([]string{"id", "name", "version"}, object{
		"id": behaviorID(), "name": name, "version": behaviorInteger(1),
	})
	schemas["StudioCastCollectionSummary"] = strictObject([]string{"id", "name", "members", "behaviors"}, object{
		"id": id, "name": collectionName,
		"members": behaviorArray(ref("StudioCastCollectionMember")), "behaviors": behaviorArray(ref("StudioCastCollectionBehavior")),
	})
	schemas["StudioCastCollectionCatalog"] = strictObject([]string{"collections"}, object{
		"collections": behaviorArray(ref("StudioCastCollectionSummary")),
	})
	schemas["StudioCastCollectionSourceMarker"] = strictObject([]string{"id", "name"}, object{"id": id, "name": name})
	schemas["StudioCastCollectionMemberPreview"] = strictObject([]string{"id", "name"}, object{
		"id": id, "name": name, "marker": ref("StudioCastCollectionSourceMarker"),
	})
	schemas["StudioCastCollectionBehaviorReference"] = strictObject([]string{"kind", "name"}, object{
		"kind": behaviorChoice("node", "resource", "marker", "body", "collider", "control", "cast", "sprite", "scene", "span", "attachment", "unknown"),
		"name": name, "value": object{"type": "string"}, "draft": object{"type": "boolean"}, "missing": object{"type": "boolean", "enum": []bool{true}},
	})
	schemas["StudioCastCollectionBehaviorPreview"] = strictObject([]string{"id", "name", "references"}, object{
		"id": behaviorID(), "name": name, "references": behaviorArray(ref("StudioCastCollectionBehaviorReference")),
	})
	schemas["StudioCastCollectionPreview"] = strictObject([]string{"diagramId", "baseVersion", "members", "behaviors", "destinationMarkers"}, object{
		"diagramId": id, "baseVersion": revision, "members": behaviorArray(ref("StudioCastCollectionMemberPreview")),
		"behaviors": behaviorArray(ref("StudioCastCollectionBehaviorPreview")), "destinationMarkers": behaviorArray(ref("StudioMarker")),
	})
	schemas["StudioCastCollectionImportResult"] = strictObject([]string{"diagramId", "baseVersion", "memberIds", "behaviorIds"}, object{
		"diagramId": id, "baseVersion": revision, "memberIds": memberIDs, "behaviorIds": behaviorIDs,
	})
}
