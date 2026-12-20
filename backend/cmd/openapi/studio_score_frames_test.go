package main

import (
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestStudioScoreFrameContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	span := schemas["StudioSpan"].(object)
	offset := span["properties"].(object)["sourceOffsetFrames"].(object)
	if offset["type"] != "integer" || offset["minimum"] != float64(0) ||
		offset["maximum"] != float64(9007199254740991) || slices.Contains(span["required"].([]any), any("sourceOffsetFrames")) {
		t.Fatal("Score spans need an optional nonnegative media offset", offset)
	}

	required := map[string][]any{
		"frames.insert": {"type", "sceneId", "frame", "count"},
		"frames.delete": {"type", "sceneId", "firstFrame", "endFrame"},
		"frames.copy":   {"type", "sceneId", "firstFrame", "endFrame", "targetSceneId", "targetFrame"},
	}
	for _, raw := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		action := raw.(object)
		fields := action["properties"].(object)
		name := fields["type"].(object)["enum"].([]any)[0].(string)
		keys, ok := required[name]
		if !ok {
			continue
		}
		delete(required, name)
		if !reflect.DeepEqual(action["required"], keys) || action["additionalProperties"] != false ||
			fields["sceneId"].(object)["format"] != "uuid" || !strings.Contains(action["description"].(string), "20,000") {
			t.Fatalf("%s must document its strict fields and sample limit", name)
		}
		channels, effects := fields["channelIds"].(object), fields["effects"].(object)
		for _, list := range []object{channels, effects} {
			if list["type"] != "array" || list["minItems"] != float64(1) || list["uniqueItems"] != true {
				t.Fatal("Explicit lane selections must be nonempty and distinct", list)
			}
		}
		if channels["items"].(object)["format"] != "uuid" || effects["maxItems"] != float64(7) || !reflect.DeepEqual(effects["items"].(object)["enum"],
			[]any{"markers", "cue", "frameCode", "tempo", "palette", "transition", "audio"}) {
			t.Fatal("Unexpected Score lanes", fields)
		}
		optional := 2
		if name == "frames.insert" {
			if fields["frame"].(object)["minimum"] != float64(0) || fields["count"].(object)["minimum"] != float64(1) {
				t.Fatal("Insert needs a positive count after a zero-based frame", fields)
			}
		} else {
			optional++
			shift := fields["shift"].(object)
			if shift["type"] != "boolean" || (name == "frames.delete" && shift["default"] != true) ||
				fields["firstFrame"].(object)["minimum"] != float64(0) || fields["endFrame"].(object)["minimum"] != float64(1) {
				t.Fatal("Copy and delete must shift by default and use half-open ranges", fields)
			}
		}
		if name == "frames.copy" {
			optional += 2
			exclusions := action["not"].(object)["anyOf"].([]any)
			if fields["targetSceneId"].(object)["format"] != "uuid" || fields["targetFrame"].(object)["minimum"] != float64(0) ||
				fields["targetChannelId"].(object)["format"] != "uuid" || len(exclusions) != 2 || !reflect.DeepEqual(exclusions[0],
				object{"required": []any{"targetChannelId"}, "not": object{"required": []any{"channelIds"}}}) {
				t.Fatal("Copy requires a destination scene and frame. A destination channel needs source channels.", action)
			}
			truncate := fields["truncate"].(object)
			if truncate["type"] != "boolean" || truncate["default"] != false || fields["shift"].(object)["default"] != nil ||
				!reflect.DeepEqual(exclusions[1], object{
					"required": []any{"shift", "truncate"}, "properties": object{
						"shift": object{"enum": []any{true}}, "truncate": object{"enum": []any{true}},
					},
				}) {
				t.Fatal("Truncation must accept omitted or false shift and reject explicit shifting", action)
			}
		}
		if len(fields) != len(keys)+optional {
			t.Fatal("Unexpected Score frame fields", fields)
		}
	}
	if len(required) > 0 {
		t.Fatal("Missing Score frame actions", required)
	}
}
