package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestStudioAnimatedGIFContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	upload := schemas["StudioGifData"].(object)
	if upload["format"] != "byte" || upload["maxLength"] != float64(11184812) || upload["pattern"] != schemas["StudioImageData"].(object)["pattern"] {
		t.Fatal("GIF upload must allow 8 MiB of canonical standard base64", upload)
	}
	if properties("StudioAuthoringCapabilities")["studioAnimatedGifs"].(object)["type"] != "boolean" ||
		!slices.Contains(properties("StudioCastCollectionMember")["kind"].(object)["enum"].([]any), "animatedGif") {
		t.Fatal("Missing GIF capability or Cast collection kind")
	}
	var gif object
	for _, raw := range properties("StudioCastMember")["content"].(object)["oneOf"].([]any) {
		member := raw.(object)
		if member["properties"].(object)["kind"].(object)["enum"].([]any)[0] == "animatedGif" {
			gif = member
		}
	}
	if !reflect.DeepEqual(gif["required"], []any{"kind", "frames"}) || gif["additionalProperties"] != false {
		t.Fatal("Expected a strict animatedGif content object", gif)
	}
	content := gif["properties"].(object)
	frames := content["frames"].(object)
	frame := properties("StudioGifFrame")
	delay := frame["delayMs"].(object)
	if frames["minItems"] != float64(1) || frames["maxItems"] != float64(256) ||
		frames["items"].(object)["$ref"] != "#/components/schemas/StudioGifFrame" ||
		frame["assetId"].(object)["format"] != "uuid" ||
		delay["multipleOf"] != float64(10) || delay["maximum"] != float64(655350) ||
		content["loopCount"].(object)["maximum"] != float64(65535) {
		t.Fatal("Animated GIF limits must match the decoder", content, frame)
	}
	playback := properties("StudioGifPlayback")
	change := properties("StudioSpriteChanges")["gif"].(object)
	if properties("StudioSprite")["gif"].(object)["$ref"] != "#/components/schemas/StudioGifPlayback" ||
		change["nullable"] != true || !reflect.DeepEqual(playback, change["properties"]) ||
		!reflect.DeepEqual(playback["mode"].(object)["enum"], []any{"normal", "fixed", "lockStep"}) ||
		playback["fixedRate"].(object)["maximum"] != float64(120) ||
		playback["loopCount"].(object)["maximum"] != float64(65536) {
		t.Fatal("Expected per-sprite playback with a nullable reset on update", playback, change)
	}
	active := properties("StudioScoreState")["gifFrames"].(object)["items"].(object)
	if !reflect.DeepEqual(active["required"], []any{"spriteId", "frame", "status"}) ||
		!reflect.DeepEqual(active["properties"].(object)["status"].(object)["enum"], []any{"playing", "paused", "ended"}) ||
		!reflect.DeepEqual(active["properties"].(object)["frame"], playback["startFrame"]) ||
		playback["startFrame"].(object)["maximum"] != float64(255) {
		t.Fatal("The live frame and starting frame must share one zero-based range", active)
	}
	effects := studioTrialEffectsByKind(schemas)
	for _, kind := range []string{"pauseGif", "resumeGif", "rewindGif", "setGifFrame"} {
		required := []any{"kind", "line", "column", "spriteId"}
		if kind == "setGifFrame" {
			required = append(required, "frame")
			if !reflect.DeepEqual(effects[kind]["properties"].(object)["frame"], playback["startFrame"]) {
				t.Error("Trial and saved GIF frame limits differ")
			}
		}
		if !reflect.DeepEqual(effects[kind]["required"], required) {
			t.Errorf("Missing GIF trial fields for %s", kind)
		}
	}
}
