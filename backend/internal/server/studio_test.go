package server

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"hash/crc32"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const studioFixturePath = "/diagrams/00000000-0000-4000-8000-000000000022/studio"
const studioSceneBatch = `{"baseVersion":3,"actions":[{"type":"scene.upsert","scene":{"id":"00000000-0000-4000-8000-000000000033","name":"Checkout","frameCount":120}}]}`
const studioFixturePNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQCFj1HwADqAISPsQJ+QAAAABJRU5ErkJggg=="
const studioFixturePreparePath = studioFixturePath + "/player-packages/prepare"
const studioFixturePrepareInput = `{"baseVersion":3,"selection":{"sceneIds":["checkout"],"explainStepIds":[],"controlIds":[]},"options":{"seed":42,"durationSeconds":8,"start":{"sceneId":"checkout","frame":0}}}`
const studioFixturePrepareSummary = `{"id":"00000000-0000-4000-8000-000000000066","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"archiveBytes":8192,"runtimeId":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}`

const studioFixtureActivationRun = studioFixturePath + "/runs/00000000-0000-4000-8000-000000000044"
const studioFixtureActivationInput = `{"kind":"sprite-activate","spriteId":"00000000-0000-4000-8000-000000000055"}`
const studioFixtureChartActivationInput = `{"kind":"chart-activate","nodeId":"00000000-0000-4000-8000-000000000055"}`
const studioFixtureActivationAck = `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused","acceptedActivationTick":0}`
const studioFixtureGuardedSignal = `{"kind":"signal","signal":"continue","arrivalOrdinal":2}`

func TestStudioDevelopmentRESTAndMCPForwardBrowserCommands(t *testing.T) {
	run := studioFixturePath + "/runs/00000000-0000-4000-8000-000000000044"
	remove := `{"baseVersion":3,"actions":[{"type":"sprite.remove","spriteId":"00000000-0000-4000-8000-000000000031"},{"type":"span.remove","spanId":"00000000-0000-4000-8000-000000000032"},{"type":"channel.remove","channelId":"00000000-0000-4000-8000-000000000033"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath, "GET", `null`, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"project":null,"definitions":[],"capabilities":{"authoringActions":["scene.upsert"],"maxBatchActions":32,"validateBatch":true,"preparePlayerPackage":true,"spriteActivation":true,"chartActivation":true,"spanBehaviorBindings":true},"preparedPlayerPackage":` + studioFixturePrepareSummary + `}`, 200},
		{studioFixturePath + "/commands/validate", "POST", studioSceneBatch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", studioSceneBatch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"scene.upsert","id":"00000000-0000-4000-8000-000000000033"}]}`, 200},
		{studioFixturePath + "/commands/validate", "POST", remove, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":3}`, 200},
		{studioFixturePath + "/commands", "POST", remove, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"results":[{"type":"sprite.remove","id":"00000000-0000-4000-8000-000000000031"},{"type":"span.remove","id":"00000000-0000-4000-8000-000000000032"},{"type":"channel.remove","id":"00000000-0000-4000-8000-000000000033"}]}`, 200},
		{studioFixturePreparePath, "POST", studioFixturePrepareInput, studioFixturePrepareSummary, 200},
		{studioFixturePath + "/runs", "POST", `{"baseVersion":4,"seed":42,"durationSeconds":8,"useModelBehaviors":true}`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 201},
		{run, "GET", `null`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"running","state":{"tick":1000,"score":{"position":{"sceneId":"00000000-0000-4000-8000-000000000033","frame":10}},"inputs":[{"tick":450,"sequence":1,"intent":{"kind":"hold"}}]}}`, 200},
		{run + "/controls", "POST", `{"kind":"reset"}`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 200},
		{run + "/controls", "POST", studioFixtureGuardedSignal, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 200},
		{studioFixturePath, "GET", `null`, `{"error":"Open the opted-in Studio development workspace to use Studio commands.","code":"STUDIO_COMMAND_UNAVAILABLE"}`, 404},
		{studioFixturePath, "GET", `null`, `{"error":"Studio commands are available only in local diagrams outside an active collaboration room.","code":"STUDIO_SHARED_UNSUPPORTED"}`, 403},
		{studioFixturePath + "/commands", "POST", studioSceneBatch, `{"error":"The diagram version changed.","code":"VERSION_CONFLICT"}`, 409},
		{studioFixturePath + "/commands/validate", "POST", studioSceneBatch, `{"error":"The diagram version changed.","code":"VERSION_CONFLICT"}`, 409},
		{studioFixturePreparePath, "POST", studioFixturePrepareInput, `{"error":"The diagram version changed.","code":"VERSION_CONFLICT"}`, 409},
		{studioFixturePreparePath, "POST", studioFixturePrepareInput, `{"error":"Wait for the current Player package preparation to finish.","code":"STUDIO_PLAYER_PREPARATION_BUSY"}`, 409},
		{studioFixturePreparePath, "POST", `{}`, `{"error":"Read the saved Studio revision before preparing a Player package.","code":"VERSION_REQUIRED","issues":[{"path":"baseVersion","code":"VERSION_REQUIRED"}]}`, 428},
		{studioFixturePath + "/commands", "POST", `{"baseVersion":4,"actions":[{"type":"physics.enable","spriteId":"00000000-0000-4000-8000-000000000055"}]}`, `{"error":"Choose a sprite in this project."}`, 422},
	})
}

