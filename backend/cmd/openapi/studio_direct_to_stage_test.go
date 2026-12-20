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

func TestStudioVectorDirectToStageContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	fields := func(raw any) object { return raw.(object)["properties"].(object) }
	actions := map[string]object{}
	for _, raw := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		name := fields(raw)["type"].(object)["enum"].([]any)[0].(string)
		actions[name] = raw.(object)
	}
	if fields(schemas["StudioAuthoringCapabilities"])["studioVectorDirectToStage"].(object)["type"] != "boolean" {
		t.Fatal("Missing capability for per-vector rendering")
	}
	for name, raw := range map[string]any{
		"sprite": schemas["StudioSprite"], "update": schemas["StudioSpriteChanges"],
		"runtime": schemas["StudioRuntimeSprite"], "place": actions["sprite.place"], "playhead": actions["sprite.placeAtPlayhead"],
	} {
		flag := fields(raw)["directToStage"].(object)
		required, _ := raw.(object)["required"].([]any)
		if flag["type"] != "boolean" || slices.Contains(required, any("directToStage")) || (name != "update" && flag["default"] != false) {
			t.Errorf("%s must support an optional foreground setting", name)
		}
	}
	state := fields(schemas["StudioBehaviorRunProjection"])
	trace := fields(state["trace"].(object)["items"])
	if state["spriteDirectToStage"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioSpriteDirectToStage" ||
		trace["spriteDirectToStageSamples"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioSpriteDirectToStageSample" ||
		fields(schemas["StudioBehaviorTrialInput"])["spriteDirectToStageSamples"] != nil {
		t.Fatal("Report vector modes by sprite ID and keep trial samples read-only")
	}
	sample := schemas["StudioSpriteDirectToStageSample"].(object)
	if len(sample["oneOf"].([]any)) != 3 || fields(sample)["channel"].(object)["maximum"] != float64(128) ||
		fields(sample)["enabled"].(object)["type"] != "boolean" || fields(sample)["spriteId"].(object)["format"] != "uuid" {
		t.Fatal("Distinguish a saved sprite from a runtime channel with one source", sample)
	}
	effects := studioTrialEffectsByKind(schemas)
	for kind, target := range map[string]string{"setSpriteDirectToStage": "spriteId", "setChannelDirectToStage": "channel"} {
		effect := effects[kind]
		if !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", target, "enabled"}) || fields(effect)["enabled"].(object)["type"] != "boolean" {
			t.Fatal("Missing target or mode in vector effect", kind)
		}
	}
}
