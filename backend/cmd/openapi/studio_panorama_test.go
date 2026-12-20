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

func TestStudioPanoramaLiveContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	if properties(schemas["StudioAuthoringCapabilities"])["studioPanoramaScripts"].(object)["type"] != "boolean" {
		t.Fatal("Live panorama scripting must be discoverable separately from Cast import")
	}
	variant := func(schema any, kind string) object {
		t.Helper()
		for _, choice := range schema.(object)["oneOf"].([]any) {
			if choice.(object)["$ref"] != nil {
				continue
			}
			if slices.Contains(properties(choice)["kind"].(object)["enum"].([]any), any(kind)) {
				return choice.(object)
			}
		}
		t.Fatalf("Missing variant %s", kind)
		return nil
	}
	journal := properties(properties(schemas["StudioRunState"])["inputs"].(object)["items"])["intent"]
	for _, schema := range []any{schemas["StudioRunControl"], journal} {
		control := variant(schema, "stage-panorama")
		props := properties(control)
		if control["additionalProperties"] != false || len(control["oneOf"].([]any)) != 3 || props["spriteId"].(object)["format"] != "uuid" ||
			props["nodeId"].(object)["minimum"] != float64(1) || props["hotspotId"].(object)["minimum"] != float64(0) ||
			props["pan"].(object)["minimum"] != float64(-180) || props["tilt"].(object)["maximum"] != float64(90) || props["fieldOfView"].(object)["minimum"] != float64(20) {
			t.Fatal("Expected the same bounded view, hover and click alternatives for live input and replay")
		}
	}
	for _, key := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		event := schemas[key].(object)
		fields := properties(event)
		for _, kind := range studioPanoramaEventKinds {
			if !slices.Contains(fields["kind"].(object)["enum"].([]any), any(kind)) {
				t.Errorf("%s is missing %s", key, kind)
			}
		}
		if fields["targetNodeId"].(object)["minimum"] != float64(1) || fields["panoramaNode"].(object)["maximum"] != float64(2147483647) || len(event["oneOf"].([]any)) != 3 {
			t.Fatalf("%s must distinguish camera, media and other events", key)
		}
	}
	for _, kind := range []string{"setPan", "setTilt", "setFieldOfView", "setPanoramaNode", "enableHotspot", "cancelNavigation"} {
		variant(schemas["StudioBehaviorTrialEffect"], kind)
	}
	run := properties(schemas["StudioBehaviorRunProjection"])
	trace := properties(run["trace"].(object)["items"])
	quad := properties(schemas["StudioPanoramaSample"])["stageQuad"].(object)
	if run["panoramas"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioPanoramaState" ||
		trace["panoramaSamples"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioPanoramaSample" ||
		quad["minItems"] != float64(8) || quad["maxItems"] != float64(8) || properties(schemas["StudioBehaviorTrialInput"])["panoramaSamples"] != nil {
		t.Fatal("Captured trials use the original camera and Stage quad from the trace")
	}
}
