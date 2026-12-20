package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestStudioDirectToStageContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	fields := func(schema any) object { return schema.(object)["properties"].(object) }
	if fields(schemas["StudioAuthoringCapabilities"])["studioDirectToStage"].(object)["type"] != "boolean" {
		t.Fatal("Missing capability for Cast rendering modes")
	}
	for _, raw := range fields(schemas["StudioCastMember"])["content"].(object)["oneOf"].([]any) {
		content := fields(raw)
		kind := content["kind"].(object)["enum"].([]any)[0]
		direct, ok := content["directToStage"].(object)
		if kind != "media" && kind != "animatedGif" {
			if ok {
				t.Errorf("Unexpected directToStage on %s", kind)
			}
			continue
		}
		if !ok || direct["type"] != "boolean" || direct["default"] != false || slices.Contains(raw.(object)["required"].([]any), any("directToStage")) {
			t.Errorf("Expected an optional foreground setting on %s with compositing as the default", kind)
		}
	}
	mode := schemas["StudioDirectToStage"].(object)
	if !reflect.DeepEqual(mode["required"], []any{"castId", "enabled"}) || fields(mode)["castId"].(object)["format"] != "uuid" || fields(mode)["enabled"].(object)["type"] != "boolean" || mode["additionalProperties"] != false {
		t.Fatal("Identify the exact Cast member and its mode", mode)
	}
	state := fields(schemas["StudioBehaviorRunProjection"])
	trace := fields(state["trace"].(object)["items"])
	for _, s := range []any{state["directToStage"], trace["directToStageSamples"]} {
		if s.(object)["items"].(object)["$ref"] != "#/components/schemas/StudioDirectToStage" {
			t.Fatal("Runtime and trial samples must use the same Cast identity", s)
		}
	}
	effect := studioTrialEffectsByKind(schemas)["setDirectToStage"]
	if !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "member", "enabled"}) || fields(effect)["member"].(object)["type"] != "string" || fields(effect)["enabled"].(object)["type"] != "boolean" || fields(schemas["StudioBehaviorTrialInput"])["directToStageSamples"] != nil {
		t.Fatal("Trials must expose the setter and cannot override member samples", effect)
	}
}