func TestStudioSpanBehaviorTargetsForwardUnchanged(t *testing.T) {
	attach := `{"baseVersion":3,"actions":[{"type":"behavior.binding.upsert","target":{"spanId":"00000000-0000-4000-8000-000000000032"},"binding":{"id":"00000000-0000-4000-8000-000000000045","definitionId":"reviewed-color","enabled":false,"parameters":{}}}]}`
	detach := `{"baseVersion":4,"actions":[{"type":"behavior.binding.remove","target":{"spanId":"00000000-0000-4000-8000-000000000032"},"bindingId":"00000000-0000-4000-8000-000000000045"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", attach, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", attach, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"behavior.binding.upsert","id":"00000000-0000-4000-8000-000000000045"}]}`, 200},
		{studioFixturePath + "/commands", "POST", detach, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":5,"results":[{"type":"behavior.binding.remove","id":"00000000-0000-4000-8000-000000000045"}]}`, 200},
	})
}

func TestStudioPropertyBindingsForwardAuthoringAndConflict(t *testing.T) {
	const bindingID = "00000000-0000-4000-8000-000000000046"
	binding := `{"id":"` + bindingID + `","spriteId":"00000000-0000-4000-8000-000000000031","source":{"kind":"work","nodeId":"checkout-work","metric":"queueLength"},"min":2,"max":10,"target":{"kind":"opacity","from":0.25,"to":1}}`
	upsert := `{"baseVersion":3,"actions":[{"type":"propertyBinding.upsert","binding":` + binding + `}]}`
	remove := `{"baseVersion":4,"actions":[{"type":"propertyBinding.remove","bindingId":"` + bindingID + `"}]}`
	const conflictMessage = "A Score animation track already controls this property on the sprite."
	conflict := `{"error":"` + conflictMessage + `","code":"STUDIO_PROPERTY_BINDING_CONFLICT","issues":[{"path":"diagram.settings.studio.propertyBindings.0.target","code":"STUDIO_PROPERTY_BINDING_CONFLICT","message":"` + conflictMessage + `"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", upsert, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", upsert, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"propertyBinding.upsert","id":"` + bindingID + `"}]}`, 200},
		{studioFixturePath + "/commands", "POST", remove, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":5,"results":[{"type":"propertyBinding.remove","id":"` + bindingID + `"}]}`, 200},
		{studioFixturePath + "/commands/validate", "POST", upsert, conflict, 422},
		{studioFixturePath + "/commands", "POST", upsert, conflict, 422},
	})
}

