package main

import (
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func TestStudioContractRequiresStudioAndReusesWriteReceipts(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	paths := doc["paths"].(map[string]any)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	for _, entry := range []struct {
		path, method, success, result string
		receipt                       bool
	}{
		{studioPath, "get", "200", "StudioDocument", false},
		{studioPath + "/commands", "post", "200", "StudioCommandResult", true},
		{studioPath + "/commands/validate", "post", "200", "StudioCommandValidation", false},
		{studioDuplicatePath, "post", "201", "StudioDuplicateResult", true},
		{studioBehaviorTrialPath, "post", "200", "StudioBehaviorTrial", false},
		{studioCastCollectionsPath, "get", "200", "StudioCastCollectionCatalog", false},
		{studioCastCollectionsPath, "post", "201", "StudioCastCollectionSummary", true},
		{studioCastCollectionPreviewPath, "post", "200", "StudioCastCollectionPreview", false},
		{studioCastCollectionImportPath, "post", "201", "StudioCastCollectionImportResult", true},
		{studioProjectImports, "post", "201", "StudioProjectUpload", true},
		{studioProjectImport, "get", "200", "StudioProjectUpload", false},
		{studioProjectImport, "put", "200", "StudioProjectUpload", true},
		{studioProjectImport + "/commit", "post", "201", "StudioProjectImportResult", true},
		{studioProjectExports, "post", "201", "StudioProjectDownload", true},
		{studioProjectExport, "get", "200", "StudioProjectDownloadChunk", false},
		{studioPlayerPreparePath, "post", "200", "StudioPreparedPlayerPackage", true},
		{studioPath + "/runs", "post", "201", "StudioRun", true},
		{studioPath + "/runs/{runId}", "get", "200", "StudioRun", false},
		{studioPath + "/runs/{runId}/controls", "post", "200", "StudioRun", true},
	} {
		op := paths[entry.path].(map[string]any)[entry.method].(map[string]any)
		responses := op["responses"].(map[string]any)
		success := responses[entry.success].(map[string]any)
		result := success["content"].(map[string]any)["application/json"].(map[string]any)["schema"].(map[string]any)
		if op["x-visual-nerve-studio-required"] != true || result["$ref"] != "#/components/schemas/"+entry.result {
			t.Fatal("Studio endpoint should declare its workspace requirement and result", entry.path, op)
		}
		if (success["headers"] != nil) != entry.receipt {
			t.Fatal("only Studio writes should advertise operation receipts", entry.path)
		}
		var foundHeader bool
		for _, raw := range op["parameters"].([]any) {
			parameter := raw.(map[string]any)
			if parameter["name"] == "X-Visual-Nerve-Operation-Id" {
				foundHeader = true
			}
		}
		if foundHeader != entry.receipt {
			t.Fatal("only Studio writes should take an operation ID", entry.path)
		}
		if responses["403"] == nil || responses["409"] == nil || responses["423"] == nil {
			t.Fatal("Studio endpoint should retain permission/session and revision errors", entry.path)
		}
	}

	batch := schemas["StudioCommandBatch"].(map[string]any)
	batchActions := batch["properties"].(map[string]any)["actions"].(map[string]any)
	if batch["additionalProperties"] != false || batchActions["maxItems"] != float64(32) {
		t.Fatal("Studio batches must be strict and bounded", batch)
	}
	actions := schemas["StudioAction"].(map[string]any)["oneOf"].([]any)
	if len(actions) != 81 {
		t.Fatal("unexpected number of documented Studio authoring actions", len(actions))
	}
	chartActions := map[string]bool{"chartBinding.set": true, "chartBinding.remove": false}
	scoreRemovals := map[string]string{
		"marker.remove":  "markerId",
		"cue.remove":     "cueId",
		"scene.remove":   "sceneId",
		"sprite.remove":  "spriteId",
		"channel.remove": "channelId",
		"span.remove":    "spanId",
	}
	cleanup := map[string][]string{
		"sprite.remove":  {"Score spans", "keyframes", "Behavior bindings", "Cast member", "assets", "Chart node", "physics body"},
		"channel.remove": {"spans", "keyframes", "span-scoped Behavior bindings"},
		"span.remove":    {"keyframes", "span-scoped Behavior bindings"},
	}
	explainActions := map[string][]any{
		"explainStep.upsert": {"type", "step"},
		"explainStep.move":   {"type", "stepId", "index"},
		"explainStep.remove": {"type", "stepId"},
	}
	addedActions := map[string][]any{
		"chartNode.create":           {"type", "nodeId", "nodeType", "title", "x", "y"},
		"cast.remove":                {"type", "castId"},
		"cast.image.palette":         {"type", "castId", "choice"},
		"sprite.update":              {"type", "spriteId", "changes"},
		"sprite.group.update":        {"type", "spriteIds", "changes"},
		"sprite.reorder":             {"type", "spriteId", "order"},
		"scoreEffects.set":           {"type", "disabled"},
		"stageLayerOrder.set":        {"type", "order"},
		"channel.move":               {"type", "channelId", "index"},
		"span.copy":                  {"type", "spanIds", "sceneId", "channelId", "frame"},
		"span.reverse":               {"type", "spanIds", "sceneId"},
		"span.ranges.update":         {"type", "sceneId", "edits"},
		"span.ranges.scale":          {"type", "sceneId", "edits"},
		"tempo.upsert":               {"type", "point"},
		"tempo.remove":               {"type", "pointId"},
		"palette.upsert":             {"type", "point"},
		"palette.remove":             {"type", "pointId"},
		"transition.upsert":          {"type", "point"},
		"transition.remove":          {"type", "pointId"},
		"propertyBinding.upsert":     {"type", "binding"},
		"propertyBinding.remove":     {"type", "bindingId"},
		"cast.panorama.import":       {"type", "castId", "name", "data"},
		"cast.gif.import":            {"type", "castId", "name", "data"},
		"cast.media.import":          {"type", "castId", "name", "mime", "data"},
		"cast.media.replace":         {"type", "castId", "mime", "data"},
		"audioClip.upsert":           {"type", "clip"},
		"audioClip.remove":           {"type", "clipId"},
		"keyframe.remove":            {"type", "trackId", "keyframeId"},
		"behavior.definition.remove": {"type", "definitionId"},
		"behavior.binding.remove":    {"type", "target", "bindingId"},
		"physics.link":               {"type", "spriteId", "bodyId"},
		"physics.body.update":        {"type", "bodyId", "changes"},
		"physics.body.remove":        {"type", "bodyId"},
		"physics.scenario.upsert":    {"type", "scenario"},
		"physics.scenario.remove":    {"type", "scenarioId"},
	}
	var actionNames []any
	var foundSceneMove, foundStageFrame, foundTimedPlacement, foundUntimedScheduling, foundSpriteArrangement, foundSpaceToTime bool
	for _, raw := range actions {
		action := raw.(map[string]any)
		props := action["properties"].(map[string]any)
		if action["additionalProperties"] != false || props["trust"] != nil || props["approval"] != nil {
			t.Fatal("Studio actions must exclude execution authority", action)
		}
		name := props["type"].(map[string]any)["enum"].([]any)[0].(string)
		actionNames = append(actionNames, name)
		if name == "span.spaceToTime" {
			foundSpaceToTime = true
			ids := props["spanIds"].(object)
			if !reflect.DeepEqual(action["required"], []any{"type", "sceneId", "spanIds", "separation"}) || len(props) != 5 ||
				props["sceneId"].(object)["format"] != "uuid" || ids["type"] != "array" || ids["items"].(object)["format"] != "uuid" ||
				ids["minItems"] != float64(2) || ids["maxItems"] != float64(256) || ids["uniqueItems"] != true {
				t.Fatal("Space to Time must take a scene and 2–256 distinct span IDs, with optional exposure", action)
			}
			for field, min := range map[string]int{"exposure": 1, "separation": 0} {
				frames := props[field].(object)
				if frames["type"] != "integer" || frames["minimum"] != float64(min) || frames["maximum"] != float64(9007199254740991) {
					t.Errorf("Space to Time %s must be a whole frame count starting at %d", field, min)
				}
			}
		}
		if name == "sprite.place" || name == "sprite.placeAtPlayhead" {
			if !reflect.DeepEqual(action["not"], schemas["StudioSprite"].(object)["not"]) {
				t.Errorf("%s must enforce the same Ink and Matte exclusion as a saved sprite", name)
			}
			for _, field := range []string{"matte", "ink", "trails", "pivot", "gif", "directToStage"} {
				saved := schemas["StudioSprite"].(object)["properties"].(object)[field]
				if !reflect.DeepEqual(props[field], saved) || slices.Contains(action["required"].([]any), any(field)) {
					t.Errorf("%s must accept the same optional %s as a saved sprite", name, field)
				}
			}
		}
		if name == "sprite.placeAtPlayhead" || name == "sprite.scheduleAtPlayhead" {
			saved := schemas["StudioSpan"].(object)["properties"].(object)["moveable"]
			if !reflect.DeepEqual(props["moveable"], saved) {
				t.Errorf("%s must accept the same moveable flag as a saved span", name)
			}
		}
		if name == "span.upsert" && props["span"].(object)["$ref"] != "#/components/schemas/StudioSpan" {
			t.Error("Span edits must accept the complete saved placement")
		}
		if name == "sprite.placeAtPlayhead" {
			foundTimedPlacement = true
			duration := props["stillDurationFrames"].(map[string]any)
			if !reflect.DeepEqual(action["required"], []any{"type", "spriteId", "castId", "position", "sceneId", "frame", "spanId"}) || len(props) != 19 ||
				props["position"].(map[string]any)["$ref"] != "#/components/schemas/StudioPlacement" ||
				props["preferredChannelId"].(map[string]any)["format"] != "uuid" || props["newChannelId"].(map[string]any)["format"] != "uuid" ||
				duration["type"] != "integer" || duration["minimum"] != float64(1) {
				t.Fatal("Timed placement must require stable sprite/span IDs and a scene/frame, with optional channel and duration selection", action)
			}
		}
		if name == "sprite.scheduleAtPlayhead" {
			foundUntimedScheduling = true
			duration := props["stillDurationFrames"].(map[string]any)
			additional := props["allowAdditionalSpan"].(map[string]any)
			if !reflect.DeepEqual(action["required"], []any{"type", "spriteId", "sceneId", "frame", "spanId"}) ||
				len(props) != 10 || props["spriteId"].(map[string]any)["format"] != "uuid" ||
				props["spanId"].(map[string]any)["format"] != "uuid" ||
				props["preferredChannelId"].(map[string]any)["format"] != "uuid" || props["newChannelId"].(map[string]any)["format"] != "uuid" ||
				duration["type"] != "integer" || duration["minimum"] != float64(1) ||
				additional["type"] != "boolean" || additional["default"] != false {
				t.Fatal("Scheduling an existing sprite must accept stable IDs and the same timing choices as new artwork", action)
			}
		}
		if name == "sprite.arrange" {
			foundSpriteArrangement = true
			ids := props["spriteIds"].(map[string]any)
			animations := props["animationsEnabled"].(map[string]any)
			if !reflect.DeepEqual(action["required"], []any{"type", "operation", "spriteIds"}) || len(props) != 5 ||
				!reflect.DeepEqual(props["operation"].(map[string]any)["enum"], []any{"align-middle", "distribute-centers"}) ||
				ids["minItems"] != float64(2) || ids["maxItems"] != float64(256) || ids["uniqueItems"] != true ||
				ids["items"].(map[string]any)["format"] != "uuid" || props["position"].(map[string]any)["$ref"] != "#/components/schemas/StudioPosition" ||
				animations["type"] != "boolean" || animations["default"] != true {
				t.Fatal("Stage arrangement must take 2–256 distinct saved sprites, a supported operation, and an optional Score sample", action)
			}
		}
		if name == "sprite.group.update" {
			ids := props["spriteIds"].(map[string]any)
			group := schemas["StudioSpriteGroupChanges"].(map[string]any)
			fields := group["properties"].(map[string]any)
			opacity := fields["opacity"].(map[string]any)
			if ids["minItems"] != float64(2) || ids["maxItems"] != float64(256) || ids["uniqueItems"] != true ||
				ids["items"].(map[string]any)["format"] != "uuid" || props["changes"].(map[string]any)["$ref"] != "#/components/schemas/StudioSpriteGroupChanges" ||
				group["additionalProperties"] != false || group["minProperties"] != float64(1) || len(fields) != 2 ||
				fields["locked"].(map[string]any)["type"] != "boolean" || opacity["minimum"] != float64(0) || opacity["maximum"] != float64(1) {
				t.Fatal("Group Inspector must take 2–256 distinct IDs and at least one of opacity or lock", action)
			}
		}
		if name == "physics.enable" && (!reflect.DeepEqual(action["required"], []any{"type", "spriteId"}) || len(props) != 3 ||
			props["bodyId"].(map[string]any)["format"] != "uuid" || props["bodyId"].(map[string]any)["nullable"] == true ||
			!strings.Contains(action["description"].(string), "409 STUDIO_ID_CONFLICT")) {
			t.Fatal("Physics enable must accept an optional non-null UUID and document collisions", action)
		}
		if name == "palette.set" && (!reflect.DeepEqual(action["required"], []any{"type"}) ||
			len(props) != 2 || props["castId"].(object)["format"] != "uuid") {
			t.Fatal("Set the base palette using a Cast UUID or omit it to clear", action)
		}
		if required, ok := addedActions[name]; ok {
			fieldCount := len(required)
			if name == "cast.gif.import" {
				fieldCount++ // Optional imageOptions.
			}
			if !reflect.DeepEqual(action["required"], required) || len(props) != fieldCount {
				t.Fatal("Studio authoring action has unexpected fields", action)
			}
			if name == "chartNode.create" {
				title := props["title"].(object)
				if props["nodeId"].(object)["format"] != "uuid" ||
					!reflect.DeepEqual(props["nodeType"].(object)["enum"], schemas["Node"].(object)["properties"].(object)["nodeType"].(object)["enum"]) ||
					title["minLength"] != float64(1) || title["maxLength"] != float64(1000) || title["pattern"] != `\S` ||
					!reflect.DeepEqual(props["x"], studioNumber(-1e8, 1e8)) || !reflect.DeepEqual(props["y"], studioNumber(-1e8, 1e8)) ||
					!strings.Contains(action["description"].(string), "409 STUDIO_ID_CONFLICT") {
					t.Fatal("Create a Chart node with a fresh UUID, supported node type, title and bounded coordinates", action)
				}
			}
			if name == "sprite.update" && props["changes"].(map[string]any)["$ref"] != "#/components/schemas/StudioSpriteChanges" {
				t.Fatal("Sprite update must use the strict sprite changes schema", action)
			}
			if name == "sprite.reorder" && (props["spriteId"].(map[string]any)["format"] != "uuid" || !reflect.DeepEqual(props["order"].(map[string]any)["enum"], []any{"forward", "backward", "front", "back"})) {
				t.Fatal("Sprite reorder must use a saved sprite UUID and exactly four layer commands", action)
			}
			if name == "scoreEffects.set" {
				disabled := props["disabled"].(object)
				choices := []any{"cues", "frameCode", "tempo", "palette", "transition", "audio"}
				saved := schemas["StudioProjectRecord"].(object)
				effects := saved["properties"].(object)["disabledScoreEffects"].(object)
				if disabled["minItems"] != float64(0) || effects["minItems"] != float64(1) ||
					slices.Contains(saved["required"].([]any), "disabledScoreEffects") ||
					schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioScoreEffects"].(object)["type"] != "boolean" {
					t.Fatal("Only the command can send an empty array to re-enable all Score effects")
				}
				for _, list := range []object{effects, disabled} {
					if list["type"] != "array" || list["uniqueItems"] != true || list["maxItems"] != float64(len(choices)) ||
						!reflect.DeepEqual(list["items"].(object)["enum"], choices) {
						t.Fatal("Score effect switches require a set of known channels", list)
					}
				}
			}
			if name == "stageLayerOrder.set" && !reflect.DeepEqual(props["order"].(map[string]any)["enum"], []any{"sprite", "score"}) {
				t.Fatal("Stage layer order must accept exactly the Sprite and Score modes", action)
			}
			if name == "channel.move" {
				index := props["index"].(map[string]any)
				if props["channelId"].(map[string]any)["format"] != "uuid" || index["type"] != "integer" || index["minimum"] != float64(0) ||
					!strings.Contains(index["description"].(string), "channel's scene") {
					t.Fatal("Channel move must use an existing channel and a zero-based scene-relative index", action)
				}
			}
			if name == "propertyBinding.upsert" && props["binding"].(map[string]any)["$ref"] != "#/components/schemas/StudioPropertyBinding" {
				t.Fatal("Property binding upsert must use the strict saved binding schema", action)
			}
			if name == "propertyBinding.remove" && props["bindingId"].(map[string]any)["format"] != "uuid" {
				t.Fatal("Property binding removal must use the saved binding UUID", action)
			}
			if name == "span.ranges.update" || name == "span.ranges.scale" {
				edits := props["edits"].(map[string]any)
				if props["sceneId"].(map[string]any)["format"] != "uuid" || edits["type"] != "array" || edits["minItems"] != float64(1) || edits["maxItems"] != float64(256) ||
					edits["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioSpanRangeEdit" {
					t.Fatal("Grouped ranges must target one saved scene and carry 1–256 strict edits", action)
				}
			}
			if name == "span.ranges.scale" && !strings.Contains(action["description"].(string), "422 STUDIO_KEYFRAME_COLLISION") {
				t.Fatal("Scaling must document the keyframe collision error", action)
			}
			if name == "span.copy" || name == "span.reverse" {
				spanIDs := props["spanIds"].(map[string]any)
				if spanIDs["minItems"] != float64(1) || spanIDs["maxItems"] != float64(256) || spanIDs["uniqueItems"] != true ||
					spanIDs["items"].(map[string]any)["format"] != "uuid" || props["sceneId"].(map[string]any)["format"] != "uuid" {
					t.Fatal("Span copy and reverse must accept a bounded group of distinct UUIDs and a scene", action)
				}
			}
			if name == "span.copy" && props["channelId"].(map[string]any)["format"] != "uuid" {
				t.Fatal("Span copy must accept a destination channel", action)
			}
			if name == "tempo.upsert" && (props["point"].(map[string]any)["$ref"] != "#/components/schemas/StudioTempoPoint" ||
				!strings.Contains(action["description"].(string), "STUDIO_TEMPO_FRAME_IN_USE")) {
				t.Fatal("Score tempo must expose its strict point and collision error", action)
			}
			if name == "palette.upsert" && props["point"].(object)["$ref"] != "#/components/schemas/StudioPalettePoint" {
				t.Fatal("Save the complete palette point", action)
			}
			if name == "transition.upsert" &&
				(props["point"].(map[string]any)["$ref"] != "#/components/schemas/StudioTransitionPoint" ||
					!strings.Contains(action["description"].(string), "STUDIO_TRANSITION_OVERLAP")) {
				t.Fatal("Score transitions must expose their strict point and overlap error", action)
			}
			if name == "cast.panorama.import" && props["data"].(object)["$ref"] != "#/components/schemas/StudioPanoramaData" {
				t.Fatal("Panorama import must reference a local QTVR upload", action)
			}
			if name == "cast.gif.import" && (props["data"].(object)["$ref"] != "#/components/schemas/StudioGifData" ||
				props["imageOptions"].(object)["$ref"] != "#/components/schemas/StudioGifImageOptions") {
				t.Error("GIF import must use the dedicated original byte limit and optional GIF image settings")
			}
			if (name == "cast.media.import" || name == "cast.media.replace") &&
				(props["data"].(map[string]any)["$ref"] != "#/components/schemas/StudioMediaData" ||
					!reflect.DeepEqual(props["mime"].(map[string]any)["enum"], []any{"audio/wav", "audio/mpeg", "audio/ogg", "audio/flac", "video/mp4", "video/webm"})) {
				t.Fatal("Local originals must use strict byte encoding and known containers", action)
			}
			if name == "audioClip.upsert" && props["clip"].(map[string]any)["$ref"] != "#/components/schemas/StudioAudioClip" {
				t.Fatal("Score audio placement must use the strict clip schema", action)
			}
			if name == "behavior.binding.remove" && props["target"].(map[string]any)["$ref"] != "#/components/schemas/StudioBehaviorTarget" {
				t.Fatal("Behavior removal must use the same target as binding", action)
			}
			if name == "physics.link" && (props["spriteId"].(map[string]any)["format"] != "uuid" ||
				props["bodyId"].(map[string]any)["format"] != "uuid" || props["bodyId"].(map[string]any)["nullable"] != true) {
				t.Fatal("Physics links must use a saved sprite UUID and a required nullable body UUID", action)
			}
			if name == "physics.body.update" && (props["bodyId"].(map[string]any)["format"] != "uuid" || props["changes"].(map[string]any)["$ref"] != "#/components/schemas/StudioPhysicsBodyChanges") {
				t.Fatal("Body update must use a saved body UUID and strict changes", action)
			}
			if name == "physics.body.remove" && (props["bodyId"].(map[string]any)["format"] != "uuid" || !strings.Contains(action["description"].(string), "422 STUDIO_BODY_IN_USE")) {
				t.Fatal("Body removal must use a saved body UUID and document the Behavior reference error", action)
			}
			if name == "physics.scenario.upsert" && props["scenario"].(map[string]any)["$ref"] != "#/components/schemas/StudioPhysicsScenario" {
				t.Fatal("Physics scenario authoring must use the strict saved scenario schema", action)
			}
			if name == "physics.scenario.remove" && props["scenarioId"].(map[string]any)["format"] != "uuid" {
				t.Fatal("Physics scenario removal must target a saved scenario UUID", action)
			}
			if name == "physics.scenario.remove" && !strings.Contains(action["description"].(string), "422 STUDIO_PHYSICS_SCENARIO_IN_USE") {
				t.Fatal("Physics scenario removal must document the referenced-step error", action)
			}
			delete(addedActions, name)
		}
		if required, ok := explainActions[name]; ok {
			if !reflect.DeepEqual(action["required"], required) || len(props) != len(required) {
				t.Fatal("Explain commands must target one authored step", action)
			}
			delete(explainActions, name)
		}
		if hasMarker, ok := chartActions[name]; ok {
			if props["nodeId"].(map[string]any)["format"] != "uuid" || (props["markerId"] != nil) != hasMarker {
				t.Fatal("Chart binding command must address the saved node and only set takes a marker", action)
			}
			delete(chartActions, name)
		}
		if field, ok := scoreRemovals[name]; ok {
			if len(props) != 2 || !reflect.DeepEqual(action["required"], []any{"type", field}) || props[field].(map[string]any)["format"] != "uuid" {
				t.Fatal("Score removal command must address one saved UUID", action)
			}
			if details, ok := cleanup[name]; ok {
				description, _ := action["description"].(string)
				for _, detail := range append(details, "already absent", "as id") {
					if !strings.Contains(description, detail) {
						t.Errorf("%s must document %s: %s", name, detail, description)
					}
				}
			}
			delete(scoreRemovals, name)
		}
		if name == "scene.move" {
			foundSceneMove = true
			index := props["index"].(map[string]any)
			if props["sceneId"].(map[string]any)["format"] != "uuid" || index["type"] != "integer" || index["minimum"] != float64(0) {
				t.Fatal("scene moves must address a saved UUID and a zero-based position", action)
			}
		}
		if name == "stageFrame.set" {
			foundStageFrame = true
			frame := props["frame"].(map[string]any)
			if !reflect.DeepEqual(action["required"], []any{"type", "frame"}) || frame["nullable"] != true || frame["additionalProperties"] != false {
				t.Fatal("Stage frame command must take a strict frame object or null", action)
			}
		}
	}
	if len(chartActions) != 0 {
		t.Fatal("missing documented Chart binding commands", chartActions)
	}
	if len(scoreRemovals) != 0 {
		t.Fatal("missing documented Score removal commands", scoreRemovals)
	}
	if len(explainActions) != 0 {
		t.Fatal("missing documented Explain authoring commands", explainActions)
	}
	if len(addedActions) != 0 {
		t.Fatal("missing documented Studio editing commands", addedActions)
	}
	if !foundTimedPlacement || !foundUntimedScheduling {
		t.Fatal("missing documented timed Stage placement")
	}
	if !foundSpriteArrangement {
		t.Fatal("missing documented Stage sprite arrangement")
	}
	if !foundSpaceToTime {
		t.Fatal("missing documented Space to Time command")
	}
	spriteChanges := schemas["StudioSpriteChanges"].(map[string]any)
	spriteFields := spriteChanges["properties"].(map[string]any)
	transformChanges := spriteFields["transform"].(map[string]any)
	if len(spriteFields) != 14 || len(transformChanges["properties"].(map[string]any)) != 9 ||
		spriteChanges["additionalProperties"] != false || spriteChanges["minProperties"] != float64(1) ||
		transformChanges["additionalProperties"] != false || transformChanges["minProperties"] != float64(1) {
		t.Fatal("Sprite update must use nonempty strict nested patches", spriteChanges)
	}
	castChange := spriteFields["castId"].(map[string]any)
	if castChange["type"] != "string" || castChange["format"] != "uuid" || castChange["nullable"] == true {
		t.Fatal("Cast source changes must use a saved Cast UUID", castChange)
	}
	nodeChange := spriteFields["nodeId"].(map[string]any)
	if nodeChange["type"] != "string" || nodeChange["nullable"] != true || nodeChange["format"] != "uuid" {
		t.Fatal("Sprite Chart links must accept saved Chart UUIDs or explicit null", nodeChange)
	}
	sprite := schemas["StudioSprite"].(map[string]any)
	savedEditable := sprite["properties"].(object)["editable"].(object)
	editabilityChange := spriteFields["editable"].(object)
	if slices.Contains(sprite["required"].([]any), any("editable")) ||
		savedEditable["type"] != "boolean" || savedEditable["nullable"] == true || savedEditable["default"] != nil ||
		editabilityChange["type"] != "boolean" || editabilityChange["nullable"] != true {
		t.Fatal("Saved editability is an optional override. Only updates allow null to clear it.", savedEditable, editabilityChange)
	}
	savedColor := sprite["properties"].(map[string]any)["color"].(map[string]any)
	colorChange := spriteFields["color"].(map[string]any)
	if slices.Contains(sprite["required"].([]any), any("color")) ||
		savedColor["type"] != "string" || savedColor["pattern"] != `^#[0-9a-fA-F]{6}$` || savedColor["nullable"] == true ||
		colorChange["type"] != savedColor["type"] || colorChange["pattern"] != savedColor["pattern"] || colorChange["nullable"] != true {
		t.Fatal("A saved sprite color is optional hex and a color change also allows explicit null", savedColor, colorChange)
	}
	validate := paths[studioPath+"/commands/validate"].(map[string]any)["post"].(map[string]any)
	validateInput := validate["requestBody"].(map[string]any)["content"].(map[string]any)["application/json"].(map[string]any)["schema"].(map[string]any)
	validation := schemas["StudioCommandValidation"].(map[string]any)
	actionCount := validation["properties"].(map[string]any)["actionCount"].(map[string]any)
	if validateInput["$ref"] != "#/components/schemas/StudioCommandBatch" ||
		!reflect.DeepEqual(validation["required"], []any{"diagramId", "baseVersion", "actionCount"}) ||
		validation["additionalProperties"] != false || actionCount["minimum"] != float64(1) || actionCount["maximum"] != batchActions["maxItems"] {
		t.Fatal("Dry-run must share the commit request and return the checked revision and action count", validation)
	}
	if !foundSceneMove {
		t.Fatal("missing documented scene move command")
	}
	if !foundStageFrame {
		t.Fatal("missing documented Stage frame command")
	}
	savedProject := schemas["StudioProjectRecord"].(map[string]any)
	projectRecord := savedProject["properties"].(map[string]any)
	stageLayerOrder := projectRecord["stageLayerOrder"].(map[string]any)
	if !reflect.DeepEqual(stageLayerOrder["enum"], []any{"sprite", "score"}) || slices.Contains(savedProject["required"].([]any), "stageLayerOrder") {
		t.Fatal("Studio layer order must preserve projects without the saved field", savedProject)
	}
	stageFrame := schemas["StudioStageFrame"].(map[string]any)
	if projectRecord["stageFrame"].(map[string]any)["$ref"] != "#/components/schemas/StudioStageFrame" ||
		!reflect.DeepEqual(stageFrame["required"], []any{"widthPx", "heightPx", "background"}) || stageFrame["nullable"] == true {
		t.Fatal("Studio projection must use the saved non-null Stage frame shape", stageFrame)
	}
	frameProperties := stageFrame["properties"].(map[string]any)
	for _, key := range []string{"widthPx", "heightPx"} {
		dimension := frameProperties[key].(map[string]any)
		if dimension["type"] != "integer" || dimension["minimum"] != float64(1) || dimension["maximum"] != float64(8192) {
			t.Fatal("Stage frame dimensions must be bounded world pixels", dimension)
		}
	}
	if frameProperties["background"].(map[string]any)["pattern"] != `^(transparent|#[0-9A-Fa-f]{6})$` {
		t.Fatal("Stage frame backgrounds must be transparent or six-digit hexadecimal", frameProperties)
	}
	chartBindings := projectRecord["chartBindings"].(map[string]any)["items"].(map[string]any)
	if chartBindings["$ref"] != "#/components/schemas/StudioChartBinding" {
		t.Fatal("Studio inspection must expose saved Chart bindings", chartBindings)
	}
	explainSteps := projectRecord["explainSteps"].(map[string]any)
	if explainSteps["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioExplainStep" || explainSteps["maxItems"] != float64(1000) {
		t.Fatal("Studio inspection must expose the bounded Explain sequence", explainSteps)
	}
	step := schemas["StudioExplainStep"].(map[string]any)["properties"].(map[string]any)
	for _, key := range []string{"nodeIds", "edgeIds"} {
		if ids := step[key].(map[string]any); ids["minItems"] != nil || ids["uniqueItems"] != true {
			t.Fatal("Explain object lists support empty Stage-only steps and unique IDs", ids)
		}
	}
	stepSchema := schemas["StudioExplainStep"].(map[string]any)
	stepControls := step["exploreControlIds"].(map[string]any)
	if slices.Contains(stepSchema["required"].([]any), "exploreControlIds") || stepControls["minItems"] != nil ||
		stepControls["maxItems"] != float64(20000) || stepControls["uniqueItems"] != true || stepControls["items"].(map[string]any)["format"] != "uuid" {
		t.Fatal("Explain experiments must accept an optional list of distinct saved control IDs", stepControls)
	}
	scoreTargets := schemas["StudioExplainScoreTarget"].(map[string]any)["oneOf"].([]any)
	for _, target := range scoreTargets {
		schema := target.(map[string]any)
		props := schema["properties"].(map[string]any)
		mode := props["mode"].(map[string]any)["enum"].([]any)[0]
		if (props["scenarioId"] != nil) != (mode == "reset") {
			t.Fatal("only an Explain reset can select a scenario", props)
		}
		if (props["physicsScenarioId"] != nil) != (mode == "reset") {
			t.Fatal("only an Explain reset can select initial physics bodies", props)
		}
		if mode == "reset" {
			physics := props["physicsScenarioId"].(map[string]any)
			if physics["format"] != "uuid" || physics["nullable"] != true || slices.Contains(schema["required"].([]any), "physicsScenarioId") {
				t.Fatal("Explain resets must distinguish selection, all bodies and a named physics scenario", physics)
			}
		}
	}
	for _, schema := range []string{"StudioRunInput", "StudioRun"} {
		fields := schemas[schema].(map[string]any)
		if id := fields["properties"].(map[string]any)["scenarioId"].(map[string]any); id["type"] != "string" || id["maxLength"] != float64(300) {
			t.Fatal("Studio runs capture saved simulation scenarios by their stable IDs", schema, id)
		}
		for _, required := range fields["required"].([]any) {
			if required == "scenarioId" {
				t.Fatal("Studio runs can omit a scenario to use the default model", schema)
			}
		}
	}
	assets := schemas["StudioAssetMetadata"].(map[string]any)["properties"].(map[string]any)
	if assets["data"] != nil || assets["sha256"] == nil {
		t.Fatal("Studio inspection must expose asset metadata without original bytes", assets)
	}
	audioFormats := []any{"audio/wav", "audio/mpeg", "audio/ogg", "audio/flac"}
	for _, raw := range schemas["StudioMediaAssetMetadata"].(map[string]any)["oneOf"].([]any) {
		fields := raw.(map[string]any)["properties"].(map[string]any)
		kind := fields["kind"].(object)["enum"].([]any)[0]
		mime := fields["mime"].(object)["enum"]
		if kind == "audio" && (!reflect.DeepEqual(mime, audioFormats) || fields["widthPx"] != nil || fields["heightPx"] != nil) ||
			kind == "video" && !reflect.DeepEqual(mime, []any{"video/mp4", "video/webm"}) {
			t.Fatal("Score audio and video metadata must keep distinct original formats", fields)
		}
		if fields["data"] != nil || fields["sha256"] == nil || fields["durationMs"] == nil {
			t.Fatal("Studio inspection must expose media metadata without original bytes", fields)
		}
	}
	project := schemas["StudioDocument"].(map[string]any)["properties"].(map[string]any)
	capabilities := schemas["StudioAuthoringCapabilities"].(map[string]any)
	capabilityFields := capabilities["properties"].(map[string]any)
	formats := capabilityFields["studioAudioFormats"].(object)
	if formats["type"] != "array" || formats["uniqueItems"] != true || formats["minItems"] != float64(1) ||
		formats["maxItems"] != float64(len(audioFormats)) || !reflect.DeepEqual(formats["items"].(object)["enum"], audioFormats) {
		t.Fatal("Studio audio discovery must match the canonical Cast MIME types", formats)
	}
	authoringActions := capabilityFields["authoringActions"].(map[string]any)
	if project["capabilities"].(map[string]any)["$ref"] != "#/components/schemas/StudioAuthoringCapabilities" ||
		!reflect.DeepEqual(capabilities["required"], []any{"authoringActions", "maxBatchActions", "validateBatch", "preparePlayerPackage", "spriteActivation", "spanBehaviorBindings"}) ||
		!reflect.DeepEqual(authoringActions["items"].(map[string]any)["enum"], actionNames) ||
		!reflect.DeepEqual(capabilityFields["maxBatchActions"].(map[string]any)["enum"], []any{batchActions["maxItems"]}) ||
		capabilityFields["validateBatch"].(map[string]any)["type"] != "boolean" ||
		capabilityFields["preparePlayerPackage"].(map[string]any)["type"] != "boolean" ||
		capabilityFields["spriteActivation"].(map[string]any)["type"] != "boolean" ||
		capabilityFields["chartActivation"].(map[string]any)["type"] != "boolean" ||
		capabilityFields["explainPlayback"].(map[string]any)["type"] != "boolean" ||
		capabilityFields["behaviorFaultPause"].(map[string]any)["type"] != "boolean" ||
		capabilityFields["studioMessages"].(map[string]any)["type"] != "boolean" {
		t.Fatal("Studio discovery must mirror the action and batch contract", capabilities)
	}
	state := schemas["StudioRunState"].(map[string]any)["properties"].(map[string]any)
	if project["activeRunId"] == nil || state["inputs"].(map[string]any)["maxItems"] != float64(4096) || state["pendingInputs"] == nil {
		t.Fatal("Studio inspection must expose its live run and a bounded executed input journal", project, state)
	}
	fault := schemas["StudioBehaviorFault"].(map[string]any)
	scoreFault := schemas["StudioScoreFault"].(map[string]any)["properties"].(map[string]any)
	if state["behaviorFault"].(map[string]any)["$ref"] != "#/components/schemas/StudioBehaviorFault" ||
		scoreFault["behavior"].(map[string]any)["$ref"] != "#/components/schemas/StudioBehaviorFault" ||
		!reflect.DeepEqual(fault["required"], []any{"instanceId", "definitionId", "name", "event", "line", "column", "message"}) {
		t.Fatal("Studio must expose structured Behavior fault attribution in both run and Score", fault)
	}
	behaviorEvent := schemas["StudioBehaviorEvent"].(map[string]any)["properties"].(map[string]any)
	behaviorTrace := schemas["StudioBehaviorRunProjection"].(map[string]any)["properties"].(map[string]any)["trace"].(map[string]any)
	traceFields := behaviorTrace["items"].(map[string]any)["properties"].(map[string]any)
	message := schemas["StudioBehaviorMessageTrace"].(map[string]any)["properties"].(map[string]any)
	if !slices.Contains(behaviorEvent["kind"].(map[string]any)["enum"].([]any), "spriteMessage") ||
		behaviorEvent["message"] == nil || behaviorEvent["senderSpriteId"] == nil || behaviorEvent["senderBindingId"] == nil ||
		traceFields["message"].(map[string]any)["$ref"] != "#/components/schemas/StudioBehaviorMessageTrace" ||
		!reflect.DeepEqual(message["outcome"].(map[string]any)["enum"], []any{"queued", "beyond-horizon", "inactive", "unhandled", "handled", "faulted"}) {
		t.Fatal("Studio must expose the typed sprite message event and trace metadata", behaviorEvent, traceFields, message)
	}
	controls := schemas["StudioRunControl"].(map[string]any)["oneOf"].([]any)
	foundReplay := false
	for _, raw := range controls {
		control := raw.(map[string]any)
		props := control["properties"].(map[string]any)
		if props["baseVersion"] != nil || props["source"] != nil || props["kind"] == nil {
			t.Fatal("Studio runtime controls are scoped to a run ID and take no source or authored revision", props)
		}
		if reflect.DeepEqual(props["kind"].(map[string]any)["enum"], []any{"replay"}) {
			foundReplay = len(props) == 1 && control["additionalProperties"] == false
		}
	}
	run := schemas["StudioRun"].(map[string]any)["properties"].(map[string]any)
	replay := schemas["StudioReplayVerification"].(map[string]any)
	if !foundReplay || run["lastReplay"].(map[string]any)["$ref"] != "#/components/schemas/StudioReplayVerification" ||
		!reflect.DeepEqual(replay["required"], []any{"version", "tick", "commandCount", "inputCount"}) {
		t.Fatal("Studio replay must use the live capture and expose the verified boundary", replay)
	}
}

func TestStudioPlayContinuationContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if props("StudioAuthoringCapabilities")["studioPlayContinuations"].(object)["type"] != "boolean" {
		t.Fatal("Missing sequence continuation capability")
	}
	trace := props("StudioBehaviorRunProjection")["trace"].(object)["items"].(object)["properties"].(object)
	for _, field := range []any{trace["resumedFromLine"], props("StudioBehaviorTrialCapturedSource")["resumedFromLine"], props("StudioBehaviorTrialSuccess")["suspendedAtLine"]} {
		if field.(object)["type"] != "integer" || field.(object)["minimum"] != float64(1) {
			t.Error("Sequence call locations must be positive line numbers", field)
		}
	}
	for _, fields := range []object{trace, props("StudioBehaviorTrialSuccess"), props("StudioBehaviorTrialInput")} {
		if fields["locals"] != nil || fields["continuation"] != nil {
			t.Error("Handler continuations must stay private to the worker")
		}
	}
}

func TestStudioScriptTransportContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	effects := studioTrialEffectsByKind(schemas)
	for _, action := range []string{"holdScore", "playScore", "stepScoreForward", "stepScoreBackward"} {
		if !reflect.DeepEqual(effects[action]["required"], []any{"kind", "line", "column"}) {
			t.Errorf("Unexpected operands for %s", action)
		}
	}
	score := schemas["StudioScoreState"].(object)
	if properties(schemas["StudioAuthoringCapabilities"])["studioScoreTransport"].(object)["type"] != "boolean" ||
		slices.Contains(score["required"].([]any), "scriptTempoFps") || properties(score)["scriptTempoFps"].(object)["minimum"] != float64(1) {
		t.Error("Missing optional script tempo and capability")
	}
	trace := properties(schemas["StudioScoreTraceRow"])
	if !slices.Contains(trace["kind"].(object)["enum"].([]any), any("tempo")) ||
		!reflect.DeepEqual(effects["puppetTempo"]["required"], []any{"kind", "line", "column", "fps"}) ||
		!reflect.DeepEqual(trace["fps"], properties(effects["puppetTempo"])["fps"]) {
		t.Error("A tempo trace and a proposed tempo change must share the same fps contract")
	}
	for _, fields := range []object{properties(schemas["StudioBehaviorTrialInput"]), properties(schemas["StudioBehaviorTrialSuccess"]), properties(properties(schemas["StudioBehaviorRunProjection"])["trace"].(object)["items"])} {
		for _, name := range []string{"frameTempo", "authoredFrameTempo"} {
			tempo := fields[name].(object)
			if tempo["minimum"] != float64(1) || tempo["maximum"] != float64(3000) {
				t.Error("Invalid tempo sample", name, tempo)
			}
		}
	}
}

func TestStudioLingoClockContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	for _, name := range []string{"studioLingoClock", "studioNumericConversions"} {
		if properties(schemas["StudioAuthoringCapabilities"])[name].(object)["type"] != "boolean" {
			t.Error("Missing Studio capability", name)
		}
	}
	clock := schemas["StudioClock"].(object)
	origin := properties(clock)["epochMs"].(object)
	if clock["additionalProperties"] != false || !reflect.DeepEqual(clock["required"], []any{"epochMs", "locale", "timeZone"}) ||
		origin["type"] != "integer" || origin["minimum"] != float64(-8_640_000_000_000_000) || origin["maximum"] != float64(8_639_684_640_000_000) ||
		properties(clock)["locale"].(object)["maxLength"] != float64(128) || properties(clock)["timeZone"].(object)["maxLength"] != float64(64) {
		t.Error("Unexpected playback clock sample", clock)
	}
	projection := schemas["StudioBehaviorRunProjection"].(object)
	if properties(projection)["clock"] != nil {
		t.Error("A run should expose its clock only through captured handler reads")
	}
	trace := properties(projection)["trace"].(object)["items"].(object)
	samples := []object{trace, schemas["StudioBehaviorTrialInput"].(object), schemas["StudioBehaviorTrialSuccess"].(object)}
	for _, schema := range samples {
		if slices.Contains(schema["required"].([]any), "clock") || !reflect.DeepEqual(properties(schema)["clock"], ref("StudioClock")) {
			t.Error("Expected an optional StudioClock sample", properties(schema)["clock"])
		}
	}
	for _, schema := range append(samples, projection) {
		timer := properties(schema)["timerStartTick"].(object)
		if slices.Contains(schema["required"].([]any), "timerStartTick") || timer["type"] != "integer" || timer["minimum"] != float64(0) || timer["maximum"] != float64(9_007_199_254_740_991) {
			t.Error("Unexpected elapsed timer sample", timer)
		}
	}
	effects := studioTrialEffectsByKind(schemas)
	if !reflect.DeepEqual(effects["resetElapsedTimer"]["required"], []any{"kind", "line", "column"}) ||
		!slices.Contains(effects["startTimer"]["required"].([]any), "name") {
		t.Error("The elapsed timer reset and named timer actions require different operands")
	}
}

func TestStudioCalendarDateContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	if capabilities["properties"].(object)["studioDateObjects"].(object)["type"] != "boolean" ||
		slices.Contains(capabilities["required"].([]any), "studioDateObjects") {
		t.Fatal("Date objects require an optional capability distinct from localized clock reads")
	}
	date := schemas["StudioDate"].(object)
	fields := date["properties"].(object)
	if date["additionalProperties"] != false || !reflect.DeepEqual(date["required"], []any{"year", "month", "day"}) || len(fields) != 4 {
		t.Fatal("Expected a complete date with optional seconds", date)
	}
	for name, bounds := range map[string][2]float64{
		"year": {1, 9999}, "month": {1, 12}, "day": {1, 31}, "seconds": {0, 86399},
	} {
		field := fields[name].(object)
		if field["type"] != "integer" || field["minimum"] != bounds[0] || field["maximum"] != bounds[1] {
			t.Errorf("Unexpected date limits for %s: %v", name, field)
		}
	}
}

func TestStudioMathAndRandomContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	for _, name := range []string{"studioMath", "studioRandom", "studioFloatPrecision", "studioValueExpressions"} {
		if properties(schemas["StudioAuthoringCapabilities"])[name].(object)["type"] != "boolean" {
			t.Error("Missing Studio capability", name)
		}
	}
	run := schemas["StudioBehaviorRunProjection"].(object)
	trace := properties(run)["trace"].(object)["items"].(object)
	success := schemas["StudioBehaviorTrialSuccess"].(object)
	effects := studioTrialEffectsByKind(schemas)
	for _, sample := range []struct {
		field, next, action, operand string
		minimum, maximum             float64
	}{
		{"randomSeed", "nextRandomSeed", "setRandomSeed", "seed", 0, 4_294_967_295},
		{"floatPrecision", "nextFloatPrecision", "setFloatPrecision", "precision", -15, 15},
	} {
		check := func(schema object, field string, required bool) {
			t.Helper()
			value, ok := properties(schema)[field].(object)
			if !ok || slices.Contains(schema["required"].([]any), any(field)) != required ||
				value["type"] != "integer" || value["minimum"] != sample.minimum || value["maximum"] != sample.maximum {
				t.Error("Unexpected Studio integer contract", field, value)
			}
		}
		for _, schema := range []object{run, trace, schemas["StudioBehaviorTrialInput"].(object)} {
			check(schema, sample.field, false)
			if properties(schema)[sample.next] != nil {
				t.Error("Only successful trial results can return", sample.next)
			}
		}
		check(success, sample.field, false)
		check(success, sample.next, false)
		effect := effects[sample.action]
		if !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", sample.operand}) {
			t.Fatal("Unexpected trial effect", sample.action, effect)
		}
		check(effect, sample.operand, true)
	}
}

func TestStudioScriptMediaContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	effects := studioTrialEffectsByKind(schemas)
	projection := schemas["StudioBehaviorRunProjection"].(object)
	media := properties(properties(projection)["media"])
	sounds := media["sounds"].(object)
	if properties(schemas["StudioAuthoringCapabilities"])["studioMediaTransport"].(object)["type"] != "boolean" ||
		slices.Contains(projection["required"].([]any), "media") || sounds["maxItems"] != float64(8) ||
		properties(sounds["items"])["queue"].(object)["maxItems"] != float64(32) {
		t.Error("Missing optional script media state or limits")
	}
	for _, action := range []string{"playSound", "queueSound", "pauseSound", "resumeSound", "stopSound", "setSoundVolume", "setSoundLoop", "setSoundMute", "setSoundPan", "fadeInSound", "fadeOutSound", "fadeSoundTo"} {
		if !reflect.DeepEqual(properties(effects[action])["channel"], properties(sounds["items"])["channel"]) {
			t.Errorf("Sound channel mismatch for %s", action)
		}
	}
	if properties(effects["setMovieTime"])["time"].(object)["maximum"] != float64(36288000) ||
		properties(effects["setMovieRate"])["rate"].(object)["not"].(object)["maximum"] != 0.0625 {
		t.Error("Missing movie rate or sixtieths contract")
	}
}

func TestStudioMediaRangesContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	effects := studioTrialEffectsByKind(schemas)
	media := properties(properties(schemas["StudioBehaviorRunProjection"])["media"])
	video := media["videos"].(object)["items"].(object)
	sound := media["sounds"].(object)["items"].(object)
	ranges := properties(sound)["queueRanges"].(object)
	item := ranges["items"].(object)
	if properties(schemas["StudioAuthoringCapabilities"])["studioMediaRanges"].(object)["type"] != "boolean" ||
		slices.Contains(sound["required"].([]any), "queueRanges") || ranges["maxItems"] != float64(32) ||
		item["additionalProperties"] != false || item["required"] != nil || len(properties(item)) != 2 {
		t.Fatal("queueRanges must allow up to 32 entries including empty ranges for full-length sounds")
	}
	for _, test := range []struct {
		field, action string
		minimum       float64
	}{
		{"startTime", "setMovieStartTime", 0},
		{"stopTime", "setMovieStopTime", 1},
	} {
		field := properties(video)[test.field].(object)
		effect := effects[test.action]
		if field["type"] != "integer" || field["minimum"] != test.minimum || field["maximum"] != float64(36288000) ||
			slices.Contains(video["required"].([]any), any(test.field)) || !reflect.DeepEqual(properties(effect)["time"], field) ||
			!reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "spriteId", "time"}) {
			t.Errorf("%s must use the optional video %s range in whole sixtieths of a second", test.action, test.field)
		}
	}
	for name, min := range map[string]float64{"startTimeMs": 0, "endTimeMs": 1} {
		field := properties(sound)[name].(object)
		if field["type"] != "integer" || field["minimum"] != min || field["maximum"] != float64(604800000) ||
			slices.Contains(sound["required"].([]any), any(name)) || !reflect.DeepEqual(properties(item)[name], field) {
			t.Errorf("Mismatched active or queued sound %s range in whole milliseconds", name)
		}
		for _, action := range []string{"playSound", "queueSound"} {
			if !reflect.DeepEqual(properties(effects[action])[name], field) || slices.Contains(effects[action]["required"].([]any), any(name)) {
				t.Errorf("%s must use the optional sound %s range", action, name)
			}
		}
	}
}

func TestStudioMediaCueContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	if properties(schemas["StudioAuthoringCapabilities"])["studioMediaCues"].(object)["type"] != "boolean" {
		t.Fatal("Media cue support must be discoverable")
	}
	for _, raw := range properties(schemas["StudioCastMember"])["content"].(object)["oneOf"].([]any) {
		fields := properties(raw)
		kind := fields["kind"].(object)["enum"].([]any)[0]
		if kind != "media" {
			if fields["cuePoints"] != nil {
				t.Errorf("Unexpected cue points on %s", kind)
			}
			continue
		}
		points := fields["cuePoints"].(object)
		if slices.Contains(raw.(object)["required"].([]any), "cuePoints") || points["type"] != "array" ||
			points["minItems"] != float64(0) || points["maxItems"] != float64(256) ||
			points["items"].(object)["$ref"] != "#/components/schemas/StudioMediaCuePoint" {
			t.Fatal("Media members must allow omission, an empty list or up to 256 cue points")
		}
	}
	point := schemas["StudioMediaCuePoint"].(object)
	name, timeMs := properties(point)["name"].(object), properties(point)["timeMs"].(object)
	if point["additionalProperties"] != false || !reflect.DeepEqual(point["required"], []any{"name", "timeMs"}) ||
		name["maxLength"] != float64(80) || name["minLength"] != nil || timeMs["type"] != "integer" ||
		timeMs["minimum"] != float64(0) || timeMs["maximum"] != float64(604800000) {
		t.Fatal("Cue points must carry a bounded name and whole source milliseconds")
	}
	invalid := regexp.MustCompile(name["not"].(object)["pattern"].(string))
	for _, value := range []string{" extra", "extra ", "a\x00b", "c\x7fd", "e\u009ff"} {
		if !invalid.MatchString(value) {
			t.Errorf("Invalid cue name accepted: %q", value)
		}
	}
	for _, key := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		fields := properties(schemas[key])
		for _, kind := range []string{"cuePassed", "castCuePassed", "frameCuePassed", "spriteCuePassed", "mediaEnded", "castMediaEnded", "frameMediaEnded", "spriteMediaEnded"} {
			if !slices.Contains(fields["kind"].(object)["enum"].([]any), any(kind)) {
				t.Errorf("%s missing %s", key, kind)
			}
		}
		number, channel := fields["cuePointNumber"].(object), fields["channel"].(object)
		if !reflect.DeepEqual(fields["cuePointName"], name) || number["minimum"] != float64(1) ||
			number["maximum"] != float64(256) || channel["minimum"] != float64(0) || channel["maximum"] != float64(1000000) ||
			!reflect.DeepEqual(fields["mediaKind"].(object)["enum"], []any{"audio", "video"}) ||
			fields["timeMs"].(object)["type"] != "integer" || fields["timeMs"].(object)["minimum"] != float64(0) {
			t.Errorf("Invalid %s media fields", key)
		}
		media := schemas[key].(object)["oneOf"].([]any)[1].(object)
		kinds := media["oneOf"].([]any)
		audio := properties(media["anyOf"].([]any)[0])
		if !reflect.DeepEqual(media["required"], []any{"spriteId", "spanId", "bodyId", "castId", "mediaKind", "channel", "timeMs"}) ||
			!reflect.DeepEqual(kinds[0].(object)["required"], []any{"cuePointNumber", "cuePointName"}) ||
			kinds[1].(object)["maxProperties"] != float64(12) || audio["channel"].(object)["minimum"] != float64(1) ||
			audio["channel"].(object)["maximum"] != float64(8) || audio["spriteId"].(object)["maxLength"] != float64(0) {
			t.Errorf("%s must distinguish cue and end fields and limit audio to eight channels without a sprite", key)
		}
	}
}

func TestStudioMediaCueReads(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	if properties(schemas["StudioAuthoringCapabilities"])["studioMediaCueReads"].(object)["type"] != "boolean" {
		t.Fatal("WAV cue import and VNS cue readers must be discoverable")
	}
	row := properties(schemas["StudioBehaviorRunProjection"])["trace"].(object)["items"].(object)
	positions := properties(row)["mediaCuePositions"].(object)
	if slices.Contains(row["required"].([]any), "mediaCuePositions") || positions["type"] != "array" ||
		positions["items"].(object)["$ref"] != "#/components/schemas/StudioMediaCuePosition" {
		t.Fatal("Behavior trace rows can optionally capture source positions")
	}
	sample := schemas["StudioMediaCuePosition"].(object)
	fields := properties(sample)
	channel, sourceTime := fields["channel"].(object), fields["timeMs"].(object)
	if sample["additionalProperties"] != false || !reflect.DeepEqual(sample["required"], []any{"castId", "timeMs"}) ||
		!reflect.DeepEqual(sample["oneOf"], []any{object{"required": []any{"channel"}}, object{"required": []any{"spriteId"}}}) ||
		fields["castId"].(object)["format"] != "uuid" || fields["spriteId"].(object)["format"] != "uuid" ||
		channel["type"] != "integer" || channel["minimum"] != float64(1) || channel["maximum"] != float64(8) ||
		sourceTime["type"] != "integer" || sourceTime["minimum"] != float64(0) {
		t.Fatal("Each sample needs a Cast ID, source milliseconds and exactly one sound channel or video sprite")
	}
	for _, key := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent", "StudioBehaviorTrialInput", "StudioBehaviorTrialSuccess", "StudioBehaviorTrialFailure", "StudioBehaviorRunProjection"} {
		if properties(schemas[key])["mediaCuePositions"] != nil {
			t.Errorf("Trace samples are not a field of %s", key)
		}
	}
}

func TestStudioScoreMediaWaitContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	if properties(schemas["StudioAuthoringCapabilities"])["studioMediaWaits"].(object)["type"] != "boolean" {
		t.Fatal("Score media waits must be discoverable independently of scripted playback")
	}
	var action object
	for _, raw := range schemas["StudioCueAction"].(object)["oneOf"].([]any) {
		if reflect.DeepEqual(properties(raw)["kind"].(object)["enum"], []any{"waitMedia"}) {
			action = raw.(object)
		}
	}
	if action["additionalProperties"] != false || !reflect.DeepEqual(action["required"], []any{"kind", "target", "targetId"}) {
		t.Fatal("A media wait needs a target and can omit the cue point and marker")
	}
	point := properties(action)["cuePointMs"].(object)
	if point["type"] != "integer" || point["minimum"] != float64(0) || point["maximum"] != float64(604800000) ||
		properties(action)["markerId"].(object)["format"] != "uuid" {
		t.Fatal("Expected a Cast cue point in source milliseconds and a marker UUID")
	}
	state := schemas["StudioScoreState"].(object)
	wait, offset := schemas["StudioScoreMediaWait"].(object), schemas["StudioScoreMediaOffset"].(object)
	if !reflect.DeepEqual(properties(action)["nextCue"].(object)["enum"], []any{true}) ||
		!reflect.DeepEqual(properties(action)["nextCue"], properties(wait)["nextCue"]) ||
		!reflect.DeepEqual(action["not"].(object)["required"], []any{"cuePointMs", "nextCue"}) || wait["not"] != nil {
		t.Fatal("Only a resolved next-cue wait may include both nextCue and cuePointMs")
	}
	if slices.Contains(state["required"].([]any), "mediaWait") || slices.Contains(state["required"].([]any), "mediaOffsets") ||
		properties(state)["mediaWait"].(object)["$ref"] != "#/components/schemas/StudioScoreMediaWait" ||
		properties(state)["mediaOffsets"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioScoreMediaOffset" ||
		wait["additionalProperties"] != false || offset["additionalProperties"] != false ||
		!reflect.DeepEqual(wait["required"], []any{"cueId", "arrivalOrdinal", "target", "targetId", "castId", "fromTick", "untilTick", "sourceTick", "targetTick"}) ||
		!reflect.DeepEqual(offset["required"], []any{"target", "targetId", "extraTicks"}) {
		t.Fatal("Score media waits and released offsets must be separate optional projections")
	}
	for _, key := range []string{"fromTick", "untilTick", "sourceTick", "targetTick"} {
		if !reflect.DeepEqual(properties(wait)[key], properties(state)["tick"]) {
			t.Errorf("%s must use nonnegative Score ticks", key)
		}
	}
	trace := schemas["StudioScoreTraceRow"].(object)
	if !reflect.DeepEqual(properties(offset)["extraTicks"], properties(state)["tick"]) ||
		!reflect.DeepEqual(properties(trace)["cuePointMs"], point) || !reflect.DeepEqual(properties(wait)["cuePointMs"], point) ||
		!slices.Contains(properties(trace)["kind"].(object)["enum"].([]any), "mediaReady") ||
		!slices.Contains(properties(trace)["via"].(object)["enum"].([]any), "media") ||
		!reflect.DeepEqual(trace["oneOf"].([]any)[0].(object)["required"], []any{"cueId", "target", "targetId", "castId", "timeMs"}) ||
		!reflect.DeepEqual(trace["anyOf"].([]any)[1].(object)["required"], []any{"cueId", "markerId"}) {
		t.Fatal("Media completion must identify the placement, source position and any subsequent marker jump")
	}
	for _, schema := range []object{action, wait, offset, trace} {
		fields := properties(schema)
		if !reflect.DeepEqual(fields["target"].(object)["enum"], []any{"audio", "video"}) ||
			fields["targetId"].(object)["format"] != "uuid" {
			t.Error("All media wait targets must identify an audio clip or a video span")
		}
	}
}

func TestStudioSoundMixContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	effects := studioTrialEffectsByKind(schemas)
	media := properties(properties(schemas["StudioBehaviorRunProjection"])["media"])
	sound := media["sounds"].(object)["items"].(object)
	required := sound["required"].([]any)
	if properties(schemas["StudioAuthoringCapabilities"])["studioSoundMix"].(object)["type"] != "boolean" ||
		!slices.Contains(required, "pan") || slices.Contains(required, "pendingPan") || slices.Contains(required, "fade") {
		t.Fatal("Script sound channels must always report pan, with optional pendingPan and fade")
	}
	fields := properties(sound)
	for _, pan := range []any{fields["pan"], fields["pendingPan"], properties(effects["setSoundPan"])["pan"]} {
		field := pan.(object)
		if field["type"] != "integer" || field["minimum"] != float64(-100) || field["maximum"] != float64(100) {
			t.Errorf("Invalid pan range: %v", field)
		}
	}
	fade := fields["fade"].(object)
	if fade["additionalProperties"] != false || !reflect.DeepEqual(fade["required"], []any{"from", "to", "startTick", "endTick"}) ||
		properties(fade)["startTick"].(object)["type"] != "integer" || properties(fade)["endTick"].(object)["type"] != "integer" {
		t.Error("Fade needs both levels and both run clock ticks")
	}
	for _, level := range []any{fields["volume"], properties(fade)["from"], properties(fade)["to"], properties(effects["fadeSoundTo"])["volume"]} {
		field := level.(object)
		if field["type"] != "number" || field["minimum"] != float64(0) || field["maximum"] != float64(1) {
			t.Errorf("Invalid channel level: %v", field)
		}
	}
	for kind, args := range map[string][]any{
		"setSoundPan": {"pan"}, "fadeInSound": {"durationMs"}, "fadeOutSound": {"durationMs"}, "fadeSoundTo": {"volume", "durationMs"},
	} {
		effect := effects[kind]
		want := append([]any{"kind", "line", "column", "channel"}, args...)
		if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], want) || len(properties(effect)) != len(want) {
			t.Errorf("%s must supply exactly %v", kind, want)
		}
		if kind == "setSoundPan" {
			continue
		}
		duration := properties(effect)["durationMs"].(object)
		if duration["type"] != "integer" || duration["minimum"] != float64(1) || duration["maximum"] != float64(604800000) {
			t.Errorf("Invalid fade duration for %s", kind)
		}
	}
}

func TestStudioScoreTransportContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	score := schemas["StudioScoreState"].(object)
	loop := properties(score)["loopRange"].(object)
	if slices.Contains(score["required"].([]any), "loopRange") || loop["additionalProperties"] != false ||
		!reflect.DeepEqual(loop["required"], []any{"sceneId", "firstFrame", "endFrame"}) ||
		properties(loop)["firstFrame"].(object)["minimum"] != float64(0) ||
		properties(loop)["endFrame"].(object)["minimum"] != float64(1) {
		t.Fatal("Score loop must be optional and bounded by whole frame numbers", loop)
	}
	via := properties(schemas["StudioScoreTraceRow"])["via"].(object)["enum"].([]any)
	depth := properties(score)["sequenceDepth"].(object)
	if slices.Contains(score["required"].([]any), "sequenceDepth") || depth["minimum"] != float64(1) || depth["maximum"] != float64(32) ||
		properties(schemas["StudioAuthoringCapabilities"])["studioPlaySequences"].(object)["type"] != "boolean" {
		t.Fatal("Score must expose bounded optional sequence depth and sequence capability")
	}
	effects := studioTrialEffectsByKind(schemas)
	if !reflect.DeepEqual(effects["playScoreMarker"]["required"], []any{"kind", "line", "column", "markerId"}) ||
		properties(effects["playScoreMarker"])["markerId"].(object)["format"] != "uuid" ||
		!reflect.DeepEqual(effects["playDone"]["required"], []any{"kind", "line", "column"}) {
		t.Fatal("Sequence trial effects require a marker only for play marker")
	}
	if properties(schemas["StudioAuthoringCapabilities"])["studioFrameNavigation"].(object)["type"] != "boolean" ||
		!reflect.DeepEqual(effects["gotoScoreFrame"]["required"], []any{"kind", "line", "column", "frame"}) ||
		properties(effects["gotoScoreFrame"])["frame"].(object)["minimum"] != float64(0) ||
		!reflect.DeepEqual(effects["loopScoreMarker"]["required"], []any{"kind", "line", "column"}) {
		t.Fatal("Only a direct frame jump needs a zero-based frame in a trial")
	}
	for _, cause := range []string{"step-forward", "step-backward", "range-loop", "play", "return", "frame", "marker-loop"} {
		if !slices.Contains(via, any(cause)) {
			t.Error("Missing Score arrival cause", cause)
		}
	}
}

func TestStudioTempoPointContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	tempo := schemas["StudioTempoPoint"].(map[string]any)
	fields := tempo["properties"].(map[string]any)
	rate := fields["rate"].(map[string]any)
	fps := fields["fps"].(map[string]any)
	capability := schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioTempoFps"].(object)
	project := schemas["StudioProjectRecord"].(map[string]any)
	points := project["properties"].(map[string]any)["tempoPoints"].(map[string]any)
	if capability["type"] != "boolean" || tempo["additionalProperties"] != false ||
		!reflect.DeepEqual(tempo["required"], []any{"id", "sceneId", "frame"}) ||
		!reflect.DeepEqual(tempo["oneOf"], []any{
			object{"required": []any{"rate"}},
			object{"required": []any{"fps"}},
		}) ||
		fps["type"] != "number" || fps["minimum"] != float64(1) || fps["maximum"] != float64(3000) ||
		rate["type"] != "number" ||
		!reflect.DeepEqual(rate["enum"], []any{0.25, 0.5, float64(1), 1.25, float64(2), float64(4)}) ||
		points["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioTempoPoint" ||
		slices.Contains(project["required"].([]any), "tempoPoints") {
		t.Fatal("Score tempo points must be typed and optional in saved projects", tempo, points)
	}
}

func TestStudioPaletteContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	project := schemas["StudioProjectRecord"].(object)
	saved := project["properties"].(object)
	if schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioPalettes"].(object)["type"] != "boolean" ||
		saved["paletteCastId"].(object)["format"] != "uuid" ||
		saved["palettePoints"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioPalettePoint" ||
		slices.Contains(project["required"].([]any), "paletteCastId") || slices.Contains(project["required"].([]any), "palettePoints") {
		t.Fatal("The palette feature must be discoverable and optional on old projects")
	}
	baseRule := project["anyOf"].([]any)
	if len(baseRule) != 2 || !reflect.DeepEqual(baseRule[0].(object)["required"], []any{"paletteCastId"}) ||
		baseRule[1].(object)["properties"].(object)["palettePoints"].(object)["maxItems"] != float64(0) {
		t.Fatal("Palette points require a base palette", baseRule)
	}
	cast := schemas["StudioCastMember"].(object)["properties"].(object)["content"].(object)["oneOf"].([]any)
	seen := false
	for _, raw := range cast {
		member := raw.(object)
		props := member["properties"].(object)
		if !reflect.DeepEqual(props["kind"].(object)["enum"], []any{"palette"}) {
			continue
		}
		colors := props["colors"].(object)
		if member["additionalProperties"] != false || !reflect.DeepEqual(member["required"], []any{"kind", "colors"}) ||
			colors["uniqueItems"] != true || colors["minItems"] != float64(2) || colors["maxItems"] != float64(256) ||
			colors["items"].(object)["pattern"] != "^#[0-9a-fA-F]{6}$" {
			t.Fatal("Cast palettes need 2–256 distinct RGB entries", member)
		}
		seen = true
	}
	if !seen {
		t.Fatal("Missing palette in Cast content")
	}
	point := schemas["StudioPalettePoint"].(object)
	fields := point["properties"].(object)
	if point["additionalProperties"] != false || !reflect.DeepEqual(point["required"], []any{"id", "sceneId", "frame", "castId"}) ||
		fields["frame"].(object)["minimum"] != float64(0) || fields["fadeFrames"].(object)["minimum"] != float64(1) {
		t.Fatal("Keep the palette frame and direct frame fade bounds", point)
	}
	if schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioPaletteTransitions"].(object)["type"] != "boolean" {
		t.Fatal("Missing timed palette transition capability")
	}
	ms := fields["betweenMs"].(object)
	if ms["type"] != "integer" || ms["minimum"] != float64(1) || ms["maximum"] != float64(3600000) ||
		!reflect.DeepEqual(fields["fadeVia"].(object)["enum"], []any{"black", "white"}) {
		t.Fatal("A palette change must use whole milliseconds and a supported midpoint", fields)
	}
	if !reflect.DeepEqual(point["not"].(object)["anyOf"], []any{
		object{"required": []any{"fadeFrames", "cycle"}},
		object{"required": []any{"betweenMs", "cycle"}},
		object{"required": []any{"fadeFrames", "betweenMs"}},
	}) {
		t.Fatal("A palette point can have at most one effect", point)
	}
	via := point["anyOf"].([]any)
	if len(via) != 3 || !reflect.DeepEqual(via[0].(object)["not"].(object)["required"], []any{"fadeVia"}) ||
		!reflect.DeepEqual(via[1].(object)["required"], []any{"fadeFrames"}) ||
		via[1].(object)["properties"].(object)["fadeFrames"].(object)["minimum"] != float64(2) ||
		!reflect.DeepEqual(via[2].(object)["required"], []any{"betweenMs"}) {
		t.Fatal("A midpoint requires either a frame fade of at least two frames or a timed fade", via)
	}
	cycle := fields["cycle"].(object)
	opts := cycle["properties"].(object)
	if cycle["additionalProperties"] != false || !reflect.DeepEqual(cycle["required"], []any{"first", "last", "intervalFrames"}) ||
		opts["first"].(object)["minimum"] != float64(0) || opts["first"].(object)["maximum"] != float64(254) ||
		opts["last"].(object)["minimum"] != float64(1) || opts["last"].(object)["maximum"] != float64(255) ||
		opts["intervalFrames"].(object)["minimum"] != float64(1) || opts["reverse"].(object)["default"] != false {
		t.Fatal("Palette cycling requires an inclusive range and a positive interval", cycle)
	}
}

func TestStudioTransitionPointContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	transition := schemas["StudioTransitionPoint"].(map[string]any)
	fields := transition["properties"].(map[string]any)
	project := schemas["StudioProjectRecord"].(map[string]any)
	points := project["properties"].(map[string]any)["transitionPoints"].(map[string]any)
	if transition["additionalProperties"] != false ||
		!reflect.DeepEqual(transition["required"], []any{"id", "sceneId", "frame", "durationFrames", "kind"}) ||
		!reflect.DeepEqual(fields["kind"].(map[string]any)["enum"], []any{"fadeIn", "fadeOut", "dissolve", "wipe", "push"}) ||
		fields["durationFrames"].(map[string]any)["minimum"] != float64(1) ||
		points["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioTransitionPoint" ||
		slices.Contains(project["required"].([]any), "transitionPoints") {
		t.Fatal("Score transition points must be typed and optional in saved projects", transition, points)
	}
	capabilities := schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)
	if capabilities["studioPictureTransitions"].(object)["type"] != "boolean" ||
		fields["from"].(object)["$ref"] != "#/components/schemas/StudioPosition" ||
		!reflect.DeepEqual(fields["direction"].(object)["enum"], []any{"left", "right", "up", "down"}) {
		t.Fatal("Picture transitions must expose a saved source position and travel direction", transition)
	}
	variants := transition["oneOf"].([]any)
	if len(variants) != 3 || len(variants[0].(object)["not"].(object)["anyOf"].([]any)) != 3 ||
		!reflect.DeepEqual(variants[1].(object)["not"].(object)["required"], []any{"direction"}) ||
		!reflect.DeepEqual(variants[2].(object)["properties"].(object)["kind"].(object)["enum"], []any{"wipe", "push"}) {
		t.Fatal("Only wipe and push accept direction. Fades must exclude all picture options.", variants)
	}
	area := fields["area"].(object)
	if area["additionalProperties"] != false || !reflect.DeepEqual(area["required"], []any{"x", "y", "width", "height"}) {
		t.Fatal("An optional transition area must have four coordinates", area)
	}
	for _, field := range []string{"x", "y", "width", "height"} {
		coord := area["properties"].(object)[field].(object)
		size := field == "width" || field == "height"
		if coord["type"] != "number" || coord["minimum"] != float64(0) || coord["maximum"] != float64(100) ||
			(coord["exclusiveMinimum"] == true) != size || (coord["exclusiveMaximum"] == true) == size {
			t.Errorf("Invalid transition percentage bounds for %s: %v", field, coord)
		}
	}
}

func TestStudioPropertyBindingContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	binding := schemas["StudioPropertyBinding"].(map[string]any)
	fields := binding["properties"].(map[string]any)
	project := schemas["StudioProjectRecord"].(map[string]any)
	bindings := project["properties"].(map[string]any)["propertyBindings"].(map[string]any)
	if binding["additionalProperties"] != false || len(fields) != 6 ||
		!reflect.DeepEqual(binding["required"], []any{"id", "spriteId", "source", "min", "max", "target"}) ||
		fields["id"].(map[string]any)["format"] != "uuid" || fields["spriteId"].(map[string]any)["format"] != "uuid" ||
		fields["min"].(map[string]any)["type"] != "number" || fields["max"].(map[string]any)["type"] != "number" ||
		fields["source"].(map[string]any)["$ref"] != "#/components/schemas/StudioPropertyBindingSource" ||
		fields["target"].(map[string]any)["$ref"] != "#/components/schemas/StudioPropertyBindingTarget" ||
		bindings["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioPropertyBinding" ||
		slices.Contains(project["required"].([]any), "propertyBindings") {
		t.Fatal("Saved presentation bindings must be strict and optional", binding, bindings)
	}

	sources := schemas["StudioPropertyBindingSource"].(map[string]any)["oneOf"].([]any)
	if len(sources) != 2 {
		t.Fatal("Expected Work and body sources", sources)
	}
	for i, shape := range []struct {
		kind, id string
		metrics  []any
	}{
		{"work", "nodeId", []any{"queueLength", "busy", "capacity", "utilization", "completed"}},
		{"body", "bodyId", []any{"xM", "yM", "rotationRad", "xMps", "yMps", "angularRadps", "speedMps"}},
	} {
		variant := sources[i].(map[string]any)
		fields := variant["properties"].(map[string]any)
		if variant["additionalProperties"] != false || len(fields) != 3 ||
			!reflect.DeepEqual(variant["required"], []any{"kind", shape.id, "metric"}) ||
			!reflect.DeepEqual(fields["kind"].(map[string]any)["enum"], []any{shape.kind}) ||
			!reflect.DeepEqual(fields["metric"].(map[string]any)["enum"], shape.metrics) {
			t.Fatal("Source variants must have a kind, saved ID and matching metric enum", variant)
		}
		id := fields[shape.id].(map[string]any)
		if id["type"] != "string" ||
			(shape.kind == "body" && id["format"] != "uuid") ||
			(shape.kind == "work" && (id["format"] != nil || id["minLength"] != float64(1) || id["maxLength"] != float64(300) || id["pattern"] != `\S`)) {
			t.Fatal("Work IDs accept bounded stable strings and body IDs require UUIDs", variant)
		}
	}

	targets := schemas["StudioPropertyBindingTarget"].(map[string]any)["oneOf"].([]any)
	kinds := []string{"position", "color", "rotation", "scale", "opacity"}
	if len(targets) != len(kinds) {
		t.Fatal("Expected all five presentation properties", targets)
	}
	for i, kind := range kinds {
		variant := targets[i].(map[string]any)
		fields := variant["properties"].(map[string]any)
		from := fields["from"].(map[string]any)
		if variant["additionalProperties"] != false || len(fields) != 3 ||
			!reflect.DeepEqual(variant["required"], []any{"kind", "from", "to"}) ||
			!reflect.DeepEqual(fields["kind"].(map[string]any)["enum"], []any{kind}) ||
			!reflect.DeepEqual(from, fields["to"]) {
			t.Fatal("Target variants require matching typed endpoints", variant)
		}
		switch kind {
		case "position":
			axes := from["properties"].(map[string]any)
			if from["additionalProperties"] != false || len(axes) != 2 ||
				!reflect.DeepEqual(from["required"], []any{"xPx", "yPx"}) ||
				axes["xPx"].(map[string]any)["type"] != "number" || axes["yPx"].(map[string]any)["type"] != "number" {
				t.Fatal("Position endpoints require both numeric world axes", from)
			}
		case "color":
			if from["type"] != "string" || from["pattern"] != `^#[0-9a-fA-F]{6}$` {
				t.Fatal("Color endpoints require a six-digit hex color", from)
			}
		case "rotation":
			if from["type"] != "number" {
				t.Fatal("Rotation endpoints require numeric radians", from)
			}
		case "scale":
			if from["type"] != "number" || from["minimum"] != float64(0) || from["exclusiveMinimum"] != true {
				t.Fatal("Scale endpoints must be positive", from)
			}
		case "opacity":
			if from["type"] != "number" || from["minimum"] != float64(0) || from["maximum"] != float64(1) {
				t.Fatal("Opacity endpoints must be between zero and one", from)
			}
		}
	}
}

func TestStudioGroupedSpanRangeContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	edit := schemas["StudioSpanRangeEdit"].(map[string]any)
	fields := edit["properties"].(map[string]any)
	saved := schemas["StudioSpan"].(map[string]any)["properties"].(map[string]any)
	if edit["additionalProperties"] != false || len(fields) != 4 || !reflect.DeepEqual(edit["required"], []any{"spanId", "channelId", "firstFrame", "endFrame"}) ||
		fields["spanId"].(map[string]any)["format"] != "uuid" || fields["channelId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("Grouped range edits must require only the saved span, destination channel and both frames", edit)
	}
	for _, key := range []string{"firstFrame", "endFrame"} {
		if !reflect.DeepEqual(fields[key], saved[key]) {
			t.Fatal("Grouped range frame bounds must match a saved Score span", key, fields[key], saved[key])
		}
	}
}

func TestStudioBehaviorTargetDistinguishesSpanAndSprite(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	targets := schemas["StudioBehaviorTarget"].(map[string]any)["oneOf"].([]any)
	if len(targets) != 6 {
		t.Fatal("expected independent sprite, span, frame, movie, scene and Cast targets", targets)
	}
	cast := targets[5].(map[string]any)
	if cast["additionalProperties"] != false || !reflect.DeepEqual(cast["required"], []any{"castId"}) ||
		!slices.Contains(schemas["StudioCastBinding"].(map[string]any)["required"].([]any), "castId") {
		t.Fatal("both the Cast target and the persisted binding require castId", cast)
	}
	span := targets[1].(map[string]any)
	fields := span["properties"].(map[string]any)
	if span["additionalProperties"] != false || len(fields) != 1 || fields["spanId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("span target must contain only a span UUID", span)
	}
	saved := schemas["StudioSpriteBinding"].(map[string]any)
	if saved["properties"].(map[string]any)["spanId"].(map[string]any)["format"] != "uuid" ||
		slices.Contains(saved["required"].([]any), "spanId") {
		t.Fatal("saved sprite binding has an optional span UUID", saved)
	}
	input := schemas["StudioBindingInput"].(map[string]any)["properties"].(map[string]any)
	if input["spanId"] != nil || input["spriteId"] != nil {
		t.Fatal("binding payload must derive its context from the separate target", input)
	}
	capabilities := schemas["StudioAuthoringCapabilities"].(map[string]any)["properties"].(map[string]any)
	if capabilities["spanBehaviorBindings"].(map[string]any)["type"] != "boolean" {
		t.Fatal("the connected host must advertise span binding support", capabilities)
	}
}

func TestStudioDecimalExploreParametersKeepNativeIntegers(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	parameterSchema := func(name string) map[string]any {
		fields := schemas[name].(map[string]any)["properties"].(map[string]any)
		return fields["parameters"].(map[string]any)["additionalProperties"].(map[string]any)
	}
	studioValues := parameterSchema("StudioBindingInput")["oneOf"].([]any)
	nativeValues := parameterSchema("BehaviorBinding")["oneOf"].([]any)
	if studioValues[1].(map[string]any)["type"] != "number" ||
		nativeValues[1].(map[string]any)["type"] != "integer" {
		t.Fatal("Studio accepts decimal attachment values and native bindings retain their integer shape")
	}
	capabilities := schemas["StudioAuthoringCapabilities"].(map[string]any)["properties"].(map[string]any)
	if capabilities["decimalExploreValues"].(map[string]any)["type"] != "boolean" {
		t.Fatal("Studio decimal script support must be discoverable")
	}
}

func TestStudioKeyboardContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	for _, key := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		fields := schemas[key].(object)["properties"].(object)
		for _, kind := range []string{"primaryKey", "spriteKey", "castKey", "frameKey", "movieKey"} {
			if !slices.Contains(fields["kind"].(object)["enum"].([]any), any(kind)) {
				t.Errorf("%s missing %s", key, kind)
			}
		}
		for _, field := range []string{"phase", "key", "code", "repeat", "shift", "ctrl", "alt", "meta", "castId"} {
			if fields[field] == nil {
				t.Errorf("%s missing %s", key, field)
			}
		}
	}
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	if capabilities["properties"].(object)["studioKeyboardEvents"].(object)["type"] != "boolean" ||
		capabilities["properties"].(object)["studioLingoKeyHandlers"].(object)["type"] != "boolean" ||
		slices.Contains(capabilities["required"].([]any), "studioLingoKeyHandlers") ||
		capabilities["properties"].(object)["studioKeyNavigation"].(object)["type"] != "boolean" ||
		slices.Contains(capabilities["required"].([]any), "studioKeyNavigation") ||
		capabilities["properties"].(object)["studioLingoKeys"].(object)["type"] != "boolean" ||
		slices.Contains(capabilities["required"].([]any), "studioLingoKeys") ||
		!reflect.DeepEqual(schemas["StudioKeyPhase"].(object)["enum"], []any{"down", "up", "cancel"}) {
		t.Fatal("Stage keyboard support must be discoverable")
	}
	for _, schema := range []string{"StudioBehaviorTrialInput", "StudioBehaviorTrialSuccess", "StudioBehaviorRunProjection"} {
		if schemas[schema].(object)["properties"].(object)["keyboard"].(object)["$ref"] != "#/components/schemas/StudioKeyboardState" {
			t.Errorf("%s missing keyboard snapshot", schema)
		}
	}
	keyboard := schemas["StudioKeyboardState"].(object)
	modifier := keyboard["properties"].(object)["commandModifier"].(object)
	if slices.Contains(keyboard["required"].([]any), "commandModifier") || modifier["type"] != "string" ||
		!reflect.DeepEqual(modifier["enum"], []any{"ctrl", "meta"}) {
		t.Error("The command key mapping must be optional and restricted to ctrl or meta")
	}
	held := keyboard["properties"].(object)["heldCodes"].(object)
	if held["maxItems"] != float64(32) || held["uniqueItems"] != true {
		t.Error("Held key set must be unique and bounded")
	}
	keys := keyboard["properties"].(object)["heldKeys"].(object)
	item := keys["items"].(object)
	if slices.Contains(keyboard["required"].([]any), "heldKeys") || keys["type"] != "array" ||
		keys["maxItems"] != held["maxItems"] || keys["uniqueItems"] == true ||
		item["type"] != "string" || item["minLength"] != float64(1) || item["maxLength"] != float64(32) {
		t.Error("Optional delivered key values must allow duplicate characters and share the held code limit")
	}
}

func TestStudioPointerContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	for _, key := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		fields := schemas[key].(object)["properties"].(object)
		for _, kind := range []string{"primaryPointer", "spritePointer", "castPointer", "framePointer", "moviePointer"} {
			if !slices.Contains(fields["kind"].(object)["enum"].([]any), any(kind)) {
				t.Errorf("%s missing %s", key, kind)
			}
		}
		for _, field := range []string{"phase", "pointerType", "button", "x", "y", "shift", "ctrl", "alt", "meta", "charIndex", "wordIndex", "lineIndex"} {
			if fields[field] == nil {
				t.Errorf("%s missing %s", key, field)
			}
		}
	}
	if schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioPointerEvents"].(object)["type"] != "boolean" ||
		!slices.Contains(schemas["StudioPointerPhase"].(object)["enum"].([]any), any("upOutside")) {
		t.Error("Stage pointer support and phases must be discoverable")
	}
}

func TestStudioPrimaryScriptsContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	flags := schemas["StudioAuthoringCapabilities"].(object)
	if props("StudioAuthoringCapabilities")["studioPrimaryScripts"].(object)["type"] != "boolean" ||
		slices.Contains(flags["required"].([]any), any("studioPrimaryScripts")) {
		t.Fatal("Expected optional primary script capability")
	}
	if props("StudioBehaviorRunProjection")["primaryScripts"].(object)["$ref"] != "#/components/schemas/StudioPrimaryScripts" {
		t.Fatal("Primary handler selection must be visible during playback")
	}
	slots := []any{"mouseDownScript", "mouseUpScript", "keyDownScript", "keyUpScript"}
	state := schemas["StudioPrimaryScripts"].(object)
	if state["additionalProperties"] != false || !reflect.DeepEqual(state["required"], slots) {
		t.Fatal("Expected all four slots in a primary script snapshot")
	}
	effects := studioTrialEffectsByKind(schemas)
	set := effects["setPrimaryScript"]["properties"].(object)
	if !reflect.DeepEqual(set["slot"].(object)["enum"], slots) || effects["flushInputEvents"] == nil {
		t.Fatal("Trial effects must describe primary script changes and input flushing")
	}
	for _, slot := range slots {
		handler := props("StudioPrimaryScripts")[slot.(string)].(object)
		if !reflect.DeepEqual(handler, set["handler"]) || handler["minLength"] != nil || handler["maxLength"] != float64(80) {
			t.Errorf("Expected an empty or bounded handler name in %s", slot)
		}
	}
	for _, name := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		kinds := schemas[name].(object)["anyOf"].([]any)[1].(object)["properties"].(object)["kind"].(object)["enum"]
		if !reflect.DeepEqual(kinds, []any{"timer", "spriteTimer", "timeOut", "primaryPointer", "primaryKey"}) {
			t.Errorf("Unexpected named handlers in %s", name)
		}
	}
	input := props("StudioRunState")["inputs"].(object)["items"].(object)
	if !reflect.DeepEqual(input["properties"].(object)["flushed"].(object)["enum"], []any{true}) || slices.Contains(input["required"].([]any), any("flushed")) {
		t.Fatal("A flushed journal row should carry an optional true flag")
	}
}

func TestStudioInputStateContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	flags := schemas["StudioAuthoringCapabilities"].(object)
	if props("StudioAuthoringCapabilities")["studioInputState"].(object)["type"] != "boolean" ||
		slices.Contains(flags["required"].([]any), any("studioInputState")) {
		t.Fatal("Expected optional Stage input reader capability")
	}
	projection := props("StudioBehaviorRunProjection")
	for _, key := range []string{"observePointer", "observeKeyActivity"} {
		if projection[key].(object)["type"] != "boolean" {
			t.Fatalf("Missing observation flag %s", key)
		}
	}
	trace := projection["trace"].(object)["items"].(object)["properties"].(object)
	for _, fields := range []object{projection, trace, props("StudioBehaviorTrialInput"), props("StudioBehaviorTrialSuccess")} {
		if fields["inputState"].(object)["$ref"] != "#/components/schemas/StudioInputState" {
			t.Fatal("Runtime, traces and trials must share one input state")
		}
	}
	state := schemas["StudioInputState"].(object)
	fields := props("StudioInputState")
	if state["additionalProperties"] != false || len(fields) != 16 || len(state["required"].([]any)) != 13 {
		t.Fatal("Only the three text hit indices may be omitted")
	}
	for _, key := range []string{"charIndex", "wordIndex", "lineIndex"} {
		if fields[key].(object)["minimum"] != float64(1) || fields[key].(object)["maximum"] != float64(1000000) ||
			slices.Contains(state["required"].([]any), any(key)) {
			t.Fatalf("Expected optional positive text index %s", key)
		}
	}
	hit := state["anyOf"].([]any)[1].(object)
	if !reflect.DeepEqual(hit["required"], []any{"charIndex", "wordIndex", "lineIndex"}) ||
		hit["properties"].(object)["spriteId"].(object)["minLength"] != float64(1) ||
		hit["properties"].(object)["castId"].(object)["minLength"] != float64(1) {
		t.Fatal("A retained text hit needs the full triple and both current IDs")
	}
	for _, key := range []string{"x", "y", "clickX", "clickY"} {
		if fields[key].(object)["minimum"] != float64(-1000000) || fields[key].(object)["maximum"] != float64(1000000) {
			t.Fatalf("Expected signed Stage coordinate %s", key)
		}
	}
	for _, key := range []string{"clickTick", "rollTick", "keyTick"} {
		if fields[key].(object)["minimum"] != float64(0) {
			t.Fatalf("Expected non-negative tick %s", key)
		}
	}
}

func TestStudioSpriteTransformContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioSpriteTransforms"].(object)["type"] != "boolean" {
		t.Fatal("Missing sprite transform capability")
	}
	saved := properties("StudioSprite")["transform"].(object)
	patch := properties("StudioSpriteChanges")["transform"].(object)
	expectedPatch := clone(saved["properties"].(object))
	expectedPatch["quad"].(object)["nullable"] = true
	if !reflect.DeepEqual(saved["required"], []any{"xPx", "yPx", "widthPx", "heightPx", "rotationRad"}) ||
		!reflect.DeepEqual(expectedPatch, patch["properties"]) || patch["required"] != nil {
		t.Fatal("Existing sprite transforms must remain valid and all fields independently patchable")
	}
	fields := saved["properties"].(object)
	for _, name := range []string{"flipH", "flipV", "skewDeg"} {
		field := fields[name].(object)
		if field["nullable"] == true || field["default"] != nil {
			t.Errorf("Omitted %s must preserve the current value", name)
		}
		if name == "skewDeg" {
			if field["type"] != "number" || field["minimum"] != -21474836.48 || field["maximum"] != 21474836.47 {
				t.Fatal("Invalid skew angle range", field)
			}
		} else if field["type"] != "boolean" {
			t.Errorf("%s must be a boolean", name)
		}
		for _, schema := range []string{"StudioSprite", "StudioSpriteChanges", "StudioPlacement", "StudioBodyPose"} {
			if properties(schema)[name] != nil {
				t.Errorf("%s belongs inside a sprite transform, not on %s", name, schema)
			}
		}
	}
}

func TestStudioSpriteQuadContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioSpriteQuad"].(object)["type"] != "boolean" {
		t.Fatal("Missing perspective capability")
	}
	quad := properties("StudioSprite")["transform"].(object)["properties"].(object)["quad"].(object)
	if quad["type"] != "array" || quad["nullable"] == true || quad["default"] != nil ||
		quad["minItems"] != float64(4) || quad["maxItems"] != float64(4) || quad["uniqueItems"] != true ||
		!reflect.DeepEqual(quad["items"], ref("StudioSpriteCorner")) {
		t.Fatal("A saved perspective transform needs four distinct corners", quad)
	}
	corner := schemas["StudioSpriteCorner"].(object)
	if corner["additionalProperties"] != false || !reflect.DeepEqual(corner["required"], []any{"x", "y"}) ||
		!reflect.DeepEqual(properties("StudioSpriteCorner"), object{"x": studioNumber(-16, 17), "y": studioNumber(-16, 17)}) {
		t.Fatal("Perspective corners need two bounded fractional coordinates", corner)
	}
	for _, schema := range []string{"StudioSprite", "StudioSpriteChanges", "StudioPlacement", "StudioBodyPose"} {
		if properties(schema)["quad"] != nil {
			t.Errorf("quad belongs inside a sprite transform, not on %s", schema)
		}
	}
}

func TestStudioSpriteRegistrationContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioSpriteRegistration"].(object)["type"] != "boolean" {
		t.Fatal("Missing sprite registration capability")
	}
	point := schemas["StudioRegistrationPoint"].(object)
	fields := properties("StudioRegistrationPoint")
	if point["type"] != "object" || point["nullable"] == true || point["additionalProperties"] != false ||
		!reflect.DeepEqual(point["required"], []any{"x", "y"}) || len(fields) != 2 {
		t.Fatal("A saved registration point must have exactly two coordinates", point)
	}
	for _, axis := range []string{"x", "y"} {
		if !reflect.DeepEqual(fields[axis], studioNumber(-8, 9)) {
			t.Errorf("%s must allow fractional values including both endpoints", axis)
		}
	}
	reference := ref("StudioRegistrationPoint")
	if !reflect.DeepEqual(properties("StudioSprite")["pivot"], reference) || slices.Contains(schemas["StudioSprite"].(object)["required"].([]any), any("pivot")) {
		t.Fatal("Sprite pivots must be optional registration points")
	}
	update := properties("StudioSpriteChanges")["pivot"].(object)
	if update["type"] != "object" || update["nullable"] != true || update["additionalProperties"] != false ||
		!reflect.DeepEqual(update["required"], point["required"]) || !reflect.DeepEqual(update["properties"], fields) {
		t.Fatal("Only a sprite update can clear the pivot with null", update)
	}
	registered := map[string]bool{}
	for _, raw := range properties("StudioCastMember")["content"].(object)["oneOf"].([]any) {
		schema := raw.(object)
		props := schema["properties"].(object)
		kind := props["kind"].(object)["enum"].([]any)[0].(string)
		if kind == "asset" || kind == "vector" {
			registered[kind] = true
			if !reflect.DeepEqual(props["regPoint"], reference) || slices.Contains(schema["required"].([]any), any("regPoint")) {
				t.Errorf("%s members must support an optional shared registration point", kind)
			}
		} else if props["regPoint"] != nil {
			t.Errorf("Unexpected regPoint on %s", kind)
		}
	}
	if !registered["asset"] || !registered["vector"] {
		t.Error("Missing image or vector Cast member")
	}
}

func TestStudioSpriteTrailsContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioSpriteTrails"].(object)["type"] != "boolean" {
		t.Error("Missing studioSpriteTrails capability")
	}
	saved := properties("StudioSprite")["trails"].(object)
	patch := properties("StudioSpriteChanges")["trails"].(object)
	if slices.Contains(schemas["StudioSprite"].(object)["required"].([]any), any("trails")) ||
		saved["type"] != "boolean" || saved["nullable"] == true || saved["default"] != false ||
		patch["type"] != "boolean" || patch["nullable"] == true || patch["default"] != nil {
		t.Fatal("Trails must default off on placement and stay unchanged on omission from updates", saved, patch)
	}
	for _, name := range []string{"StudioSpan", "StudioSpriteGroupChanges", "StudioPlacement", "StudioRunState"} {
		if properties(name)["trails"] != nil {
			t.Errorf("Trails are a sprite setting and do not belong on %s", name)
		}
	}
}

func TestStudioSpriteInkContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	for _, key := range []string{"studioSpriteInk", "studioSpriteBackdropInk", "studioSpriteColorInk"} {
		if properties("StudioAuthoringCapabilities")[key].(object)["type"] != "boolean" {
			t.Errorf("Missing %s capability", key)
		}
	}
	if !reflect.DeepEqual(properties("StudioSprite")["ink"], ref("StudioSpriteInk")) || slices.Contains(schemas["StudioSprite"].(object)["required"].([]any), any("ink")) {
		t.Fatal("Sprite ink must be optional")
	}
	if conflict := schemas["StudioSprite"].(object)["not"]; conflict == nil || !reflect.DeepEqual(conflict, schemas["StudioSpriteChanges"].(object)["not"]) {
		t.Fatal("Saved sprites and patches must reject matte:true alongside ink")
	}
	for patch, union := range map[bool]object{false: schemas["StudioSpriteInk"].(object), true: properties("StudioSpriteChanges")["ink"].(object)} {
		kinds := map[string][]any{"mask": {"kind", "castId"}, "backgroundTransparent": {"kind", "color"}, "notCopy": {"kind"}, "blend": {"kind"}}
		for _, kind := range []string{"lighten", "darken"} {
			kinds[kind] = []any{"kind", "foreground", "background"}
		}
		for _, kind := range []string{"transparent", "reverse", "ghost", "notTransparent", "notReverse", "notGhost", "addPin", "add", "subtractPin", "subtract", "lightest", "darkest"} {
			kinds[kind] = []any{"kind"}
		}
		nullable := 0
		for _, raw := range union["oneOf"].([]any) {
			branch := raw.(object)
			fields := branch["properties"].(object)
			values := fields["kind"].(object)["enum"].([]any)
			if len(values) != 1 {
				t.Fatalf("Expected a single discriminator per ink variant, got %v", values)
			}
			kind := values[0].(string)
			fieldCount := len(kinds[kind])
			if kind == "mask" {
				fieldCount++ // colorMode is optional, including on updates.
				mode := fields["colorMode"].(object)
				if fields["castId"].(object)["format"] != "uuid" || mode["type"] != "string" || mode["nullable"] == true || !reflect.DeepEqual(mode["enum"], []any{"rgb"}) {
					t.Errorf("Invalid mask ink parameters %v", fields)
				}
			}
			if branch["additionalProperties"] != false || !reflect.DeepEqual(branch["required"], kinds[kind]) || len(fields) != fieldCount {
				t.Errorf("Unexpected %s ink schema %v", kind, branch)
			}
			for _, name := range kinds[kind] {
				if name == "kind" || name == "castId" {
					continue
				}
				color := fields[name.(string)].(object)
				if color["type"] != "string" || color["pattern"] != "^#[0-9a-fA-F]{6}$" || color["nullable"] == true {
					t.Errorf("Invalid %s ink color %s: %v", kind, name, color)
				}
			}
			if branch["nullable"] == true {
				nullable++
			}
			delete(kinds, kind)
		}
		if len(kinds) != 0 || (union["nullable"] == true) != patch || (patch && nullable != 1) || (!patch && nullable != 0) {
			t.Errorf("Only updates accept null alongside the ink kinds, got %v", union)
		}
	}
}

func TestStudioSpriteHitContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioSpriteHits"].(object)["type"] != "boolean" {
		t.Fatal("Missing sprite hit capability")
	}
	saved := properties("StudioSprite")["matte"].(object)
	patch := properties("StudioSpriteChanges")["matte"].(object)
	if saved["type"] != "boolean" || saved["default"] != false || saved["nullable"] == true ||
		slices.Contains(schemas["StudioSprite"].(object)["required"].([]any), any("matte")) ||
		patch["type"] != "boolean" || patch["default"] != nil || patch["nullable"] == true {
		t.Fatal("New sprites default to box tests. Updates must preserve an omitted matte setting.")
	}
	hit := schemas["StudioSpriteHit"].(object)
	fields := properties("StudioSpriteHit")
	required := []any{"firstId", "secondId", "intersects", "within", "matte"}
	if hit["additionalProperties"] != false || !reflect.DeepEqual(hit["required"], required) || len(fields) != len(required) {
		t.Fatal("Expected a complete, strict hit sample", hit)
	}
	for _, key := range []string{"firstId", "secondId"} {
		if fields[key].(object)["format"] != "uuid" {
			t.Errorf("%s must be a sprite UUID", key)
		}
	}
	for _, key := range []string{"intersects", "within", "matte"} {
		if fields[key].(object)["type"] != "boolean" {
			t.Errorf("%s must be a boolean", key)
		}
	}
	hits := schemas["StudioSpriteHits"].(object)
	if hits["type"] != "array" || hits["maxItems"] != float64(32) || hits["uniqueItems"] != true ||
		hits["items"].(object)["$ref"] != "#/components/schemas/StudioSpriteHit" {
		t.Fatal("Sprite hit samples must be bounded and unique")
	}
	trace := properties("StudioBehaviorRunProjection")["trace"].(object)["items"].(object)
	for _, row := range []object{trace, schemas["StudioBehaviorTrialInput"].(object), schemas["StudioBehaviorTrialSuccess"].(object)} {
		if row["properties"].(object)["spriteHits"].(object)["$ref"] != "#/components/schemas/StudioSpriteHits" ||
			slices.Contains(row["required"].([]any), any("spriteHits")) {
			t.Error("Trace, trial input and trial result should share optional ordered hit samples")
		}
	}
}

func TestStudioSpriteMotionContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	if schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioSpriteMotion"].(object)["type"] != "boolean" {
		t.Error("missing sprite motion capability")
	}
	if schemas["StudioSpriteGeometrySamples"].(object)["maxItems"] != float64(17) {
		t.Error("geometry samples must accommodate 16 bound sprites and the event sprite")
	}
	for _, name := range []string{"StudioBehaviorTrialInput", "StudioBehaviorTrialSuccess"} {
		if schemas[name].(object)["properties"].(object)["spriteGeometry"].(object)["$ref"] != "#/components/schemas/StudioSpriteGeometrySamples" {
			t.Errorf("%s missing sprite geometry", name)
		}
	}
	geometry := schemas["StudioSpriteGeometry"].(object)["properties"].(object)
	for _, field := range []string{"x", "y", "left", "right", "top", "bottom"} {
		if geometry[field].(object)["minimum"] != float64(-1000000) || geometry[field].(object)["maximum"] != float64(1000000) {
			t.Errorf("%s must be bounded in Stage pixels", field)
		}
	}
	projection := schemas["StudioBehaviorRunProjection"].(object)["properties"].(object)
	trace := projection["trace"].(object)["items"].(object)["properties"].(object)
	if projection["spritePosition"] == nil || trace["spriteGeometry"].(object)["$ref"] != "#/components/schemas/StudioSpriteGeometrySamples" {
		t.Error("expected position overrides and trace geometry")
	}
}

func TestStudioTimerContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	for _, key := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		fields := schemas[key].(object)["properties"].(object)
		for _, kind := range []string{"timer", "spriteTimer", "timeOut"} {
			if !slices.Contains(fields["kind"].(object)["enum"].([]any), any(kind)) {
				t.Errorf("%s missing %s", key, kind)
			}
		}
		for _, field := range []string{"timerName", "handler", "instance", "periodMs", "iteration", "dueTick", "persistent", "repeating", "activity"} {
			if fields[field] == nil {
				t.Errorf("%s missing %s", key, field)
			}
		}
	}
	if schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)["studioTimers"].(object)["type"] != "boolean" || schemas["StudioTimerPeriod"].(object)["maximum"] != float64(86400000) {
		t.Error("timer support and millisecond bounds must be discoverable")
	}
	flags := schemas["StudioAuthoringCapabilities"].(object)
	if flags["properties"].(object)["studioTimerObjects"].(object)["type"] != "boolean" || slices.Contains(flags["required"].([]any), any("studioTimerObjects")) {
		t.Error("timer objects require a distinct optional capability")
	}
	for _, key := range []string{"StudioTimerSnapshot", "StudioTrialTimerSnapshot"} {
		snapshot := schemas[key].(object)
		props := snapshot["properties"].(object)
		if props["handler"].(object)["maxLength"] != float64(80) || props["instance"].(object)["maxLength"] != float64(200) || snapshot["not"] == nil {
			t.Errorf("%s must bound handler and instance names and exclude mixed targets", key)
		}
	}
	for _, key := range []string{"StudioBehaviorTrialInput", "StudioBehaviorTrialSuccess"} {
		fields := schemas[key].(object)["properties"].(object)
		if fields["timers"].(object)["$ref"] != "#/components/schemas/StudioTrialTimers" {
			t.Errorf("%s must support a trial timer list", key)
		}
	}
	projection := schemas["StudioBehaviorRunProjection"].(object)["properties"].(object)
	trace := projection["trace"].(object)["items"].(object)["properties"].(object)
	for _, list := range []object{projection["timers"].(object), trace["timers"].(object), schemas["StudioTrialTimers"].(object)} {
		if list["maxItems"] != float64(128) {
			t.Error("active and captured timer lists must respect the same capacity")
		}
	}
}

func TestStudioLingoTimeoutContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if props("StudioAuthoringCapabilities")["studioLingoTimeouts"].(object)["type"] != "boolean" ||
		slices.Contains(schemas["StudioAuthoringCapabilities"].(object)["required"].([]any), any("studioLingoTimeouts")) {
		t.Fatal("Missing optional timeout capability")
	}
	live := props("StudioBehaviorRunProjection")
	trace := live["trace"].(object)["items"].(object)["properties"].(object)
	for _, sample := range []object{live, trace, props("StudioBehaviorTrialInput"), props("StudioBehaviorTrialSuccess")} {
		if sample["timeoutState"].(object)["$ref"] != "#/components/schemas/StudioTimeoutState" {
			t.Error("Live runs, trace rows and trials must share one timeout state schema")
		}
	}
	keys := []any{"timeoutLength", "timeoutLapsed", "timeoutMouse", "timeoutKeyDown", "timeoutPlay", "timeoutScript", "pauseState"}
	state := schemas["StudioTimeoutState"].(object)
	if state["additionalProperties"] != false || !reflect.DeepEqual(state["required"], keys) {
		t.Fatal("A supplied timeout state must be complete")
	}
	fields := props("StudioTimeoutState")
	for key, min := range map[string]float64{"timeoutLength": 1, "timeoutLapsed": 0} {
		field := fields[key].(object)
		if field["type"] != "integer" || field["minimum"] != min || field["maximum"] != float64(5184000) {
			t.Errorf("%s must use bounded 60 Hz ticks", key)
		}
	}
	for _, key := range []string{"timeoutMouse", "timeoutKeyDown", "timeoutPlay", "pauseState"} {
		if fields[key].(object)["type"] != "boolean" {
			t.Errorf("%s must be a boolean", key)
		}
	}
	if name := fields["timeoutScript"].(object); name["minLength"] != nil || name["maxLength"] != float64(80) {
		t.Error("timeoutScript must accept an empty or bounded name")
	}
	effects := studioTrialEffectsByKind(schemas)
	if !reflect.DeepEqual(schemas["StudioTimeoutActivity"].(object)["enum"], []any{"both", "keyboard", "pointer", "none"}) ||
		!reflect.DeepEqual(effects["setTimeout"]["not"].(object)["properties"].(object)["activity"].(object)["enum"], []any{"none"}) {
		t.Error("Only the two reset flags can select neither input")
	}
	set := effects["setTimeoutProperty"]
	rules := set["anyOf"].([]any)
	if !reflect.DeepEqual(set["properties"].(object)["property"].(object)["enum"], keys) || len(rules) != len(keys) {
		t.Fatal("Each property needs a matching trial assignment")
	}
	for i, rule := range rules {
		pair := rule.(object)["properties"].(object)
		if !reflect.DeepEqual(pair["property"].(object)["enum"], []any{keys[i]}) ||
			!reflect.DeepEqual(pair["value"], fields[keys[i].(string)]) {
			t.Errorf("Unexpected trial assignment for %s", keys[i])
		}
	}
}

func TestStudioBehaviorTrialOutputSchema(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	for _, name := range []string{"studioMessageOutput", "studioShowVariables"} {
		if props("StudioAuthoringCapabilities")[name].(object)["type"] != "boolean" || slices.Contains(schemas["StudioAuthoringCapabilities"].(object)["required"].([]any), any(name)) {
			t.Errorf("expected optional %s capability", name)
		}
	}
	success := props("StudioBehaviorTrialSuccess")
	output := success["output"].(object)
	if output["maxItems"] != float64(64) || output["items"].(object)["$ref"] != "#/components/schemas/StudioBehaviorTrialOutput" ||
		props("StudioBehaviorTrialOutput")["text"].(object)["maxLength"] != float64(1024) ||
		!reflect.DeepEqual(success["outputTruncated"].(object)["enum"], []any{true}) {
		t.Fatal("expected bounded, positioned trial output with a truncation flag")
	}
	for _, name := range []string{"StudioBehaviorTrialInput", "StudioBehaviorTrialFailure", "StudioBehaviorRunProjection"} {
		if props(name)["output"] != nil || props(name)["outputTruncated"] != nil {
			t.Errorf("%s must omit handler output", name)
		}
	}
}

func TestStudioScriptTraceSettingsAndOutput(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(schema object) object { return schema["properties"].(object) }
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	if props(capabilities)["studioScriptTrace"].(object)["type"] != "boolean" || slices.Contains(capabilities["required"].([]any), "studioScriptTrace") {
		t.Error("Expected an optional script tracing capability")
	}
	settings := schemas["StudioScriptTraceSettings"].(object)
	if !reflect.DeepEqual(settings["required"], []any{"trace", "traceLoad", "traceLogFile"}) || settings["additionalProperties"] != false ||
		props(settings)["trace"].(object)["type"] != "boolean" || !reflect.DeepEqual(props(settings)["traceLoad"].(object)["enum"], []any{float64(0), float64(1), float64(2)}) {
		t.Errorf("Expected a complete set of trace settings: %v", settings)
	}
	run := schemas["StudioBehaviorRunProjection"].(object)
	row := props(run)["trace"].(object)["items"].(object)
	success := schemas["StudioBehaviorTrialSuccess"].(object)
	for name, schema := range map[string]object{"run": run, "trace row": row, "trial input": schemas["StudioBehaviorTrialInput"].(object), "trial result": success} {
		if !reflect.DeepEqual(props(schema)["traceSettings"], ref("StudioScriptTraceSettings")) || slices.Contains(schema["required"].([]any), "traceSettings") {
			t.Errorf("Expected optional trace settings in %s", name)
		}
		if name != "trial result" && (props(schema)["nextTraceSettings"] != nil || props(schema)["output"] != nil || props(schema)["outputTruncated"] != nil) {
			t.Errorf("Trial output or final settings leaked into %s", name)
		}
	}
	if !reflect.DeepEqual(props(success)["nextTraceSettings"], ref("StudioScriptTraceSettings")) || slices.Contains(success["required"].([]any), "nextTraceSettings") {
		t.Error("Expected optional trace settings after trial execution")
	}
	item := schemas["StudioBehaviorTrialOutput"].(object)
	fields := props(item)
	if !reflect.DeepEqual(item["required"], []any{"line", "column", "text"}) || !reflect.DeepEqual(fields["category"].(object)["enum"], []any{"statement"}) ||
		fields["functionName"].(object)["maxLength"] != float64(200) || fields["sourceId"].(object)["maxLength"] != float64(200) {
		t.Errorf("Unexpected trial output metadata: %v", item)
	}
	for minLength, filename := range []object{props(settings)["traceLogFile"].(object), fields["logFile"].(object)} {
		valid := regexp.MustCompile(filename["pattern"].(string))
		if filename["minLength"] != float64(minLength) || filename["maxLength"] != float64(128) ||
			!valid.MatchString("Run.txt") || valid.MatchString("Run\n.txt") || valid.MatchString("Run\x00.txt") {
			t.Errorf("Unexpected trace log name limits: %v", filename)
		}
	}
}

func TestStudioMessagePayloadSchema(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	for _, flag := range []string{"studioMessagePayloads", "studioMessageGroups", "studioMessageArguments", "studioMessageBroadcast", "studioMessagePropagation"} {
		if capabilities["properties"].(object)[flag].(object)["type"] != "boolean" || slices.Contains(capabilities["required"].([]any), any(flag)) {
			t.Errorf("expected optional %s flag", flag)
		}
	}
	tags := map[string]any{}
	for _, variant := range schemas["StudioMessagePayload"].(object)["oneOf"].([]any) {
		props := variant.(object)["properties"].(object)
		tags[props["type"].(object)["enum"].([]any)[0].(string)] = props["value"].(object)["type"]
	}
	if !reflect.DeepEqual(tags, map[string]any{"text": "string", "number": "integer", "decimal": "number", "boolean": "boolean"}) {
		t.Fatalf("unexpected payload tags: %v", tags)
	}
	arguments := schemas["StudioMessageArguments"].(object)
	if arguments["minItems"] != float64(2) || arguments["maxItems"] != float64(16) || arguments["items"].(object)["$ref"] != "#/components/schemas/StudioMessagePayload" {
		t.Fatalf("unexpected argument list schema: %v", arguments)
	}
	for _, name := range []string{"StudioBehaviorTrialInput", "StudioBehaviorTrialSuccess"} {
		if schemas[name].(object)["properties"].(object)["listenerSpriteIds"].(object)["$ref"] != "#/components/schemas/StudioMessageListeners" {
			t.Errorf("%s must support simulated listeners", name)
		}
	}
	check := func(name string, schema object) {
		if schema["properties"].(object)["payload"].(object)["$ref"] != "#/components/schemas/StudioMessagePayload" || slices.Contains(schema["required"].([]any), "payload") {
			t.Errorf("%s must accept optional typed message data", name)
		}
		if schema["properties"].(object)["args"].(object)["$ref"] != "#/components/schemas/StudioMessageArguments" || !reflect.DeepEqual(schema["not"].(object)["required"], []any{"payload", "args"}) {
			t.Errorf("%s must support args and forbid using both forms", name)
		}
	}
	for _, name := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent", "StudioBehaviorMessageTrace"} {
		check(name, schemas[name].(object))
	}
	missing := map[string]bool{"spriteSend": true, "spriteBroadcast": true}
	for kind, variant := range studioTrialEffectsByKind(schemas) {
		if missing[kind] {
			check(kind, variant)
			fields := variant["properties"].(object)
			if kind == "spriteBroadcast" && fields["spriteIds"].(object)["maxItems"] != float64(128) {
				t.Error("broadcast trial effects must respect the delivery limit")
			}
			delete(missing, kind)
		}
	}
	if len(missing) > 0 {
		t.Errorf("missing trial effects %v", missing)
	}
}

func TestStudioInheritanceAndGlobalValues(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	for schema, fields := range map[string][]string{
		"StudioAuthoringCapabilities": {"studioScriptInheritance", "studioGlobals", "studioDecimalState"},
		"StudioBehaviorTrialSuccess":  {"globals", "initialGlobals"},
		"StudioBehaviorRunProjection": {"globals"},
	} {
		spec := schemas[schema].(object)
		for _, field := range fields {
			value := spec["properties"].(object)[field].(object)
			if slices.Contains(spec["required"].([]any), any(field)) {
				t.Errorf("%s.%s must be optional", schema, field)
			}
			if schema == "StudioAuthoringCapabilities" {
				if value["type"] != "boolean" {
					t.Errorf("%s is not a capability flag", field)
				}
			} else if value["$ref"] != "#/components/schemas/StudioBehaviorProperties" {
				t.Errorf("%s.%s must use the typed property representation", schema, field)
			}
		}
	}
}

func TestStudioDecimalStateContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(schema any) object { return schema.(object)["properties"].(object) }
	trial := properties(schemas["StudioBehaviorTrialSuccess"])
	run := properties(schemas["StudioBehaviorRunProjection"])
	instance := properties(run["instanceProperties"].(object)["items"])
	for _, field := range []any{trial["initialProperties"], trial["properties"], trial["initialGlobals"], trial["globals"], run["globals"], instance["values"]} {
		if !reflect.DeepEqual(field, ref("StudioBehaviorProperties")) {
			t.Error("Run and trial decimal state must share the same property schema", field)
		}
	}
	values := schemas["StudioBehaviorProperties"].(object)
	if !reflect.DeepEqual(values["additionalProperties"], ref("StudioBehaviorPropertyValue")) {
		t.Fatal("Missing typed property values")
	}
	variants := schemas["StudioBehaviorPropertyValue"].(object)["oneOf"].([]any)
	if !slices.ContainsFunc(variants, func(value any) bool { return reflect.DeepEqual(value, object{"type": "number"}) }) {
		t.Error("Decimal state must accept fractional JSON numbers")
	}
}

func TestStudioSharedScriptsAreDefinitionsOnly(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	if capabilities["properties"].(object)["studioSharedScripts"].(object)["type"] != "boolean" ||
		slices.Contains(capabilities["required"].([]any), "studioSharedScripts") {
		t.Fatal("expected optional shared script capability")
	}
	for _, value := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		fields := value.(object)["properties"].(object)
		if fields["type"].(object)["enum"].([]any)[0] == "behavior.definition.upsert" {
			if !reflect.DeepEqual(fields["scope"].(object)["enum"], []any{"sprite", "frame", "movie", "scene", "cast", "module", "parent"}) ||
				!reflect.DeepEqual(studioBehaviorScope()["enum"], []string{"sprite", "frame", "movie", "scene", "cast"}) {
				t.Fatal("helpers must be saved independently of handler scopes")
			}
			return
		}
	}
	t.Fatal("missing Studio definition authoring action")
}

func TestStudioFunctionsExposeFlatTypedProperties(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	for _, name := range []string{"studioFunctions", "studioLingoBranches", "studioLingoLoops", "studioListCommands", "studioPropertyLists"} {
		if capabilities["properties"].(object)[name].(object)["type"] != "boolean" ||
			slices.Contains(capabilities["required"].([]any), any(name)) {
			t.Fatalf("%s must be discoverable and optional on older browsers", name)
		}
	}
	variants := schemas["StudioBehaviorPropertyValue"].(object)["oneOf"].([]any)
	ordered := variants[5].(object)
	if !reflect.DeepEqual(ordered["required"], []any{"sorted"}) || ordered["additionalProperties"] != false ||
		!reflect.DeepEqual(ordered["properties"], object{"sorted": variants[3]}) {
		t.Fatal("The sort command must wrap exactly one list with the same limits and element types", ordered)
	}
	for _, spec := range []struct {
		shape         object
		member, limit string
	}{
		{variants[3].(object), "items", "maxItems"},
		{variants[4].(object), "additionalProperties", "maxProperties"},
	} {
		if spec.shape[spec.limit] != float64(64) ||
			spec.shape[spec.member].(object)["$ref"] != "#/components/schemas/StudioBehaviorScalar" {
			t.Fatal("Studio collections hold at most 64 scalars", spec.shape)
		}
		var types []string
		for _, option := range spec.shape["anyOf"].([]any) {
			types = append(types, option.(object)[spec.member].(object)["type"].(string))
		}
		if !slices.Equal(types, []string{"string", "number", "boolean"}) {
			t.Fatal("collection members must share a scalar type", types)
		}
	}
}

func TestStudioNestedListSchemas(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	variants := schemas["StudioBehaviorPropertyValue"].(object)["oneOf"].([]any)
	for _, spec := range []struct {
		kind, name string
		fields     []any
	}{
		{"list", "StudioMixedList", []any{"item"}},
		{"propList", "StudioPropertyList", []any{"key", "item"}},
	} {
		if !slices.ContainsFunc(variants, func(v any) bool { return reflect.DeepEqual(v, ref(spec.name)) }) {
			t.Fatalf("Missing property value %s", spec.name)
		}
		props := schemas[spec.name].(object)["properties"].(object)
		entries := props["entries"].(object)
		entry := entries["items"].(object)
		fields := entry["properties"].(object)
		if !reflect.DeepEqual(props["kind"].(object)["enum"], []any{spec.kind}) ||
			props["ordered"].(object)["type"] != "boolean" || entries["maxItems"] != float64(64) ||
			entry["additionalProperties"] != false || !reflect.DeepEqual(entry["required"], spec.fields) ||
			!reflect.DeepEqual(fields["item"], ref("StudioListItem")) ||
			(spec.kind == "propList" && !reflect.DeepEqual(fields["key"], ref("StudioListKey"))) {
			t.Fatalf("Incorrect %s schema: %v", spec.name, props)
		}
	}
	values := map[string]any{}
	for _, v := range schemas["StudioListItem"].(object)["oneOf"].([]any) {
		fields := v.(object)["properties"].(object)
		tag := fields["type"].(object)["enum"].([]any)[0].(string)
		values[tag] = fields["value"]
	}
	if !reflect.DeepEqual(values["list"], ref("StudioMixedList")) ||
		!reflect.DeepEqual(values["propList"], ref("StudioPropertyList")) {
		t.Errorf("Nested entries must use the same list schemas as top-level properties: %v", values)
	}
	if !reflect.DeepEqual(values["date"], ref("StudioDate")) {
		t.Error("Expected tagged calendar dates in nested lists", values["date"])
	}
}

