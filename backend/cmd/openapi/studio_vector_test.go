package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestStudioVectorContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioVectorShapes"].(object)["type"] != "boolean" {
		t.Fatal("Missing vector authoring capability")
	}
	kinds := properties("StudioCastCollectionMember")["kind"].(object)["enum"].([]any)
	var vector object
	for _, raw := range properties("StudioCastMember")["content"].(object)["oneOf"].([]any) {
		member := raw.(object)
		kind := member["properties"].(object)["kind"].(object)["enum"].([]any)[0]
		if !slices.Contains(kinds, kind) {
			t.Errorf("Missing %s in Cast collection summaries", kind)
		}
		if kind == "vector" {
			vector = member
		}
	}
	if !reflect.DeepEqual(vector["required"], []any{"kind", "intrinsicSize", "paths", "fill", "stroke", "strokeWidthPx"}) {
		t.Fatal("Expected vector artwork with size, paths, fill and stroke", vector)
	}
	fields := vector["properties"].(object)
	if !reflect.DeepEqual(fields["strokeWidthPx"], studioNumber(0, 64)) ||
		!reflect.DeepEqual(fields["intrinsicSize"], ref("StudioShapeIntrinsicSize")) ||
		!reflect.DeepEqual(fields["fill"], ref("StudioVectorFill")) {
		t.Fatal("Incorrect vector size or style schema", fields)
	}
	paths := fields["paths"].(object)
	path := schemas["StudioVectorPath"].(object)
	vertices := properties("StudioVectorPath")["vertices"].(object)
	if paths["minItems"] != float64(1) || paths["maxItems"] != float64(64) ||
		vertices["minItems"] != float64(2) || vertices["maxItems"] != float64(1024) ||
		path["not"].(object)["properties"].(object)["vertices"].(object)["maxItems"] != float64(2) {
		t.Fatal("Expected bounded paths and at least three vertices for closed paths", path)
	}
	for _, name := range []string{"StudioVectorPoint", "StudioVectorVertex"} {
		for _, axis := range []string{"x", "y"} {
			if !reflect.DeepEqual(properties(name)[axis], studioNumber(-32768, 32768)) {
				t.Errorf("Wrong %s %s coordinate range", name, axis)
			}
		}
	}
	fills := schemas["StudioVectorFill"].(object)["oneOf"].([]any)
	if len(fills) != 4 {
		t.Fatalf("Expected four fill variants, got %d", len(fills))
	}
	for _, variant := range fills {
		schema := variant.(object)
		fill := schema["properties"].(object)
		if schema["additionalProperties"] != false || len(schema["required"].([]any)) != len(fill) {
			t.Fatalf("Fill variants must be strict and complete: %v", schema)
		}
		switch fill["kind"].(object)["enum"].([]any)[0] {
		case "none", "solid":
		case "linear", "radial":
			cycles := fill["cycles"].(object)
			if cycles["type"] != "integer" || cycles["minimum"] != float64(1) || cycles["maximum"] != float64(16) ||
				!reflect.DeepEqual(fill["angle"], studioNumber(-360, 360)) || !reflect.DeepEqual(fill["spread"], studioNumber(1, 100)) ||
				!reflect.DeepEqual(fill["offsetX"], studioNumber(-100, 100)) || !reflect.DeepEqual(fill["offsetY"], studioNumber(-100, 100)) {
				t.Fatal("Incorrect gradient limits", fill)
			}
		default:
			t.Fatal("Unknown vector fill kind", fill)
		}
	}
}