func TestStudioImageBatchesForwardBytesAndBrowserLimits(t *testing.T) {
	original, err := base64.StdEncoding.DecodeString(studioFixturePNG)
	if err != nil {
		t.Fatal(err)
	}
	// Pad a real PNG to the decoded limit with a single legal ancillary text chunk.
	const chunkOverhead = 12
	content := bytes.Repeat([]byte{'A'}, (2<<20)-len(original)-chunkOverhead)
	copy(content, "Comment\x00")
	var chunk bytes.Buffer
	chunk.Write(binary.BigEndian.AppendUint32(nil, uint32(len(content))))
	chunk.WriteString("tEXt")
	chunk.Write(content)
	chunk.Write(binary.BigEndian.AppendUint32(nil, crc32.ChecksumIEEE(chunk.Bytes()[4:])))
	imageBytes := append(bytes.Clone(original[:len(original)-chunkOverhead]), chunk.Bytes()...)
	imageBytes = append(imageBytes, original[len(original)-chunkOverhead:]...)
	if _, err := png.Decode(bytes.NewReader(imageBytes)); err != nil {
		t.Fatal("invalid transport fixture:", err)
	}
	data := base64.StdEncoding.EncodeToString(imageBytes)
	castID := "00000000-0000-4000-8000-000000000033"
	image := `{"baseVersion":3,"actions":[{"type":"cast.image.import","castId":"` + castID + `","name":"Original","data":"` + data + `"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands", "POST", image, `{"error":"Studio project media budget exceeded.","code":"STUDIO_LIMIT"}`, 413},
		{studioFixturePath + "/commands/validate", "POST", image, `{"error":"Studio project media budget exceeded.","code":"STUDIO_LIMIT"}`, 413},
		{studioFixturePath + "/commands/validate", "POST", `{"baseVersion":3,"actions":[{"type":"cast.image.replace","castId":"` + castID + `","data":"data:image/png;base64,AA=="}]}`, `{"error":"Provide padded standard base64 of the original image bytes.","code":"STUDIO_INVALID_INPUT","issues":[{"path":"actions.0.data","code":"STUDIO_INVALID_INPUT"}]}`, 422},
		{studioFixturePath + "/commands", "POST", `{"baseVersion":3,"actions":[{"type":"cast.image.replace","castId":"` + castID + `","data":"` + studioFixturePNG + `"}]}`, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"cast.image.replace","id":"` + castID + `","assetId":"00000000-0000-4000-8000-000000000044"}]}`, 200},
	})
}

func TestStudioPhysicsBodyBatchesForwardSavedEdits(t *testing.T) {
	const bodyID = "00000000-0000-4000-8000-000000000033"
	const update = `{"baseVersion":3,"actions":[{"type":"physics.body.update","bodyId":"` + bodyID + `","changes":{"pose":{"yM":-1.25,"rotationRad":0.5}}}]}`
	const remove = `{"baseVersion":4,"actions":[{"type":"physics.body.remove","bodyId":"` + bodyID + `"}]}`
	const inUse = `{"error":"A saved Behavior references this physics body.","code":"STUDIO_BODY_IN_USE"}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", update, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", update, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"physics.body.update","id":"` + bodyID + `"}]}`, 200},
		{studioFixturePath + "/commands/validate", "POST", remove, inUse, 422},
		{studioFixturePath + "/commands", "POST", remove, inUse, 422},
		{studioFixturePath + "/commands", "POST", remove, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"physics.body.remove","id":"` + bodyID + `"}]}`, 200},
	})
}

func TestStudioSpriteReorderForwardsSavedLayerEdits(t *testing.T) {
	const spriteID = "00000000-0000-4000-8000-000000000033"
	const forward = `{"baseVersion":3,"actions":[{"type":"sprite.reorder","spriteId":"` + spriteID + `","order":"forward"}]}`
	const front = `{"baseVersion":4,"actions":[{"type":"sprite.reorder","spriteId":"` + spriteID + `","order":"front"}]}`
	const invalidOrder = `{"baseVersion":4,"actions":[{"type":"sprite.reorder","spriteId":"` + spriteID + `","order":"up"}]}`
	const missingSprite = `{"baseVersion":4,"actions":[{"type":"sprite.reorder","spriteId":"00000000-0000-4000-8000-000000000099","order":"back"}]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"sprite.reorder","id":"` + spriteID + `"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", forward, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", forward, result, 200},
		{studioFixturePath + "/commands", "POST", front, result, 200},
		{studioFixturePath + "/commands/validate", "POST", invalidOrder, `{"error":"Choose forward, backward, front or back.","code":"STUDIO_INVALID_INPUT","issues":[{"path":"actions.0.order","code":"STUDIO_INVALID_INPUT","message":"Choose forward, backward, front or back."}]}`, 422},
		{studioFixturePath + "/commands", "POST", missingSprite, `{"error":"Choose a saved Studio sprite.","code":"STUDIO_INVALID_INPUT","issues":[{"path":"actions.0.spriteId","code":"STUDIO_INVALID_INPUT","message":"Choose a saved Studio sprite."}]}`, 422},
	})
}

