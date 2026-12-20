package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestStudioScoreInputAndTimedWaitContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	variant := func(schema any, kind string) object {
		t.Helper()
		for _, raw := range schema.(object)["oneOf"].([]any) {
			if reflect.DeepEqual(properties(raw)["kind"].(object)["enum"], []any{kind}) {
				return raw.(object)
			}
		}
		t.Fatalf("Missing variant %s", kind)
		return nil
	}
	check := func(schema object, required ...any) {
		t.Helper()
		if schema["additionalProperties"] != false || !reflect.DeepEqual(schema["required"], required) {
			t.Fatalf("Expected closed object requiring %v, got %v", required, schema)
		}
	}
	if properties(schemas["StudioAuthoringCapabilities"])["studioInputWaits"].(object)["type"] != "boolean" {
		t.Fatal("Missing capability for input and timed waits")
	}
	input := variant(schemas["StudioCueAction"], "waitInput")
	timer := variant(schemas["StudioCueAction"], "waitTime")
	check(input, "kind")
	check(timer, "kind", "durationMs")
	duration := properties(timer)["durationMs"].(object)
	if duration["type"] != "integer" || duration["minimum"] != float64(1) || duration["maximum"] != float64(3600000) {
		t.Error("Timed waits require 1 to 3600000 milliseconds")
	}
	state := schemas["StudioScoreState"].(object)
	inputWait := schemas["StudioScoreInputWait"].(object)
	timeWait := schemas["StudioScoreTimeWait"].(object)
	check(inputWait, "cueId", "arrivalOrdinal", "fromTick")
	check(timeWait, "cueId", "arrivalOrdinal", "fromTick", "untilTick")
	paletteWait := schemas["StudioScorePaletteWait"].(object)
	check(paletteWait, "pointId", "arrivalOrdinal", "fromTick", "untilTick")
	if properties(paletteWait)["pointId"].(object)["format"] != "uuid" ||
		properties(paletteWait)["fromTick"].(object)["minimum"] != float64(0) ||
		properties(paletteWait)["untilTick"].(object)["minimum"] != float64(1) {
		t.Fatal("A palette wait identifies the point and its clock interval", paletteWait)
	}
	for field, name := range map[string]string{"inputWait": "StudioScoreInputWait", "timeWait": "StudioScoreTimeWait", "paletteWait": "StudioScorePaletteWait"} {
		if slices.Contains(state["required"].([]any), any(field)) || properties(state)[field].(object)["$ref"] != "#/components/schemas/"+name {
			t.Errorf("%s must be an optional Score projection", field)
		}
	}
	for _, item := range []object{input, timer, inputWait, timeWait} {
		if properties(item)["markerId"].(object)["format"] != "uuid" {
			t.Error("Both waits retain optional marker destinations")
		}
	}
	journal := properties(properties(schemas["StudioRunState"])["inputs"].(object)["items"])["intent"]
	command := variant(schemas["StudioRunControl"], "wait-input")
	intent := variant(journal, "wait-input")
	check(command, "kind", "device", "arrivalOrdinal", "resetRevision")
	check(intent, "kind", "device", "arrivalOrdinal")
	if properties(command)["resetRevision"].(object)["minimum"] != float64(0) || properties(intent)["resetRevision"] != nil {
		t.Error("Only dispatch takes a nonnegative resetRevision")
	}
	for _, item := range []object{inputWait, timeWait, paletteWait, command, intent} {
		if properties(item)["arrivalOrdinal"].(object)["minimum"] != float64(1) {
			t.Error("Wait visits must have a positive ordinal")
		}
	}
	trace := schemas["StudioScoreTraceRow"].(object)
	for _, item := range []object{input, inputWait, command, intent, trace} {
		if !reflect.DeepEqual(properties(item)["device"].(object)["enum"], []any{"pointer", "key"}) {
			t.Error("All input wait payloads must agree on devices")
		}
	}
	for _, kind := range []string{"waitInput", "timeReady", "paletteReady"} {
		if !slices.Contains(properties(trace)["kind"].(object)["enum"].([]any), any(kind)) {
			t.Errorf("Missing trace kind %s", kind)
		}
	}
	if !reflect.DeepEqual(properties(trace)["pointId"], properties(paletteWait)["pointId"]) ||
		!reflect.DeepEqual(variant(trace, "paletteReady")["required"], []any{"pointId"}) {
		t.Error("Palette completion must identify the palette point")
	}
	for _, via := range []string{"input", "time"} {
		if !slices.Contains(properties(trace)["via"].(object)["enum"].([]any), any(via)) {
			t.Errorf("Missing marker arrival via %s", via)
		}
	}
	if !reflect.DeepEqual(variant(trace, "waitInput")["required"], []any{"device", "outcome"}) || !reflect.DeepEqual(variant(trace, "timeReady")["required"], []any{"cueId"}) {
		t.Error("Wait trace is missing its input outcome or timer identity")
	}
}
