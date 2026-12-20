package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestStudioMediaTracksContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	variant := func(schema any, kind string) object {
		t.Helper()
		for _, raw := range schema.(object)["oneOf"].([]any) {
			if raw.(object)["$ref"] != nil {
				continue
			}
			if slices.Contains(properties(raw)["kind"].(object)["enum"].([]any), any(kind)) {
				return raw.(object)
			}
		}
		t.Fatalf("Missing variant %s", kind)
		return nil
	}
	if properties(schemas["StudioAuthoringCapabilities"])["studioVideoTracks"].(object)["type"] != "boolean" {
		t.Error("Video track authoring and live input must be discoverable")
	}
	media := variant(properties(schemas["StudioCastMember"])["content"], "media")
	for _, field := range []string{"tracks", "audioTrack", "textTrack"} {
		if slices.Contains(media["required"].([]any), any(field)) {
			t.Errorf("Older projects do not require %s", field)
		}
	}
	tracks := properties(media)["tracks"].(object)
	if tracks["maxItems"] != float64(16) || tracks["items"].(object)["$ref"] != "#/components/schemas/StudioMediaTrack" ||
		properties(media)["audioTrack"].(object)["default"] != float64(2) || properties(media)["textTrack"].(object)["default"] != float64(0) {
		t.Error("Track limit or default selections differ from playback")
	}
	audio := variant(schemas["StudioMediaTrack"], "audio")
	text := variant(schemas["StudioMediaTrack"], "text")
	cues := properties(text)["cues"].(object)
	if audio["additionalProperties"] != false || text["additionalProperties"] != false ||
		properties(audio)["assetId"].(object)["format"] != "uuid" || properties(audio)["cues"] != nil || properties(text)["assetId"] != nil ||
		cues["minItems"] != float64(1) || cues["maxItems"] != float64(1000) || cues["items"].(object)["$ref"] != "#/components/schemas/StudioTextCue" ||
		properties(schemas["StudioTextCue"])["text"].(object)["maxLength"] != float64(512) {
		t.Error("Require separate audio and caption shapes with bounded cues")
	}

	effect := properties(studioTrialEffectsByKind(schemas)["setTrackEnabled"])
	journal := properties(properties(schemas["StudioRunState"])["inputs"].(object)["items"])["intent"]
	for _, schema := range []any{schemas["StudioRunControl"], journal} {
		control := variant(schema, "stage-track")
		fields := properties(control)
		if control["additionalProperties"] != false || len(control["required"].([]any)) != 4 ||
			fields["spriteId"].(object)["format"] != "uuid" || fields["enabled"].(object)["type"] != "boolean" ||
			fields["track"].(object)["minimum"] != float64(1) || fields["track"].(object)["maximum"] != float64(18) ||
			!reflect.DeepEqual(fields["track"], effect["track"]) {
			t.Error("Live controls, replay and script effects must agree on track numbers")
		}
	}
	run := properties(schemas["StudioBehaviorRunProjection"])
	trace := properties(run["trace"].(object)["items"])
	if properties(run["media"])["tracks"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioVideoTracks" ||
		trace["mediaTrackSamples"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioMediaTrackSample" ||
		properties(schemas["StudioMediaTrackSample"])["timeMs"] == nil ||
		properties(schemas["StudioBehaviorTrialInput"])["mediaTrackSamples"] != nil {
		t.Error("Keep captured handler-entry track samples read-only")
	}
}