func TestStudioHighlightAdvertisesAnOptionalRuntimeProjection(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	capabilities := schemas["StudioAuthoringCapabilities"].(map[string]any)["properties"].(map[string]any)
	if capabilities["spriteHighlights"].(map[string]any)["type"] != "boolean" {
		t.Fatal("Studio highlight support must be discoverable")
	}
	projection := schemas["StudioBehaviorRunProjection"].(map[string]any)
	if slices.Contains(projection["required"].([]any), "spriteHighlights") {
		t.Fatal("Runs without an active highlight may omit the projection")
	}
	outlines := projection["properties"].(map[string]any)["spriteHighlights"].(map[string]any)
	if outlines["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioSpriteHighlight" {
		t.Fatal("Expected a typed highlight projection")
	}
	record := schemas["StudioSpriteHighlight"].(map[string]any)
	if !reflect.DeepEqual(record["required"], []any{"spriteId", "spanId", "instanceId", "color", "untilTick"}) {
		t.Fatal("Expected outline scope, source, color, and expiry", record)
	}
}

func TestStudioPlayerPackagePreparationContract(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	paths := doc["paths"].(map[string]any)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	prepare := paths[studioPlayerPreparePath].(map[string]any)["post"].(map[string]any)
	request := prepare["requestBody"].(map[string]any)
	input := request["content"].(map[string]any)["application/json"].(map[string]any)["schema"].(map[string]any)
	if request["required"] != true || input["$ref"] != "#/components/schemas/StudioPlayerPackageInput" || prepare["responses"].(map[string]any)["428"] == nil {
		t.Fatal("Player preparation must require the revisioned input and document the missing version response", prepare)
	}
	for name, required := range map[string][]any{
		"StudioPlayerPackageInput":    {"baseVersion", "selection", "options"},
		"StudioPlayerSelection":       {"sceneIds", "explainStepIds", "controlIds"},
		"StudioPlayerRunOptions":      {"seed", "durationSeconds"},
		"StudioPreparedPlayerPackage": {"id", "diagramId", "baseVersion", "archiveBytes", "runtimeId"},
	} {
		schema := schemas[name].(map[string]any)
		if schema["additionalProperties"] != false || !reflect.DeepEqual(schema["required"], required) {
			t.Fatal("unexpected Player preparation schema", name, schema)
		}
	}
	selection := schemas["StudioPlayerSelection"].(map[string]any)["properties"].(map[string]any)
	if selection["scenarioIds"] == nil {
		t.Fatal("Player preparation must expose selection of model scenarios for Free play")
	}
	if selection["nodeIds"] == nil || selection["edgeIds"] == nil {
		t.Fatal("Player preparation must expose explicit Chart object selection")
	}
	for field, value := range selection {
		array := value.(map[string]any)
		id := array["items"].(map[string]any)
		if field == "physicsScenarioIds" {
			if array["uniqueItems"] != true || array["maxItems"] != float64(64) || id["format"] != "uuid" {
				t.Fatal("Player publishes a bounded selection of saved physics scenario UUIDs", array)
			}
			continue
		}
		maxLength := float64(200)
		if field == "scenarioIds" {
			maxLength = 300
		}
		if array["uniqueItems"] != true || id["type"] != "string" || id["minLength"] != float64(1) || id["maxLength"] != maxLength || id["format"] != nil {
			t.Fatal("Player selection must use unique saved IDs, including imported aliases", array)
		}
	}
	options := schemas["StudioPlayerRunOptions"].(map[string]any)["properties"].(map[string]any)
	if options["physicsScenarioId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("Player can select a saved default physics scenario", options)
	}
	duration := options["durationSeconds"].(map[string]any)
	if duration["minimum"] != float64(0) || duration["exclusiveMinimum"] != true || duration["maximum"] != float64(315360000) {
		t.Fatal("Player duration must be positive and bounded", duration)
	}
	starts := options["start"].(map[string]any)["oneOf"].([]any)
	for i, key := range []string{"markerId", "sceneId"} {
		start := starts[i].(map[string]any)
		id := start["properties"].(map[string]any)[key].(map[string]any)
		if start["additionalProperties"] != false || id["maxLength"] != float64(200) || id["format"] != nil {
			t.Fatal("Player starts must take exactly one position or marker and permit saved aliases", start)
		}
	}
	summary := schemas["StudioPreparedPlayerPackage"].(map[string]any)["properties"].(map[string]any)
	if len(summary) != 5 || summary["id"].(map[string]any)["format"] != "uuid" || summary["diagramId"].(map[string]any)["format"] != "uuid" ||
		summary["archiveBytes"].(map[string]any)["minimum"] != float64(1) || summary["runtimeId"].(map[string]any)["pattern"] != "^[0-9a-f]{64}$" {
		t.Fatal("Player preparation returns the same five metadata fields for REST and MCP", summary)
	}
	studio := schemas["StudioDocument"].(map[string]any)
	if studio["properties"].(map[string]any)["preparedPlayerPackage"].(map[string]any)["$ref"] != "#/components/schemas/StudioPreparedPlayerPackage" ||
		!reflect.DeepEqual(studio["required"], []any{"diagramId", "baseVersion", "project", "definitions", "capabilities"}) {
		t.Fatal("Studio inspection must expose the prepared package summary only when present", studio)
	}
}

func TestStudioImageBatchContract(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	paths := doc["paths"].(map[string]any)
	data := schemas["StudioImageData"].(map[string]any)
	if data["format"] != "byte" || data["minLength"] != float64(4) || data["maxLength"] != float64(2796204) {
		t.Fatal("Studio images must use bounded standard base64", data)
	}
	pattern := regexp.MustCompile(data["pattern"].(string))
	for _, encoded := range []string{"Zg==", "Zm8=", "Zm9v", "+/8="} {
		if !pattern.MatchString(encoded) {
			t.Errorf("canonical standard base64 rejected: %q", encoded)
		}
	}
	for _, malformed := range []string{"Zg", "Zh==", "Zm9=", "-_8=", "Zm8=\n", "data:image/png;base64,Zm9v"} {
		if pattern.MatchString(malformed) {
			t.Errorf("noncanonical base64 matched: %q", malformed)
		}
	}

	actions := map[string][]any{
		"cast.image.import":  {"type", "castId", "name", "data"},
		"cast.image.replace": {"type", "castId", "data"},
	}
	for _, raw := range schemas["StudioAction"].(map[string]any)["oneOf"].([]any) {
		action := raw.(map[string]any)
		fields := action["properties"].(map[string]any)
		kind := fields["type"].(map[string]any)["enum"].([]any)[0].(string)
		if required, ok := actions[kind]; ok {
			if action["additionalProperties"] != false || !reflect.DeepEqual(action["required"], required) || len(fields) != len(required) ||
				fields["castId"].(map[string]any)["format"] != "uuid" || fields["data"].(map[string]any)["$ref"] != "#/components/schemas/StudioImageData" {
				t.Fatal("Studio image action must use the exact fields and shared image schema", action)
			}
			delete(actions, kind)
		}
	}
	if len(actions) != 0 {
		t.Fatal("Studio image authoring actions missing", actions)
	}

	results := schemas["StudioCommandResult"].(map[string]any)["properties"].(map[string]any)["results"].(map[string]any)["items"].(map[string]any)
	assetID := results["properties"].(map[string]any)["assetId"].(map[string]any)
	if assetID["format"] != "uuid" || !reflect.DeepEqual(results["required"], []any{"type", "id"}) {
		t.Fatal("Studio batch results must retain their stable ID and optionally identify the stored asset", results)
	}
	for _, path := range []string{studioPath + "/commands", studioPath + "/commands/validate"} {
		responses := paths[path].(map[string]any)["post"].(map[string]any)["responses"].(map[string]any)
		limit := responses["413"].(map[string]any)
		if !strings.Contains(limit["description"].(string), "project media budget") || responses["422"] == nil {
			t.Fatal("Studio image size and validation errors must be documented at both endpoints", path)
		}
	}
}

func TestStudioBitmapConversionContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	capabilities := schemas["StudioAuthoringCapabilities"].(object)["properties"].(object)
	if capabilities["studioBitmapConversion"].(object)["type"] != "boolean" ||
		!slices.Contains(capabilities["authoringActions"].(object)["items"].(object)["enum"].([]any), "cast.image.convert") {
		t.Fatal("Missing bitmap conversion discovery")
	}
	for _, raw := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		action := raw.(object)
		fields := action["properties"].(object)
		if fields["type"].(object)["enum"].([]any)[0] != "cast.image.convert" {
			continue
		}
		if action["additionalProperties"] != false || len(fields) != 8 ||
			!reflect.DeepEqual(action["required"], []any{"type", "castId", "name", "depth", "dither", "trimWhite"}) ||
			fields["castId"].(object)["format"] != "uuid" || fields["name"].(object)["minLength"] != float64(1) ||
			fields["dither"].(object)["type"] != "boolean" || fields["trimWhite"].(object)["type"] != "boolean" {
			t.Fatal("Missing copy ID, name or bitmap conversion settings", action)
		}
		if fields["sourceCastId"].(object)["format"] != "uuid" || fields["data"].(object)["$ref"] != "#/components/schemas/StudioImageData" ||
			!reflect.DeepEqual(action["oneOf"], []any{object{"required": []any{"sourceCastId"}}, object{"required": []any{"data"}}}) {
			t.Error("Choose exactly one Cast image UUID or an image upload", action)
		}
		depths := fields["depth"].(object)["oneOf"].([]any)
		if len(depths) != 2 || depths[0].(object)["type"] != "integer" ||
			!reflect.DeepEqual(depths[0].(object)["enum"], []any{float64(1), float64(2), float64(4), float64(8)}) ||
			depths[1].(object)["type"] != "string" || !reflect.DeepEqual(depths[1].(object)["enum"], []any{"rgba"}) {
			t.Error("Expected one PNG bit depth or full color", depths)
		}
		blocked := action["not"].(object)["properties"].(object)
		if !reflect.DeepEqual(blocked["depth"], depths[1]) || !reflect.DeepEqual(blocked["dither"].(object)["enum"], []any{true}) {
			t.Error("Full-color conversion cannot dither", blocked)
		}
		return
	}
	t.Fatal("Missing bitmap conversion action")
}

func TestStudioIndexedPNGContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(schema any) object { return schema.(object)["properties"].(object) }
	capabilities := props(schemas["StudioAuthoringCapabilities"])
	if capabilities["studioIndexedPng"].(object)["type"] != "boolean" ||
		!slices.Contains(capabilities["authoringActions"].(object)["items"].(object)["enum"].([]any), "cast.image.palette") {
		t.Fatal("Missing capability or action for indexed PNGs")
	}
	asset := false
	for _, raw := range props(schemas["StudioCastMember"])["content"].(object)["oneOf"].([]any) {
		fields := props(raw)
		if fields["kind"].(object)["enum"].([]any)[0] != "asset" {
			if fields["paletteIndices"] != nil {
				t.Error("Only image members can map palette indices")
			}
			continue
		}
		asset = true
		slots := fields["paletteIndices"].(object)
		entry := slots["items"].(object)
		if slices.Contains(raw.(object)["required"].([]any), "paletteIndices") || slots["type"] != "array" ||
			slots["minItems"] != float64(1) || slots["maxItems"] != float64(256) || slots["uniqueItems"] == true ||
			entry["type"] != "integer" || entry["minimum"] != float64(0) || entry["maximum"] != float64(255) {
			t.Error("Expected one optional mapping of up to 256 repeatable byte values", slots)
		}
	}
	found := false
	for _, raw := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		fields := props(raw)
		if fields["type"].(object)["enum"].([]any)[0] != "cast.image.palette" {
			continue
		}
		found = true
		if raw.(object)["additionalProperties"] != false || !reflect.DeepEqual(raw.(object)["required"], []any{"type", "castId", "choice"}) ||
			fields["castId"].(object)["format"] != "uuid" || fields["choice"].(object)["$ref"] != "#/components/schemas/StudioImagePaletteChoice" {
			t.Error("Expected a complete palette choice for one image", raw)
		}
	}
	if !asset || !found {
		t.Fatal("Missing indexed image schema or palette action")
	}
	modes := map[string][]any{
		"original": {"mode"}, "index": {"mode"}, "nearest": {"mode"},
		"import": {"mode", "paletteId", "name", "useAsMovie"},
	}
	for _, raw := range schemas["StudioImagePaletteChoice"].(object)["oneOf"].([]any) {
		fields := props(raw)
		mode := fields["mode"].(object)["enum"].([]any)[0].(string)
		if raw.(object)["additionalProperties"] != false || !reflect.DeepEqual(raw.(object)["required"], modes[mode]) || len(fields) != len(modes[mode]) {
			t.Fatal("Invalid palette choice variant", raw)
		}
		if mode == "import" && (fields["paletteId"].(object)["format"] != "uuid" ||
			fields["name"].(object)["minLength"] != float64(1) || fields["useAsMovie"].(object)["type"] != "boolean") {
			t.Error("Palette import needs a new ID, a name and a movie palette decision", fields)
		}
		delete(modes, mode)
	}
	if len(modes) != 0 {
		t.Error("Missing palette choices", modes)
	}
}

func TestStudioRunReplacementTokensAndStartChoices(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	contract := schemas["StudioRunInput"].(map[string]any)
	fields := contract["properties"].(map[string]any)
	if contract["additionalProperties"] != false ||
		!reflect.DeepEqual(contract["required"], []any{"baseVersion"}) ||
		fields["replacePreview"].(map[string]any)["$ref"] != "#/components/schemas/StudioPreviewReplacement" ||
		fields["replaceReady"].(map[string]any)["$ref"] != "#/components/schemas/StudioReadyReplacement" ||
		len(fields["start"].(map[string]any)["oneOf"].([]any)) != 2 {
		t.Fatal("Studio run requests must remain strict and preserve the ordinary start choices", contract)
	}
	branches := contract["oneOf"].([]any)
	if len(branches) != 3 {
		t.Fatal("Studio run requests need separate ordinary, preview and Ready constraints", branches)
	}
	ordinary := branches[0].(map[string]any)
	replacement := branches[1].(map[string]any)
	ready := branches[2].(map[string]any)
	readyFields := ready["properties"].(map[string]any)
	if !reflect.DeepEqual(ordinary["not"].(map[string]any)["anyOf"], []any{
		map[string]any{"required": []any{"replacePreview"}}, map[string]any{"required": []any{"replaceReady"}},
	}) ||
		!reflect.DeepEqual(replacement["required"], []any{"replacePreview", "start"}) ||
		!reflect.DeepEqual(replacement["not"].(map[string]any)["required"], []any{"replaceReady"}) ||
		replacement["properties"].(map[string]any)["start"].(map[string]any)["$ref"] != "#/components/schemas/StudioPosition" {
		t.Fatal("only a preview replacement must require an exact scene and frame", branches)
	}
	if ready["additionalProperties"] != false ||
		!reflect.DeepEqual(ready["required"], []any{"baseVersion", "replaceReady"}) ||
		len(readyFields) != 3 || !reflect.DeepEqual(readyFields["start"], fields["start"]) {
		t.Fatal("a Ready replacement supports all starts and retains its previous run options", ready)
	}
	position := schemas["StudioPosition"].(map[string]any)
	if position["additionalProperties"] != false ||
		!reflect.DeepEqual(position["required"], []any{"sceneId", "frame"}) {
		t.Fatal("a replacement start must be a strict scene and frame without marker fields", position)
	}
	preview := schemas["StudioPreviewReplacement"].(map[string]any)
	previewFields := preview["properties"].(map[string]any)
	snapshot := previewFields["snapshotId"].(map[string]any)
	if preview["additionalProperties"] != false ||
		!reflect.DeepEqual(preview["required"], []any{"runId", "snapshotId"}) ||
		previewFields["runId"].(map[string]any)["format"] != "uuid" ||
		snapshot["type"] != "integer" || snapshot["minimum"] != float64(0) ||
		snapshot["maximum"] != float64(9007199254740991) {
		t.Fatal("a preview replacement must identify one exact published run snapshot", preview)
	}
	readyToken := schemas["StudioReadyReplacement"].(map[string]any)
	tokenProperties := readyToken["properties"].(map[string]any)
	if readyToken["additionalProperties"] != false ||
		!reflect.DeepEqual(readyToken["required"], []any{"runId", "snapshotId", "resetRevision"}) ||
		tokenProperties["runId"].(map[string]any)["format"] != "uuid" ||
		tokenProperties["resetRevision"].(map[string]any)["minimum"] != float64(0) {
		t.Fatal("a Ready replacement identifies the exact run, snapshot and reset generation", readyToken)
	}
	capabilities := schemas["StudioAuthoringCapabilities"].(map[string]any)
	for _, capability := range []string{"replacePreview", "replaceReady"} {
		if capabilities["properties"].(map[string]any)[capability].(map[string]any)["type"] != "boolean" ||
			slices.Contains(capabilities["required"].([]any), any(capability)) {
			t.Fatal("older Studio browsers may omit replacement capabilities", capability, capabilities)
		}
	}
	op := doc["paths"].(map[string]any)[studioPath+"/runs"].(map[string]any)["post"].(map[string]any)
	description := op["description"].(string)
	for _, phrase := range []string{"state.preview.position", "returns 409", "rechecks Read + write", "paused at tick zero", "replaceReady:{runId,snapshotId,resetRevision}", "same retained operation ID through HTTP or MCP"} {
		if !strings.Contains(description, phrase) {
			t.Fatalf("Studio run creation description omitted %q", phrase)
		}
	}
}

func TestStudioPhysicsContractDistinguishesBodyTypesAndFixedStepRunCommands(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	scenario := schemas["StudioPhysicsScenario"].(map[string]any)
	initialBodies := scenario["properties"].(map[string]any)["initialBodyIds"].(map[string]any)
	if scenario["additionalProperties"] != false || !reflect.DeepEqual(scenario["required"], []any{"id", "name", "initialBodyIds"}) ||
		initialBodies["uniqueItems"] != true || initialBodies["maxItems"] != float64(64) ||
		initialBodies["items"].(map[string]any)["format"] != "uuid" || initialBodies["minItems"] != nil {
		t.Fatal("physics scenarios must allow an empty set of distinct saved bodies", scenario)
	}
	for _, key := range []string{"StudioRunInput", "StudioRun"} {
		fields := schemas[key].(map[string]any)["properties"].(map[string]any)
		if fields["physicsScenarioId"].(map[string]any)["format"] != "uuid" || fields["scenarioId"] == nil {
			t.Fatal("Studio run contracts must keep model and physics scenario selections independent", fields)
		}
	}
	changes := schemas["StudioPhysicsBodyChanges"].(map[string]any)["properties"].(map[string]any)
	pose := schemas["StudioBodyPoseChanges"].(map[string]any)
	poseFields := pose["properties"].(map[string]any)
	if changes["pose"].(map[string]any)["$ref"] != "#/components/schemas/StudioBodyPoseChanges" ||
		pose["additionalProperties"] != false || pose["required"] != nil || pose["minProperties"] != float64(1) || len(poseFields) != 3 {
		t.Fatal("body pose changes must accept a strict nonempty partial pose", pose)
	}
	for _, key := range []string{"xM", "yM", "rotationRad"} {
		field := poseFields[key].(map[string]any)
		if field["type"] != "number" || field["minimum"] != float64(-10000) || field["maximum"] != float64(10000) {
			t.Fatal("body pose changes must use the saved pose bounds", key, field)
		}
	}
	body := schemas["StudioPhysicsBody"].(map[string]any)["oneOf"].([]any)
	if len(body) != 3 {
		t.Fatal("expected dynamic, static and kinematic body schemas", body)
	}
	types := map[string]bool{}
	for _, raw := range body {
		props := raw.(map[string]any)["properties"].(map[string]any)
		kind := props["type"].(map[string]any)["enum"].([]any)[0].(string)
		types[kind] = true
		if (props["velocity"] != nil) != (kind != "static") ||
			(props["massKg"] != nil) != (kind == "dynamic") ||
			len(props["collider"].(map[string]any)["oneOf"].([]any)) != 2 {
			t.Fatal("physics body must expose the fields allowed for its type", props)
		}
	}
	if !types["dynamic"] || !types["static"] || !types["kinematic"] {
		t.Fatal("body type coverage is incomplete", types)
	}
	controls := schemas["StudioRunControl"].(map[string]any)["oneOf"].([]any)
	found := false
	for _, raw := range controls {
		props := raw.(map[string]any)["properties"].(map[string]any)
		if props["kind"].(map[string]any)["enum"].([]any)[0] == "physics-command" {
			found = props["command"].(map[string]any)["$ref"] == "#/components/schemas/StudioPhysicsCommand"
		}
	}
	if !found {
		t.Fatal("missing bounded physics run command")
	}
	projection := schemas["StudioPhysicsRunProjection"].(map[string]any)["properties"].(map[string]any)
	for _, key := range []string{"contacts", "commands"} {
		if projection[key].(map[string]any)["maxItems"] != float64(512) {
			t.Fatal("physics journals must be bounded", projection)
		}
	}
	if projection["heldForces"].(map[string]any)["maxItems"] != float64(64) {
		t.Fatal("held forces must be bounded by captured body count", projection)
	}
	run := schemas["StudioRun"].(map[string]any)["properties"].(map[string]any)
	ack := run["acceptedPhysicsTick"].(map[string]any)
	if ack["multipleOf"] != float64(50) || ack["minimum"] != float64(50) {
		t.Fatal("physics acknowledgments must report a fixed solver boundary", ack)
	}
}

func TestStudioScoreSignalCanTargetOnePublishedArrival(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	state := schemas["StudioRunState"].(map[string]any)["properties"].(map[string]any)
	inputs := state["inputs"].(map[string]any)["items"].(map[string]any)["properties"].(map[string]any)
	for index, variants := range [][]any{
		schemas["StudioRunControl"].(map[string]any)["oneOf"].([]any),
		inputs["intent"].(map[string]any)["oneOf"].([]any),
	} {
		found := false
		for _, raw := range variants {
			candidate := raw.(map[string]any)
			fields := candidate["properties"].(map[string]any)
			if !reflect.DeepEqual(fields["kind"].(map[string]any)["enum"], []any{"signal"}) {
				continue
			}
			found = true
			ordinal := fields["arrivalOrdinal"].(map[string]any)
			if candidate["additionalProperties"] != false ||
				!reflect.DeepEqual(candidate["required"], []any{"kind", "signal"}) ||
				ordinal["type"] != "integer" || ordinal["minimum"] != float64(1) ||
				ordinal["maximum"] != float64(9007199254740991) {
				t.Fatal("Score signals must support an optional safe positive arrival ordinal", candidate)
			}
			if index == 0 {
				revision, ok := fields["resetRevision"].(map[string]any)
				if !ok || revision["type"] != "integer" || revision["minimum"] != float64(0) ||
					revision["maximum"] != float64(9007199254740991) ||
					!reflect.DeepEqual(candidate["anyOf"], []any{
						map[string]any{"not": map[string]any{"required": []any{"resetRevision"}}},
						map[string]any{"required": []any{"arrivalOrdinal"}},
					}) {
					t.Fatal("Guarded Score signals must accept a safe nonnegative revision with an ordinal", candidate)
				}
			} else if _, ok := fields["resetRevision"]; ok {
				t.Fatal("The dispatch guard must stay out of executed Score input journals", candidate)
			}
		}
		if !found {
			t.Fatal("Missing Studio Score signal variant", variants)
		}
	}
}

func TestStudioExplainMarkerOrdinalIsOptionalInTheRunJournal(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	state := schemas["StudioRunState"].(map[string]any)["properties"].(map[string]any)
	entry := state["inputs"].(map[string]any)["items"].(map[string]any)
	ordinal, ok := entry["properties"].(map[string]any)["explainMarkerOrdinal"].(map[string]any)
	if !ok || ordinal["type"] != "integer" || ordinal["minimum"] != float64(1) ||
		ordinal["maximum"] != float64(9007199254740991) ||
		!reflect.DeepEqual(entry["required"], []any{"tick", "sequence", "intent"}) {
		t.Fatal("Explain jump journal rows must carry an optional positive safe ordinal", entry)
	}
}