func TestStudioGroupedSpanRangesForwardOneAtomicAction(t *testing.T) {
	const sceneID = "00000000-0000-4000-8000-000000000033"
	const channelID = "00000000-0000-4000-8000-000000000044"
	const first = `{"spanId":"00000000-0000-4000-8000-000000000051","channelId":"` + channelID + `","firstFrame":10,"endFrame":20}`
	const second = `{"spanId":"00000000-0000-4000-8000-000000000052","channelId":"` + channelID + `","firstFrame":0,"endFrame":10}`
	const batchStart = `,"actions":[{"type":"span.ranges.update","sceneId":"` + sceneID + `","edits":[`
	const batchEnd = `]}]}`
	const swap = `{"baseVersion":3` + batchStart + first + `,` + second + batchEnd
	const unchanged = `{"baseVersion":4` + batchStart + first + `,` + second + batchEnd
	const duplicate = `{"baseVersion":3` + batchStart + first + `,` + first + batchEnd
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"span.ranges.update","id":"` + sceneID + `"}]}`
	const invalid = `{"error":"Edit each span once per group.","code":"STUDIO_INVALID_INPUT","issues":[{"path":"actions.0.edits.1.spanId","code":"STUDIO_INVALID_INPUT","message":"Edit each span once per group."}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", swap, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", swap, result, 200},
		{studioFixturePath + "/commands", "POST", unchanged, result, 200},
		{studioFixturePath + "/commands/validate", "POST", duplicate, invalid, 422},
		{studioFixturePath + "/commands", "POST", duplicate, invalid, 422},
	})
}

