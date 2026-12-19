package main

import (
	"reflect"
	"testing"
)

func TestStudioFilmLoopContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	actions := map[string]object{}
	for _, raw := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		action := raw.(object)
		name := action["properties"].(object)["type"].(object)["enum"].([]any)[0].(string)
		actions[name] = action
	}
	fields := func(schema object, required []any, expected int) object {
		t.Helper()
		found, _ := schema["required"].([]any)
		if schema["additionalProperties"] != false || !reflect.DeepEqual(found, required) || len(schema["properties"].(object)) != expected {
			t.Fatalf("Expected %d fields including %v in a strict schema, got %v", expected, required, schema)
		}
		return schema["properties"].(object)
	}
	var loop object
	for _, variant := range properties("StudioCastMember")["content"].(object)["oneOf"].([]any) {
		item := variant.(object)
		if item["properties"].(object)["kind"].(object)["enum"].([]any)[0] == "filmLoop" {
			loop = fields(item, []any{"kind", "source", "bounds", "loop", "audio", "framing"}, 6)
		}
	}
	if loop == nil || loop["source"].(object)["$ref"] != "#/components/schemas/StudioFilmLoopSource" ||
		loop["bounds"].(object)["$ref"] != "#/components/schemas/StudioFilmLoopBounds" ||
		!reflect.DeepEqual(loop["framing"].(object)["enum"], []any{"scale", "crop", "center"}) {
		t.Fatal("Missing Film Loop Cast content or framing", loop)
	}
	fields(schemas["StudioFilmLoopBounds"].(object), []any{"xPx", "yPx", "widthPx", "heightPx"}, 4)
	source := fields(schemas["StudioFilmLoopSource"].(object), []any{"scene", "channels", "sprites", "spans", "tracks", "audioClips", "stageLayerOrder"}, 7)
	for key, min := range map[string]int{"channels": 1, "sprites": 1, "spans": 1, "audioClips": 0} {
		list := source[key].(object)
		if list["minItems"] != float64(min) || list["maxItems"] != float64(256) {
			t.Errorf("Invalid Film Loop %s bounds %v", key, list)
		}
	}
	if source["tracks"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioTrack" ||
		source["scene"].(object)["allOf"].([]any)[1].(object)["properties"].(object)["frameCount"].(object)["maximum"] != float64(3600) ||
		properties("StudioAudioClip")["offsetFrames"].(object)["minimum"] != float64(0) {
		t.Fatal("Film Loop source must use the existing tracks, bounded scene and offset-aware clips")
	}
	capture := fields(actions["filmLoop.capture"], []any{"type", "name", "sceneId", "spanIds", "firstFrame", "endFrame"}, 10)
	if capture["spanIds"].(object)["minItems"] != float64(1) || capture["spanIds"].(object)["uniqueItems"] != true ||
		capture["audioClipIds"].(object)["uniqueItems"] != true || capture["audioClipIds"].(object)["maxItems"] != float64(256) ||
		capture["loop"].(object)["default"] != true || capture["audio"].(object)["default"] != true || capture["framing"].(object)["default"] != "scale" {
		t.Fatal("Capture must use distinct selections and document playback defaults", capture)
	}
	fields(actions["filmLoop.restore"], []any{"type", "castId", "sceneId", "firstFrame"}, 4)
	results := properties("StudioCommandResult")["results"].(object)["items"].(object)["properties"].(object)
	for _, key := range []string{"spanIds", "audioClipIds"} {
		if results[key].(object)["items"].(object)["format"] != "uuid" {
			t.Errorf("Missing restored %s", key)
		}
	}
	update := fields(actions["filmLoop.update"], []any{"type", "castId", "changes"}, 3)
	changes := schemas["StudioFilmLoopChanges"].(object)
	if update["changes"].(object)["$ref"] != "#/components/schemas/StudioFilmLoopChanges" || changes["minProperties"] != float64(1) ||
		!reflect.DeepEqual(fields(changes, nil, 6)["source"], loop["source"]) {
		t.Fatal("Each update must change at least one field and accept a complete source")
	}
	instance := fields(actions["sprite.filmLoop"], []any{"type", "spriteId", "settings"}, 3)["settings"].(object)
	if properties("StudioSprite")["filmLoop"].(object)["$ref"] != "#/components/schemas/StudioSpriteFilmLoop" ||
		instance["nullable"] != true || !reflect.DeepEqual(instance["properties"], properties("StudioSpriteFilmLoop")) ||
		properties("StudioSpriteFilmLoop")["startFrame"].(object)["maximum"] != float64(3599) {
		t.Fatal("One sprite's overrides must support replacement and reset", instance)
	}
}