func TestStudioActivationContractSeparatesRequestAndJournal(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(map[string]any)["schemas"].(map[string]any)
	properties := func(schema map[string]any) map[string]any {
		return schema["properties"].(map[string]any)
	}
	findActivation := func(schema map[string]any, kind string) map[string]any {
		t.Helper()
		for _, raw := range schema["oneOf"].([]any) {
			candidate := raw.(map[string]any)
			if properties(candidate)["kind"].(map[string]any)["enum"].([]any)[0] == kind {
				return candidate
			}
		}
		t.Fatal("Activation variant missing", kind, schema)
		return nil
	}
	inputRef := "#/components/schemas/StudioSpriteActivationInput"
	controls := schemas["StudioRunControl"].(map[string]any)
	activity := findActivation(controls, "stage-activity")
	if activity["additionalProperties"] != false || !reflect.DeepEqual(activity["required"], []any{"kind", "input"}) || !reflect.DeepEqual(properties(activity)["input"].(object)["enum"], []any{"pointer", "keyboard"}) {
		t.Fatal("Stage inactivity control must specify pointer or keyboard", activity)
	}
	request := findActivation(controls, "sprite-activate")
	requestFields := properties(request)
	if request["additionalProperties"] != false || len(requestFields) != 2 || !reflect.DeepEqual(request["required"], []any{"kind", "spriteId"}) ||
		requestFields["spriteId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("Sprite activation requests must take only the saved sprite UUID", request)
	}
	state := properties(schemas["StudioRunState"].(map[string]any))
	inputs := state["inputs"].(map[string]any)["items"].(map[string]any)
	scroll := findActivation(controls, "stage-field-scroll")
	if !reflect.DeepEqual(scroll, findActivation(properties(inputs)["intent"].(object), "stage-field-scroll")) ||
		scroll["additionalProperties"] != false ||
		!reflect.DeepEqual(scroll["required"], []any{"kind", "spriteId", "top", "observedRevision", "scrollRevision"}) ||
		properties(scroll)["layout"].(object)["$ref"] != "#/components/schemas/StudioFieldLayout" {
		t.Fatal("Scroll controls and replay must share a guarded offset and optional measured layout", scroll)
	}
	for _, name := range []string{"observedRevision", "scrollRevision"} {
		value := properties(scroll)[name].(object)
		if value["type"] != "integer" || value["minimum"] != float64(0) || value["maximum"] != float64(9007199254740991) {
			t.Fatalf("Expected a nonnegative safe %s", name)
		}
	}
	field := findActivation(controls, "stage-field")
	fieldIntent := findActivation(properties(inputs)["intent"].(map[string]any), "stage-field")
	if !reflect.DeepEqual(field, fieldIntent) || field["additionalProperties"] != false || field["maxProperties"] != float64(6) || properties(field)["text"].(object)["maxLength"] != float64(64) ||
		!reflect.DeepEqual(field["required"], []any{"kind", "spriteId", "action"}) {
		t.Fatal("Text selection and insertion must use the same bounded variants in the journal and the controls", field)
	}
	revision := properties(field)["observedRevision"].(object)
	if revision["type"] != "integer" || revision["minimum"] != float64(0) || revision["maximum"] != float64(9007199254740991) {
		t.Fatal("Observed field revision must be a nonnegative safe integer", revision)
	}
	runs := properties(field)["runs"].(object)
	if properties(schemas["StudioAuthoringCapabilities"].(object))["studioRichPaste"].(object)["type"] != "boolean" ||
		runs["type"] != "array" || runs["minItems"] != float64(1) || runs["maxItems"] != float64(64) ||
		runs["items"].(object)["$ref"] != "#/components/schemas/StudioTextRun" {
		t.Fatal("Rich paste must advertise bounded text runs", runs)
	}
	variants := field["oneOf"].([]any)
	if len(variants) != 4 {
		t.Fatal("Expected range, insertion, guarded cut and rich paste variants", variants)
	}
	for i, want := range []struct{ actions, required []any }{
		{[]any{"focus", "select", "blur", "cut"}, []any{"start", "end"}},
		{[]any{"insert"}, []any{"text", "input"}},
		{[]any{"cut"}, []any{"start", "end", "observedRevision"}},
		{[]any{"insert"}, []any{"text", "input", "runs"}},
	} {
		variant := variants[i].(object)
		if !reflect.DeepEqual(properties(variant)["action"].(object)["enum"], want.actions) ||
			!reflect.DeepEqual(variant["required"], want.required) ||
			(len(want.required) == 2 && variant["maxProperties"] != float64(5)) {
			t.Fatal("Unexpected field action or allowed keys", variant)
		}
	}
	if !reflect.DeepEqual(properties(variants[3].(object))["input"].(object)["enum"], []any{"paste"}) {
		t.Fatal("Only paste may carry runs", variants[3])
	}
	key := findActivation(controls, "stage-key")
	keyIntent := findActivation(properties(inputs)["intent"].(map[string]any), "stage-key")
	if !reflect.DeepEqual(key, keyIntent) || key["additionalProperties"] != false ||
		!reflect.DeepEqual(key["required"], []any{"kind", "spriteId", "phase", "key", "code", "repeat", "shift", "ctrl", "alt", "meta"}) ||
		properties(key)["phase"].(object)["$ref"] != "#/components/schemas/StudioKeyPhase" {
		t.Fatal("Key controls and journal must preserve physical identity, repeat and modifiers", key)
	}
	pointer := findActivation(controls, "stage-pointer")
	pointerIntent := findActivation(properties(inputs)["intent"].(map[string]any), "stage-pointer")
	pointerRevision := properties(pointer)["observedRevision"].(object)
	textHits := pointer["anyOf"].([]any)
	if pointerRevision["type"] != revision["type"] || pointerRevision["minimum"] != revision["minimum"] ||
		pointerRevision["maximum"] != revision["maximum"] || len(textHits) != 3 ||
		properties(textHits[2].(object))["spriteId"].(object)["minLength"] != float64(1) ||
		!reflect.DeepEqual(textHits[0].(object)["not"].(object)["required"], []any{"observedRevision"}) {
		t.Fatal("Only positive field hits can include the observed revision")
	}
	if !reflect.DeepEqual(pointer, pointerIntent) || pointer["additionalProperties"] != false ||
		!reflect.DeepEqual(properties(pointer)["hitSpriteId"], properties(pointer)["spriteId"]) ||
		properties(pointer)["inside"].(object)["type"] != "boolean" ||
		len(pointer["oneOf"].([]any)) != 3 ||
		!reflect.DeepEqual(pointer["required"], []any{"kind", "spriteId", "phase", "pointerType", "button", "x", "y", "shift", "ctrl", "alt", "meta"}) ||
		properties(pointer)["x"].(object)["minimum"] != float64(-1000000) {
		t.Fatal("Pointer controls and journal must preserve phase, signed coordinates and modifiers", pointer)
	}
	intent := findActivation(properties(inputs)["intent"].(map[string]any), "sprite-activate")
	if intent["additionalProperties"] != false || !reflect.DeepEqual(intent["required"], []any{"kind", "spriteId", "input"}) ||
		properties(intent)["input"].(map[string]any)["$ref"] != inputRef ||
		!reflect.DeepEqual(schemas["StudioSpriteActivationInput"].(map[string]any)["enum"], []any{"pointer", "touch", "keyboard", "api"}) {
		t.Fatal("The journal must record the host-defined activation input", intent)
	}
	trace := properties(schemas["StudioScoreTraceRow"].(map[string]any))
	if !slices.Contains(trace["kind"].(map[string]any)["enum"].([]any), "spriteActivation") ||
		!reflect.DeepEqual(trace["outcome"].(map[string]any)["enum"], []any{"matched", "ignored", "handled", "inactive"}) ||
		trace["input"].(map[string]any)["$ref"] != inputRef || trace["spriteId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("The Score trace must include handled and inactive sprite outcomes", trace)
	}
	chartRequest := findActivation(controls, "chart-activate")
	if chartRequest["additionalProperties"] != false ||
		!reflect.DeepEqual(chartRequest["required"], []any{"kind", "nodeId"}) ||
		len(properties(chartRequest)) != 2 || properties(chartRequest)["nodeId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("Chart activation requests must take only the saved node UUID", chartRequest)
	}
	for _, entry := range []struct {
		activation map[string]any
		fields     []any
	}{
		{properties(inputs)["chartActivation"].(map[string]any), []any{"nodeId", "bindingId", "markerId"}},
		{trace["chartActivation"].(map[string]any), []any{"nodeId", "bindingId"}},
	} {
		if entry.activation["additionalProperties"] != false ||
			!reflect.DeepEqual(entry.activation["required"], entry.fields) ||
			len(properties(entry.activation)) != len(entry.fields) {
			t.Fatal("Chart activation must attribute the captured binding in the journal and Score trace", entry.activation)
		}
		for _, field := range entry.fields {
			if properties(entry.activation)[field.(string)].(map[string]any)["format"] != "uuid" {
				t.Fatal("The Chart activation IDs must be UUIDs", entry.activation)
			}
		}
	}
	event := properties(schemas["StudioBehaviorEvent"].(map[string]any))
	for _, key := range []string{"spanId", "bodyId"} {
		variants := event[key].(map[string]any)["oneOf"].([]any)
		if variants[0].(map[string]any)["format"] != "uuid" || variants[1].(map[string]any)["maxLength"] != float64(0) {
			t.Fatal("The Behavior trace must allow omitted sprite context as empty text", key, variants)
		}
	}
	if !slices.Contains(event["kind"].(map[string]any)["enum"].([]any), "spriteActivated") || event["input"].(map[string]any)["$ref"] != inputRef {
		t.Fatal("Behavior activation events must record the host-defined input", event)
	}
	ack := properties(schemas["StudioRun"].(map[string]any))["acceptedActivationTick"].(map[string]any)
	if ack["type"] != "integer" || ack["minimum"] != float64(0) {
		t.Fatal("Stage sprite and Chart activations must acknowledge a nonnegative logical tick", ack)
	}
}

func TestStudioExploreContractBindsNativeValueTypesAndSeparatesRunChanges(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	project := schemas["StudioProjectRecord"].(map[string]any)["properties"].(map[string]any)
	if project["exploreControls"].(map[string]any)["items"].(map[string]any)["$ref"] != "#/components/schemas/StudioExploreControl" {
		t.Fatal("Studio inspection must expose saved Explore controls", project)
	}
	variants := schemas["StudioExploreControl"].(map[string]any)["oneOf"].([]any)
	if len(variants) != 3 {
		t.Fatal("Explore must distinguish simulation edge, source and work targets", variants)
	}
	for index, expected := range []struct{ kind, id, initial string }{
		{"edge-enabled", "edgeId", "boolean"}, {"source-rate", "nodeId", "number"}, {"work-capacity", "nodeId", "integer"},
	} {
		item := variants[index].(map[string]any)
		props := item["properties"].(map[string]any)
		target := props["target"].(map[string]any)["properties"].(map[string]any)
		if target["kind"].(map[string]any)["enum"].([]any)[0] != expected.kind || target[expected.id].(map[string]any)["format"] != "uuid" {
			t.Fatal("Explore variant must address its canonical model target", item)
		}
		input := props["input"].(map[string]any)
		if expected.initial != "boolean" {
			input = input["oneOf"].([]any)[0].(map[string]any)
		}
		if input["properties"].(map[string]any)["initial"].(map[string]any)["type"] != expected.initial {
			t.Fatal("Explore variant must take a value matching its model target", input)
		}
	}
	actions := map[string][]any{"exploreControl.upsert": {"type", "control"}, "exploreControl.remove": {"type", "controlId"}}
	for _, value := range schemas["StudioAction"].(map[string]any)["oneOf"].([]any) {
		action := value.(map[string]any)
		kind := action["properties"].(map[string]any)["type"].(map[string]any)["enum"].([]any)[0].(string)
		if expected, ok := actions[kind]; ok {
			if !reflect.DeepEqual(action["required"], expected) {
				t.Fatal("Explore authoring must use a saved control or control ID", action)
			}
			delete(actions, kind)
		}
	}
	if len(actions) != 0 {
		t.Fatal("Explore authoring actions missing", actions)
	}
	state := schemas["StudioRunState"].(map[string]any)["properties"].(map[string]any)
	if state["explore"].(map[string]any)["$ref"] != "#/components/schemas/StudioExploreRunState" {
		t.Fatal("Studio run projection must expose live Explore values separately from authored controls", state)
	}
	for _, value := range schemas["StudioRunControl"].(map[string]any)["oneOf"].([]any) {
		control := value.(map[string]any)
		kind := control["properties"].(map[string]any)["kind"].(map[string]any)["enum"].([]any)[0]
		if kind == "explore-set" {
			if !reflect.DeepEqual(control["required"], []any{"kind", "controlId", "value"}) {
				t.Fatal("Explore runtime edits must be limited to a control UUID and value", control)
			}
			return
		}
	}
	t.Fatal("Explore runtime control missing")
}

func TestStudioKeyframeContractDescribesRotationAndOutgoingEasing(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	keys := schemas["StudioKeyframe"].(map[string]any)
	easing := keys["properties"].(map[string]any)["easing"].(map[string]any)
	if !reflect.DeepEqual(easing["enum"], []any{"linear", "ease-in", "ease-out", "ease-in-out"}) ||
		!reflect.DeepEqual(keys["required"], []any{"id", "frame", "value"}) {
		t.Fatal("Studio curves must stay optional and list every supported name", keys)
	}
	track := schemas["StudioTrack"].(map[string]any)["properties"].(map[string]any)
	if !reflect.DeepEqual(track["property"].(map[string]any)["enum"], []any{"position", "scale", "rotation", "color", "opacity"}) {
		t.Fatal("Studio track property enum should match saved authoring support", track)
	}
}

func TestStudioPositionTweenAndMotionContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	actions := map[string]object{}
	for _, raw := range schemas["StudioAction"].(object)["oneOf"].([]any) {
		action := raw.(object)
		name := action["properties"].(object)["type"].(object)["enum"].([]any)[0].(string)
		actions[name] = action
	}
	fields := func(schema object, required []any, expected int) object {
		t.Helper()
		if schema["additionalProperties"] != false || !reflect.DeepEqual(schema["required"], required) || len(schema["properties"].(object)) != expected {
			t.Fatalf("Expected strict schema with %d fields including %v, got %v", expected, required, schema)
		}
		return schema["properties"].(object)
	}
	position := fields(schemas["StudioPositionTween"].(object), []any{"curvature"}, 3)
	segment := fields(schemas["StudioPositionSegmentEdit"].(object), []any{"keyframeId", "curvature"}, 2)
	edit := fields(actions["track.positionTween"], []any{"type", "trackId", "tween"}, 4)
	tween := edit["tween"].(object)
	if schemas["StudioTrack"].(object)["properties"].(object)["positionTween"].(object)["$ref"] != "#/components/schemas/StudioPositionTween" ||
		tween["nullable"] != true || !reflect.DeepEqual(tween["properties"], position) || edit["trackId"].(object)["format"] != "uuid" ||
		edit["segments"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioPositionSegmentEdit" || segment["keyframeId"].(object)["format"] != "uuid" {
		t.Fatal("Position path edits must replace or clear the track settings and address individual segments", edit)
	}
	for _, flag := range []string{"continuous", "smoothChanges"} {
		if position[flag].(object)["type"] != "boolean" || position[flag].(object)["default"] != false {
			t.Errorf("Position tween %s must default to false", flag)
		}
	}
	for name, obj := range map[string]object{"track": position, "key": schemas["StudioKeyframe"].(object)["properties"].(object), "segment": segment} {
		c := obj["curvature"].(object)
		if c["type"] != "number" || c["minimum"] != float64(0) || c["maximum"] != float64(2) || (c["nullable"] == true) != (name == "segment") {
			t.Errorf("Invalid %s curvature schema %v", name, c)
		}
	}
	for name, schema := range map[string]object{"track": schemas["StudioTrack"].(object), "key": actions["keyframe.upsert"]} {
		options, ok := schema["anyOf"].([]any)
		if !ok || len(options) != 2 || !reflect.DeepEqual(options[0].(object)["properties"].(object)["property"].(object)["enum"], []any{"position"}) {
			t.Fatalf("Expected %s curvature to require a position track", name)
		}
		other := options[1].(object)
		props := other["properties"].(object)
		rule := props["keyframe"]
		if name == "track" {
			if !reflect.DeepEqual(other["not"].(object)["required"], []any{"positionTween"}) {
				t.Fatal("Only position tracks may specify positionTween")
			}
			rule = props["keyframes"].(object)["items"]
		}
		if !reflect.DeepEqual(rule.(object)["not"].(object)["required"], []any{"curvature"}) {
			t.Fatalf("Other %s properties must exclude curvature", name)
		}
	}
	record := fields(actions["span.recordMotion"], []any{"type", "sceneId", "firstFrame", "takes"}, 5)
	takes, spacing := record["takes"].(object), record["keySpacing"].(object)
	if record["sceneId"].(object)["format"] != "uuid" || record["firstFrame"].(object)["minimum"] != float64(0) ||
		takes["minItems"] != float64(1) || takes["maxItems"] != float64(256) || takes["items"].(object)["$ref"] != "#/components/schemas/StudioMotionTake" ||
		spacing["type"] != "integer" || spacing["minimum"] != float64(1) || spacing["maximum"] != float64(3600) || spacing["default"] != float64(1) {
		t.Fatal("Invalid recording bounds", record)
	}
	take := fields(schemas["StudioMotionTake"].(object), []any{"spanId", "positions"}, 2)
	points := take["positions"].(object)
	xy := fields(points["items"].(object), []any{"xPx", "yPx"}, 2)
	if take["spanId"].(object)["format"] != "uuid" || points["minItems"] != float64(1) || points["maxItems"] != float64(3600) ||
		xy["xPx"].(object)["type"] != "number" || xy["yPx"].(object)["type"] != "number" {
		t.Fatal("A motion take must target one span and include 1–3600 sample points", take)
	}
}

func TestStudioCastContractDescribesStylingAndMarkerButtons(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	cast := schemas["StudioCastMember"].(map[string]any)["properties"].(map[string]any)
	variants := cast["content"].(map[string]any)["oneOf"].([]any)
	kinds := make(map[string]map[string]any)
	for _, value := range variants {
		item := value.(map[string]any)
		if item["additionalProperties"] != false {
			t.Fatal("Cast variants must be strict", item)
		}
		properties := item["properties"].(map[string]any)
		kind := properties["kind"].(map[string]any)["enum"].([]any)[0].(string)
		if kind == "button" && !reflect.DeepEqual(item["required"], []any{"kind", "text"}) {
			t.Fatal("Cast buttons can save their visible label before a marker action is assigned", item)
		}
		kinds[kind] = properties
	}
	for kind, schema := range map[string]string{"text": "StudioTextStyle", "shape": "StudioShapeStyle"} {
		if kinds[kind]["style"].(map[string]any)["$ref"] != "#/components/schemas/"+schema ||
			schemas[schema].(map[string]any)["additionalProperties"] != false {
			t.Fatal("Cast appearance must use its declared optional style shape", kind)
		}
	}
	for kind, props := range kinds {
		if kind == "text" {
			if props["runs"].(object)["$ref"] != "#/components/schemas/StudioTextRuns" {
				t.Error("Cast text must support inline styles")
			}
		} else if props["runs"] != nil {
			t.Errorf("unexpected text runs on %s", kind)
		}
	}
	button := kinds["button"]["action"].(map[string]any)
	action := button["properties"].(map[string]any)
	if button["additionalProperties"] != false ||
		!reflect.DeepEqual(action["kind"].(map[string]any)["enum"], []any{"goto"}) ||
		action["markerId"].(map[string]any)["format"] != "uuid" {
		t.Fatal("Cast button actions must target a saved marker UUID", button)
	}
}

func studioTrialEffectsByKind(schemas object) map[string]object {
	effects := map[string]object{}
	for _, item := range schemas["StudioBehaviorTrialEffect"].(object)["oneOf"].([]any) {
		effect := item.(object)
		if reference, ok := effect["$ref"].(string); ok {
			effect = schemas[strings.TrimPrefix(reference, "#/components/schemas/")].(object)
		}
		kind := effect["properties"].(object)["kind"].(object)["enum"].([]any)[0].(string)
		effects[kind] = effect
	}
	return effects
}

func TestStudioGeometryValueContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioGeometryValues"].(object)["type"] != "boolean" {
		t.Fatal("Missing point and rectangle capability")
	}
	effects := studioTrialEffectsByKind(schemas)
	resize := effects["setSpriteRect"]
	required := []any{"kind", "line", "column", "spriteId", "left", "top", "right", "bottom"}
	if resize["additionalProperties"] != false || !reflect.DeepEqual(resize["required"], required) {
		t.Fatal("Setting a rectangle requires all four edges and the event sprite", resize)
	}
	fields := resize["properties"].(object)
	if len(fields) != len(required) ||
		!reflect.DeepEqual(fields["spriteId"], effects["setSpritePosition"]["properties"].(object)["spriteId"]) {
		t.Fatal("Expected the same sprite identifier as a position effect")
	}
	for _, edge := range []string{"left", "top", "right", "bottom"} {
		if !reflect.DeepEqual(fields[edge], properties("StudioSpriteGeometry")[edge]) {
			t.Errorf("%s must use the same Stage pixel bounds as geometry reads", edge)
		}
	}
	position := properties("StudioBehaviorRunProjection")["spritePosition"].(object)["items"].(object)
	for _, key := range []string{"widthPx", "heightPx"} {
		size := position["properties"].(object)[key].(object)
		if size["type"] != "number" || size["minimum"] != float64(0) || size["exclusiveMinimum"] != true || size["maximum"] != float64(2000000) ||
			slices.Contains(position["required"].([]any), any(key)) {
			t.Errorf("Expected an optional positive %s", key)
		}
	}
	if !reflect.DeepEqual(position["not"], object{"oneOf": []any{
		object{"required": []any{"widthPx"}}, object{"required": []any{"heightPx"}},
	}}) {
		t.Error("Width and height overrides must appear together")
	}
}

func TestStudioCastFrameContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioCastFrames"].(object)["type"] != "boolean" {
		t.Fatal("Score Cast frames must be discoverable")
	}
	frames := properties("StudioSpan")["castFrames"].(object)
	if frames["type"] != "array" || frames["minItems"] != float64(0) || frames["maxItems"] != float64(256) ||
		frames["uniqueItems"] != true || frames["items"].(object)["$ref"] != "#/components/schemas/StudioCastFrame" ||
		slices.Contains(schemas["StudioSpan"].(object)["required"].([]any), any("castFrames")) {
		t.Fatal("A span must allow omitting, clearing or replacing up to 256 image switches")
	}
	entry := schemas["StudioCastFrame"].(object)
	fields := properties("StudioCastFrame")
	if entry["additionalProperties"] != false || !reflect.DeepEqual(entry["required"], []any{"frame", "castId"}) ||
		len(fields) != 4 || fields["castId"].(object)["format"] != "uuid" ||
		fields["frame"].(object)["type"] != "integer" || fields["frame"].(object)["minimum"] != float64(0) {
		t.Fatal("Each Cast frame requires a nonnegative frame and a shape or image member UUID")
	}
	for _, field := range []string{"widthScale", "heightScale"} {
		scale := fields[field].(object)
		if scale["type"] != "number" || scale["minimum"] != float64(0) || scale["exclusiveMinimum"] != true || scale["default"] != float64(1) {
			t.Errorf("Expected a positive %s multiplier defaulting to 1", field)
		}
	}
}

func TestStudioMoveableSpriteContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioMoveableSprites"].(object)["type"] != "boolean" {
		t.Fatal("Direct dragging on Stage must be discoverable")
	}
	for _, name := range []string{"StudioSpan", "StudioSpriteGeometry"} {
		moveable := properties(name)["moveable"].(object)
		if moveable["type"] != "boolean" || moveable["default"] != false ||
			slices.Contains(schemas[name].(object)["required"].([]any), any("moveable")) {
			t.Errorf("%s must allow an optional moveable flag defaulting to false", name)
		}
	}
	if properties("StudioSpriteGeometry")["constraintId"].(object)["format"] != "uuid" ||
		slices.Contains(schemas["StudioSpriteGeometry"].(object)["required"].([]any), any("constraintId")) {
		t.Fatal("Geometry can include an optional constraint target UUID")
	}
	projection := properties("StudioBehaviorRunProjection")
	active := projection["moveableSprites"].(object)
	if active["type"] != "array" || active["minItems"] != float64(1) || active["uniqueItems"] != true ||
		active["items"].(object)["format"] != "uuid" || slices.Contains(schemas["StudioBehaviorRunProjection"].(object)["required"].([]any), any("moveableSprites")) {
		t.Fatal("Only eligible sprite UUIDs belong in the optional moveable list")
	}
	position := projection["spritePosition"].(object)["items"].(object)["properties"].(object)
	owner := position["instanceId"].(object)["oneOf"].([]any)
	if len(owner) != 2 || owner[0].(object)["format"] != "uuid" || owner[1].(object)["maxLength"] != float64(0) {
		t.Fatal("A position can have a script owner UUID or the direct drag empty string")
	}
	effect := studioTrialEffectsByKind(schemas)["setSpriteMoveable"]
	if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "enabled"}) {
		t.Fatal("Expected a moveable effect with a boolean and source location", effect)
	}
	props := effect["properties"].(object)
	if len(props) != 5 || props["enabled"].(object)["type"] != "boolean" ||
		!reflect.DeepEqual(props["scoreChannel"], properties("StudioPuppetChannel")["scoreChannel"]) {
		t.Fatal("The channel form must refer to a one-based saved Score channel", props)
	}
}

func TestStudioScorePuppetContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioScorePuppets"].(object)["type"] != "boolean" {
		t.Fatal("Score channel puppets must be discoverable")
	}
	projection := schemas["StudioBehaviorRunProjection"].(object)
	pins := properties("StudioBehaviorRunProjection")["puppetChannels"].(object)
	if pins["minItems"] != float64(1) || pins["items"].(object)["$ref"] != "#/components/schemas/StudioPuppetChannel" ||
		slices.Contains(projection["required"].([]any), any("puppetChannels")) {
		t.Fatal("Only active pins belong in the optional Score channel list", pins)
	}
	if !strings.Contains(pins["description"].(string), "scene exit") {
		t.Fatal("Score pin lifetime must document scene exit")
	}
	schema := schemas["StudioPuppetChannel"].(object)
	pin := properties("StudioPuppetChannel")
	required := []any{"scoreChannel", "channelId", "sceneId", "spanId", "spriteId", "frame"}
	if schema["additionalProperties"] != false || !reflect.DeepEqual(schema["required"], required) || len(pin) != len(required) {
		t.Fatal("A pinned placement needs a channel, four saved IDs and its sampled frame", schema)
	}
	for _, key := range []string{"channelId", "sceneId", "spanId", "spriteId"} {
		if pin[key].(object)["format"] != "uuid" {
			t.Errorf("Expected a saved UUID for %s", key)
		}
	}
	number := pin["scoreChannel"].(object)
	if number["type"] != "integer" || number["minimum"] != float64(1) || number["maximum"] != float64(1000000) ||
		!reflect.DeepEqual(pin["frame"], properties("StudioPosition")["frame"]) {
		t.Fatal("Saved channel numbers are one-based and sampled frames are zero-based", pin)
	}
	effect := studioTrialEffectsByKind(schemas)["puppetSprite"]
	if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "enabled"}) {
		t.Fatal("The event sprite form must omit scoreChannel while preserving enabled and location", effect)
	}
	props := effect["properties"].(object)
	if len(props) != 5 || props["channel"] != nil || props["enabled"].(object)["type"] != "boolean" || !reflect.DeepEqual(props["scoreChannel"], number) {
		t.Fatal("The numbered effect must accept the same saved channel range as the snapshot", props)
	}
}

func TestStudioRuntimeBitmapContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioRuntimeBitmaps"].(object)["type"] != "boolean" {
		t.Fatal("Runtime bitmaps must be discoverable")
	}
	bitmaps := properties("StudioBehaviorRunProjection")["runtimeBitmaps"].(object)
	if bitmaps["minItems"] != float64(1) || bitmaps["maxItems"] != float64(8) ||
		bitmaps["items"].(object)["$ref"] != "#/components/schemas/StudioRuntimeBitmap" ||
		slices.Contains(schemas["StudioBehaviorRunProjection"].(object)["required"].([]any), any("runtimeBitmaps")) {
		t.Fatal("A run publishes up to eight bitmaps and may omit an empty list")
	}
	schema := schemas["StudioRuntimeBitmap"].(object)
	bitmap := properties("StudioRuntimeBitmap")
	if schema["additionalProperties"] != false || !reflect.DeepEqual(schema["required"], []any{"castId", "name", "width", "height", "pngBase64"}) ||
		bitmap["castId"].(object)["format"] != "uuid" || bitmap["name"].(object)["maxLength"] != float64(80) ||
		bitmap["pngBase64"].(object)["format"] != "byte" {
		t.Fatal("Each bitmap needs a temporary ID, name, size and PNG")
	}
	effects := studioTrialEffectsByKind(schemas)
	for kind, args := range map[string][]string{
		"createBitmap": {"bitmap", "width", "height"},
		"paintBitmap":  {"bitmap", "shape", "filled", "x", "y", "width", "height", "color"},
		"setPixel":     {"bitmap", "x", "y", "color"},
		"copyPixels":   {"source", "bitmap", "x", "y"},
		"placeBitmap":  {"channel", "bitmap", "x", "y", "width", "height"},
	} {
		effect := effects[kind]
		required := append([]string{"kind", "line", "column"}, args...)
		if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], stringsToAny(required)) {
			t.Fatalf("Expected %s with source location and arguments", kind)
		}
		props := effect["properties"].(object)
		if !reflect.DeepEqual(props["bitmap"], bitmap["name"]) {
			t.Errorf("%s must use the runtime bitmap name limits", kind)
		}
	}
	effectProps := func(kind string) object { return effects[kind]["properties"].(object) }
	paint, copy, pixel := effectProps("paintBitmap"), effectProps("copyPixels"), effectProps("setPixel")
	if paint["filled"].(object)["type"] != "boolean" || !reflect.DeepEqual(paint["shape"].(object)["enum"], []any{"rectangle", "ellipse"}) ||
		!reflect.DeepEqual(paint["color"], pixel["color"]) || !reflect.DeepEqual(copy["source"], bitmap["name"]) ||
		!reflect.DeepEqual(copy["mask"], bitmap["name"]) {
		t.Fatal("Expected consistent colors, shape and mask schemas")
	}
	for _, field := range []string{"width", "height"} {
		size := bitmap[field].(object)
		if size["type"] != "integer" || size["minimum"] != float64(1) || size["maximum"] != float64(256) ||
			!reflect.DeepEqual(size, effectProps("createBitmap")[field]) || !reflect.DeepEqual(size, paint[field]) {
			t.Errorf("Unexpected %s for temporary bitmap or painted shape", field)
		}
	}
	for _, field := range []string{"x", "y"} {
		offset, index := paint[field].(object), pixel[field].(object)
		if offset["type"] != "integer" || offset["minimum"] != float64(-256) || offset["maximum"] != float64(256) ||
			!reflect.DeepEqual(copy[field], offset) || index["minimum"] != float64(0) || index["maximum"] != float64(255) {
			t.Errorf("Unexpected %s for a clipped offset or in-bounds pixel", field)
		}
	}
	for _, field := range []string{"channel", "x", "y", "width", "height"} {
		if !reflect.DeepEqual(effectProps("placeBitmap")[field], effectProps("placeSprite")[field]) {
			t.Errorf("placeBitmap.%s must follow runtime sprite placement limits", field)
		}
	}
}

func TestStudioRuntimeSpriteContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioRuntimeSprites"].(object)["type"] != "boolean" {
		t.Fatal("Runtime sprite channels must be discoverable")
	}
	sprites := properties("StudioBehaviorRunProjection")["runtimeSprites"].(object)
	if sprites["minItems"] != float64(1) || sprites["maxItems"] != float64(128) ||
		sprites["items"].(object)["$ref"] != "#/components/schemas/StudioRuntimeSprite" ||
		slices.Contains(schemas["StudioBehaviorRunProjection"].(object)["required"].([]any), any("runtimeSprites")) {
		t.Fatal("The run can omit an empty channel list and publish up to 128 runtime sprites", sprites)
	}
	schema := schemas["StudioRuntimeSprite"].(object)
	sprite := properties("StudioRuntimeSprite")
	required := []any{"spriteId", "castId", "channel", "x", "y", "width", "height", "angle", "visible", "layer"}
	if schema["additionalProperties"] != false || !reflect.DeepEqual(schema["required"], required) ||
		len(sprite) != len(required)+2 || sprite["directToStage"].(object)["type"] != "boolean" ||
		sprite["spriteId"].(object)["format"] != "uuid" ||
		sprite["castId"].(object)["format"] != "uuid" || sprite["visible"].(object)["type"] != "boolean" ||
		!reflect.DeepEqual(sprite["text"], properties("StudioFieldValue")["text"]) {
		t.Fatal("Runtime sprites require UUIDs, geometry, channel, angle, visibility and layer, with optional text and vector rendering mode")
	}
	for key, bounds := range map[string][2]int{"channel": {1, 128}, "layer": {1, 128}, "angle": {-360, 360}} {
		field := sprite[key].(object)
		if field["type"] != "integer" || field["minimum"] != float64(bounds[0]) || field["maximum"] != float64(bounds[1]) {
			t.Errorf("Unexpected %s bounds", key)
		}
	}
	for _, key := range []string{"x", "y"} {
		field := sprite[key].(object)
		if field["type"] != "number" || field["minimum"] != float64(-1000000) || field["maximum"] != float64(1000000) {
			t.Errorf("Moved runtime sprite %s must allow fractional offsets within the Stage limits", key)
		}
	}
	position := properties("StudioBehaviorRunProjection")["spritePosition"].(object)["items"].(object)["properties"].(object)
	for _, key := range []string{"width", "height"} {
		if !reflect.DeepEqual(sprite[key], position[key+"Px"]) {
			t.Errorf("Runtime sprite %s must support the same dimensions as a live size override", key)
		}
	}
	channel := properties("StudioSpriteGeometry")["channel"].(object)
	if channel["type"] != "integer" || channel["minimum"] != float64(0) || channel["maximum"] != float64(128) ||
		channel["default"] != float64(0) || slices.Contains(schemas["StudioSpriteGeometry"].(object)["required"].([]any), any("channel")) {
		t.Fatal("Authored sprites and older geometry samples must default to channel zero")
	}
	effects := studioTrialEffectsByKind(schemas)
	for kind, args := range map[string][]string{
		"placeSprite": {"member", "x", "y", "width", "height"}, "removeSprite": {},
		"setSpriteAngle": {"angle"}, "setSpriteVisible": {"visible"}, "setSpriteLayer": {"layer"}, "setSpriteText": {"text"},
	} {
		effect := effects[kind]
		required := append([]string{"kind", "line", "column", "channel"}, args...)
		if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], stringsToAny(required)) {
			t.Fatalf("Expected %s with channel, source location and arguments", kind)
		}
		props := effect["properties"].(object)
		if len(props) != len(required) {
			t.Errorf("Unexpected fields on %s", kind)
		}
		for _, arg := range required[3:] {
			if arg == "member" {
				member := props[arg].(object)
				if member["type"] != "string" || member["pattern"] != `\S` || member["maxLength"] != float64(16384) {
					t.Error("A placed member requires a nonblank literal within the script size limit")
				}
			} else if arg == "x" || arg == "y" || arg == "width" || arg == "height" {
				if !reflect.DeepEqual(props[arg], properties("StudioDrawRectangle")[arg]) {
					t.Errorf("placeSprite.%s requires whole Stage pixels", arg)
				}
			} else if !reflect.DeepEqual(props[arg], sprite[arg]) {
				t.Errorf("%s.%s differs from the runtime projection", kind, arg)
			}
		}
	}
}

func TestStudioDrawingContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioDrawings"].(object)["type"] != "boolean" {
		t.Fatal("Scripted Stage drawings must be discoverable")
	}
	for _, name := range []string{"StudioBehaviorEvent", "StudioBehaviorTrialEvent"} {
		kinds := properties(name)["kind"].(object)["enum"].([]any)
		if !slices.Contains(kinds, any("movieStarted")) || slices.Contains(kinds, any("startMovie")) {
			t.Errorf("%s must use the canonical movieStarted event for startMovie handlers", name)
		}
	}
	drawings := properties("StudioBehaviorRunProjection")["drawings"].(object)
	if drawings["minItems"] != float64(1) || drawings["maxItems"] != float64(256) ||
		drawings["items"].(object)["$ref"] != "#/components/schemas/StudioDrawing" ||
		slices.Contains(schemas["StudioBehaviorRunProjection"].(object)["required"].([]any), any("drawings")) {
		t.Fatal("An empty drawing layer must be omitted and active drawings capped at 256", drawings)
	}
	active := schemas["StudioDrawing"].(object)["oneOf"].([]any)
	if !reflect.DeepEqual(active, []any{ref("StudioDrawRectangle"), ref("StudioDrawEllipse"), ref("StudioDrawLine")}) {
		t.Fatal("The live layer must contain only drawing actions", active)
	}
	effects := studioTrialEffectsByKind(schemas)
	for kind, args := range map[string][]string{
		"drawRectangle": {"x", "y", "width", "height", "color"},
		"drawEllipse":   {"x", "y", "width", "height", "color"},
		"drawLine":      {"x", "y", "x2", "y2", "width", "color"},
		"eraseDrawing":  {},
	} {
		effect := effects[kind]
		required := append([]string{"kind", "line", "column", "name"}, args...)
		if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], stringsToAny(required)) {
			t.Fatalf("Expected %s with name, source location and arguments", kind)
		}
		props := effect["properties"].(object)
		name := props["name"].(object)
		if len(props) != len(required) || name["maxLength"] != float64(80) || name["pattern"] != `\S` ||
			!regexp.MustCompile(name["not"].(object)["pattern"].(string)).MatchString("line\nbreak") {
			t.Errorf("%s must have a bounded, nonblank name without control characters", kind)
		}
		for _, arg := range args {
			field := props[arg].(object)
			minimum, maximum := -1000000, 1000000
			switch arg {
			case "color":
				if field["type"] != "string" || field["pattern"] != `^#[0-9a-fA-F]{6}$` {
					t.Errorf("%s requires a six-digit hex color", kind)
				}
				continue
			case "width", "height":
				minimum, maximum = 1, 100000
				if kind == "drawLine" {
					maximum = 128
				}
			}
			if field["type"] != "integer" || field["minimum"] != float64(minimum) || field["maximum"] != float64(maximum) {
				t.Errorf("Unexpected %s.%s limits", kind, arg)
			}
		}
	}
}

func TestStudioFieldScrollContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if props("StudioAuthoringCapabilities")["studioFieldScroll"].(object)["type"] != "boolean" ||
		props("StudioAuthoringCapabilities")["studioBooleanExpressions"].(object)["type"] != "boolean" ||
		props("StudioAuthoringCapabilities")["studioFieldMetrics"].(object)["type"] != "boolean" ||
		props("StudioBehaviorRunProjection")["observeFieldScroll"].(object)["type"] != "boolean" {
		t.Fatal("The bridge and each run must advertise support for scroll observations")
	}
	checkRange := func(field object, minimum int) {
		t.Helper()
		if field["type"] != "integer" || field["minimum"] != float64(minimum) || field["maximum"] != float64(8000000) {
			t.Fatal("Unexpected scroll limits", field)
		}
	}
	value := props("StudioFieldValue")
	checkRange(value["scrollTop"].(object), 0)
	if value["scrollMeasured"].(object)["type"] != "boolean" ||
		value["layout"].(object)["$ref"] != "#/components/schemas/StudioFieldLayout" ||
		value["scrollRevision"].(object)["maximum"] != float64(9007199254740991) ||
		!reflect.DeepEqual(schemas["StudioFieldValue"].(object)["required"], []any{"spriteId", "text", "start", "end"}) {
		t.Fatal("Field scroll samples must remain optional in trials and run state")
	}
	snapshot := props("StudioFieldSnapshot")
	layouts := snapshot["scrollLayouts"].(object)
	sequence := layouts["items"].(object)
	if props("StudioFieldState")["scrollLayouts"] != nil || value["scrollLayouts"] != nil ||
		!reflect.DeepEqual(schemas["StudioFieldSnapshot"].(object)["required"], []any{"focus", "values", "revision"}) ||
		layouts["type"] != "array" || layouts["minItems"] != float64(1) ||
		layouts["maxItems"] != snapshot["values"].(object)["maxItems"] ||
		sequence["type"] != "integer" || sequence["minimum"] != float64(0) ||
		sequence["maximum"] != props("StudioRunState")["inputs"].(object)["maxItems"] {
		t.Fatal("Only run snapshots can optionally link each field to an accepted layout sequence", layouts)
	}
	layout := schemas["StudioFieldLayout"].(object)
	lines := props("StudioFieldLayout")["lineTops"].(object)
	if layout["additionalProperties"] != false ||
		!reflect.DeepEqual(layout["required"], []any{"lineTops", "height", "maxTop"}) ||
		lines["minItems"] != float64(1) || lines["maxItems"] != float64(16385) || lines["uniqueItems"] != true {
		t.Fatal("Expected bounded visual lines and both viewport measures", layout)
	}
	checkRange(lines["items"].(object), 0)
	checkRange(props("StudioFieldLayout")["height"].(object), 1)
	checkRange(props("StudioFieldLayout")["lastLineHeight"].(object), 1)
	checkRange(props("StudioFieldLayout")["maxTop"].(object), 0)
	effects := studioTrialEffectsByKind(schemas)
	for _, kind := range []string{"scrollByLine", "scrollByPage", "setScrollTop"} {
		effect := effects[kind]
		if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "spriteId", "amount"}) {
			t.Fatalf("Expected a target, amount and source location for %s", kind)
		}
		checkRange(effect["properties"].(object)["amount"].(object), -8000000)
	}
}

func TestStudioTextHitAndChunkContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	capabilities := schemas["StudioAuthoringCapabilities"].(object)
	for _, name := range []string{"studioTextHits", "studioTextChunks", "studioRichTextChunks"} {
		field, ok := capabilities["properties"].(object)[name].(object)
		if !ok || field["type"] != "boolean" || field["nullable"] == true || slices.Contains(capabilities["required"].([]any), any(name)) {
			t.Fatalf("Expected optional boolean capability %s, got %v", name, field)
		}
	}
	run := props("StudioBehaviorRunProjection")
	trace := run["trace"].(object)["items"].(object)["properties"].(object)
	input := props("StudioBehaviorTrialInput")
	result := props("StudioBehaviorTrialSuccess")
	if run["itemDelimiter"].(object)["default"] != "," || input["itemDelimiter"].(object)["default"] != nil ||
		!reflect.DeepEqual(trace["itemDelimiter"], result["itemDelimiter"]) {
		t.Fatal("A new run uses a comma, a captured trial uses the sampled entry delimiter")
	}
	effect := studioTrialEffectsByKind(schemas)["setItemDelimiter"]
	if !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "delimiter"}) || effect["additionalProperties"] != false {
		t.Fatal("A delimiter effect must carry a value and source location")
	}
	for _, field := range []any{run["itemDelimiter"], input["itemDelimiter"], trace["itemDelimiter"], effect["properties"].(object)["delimiter"]} {
		value := field.(object)
		if value["type"] != "string" || value["minLength"] != float64(1) || value["maxLength"] != float64(1) {
			t.Fatal("The item delimiter must be one Unicode scalar", value)
		}
		allowed := regexp.MustCompile(value["pattern"].(string))
		if !allowed.MatchString("\t") || !allowed.MatchString("🪐") || allowed.MatchString("\n") || allowed.MatchString("\u0080") {
			t.Fatal("Tab must be the only allowed control character")
		}
	}
}

func TestStudioEditShortCutsContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	checkFlag := func(schema object, key string) object {
		t.Helper()
		field := schema["properties"].(object)[key].(object)
		if field["type"] != "boolean" || field["nullable"] == true || slices.Contains(schema["required"].([]any), any(key)) {
			t.Fatalf("Expected optional boolean %s, got %v", key, field)
		}
		return field
	}
	checkFlag(schemas["StudioAuthoringCapabilities"].(object), "studioEditShortCuts")
	run := schemas["StudioBehaviorRunProjection"].(object)
	if checkFlag(run, "editShortCutsEnabled")["default"] != true {
		t.Fatal("New runs allow clipboard commands by default")
	}
	trace := run["properties"].(object)["trace"].(object)["items"].(object)
	if !reflect.DeepEqual(checkFlag(trace, "editShortCutsEnabled"), checkFlag(schemas["StudioBehaviorTrialSuccess"].(object), "editShortCutsEnabled")) {
		t.Fatal("Traces and trials must expose the same entry sample")
	}
	if checkFlag(schemas["StudioBehaviorTrialInput"].(object), "editShortCutsEnabled")["default"] != nil {
		t.Fatal("Omission must allow a captured false value to survive")
	}
	effect := studioTrialEffectsByKind(schemas)["setEditShortCutsEnabled"]
	if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "enabled"}) ||
		effect["properties"].(object)["enabled"].(object)["type"] != "boolean" {
		t.Fatal("Expected movie-wide clipboard effect with a boolean and source location", effect)
	}
}

func TestStudioSpriteEditabilityContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioSpriteEditability"].(object)["type"] != "boolean" {
		t.Fatal("Sprite editability must be discoverable")
	}
	value := properties("StudioFieldValue")["editable"].(object)
	if value["type"] != "boolean" || value["default"] != true || value["nullable"] == true ||
		slices.Contains(schemas["StudioFieldValue"].(object)["required"].([]any), any("editable")) {
		t.Fatal("Legacy field snapshots and trials must remain editable by default", value)
	}
	for name, limit := range map[string]int{"StudioFieldState": 64, "StudioFieldSnapshot": 128} {
		if properties(name)["values"].(object)["maxItems"] != float64(limit) {
			t.Errorf("%s must limit field samples to %d", name, limit)
		}
	}
	effects := studioTrialEffectsByKind(schemas)
	for _, kind := range []string{"setSpriteEditable", "setMemberEditable"} {
		effect, ok := effects[kind]
		if !ok {
			t.Fatalf("Missing trial effect %s", kind)
		}
		props := effect["properties"].(object)
		if effect["additionalProperties"] != false || len(props) != 5 || props["editable"].(object)["type"] != "boolean" ||
			!reflect.DeepEqual(effect["required"], []any{"kind", "line", "column", "spriteId", "editable"}) {
			t.Errorf("Expected %s with sprite ID, boolean and source location", kind)
		}
	}
}

func TestStudioTextPointsContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	props := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if props("StudioAuthoringCapabilities")["studioTextPoints"].(object)["type"] != "boolean" ||
		props("StudioFieldSnapshot")["observeTextPoints"].(object)["type"] != "boolean" ||
		props("StudioFieldState")["observeTextPoints"] != nil {
		t.Fatal("Only the live snapshot should request text point measurements")
	}
	ids := props("StudioFieldSnapshot")["pointOnlyIds"].(object)
	if ids["type"] != "array" || ids["items"].(object)["format"] != "uuid" || ids["uniqueItems"] != true || ids["maxItems"] != float64(64) || props("StudioFieldState")["pointOnlyIds"] != nil {
		t.Fatal("Only a live snapshot may identify up to 64 additional text placements", ids)
	}
	layout := schemas["StudioFieldLayout"].(object)
	if !reflect.DeepEqual(layout["anyOf"], []any{
		object{"not": object{"anyOf": []any{object{"required": []any{"glyphs"}}, object{"required": []any{"box"}}}}},
		object{"required": []any{"glyphs", "box"}},
	}) {
		t.Fatal("A layout must supply both glyphs and box or omit both")
	}
	for _, spec := range []struct {
		schema, key   string
		min, max, low float64
	}{
		{"StudioFieldLayout", "glyphs", 0, 5 * 16384, -8000000},
		{"StudioFieldLayout", "box", 6, 6, 0},
		{"StudioFieldValue", "stageQuad", 8, 8, -8000000},
	} {
		array := props(spec.schema)[spec.key].(object)
		items := array["items"].(object)
		if array["type"] != "array" || array["minItems"] != spec.min || array["maxItems"] != spec.max || items["type"] != "number" || items["minimum"] != spec.low || items["maximum"] != float64(8000000) {
			t.Errorf("Unexpected %s geometry or limits: %v", spec.key, array)
		}
	}
	if props("StudioFieldLayout")["glyphs"].(object)["items"].(object)["multipleOf"] != 1.0/64 {
		t.Fatal("Character rectangles must use 1/64 CSS pixel precision")
	}
	link := props("StudioTextRun")["link"].(object)
	if props("StudioTextStyle")["link"] != nil || props("StudioFieldStyle")["link"] != nil ||
		link["type"] != "string" || link["minLength"] != float64(1) || link["maxLength"] != float64(128) {
		t.Fatal("Only an inline text run should carry an optional bounded link name")
	}
	invalid := regexp.MustCompile(link["not"].(object)["pattern"].(string))
	for _, name := range []string{" Paris", "Paris ", "a\x00b", "a\tb", "a\x7fb"} {
		if !invalid.MatchString(name) {
			t.Errorf("Accepted invalid link %q", name)
		}
	}
	if invalid.MatchString("Paris 🪐") {
		t.Fatal("A link name can contain internal spaces and Unicode")
	}
}

func TestStudioTextRunsAndSelectionContract(t *testing.T) {
	schemas := generatedCollaborationDocument(t)["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	if properties("StudioAuthoringCapabilities")["studioTextRuns"].(object)["type"] != "boolean" ||
		properties("StudioAuthoringCapabilities")["studioFieldFormats"].(object)["type"] != "boolean" {
		t.Fatal("Studio inline styles and formatted field scripts must be discoverable")
	}
	runs := schemas["StudioTextRuns"].(object)
	if runs["minItems"] != float64(1) || runs["maxItems"] != float64(128) ||
		runs["items"].(object)["$ref"] != "#/components/schemas/StudioTextRun" {
		t.Fatal("expected 1–128 text runs", runs)
	}
	for name, min := range map[string]int{"StudioFieldStyle": 1, "StudioTextRun": 3} {
		schema := schemas[name].(object)
		props := properties(name)
		count := min + 3
		if name == "StudioTextRun" {
			count++
		} // A link may accompany or replace the four style attributes.
		if schema["additionalProperties"] != false || schema["minProperties"] != float64(min) || len(props) != count {
			t.Fatalf("%s must include at least one style attribute or an inline link", name)
		}
		for _, attribute := range []string{"fontWeight", "fontStyle", "color"} {
			if !reflect.DeepEqual(props[attribute], properties("StudioTextStyle")[attribute]) {
				t.Errorf("%s.%s differs from Cast", name, attribute)
			}
		}
		size := props["fontSizePx"].(object)
		if size["minimum"] != float64(6) || size["maximum"] != float64(192) ||
			(name == "StudioFieldStyle" && size["type"] != "number") ||
			(name == "StudioTextRun" && size["type"] != "integer") {
			t.Errorf("unexpected %s font size bounds or units", name)
		}
	}
	if !reflect.DeepEqual(schemas["StudioTextRun"].(object)["required"], []any{"start", "end"}) ||
		properties("StudioTextRun")["start"].(object)["minimum"] != float64(0) ||
		properties("StudioTextRun")["end"].(object)["minimum"] != float64(1) {
		t.Fatal("each run needs a nonempty interval")
	}
	field := properties("StudioFieldValue")
	if field["style"].(object)["$ref"] != "#/components/schemas/StudioFieldStyle" ||
		field["runs"].(object)["$ref"] != "#/components/schemas/StudioTextRuns" {
		t.Fatal("live fields and trial fields must expose base and inline formatting", field)
	}
	for _, name := range []string{"StudioFieldState", "StudioFieldSnapshot"} {
		if properties(name)["values"].(object)["items"].(object)["$ref"] != "#/components/schemas/StudioFieldValue" {
			t.Errorf("%s must expose the same field values", name)
		}
	}
	effects := studioTrialEffectsByKind(schemas)
	for kind, args := range map[string][]string{"setFieldSelection": {"start", "end"}, "setSelectedText": {"text"}, "setFieldText": {"text"}} {
		effect := effects[kind]
		required := append([]string{"kind", "line", "column", "spriteId"}, args...)
		if effect["additionalProperties"] != false || !reflect.DeepEqual(effect["required"], stringsToAny(required)) {
			t.Fatalf("missing source location, sprite ID or arguments on %s", kind)
		}
		props := effect["properties"].(object)
		wantCount := len(required)
		if kind == "setFieldText" {
			wantCount++
			if !reflect.DeepEqual(props["runs"], field["runs"]) {
				t.Fatal("Whole-field replacements must use the same optional runs as live fields", props)
			}
		}
		if len(props) != wantCount {
			t.Fatalf("Unexpected fields on %s: %v", kind, props)
		}
		for _, arg := range args {
			if !reflect.DeepEqual(props[arg], field[arg]) {
				t.Errorf("%s.%s differs from editable fields", kind, arg)
			}
		}
	}
}
