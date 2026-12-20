package main

import (
	"slices"
	"testing"
)

func TestStudioPanoramaContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	upload := schemas["StudioPanoramaData"].(object)
	if upload["format"] != "byte" || upload["maxLength"] != float64(11184812) || upload["pattern"] != schemas["StudioImageData"].(object)["pattern"] {
		t.Fatal("Expected a bounded local MOV upload", upload)
	}
	if properties("StudioAuthoringCapabilities")["studioPanoramas"].(object)["type"] != "boolean" || !slices.Contains(properties("StudioCastCollectionMember")["kind"].(object)["enum"].([]any), "panorama") {
		t.Fatal("Missing panorama capability or Cast collection kind")
	}
	for _, raw := range properties("StudioCastMember")["content"].(object)["oneOf"].([]any) {
		member := raw.(object)
		p := member["properties"].(object)
		if p["kind"].(object)["enum"].([]any)[0] != "panorama" {
			continue
		}
		nodes := p["nodes"].(object)
		node := properties("StudioPanoramaNode")
		hotspot := properties("StudioPanoramaHotspot")
		if member["additionalProperties"] != false || nodes["minItems"] != float64(1) || nodes["maxItems"] != float64(32) || nodes["items"].(object)["$ref"] != "#/components/schemas/StudioPanoramaNode" || node["hotspots"].(object)["maxItems"] != float64(64) || node["fieldOfView"].(object)["minimum"] != float64(20) || node["fieldOfView"].(object)["maximum"] != float64(110) || hotspot["targetNodeId"].(object)["minimum"] != float64(1) || hotspot["width"].(object)["minimum"] != 0.1 || hotspot["height"].(object)["maximum"] != float64(180) {
			t.Fatal("Expected bounded views, angular links and positive IDs")
		}
		return
	}
	t.Fatal("Missing Cast panorama")
}