func TestStudioSpriteActivationForwardsWorkerAcknowledgmentAndOutcomes(t *testing.T) {
	const controls = studioFixtureActivationRun + "/controls"
	const result = `{
		"id":"00000000-0000-4000-8000-000000000044",
		"diagramId":"00000000-0000-4000-8000-000000000022",
		"baseVersion":4,"seed":42,"durationSeconds":8,"status":"running",
		"state":{
			"tick":0,
			"inputs":[{"tick":0,"sequence":1,"intent":{"kind":"sprite-activate","spriteId":"00000000-0000-4000-8000-000000000055","input":"api"}}],
			"trace":[{
				"kind":"spriteActivation","tick":0,"sequence":2,"arrivalOrdinal":1,
				"position":{"sceneId":"00000000-0000-4000-8000-000000000033","frame":0},
				"spriteId":"00000000-0000-4000-8000-000000000055","input":"api","outcome":"handled"
			}],
			"behaviors":{"trace":[{
				"instanceId":"00000000-0000-4000-8000-000000000056",
				"definitionId":"00000000-0000-4000-8000-000000000057","name":"Activation",
				"event":{
					"kind":"spriteActivated","sceneId":"00000000-0000-4000-8000-000000000033","frame":0,"tick":0,"arrivalOrdinal":1,
					"spriteId":"00000000-0000-4000-8000-000000000055","spanId":"","bodyId":"","input":"api"
				},
				"outcome":"handled","line":1,"column":1
			}]}
		}
	}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{controls, "POST", studioFixtureActivationInput, studioFixtureActivationAck, 200},
		{studioFixtureActivationRun, "GET", `null`, result, 200},
		{controls, "POST", studioFixtureActivationInput, `{"error":"Choose a sprite with a captured Stage activation."}`, 422},
		{controls, "POST", studioFixtureActivationInput, `{"error":"Leave the Score preview before activating a sprite."}`, 409},
		{controls, "POST", studioFixtureActivationInput, `{"error":"Reset this Studio run before sending more inputs."}`, 409},
	})
}

func TestStudioEndpointDiscoveryResolvesBundledContract(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "docs", "openapi.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	for path, required := range map[string][]string{
		"/diagrams/{diagramId}/studio":                         {"StudioDocument", "StudioProjectRecord", "StudioPropertyBinding", "StudioPropertyBindingSource", "StudioPropertyBindingTarget"},
		"/diagrams/{diagramId}/studio/commands":                {"StudioCommandBatch", "StudioCommandResult", "StudioAction", "StudioBehaviorTarget", "StudioImageData", "StudioBodyPoseChanges", "StudioSpanRangeEdit", "StudioPropertyBinding"},
		"/diagrams/{diagramId}/studio/commands/validate":       {"StudioCommandBatch", "StudioCommandValidation", "StudioAction", "StudioBehaviorTarget", "StudioImageData", "StudioBodyPoseChanges", "StudioSpanRangeEdit", "StudioPropertyBinding"},
		"/diagrams/{diagramId}/studio/player-packages/prepare": {"StudioPlayerPackageInput", "StudioPlayerSelection", "StudioPlayerRunOptions", "StudioPreparedPlayerPackage"},
		"/diagrams/{diagramId}/studio/runs/{runId}/controls":   {"StudioRunControl", "StudioRun", "StudioRunState", "StudioPhysicsRunProjection", "SimulationState", "StudioSpriteActivationInput", "StudioScoreTraceRow", "StudioBehaviorEvent"},
	} {
		method := "post"
		if path == "/diagrams/{diagramId}/studio" {
			method = "get"
		}
		output, err := endpointOpenAPI(data, path, method)
		if err != nil {
			t.Fatal(err)
		}
		doc := decodeEndpointDocument(t, output)
		requireResolvedEndpointReferences(t, doc)
		operation := doc["paths"].(map[string]any)[path].(map[string]any)[method].(map[string]any)
		if operation["x-visual-nerve-dev-only"] != true {
			t.Fatal("MCP endpoint discovery lost the Studio development gate", path)
		}
		schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
		for _, name := range required {
			if schemas[name] == nil {
				t.Fatal("MCP endpoint discovery dropped", name)
			}
		}
		if action, ok := schemas["StudioAction"].(map[string]any); ok {
			wanted := map[string]bool{"sprite.reorder": true, "span.ranges.update": true, "span.ranges.scale": true, "tempo.upsert": true, "tempo.remove": true, "transition.upsert": true, "transition.remove": true, "propertyBinding.upsert": true, "propertyBinding.remove": true}
			for _, raw := range action["oneOf"].([]any) {
				properties := raw.(map[string]any)["properties"].(map[string]any)
				name := properties["type"].(map[string]any)["enum"].([]any)[0].(string)
				delete(wanted, name)
			}
			if len(wanted) != 0 {
				t.Fatal("MCP endpoint discovery dropped Studio authoring actions", path, wanted)
			}
		}
	}
}

func TestStudioWritesKeepOriginalBrowserReceiptIdentity(t *testing.T) {
	handler := New(Config{Bridge: true})
	host := httptest.NewServer(handler)
	defer host.Close()
	defer handler.Close()
	conn := operationBrowserConnection(t, host, operationBrowser, operationGrant)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, entry := range []struct {
		path, input, conflict, response string
		status                          int
	}{
		{studioFixturePath + "/commands", studioSceneBatch, `{"baseVersion":4,"actions":[]}`, `{"baseVersion":4,"results":[]}`, 200},
		{studioFixturePreparePath, studioFixturePrepareInput, `{"baseVersion":3,"selection":{"sceneIds":["checkout"],"explainStepIds":[],"controlIds":[]},"options":{"seed":43,"durationSeconds":8,"start":{"sceneId":"checkout","frame":0}}}`, studioFixturePrepareSummary, 200},
		{studioFixturePath + "/runs", `{"baseVersion":4,"seed":42}`, `{"baseVersion":4,"seed":43}`, `{"id":"00000000-0000-4000-8000-000000000044","status":"paused"}`, 201},
		{studioFixturePath + "/runs/00000000-0000-4000-8000-000000000044/controls", `{"kind":"physics-command","command":{"kind":"impulse","bodyId":"00000000-0000-4000-8000-000000000055","x":4,"y":0}}`, `{"kind":"reset"}`, `{"id":"00000000-0000-4000-8000-000000000044","acceptedPhysicsTick":50}`, 200},
		{studioFixtureActivationRun + "/controls", studioFixtureActivationInput, `{"kind":"sprite-activate","spriteId":"00000000-0000-4000-8000-000000000077"}`, studioFixtureActivationAck, 200},
		{studioFixtureActivationRun + "/controls", studioFixtureChartActivationInput, `{"kind":"chart-activate","nodeId":"00000000-0000-4000-8000-000000000077"}`, studioFixtureActivationAck, 200},
		{studioFixtureActivationRun + "/controls", studioFixtureGuardedSignal, `{"kind":"signal","signal":"continue","arrivalOrdinal":3}`, `{"id":"00000000-0000-4000-8000-000000000044","status":"paused"}`, 200},
	} {
		started := startOperationForward(handler, ctx, entry.path, "POST", entry.input, "")
		initial := readOperationCommand(t, conn)
		if initial.OperationID == "" || initial.OperationAction != "execute" || !initial.OperationNew || initial.AccessGrantID != operationGrant {
			t.Fatalf("Studio operation bypassed the ordinary browser receipt: %+v", initial)
		}
		respondOperation(t, conn, initial, entry.status, json.RawMessage(entry.response))
		if result := <-started; result.err != nil || result.reply.OperationID != initial.OperationID {
			t.Fatalf("initial operation result lost its identity: %+v", result)
		}
		retried := startOperationForward(handler, ctx, entry.path, "POST", entry.input, initial.OperationID)
		retry := readOperationCommand(t, conn)
		if retry.OperationNew || retry.OperationID != initial.OperationID || retry.BrowserInstanceID != initial.BrowserInstanceID || retry.AccessGrantID != initial.AccessGrantID {
			t.Fatalf("retry lost the original browser or grant receipt identity: %+v", retry)
		}
		respondOperation(t, conn, retry, entry.status, json.RawMessage(entry.response))
		if result := <-retried; result.err != nil || result.reply.OperationID != initial.OperationID || result.reply.Status != entry.status || string(result.reply.Body) != entry.response {
			t.Fatalf("retry result lost its identity, status or response: %+v", result)
		}
		conflict, err := handler.forwardOperation(ctx, operationWorkspace, entry.path, "POST", json.RawMessage(entry.conflict), initial.OperationID)
		if err != nil || conflict.Status != 409 || operationErrorCode(t, conflict) != "OPERATION_CONFLICT" {
			t.Fatalf("different Studio request reused a write receipt: %+v %v", conflict, err)
		}
	}
}
