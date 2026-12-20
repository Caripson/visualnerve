package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestStudioGIFPaletteContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	if properties(schemas["StudioAuthoringCapabilities"])["studioGifPalettes"].(object)["type"] != "boolean" {
		t.Fatal("Missing GIF palette capability")
	}
	frame := schemas["StudioGifFrame"].(object)
	if !reflect.DeepEqual(frame["required"], []any{"assetId", "delayMs"}) || frame["additionalProperties"] != false {
		t.Fatal("Existing GIF frames must work without palette indices", frame)
	}
	for _, variant := range properties(schemas["StudioCastMember"])["content"].(object)["oneOf"].([]any) {
		if properties(variant)["kind"].(object)["enum"].([]any)[0] == "asset" &&
			!reflect.DeepEqual(properties(frame)["paletteIndices"], properties(variant)["paletteIndices"]) {
			t.Fatal("GIF frames must accept the same mappings as static indexed PNGs")
		}
	}
	choices := schemas["StudioGifImageOptions"].(object)["oneOf"].([]any)
	palette := schemas["StudioImagePaletteChoice"].(object)["oneOf"].([]any)
	if len(choices) != len(palette)+1 || !reflect.DeepEqual(choices[:len(palette)], palette) {
		t.Fatal("GIF import needs each strict palette choice and one conversion choice", choices)
	}
	convert := choices[len(palette)].(object)
	fields := properties(convert)
	if convert["additionalProperties"] != false || len(fields) != 4 ||
		!reflect.DeepEqual(convert["required"], []any{"mode", "depth", "dither", "trimWhite"}) ||
		!reflect.DeepEqual(fields["mode"].(object)["enum"], []any{"convert"}) || fields["trimWhite"].(object)["type"] != "boolean" {
		t.Fatal("GIF conversion requires exactly the conversion controls", convert)
	}
	for _, action := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		source := properties(action)
		if source["type"].(object)["enum"].([]any)[0] == "cast.image.convert" &&
			(!reflect.DeepEqual(fields["depth"], source["depth"]) || !reflect.DeepEqual(fields["dither"], source["dither"]) ||
				!reflect.DeepEqual(convert["not"], action.(object)["not"])) {
			t.Error("Bitmap and GIF conversion must agree on depths and dithering")
		}
	}
}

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

func TestStudioRuntimeGIFContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	capabilities := schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)
	if capabilities["studioRuntimeGifs"].(object)["type"] != "boolean" {
		t.Fatal("Missing runtime GIF capability")
	}
	effects := studioTrialEffectsByKind(schemas)
	channel := effects["placeSprite"]["properties"].(object)["channel"]
	fields := func(v any) object { return v.(object)["properties"].(object) }
	trace := fields(fields(schemas["StudioBehaviorRunProjection"])["trace"].(object)["items"])
	if trace["runtimeGifSamples"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioRuntimeGifSample" ||
		fields(schemas["StudioBehaviorTrialInput"])["runtimeGifSamples"] != nil {
		t.Fatal("GIF placement samples belong only to the captured trace")
	}
	sample := schemas["StudioRuntimeGifSample"].(object)
	if sample["additionalProperties"] != false || !reflect.DeepEqual(sample["required"], []any{"channel", "spriteId", "castId"}) ||
		!reflect.DeepEqual(fields(sample)["channel"], channel) || fields(sample)["spriteId"].(object)["format"] != "uuid" || fields(sample)["castId"].(object)["format"] != "uuid" {
		t.Fatal("Expected a complete runtime channel, placement and GIF Cast member sample")
	}
	frame := effects["setGifFrame"]["properties"].(object)["frame"]
	for _, kind := range []string{"pauseChannelGif", "resumeChannelGif", "rewindChannelGif", "setChannelGifFrame"} {
		effect := effects[kind]
		props := effect["properties"].(object)
		required := []any{"kind", "line", "column", "channel"}
		if kind == "setChannelGifFrame" {
			required = append(required, "frame")
			if !reflect.DeepEqual(props["frame"], frame) {
				t.Fatal("Channel and sprite GIF frames must use the same zero-based range")
			}
		}
		if effect["additionalProperties"] != false || !reflect.DeepEqual(props["channel"], channel) ||
			!reflect.DeepEqual(effect["required"], required) || len(props) != len(required) {
			t.Errorf("Expected %s targeting a numbered runtime channel", kind)
		}
	}
}
