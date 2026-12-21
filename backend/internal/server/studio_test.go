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
	"reflect"
	"strings"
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
		{studioFixturePath + "/duplicate", "POST", `{"baseVersion":3,"name":"Checkout copy"}`, `{"diagramId":"00000000-0000-4000-8000-000000000088","baseVersion":1,"name":"Checkout copy"}`, 201},
		{studioFixturePath + "/commands", "POST", studioSceneBatch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"scene.upsert","id":"00000000-0000-4000-8000-000000000033"}]}`, 200},
		{studioFixturePath + "/commands/validate", "POST", remove, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":3}`, 200},
		{studioFixturePath + "/commands", "POST", remove, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"results":[{"type":"sprite.remove","id":"00000000-0000-4000-8000-000000000031"},{"type":"span.remove","id":"00000000-0000-4000-8000-000000000032"},{"type":"channel.remove","id":"00000000-0000-4000-8000-000000000033"}]}`, 200},
		{studioFixturePreparePath, "POST", studioFixturePrepareInput, studioFixturePrepareSummary, 200},
		{studioFixturePath + "/runs", "POST", `{"baseVersion":4,"seed":42,"durationSeconds":8,"useModelBehaviors":true}`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 201},
		{run, "GET", `null`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"running","state":{"tick":1000,"score":{"position":{"sceneId":"00000000-0000-4000-8000-000000000033","frame":10}},"inputs":[{"tick":450,"sequence":1,"intent":{"kind":"hold"}}]}}`, 200},
		{run + "/controls", "POST", `{"kind":"reset"}`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 200},
		{run + "/controls", "POST", studioFixtureGuardedSignal, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 200},
		{studioFixturePath, "GET", `null`, `{"error":"Open the Studio workspace to use Studio commands.","code":"STUDIO_COMMAND_UNAVAILABLE"}`, 404},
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

func TestStudioGIFOptionsForwardUnchanged(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[{"type":"cast.gif.import","castId":"00000000-0000-4000-8000-000000000033","name":"Lights","data":"R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAkQBADs=","imageOptions":{"mode":"import","paletteId":"00000000-0000-4000-8000-000000000044","name":"Lights palette","useAsMovie":false}}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"cast.gif.import","id":"00000000-0000-4000-8000-000000000033"}]}`, 200},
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

func TestStudioSpriteTransformForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000033","changes":{"transform":{"flipH":true,"flipV":false,"skewDeg":-22.5}}}]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000033"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, term := range []string{"capabilities.studioSpriteTransforms is true", "changes.transform", "flipH", "flipV", "skewDeg", "-21474836.48", "21474836.47", "collider remains rigid"} {
		if !strings.Contains(mcpAPIGuide, term) {
			t.Errorf("Missing transform guidance for %q", term)
		}
	}
}

func TestStudioSpriteQuadForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000033","changes":{"transform":{"quad":[{"x":0.25,"y":0.25},{"x":1,"y":0},{"x":1,"y":1},{"x":0,"y":1}]}}},
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000044","changes":{"transform":{"quad":null}}}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000033"},{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000044"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":2}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, term := range []string{"capabilities.studioSpriteQuad is true", "changes.transform.quad", "top left, top right, bottom right and bottom left", "0.0001", "quad to null"} {
		if !strings.Contains(mcpAPIGuide, term) {
			t.Errorf("Missing quad guidance for %q", term)
		}
	}
}

func TestStudioSpriteTrailsForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[
		{"type":"sprite.place","spriteId":"00000000-0000-4000-8000-000000000033","castId":"00000000-0000-4000-8000-000000000044","position":{"xPx":10,"yPx":20},"ink":{"kind":"blend"},"trails":true},
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000033","changes":{"trails":false}}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"sprite.place","id":"00000000-0000-4000-8000-000000000033"},{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000033"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":2}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, term := range []string{"capabilities.studioSpriteTrails is true", "studio-light-trails (Light trails)", "Light pen", "Eraser", `"trails":true`, "changes.trails", "false to clear"} {
		if !strings.Contains(mcpAPIGuide, term) {
			t.Errorf("Missing Trails guidance for %q", term)
		}
	}
}

func TestStudioSpriteInkForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[
		{"type":"sprite.place","spriteId":"00000000-0000-4000-8000-000000000033","castId":"00000000-0000-4000-8000-000000000044","position":{"xPx":10,"yPx":20},"ink":{"kind":"mask","castId":"00000000-0000-4000-8000-000000000055"}},
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000033","changes":{"ink":{"kind":"addPin"}}},
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000066","changes":{"ink":null}}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"sprite.place","id":"00000000-0000-4000-8000-000000000033"},{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000033"},{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000066"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":3}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, term := range []string{"capabilities.studioSpriteInk is true", "changes.ink as null", "mask", "backgroundTransparent", "notCopy", "blend", "matte:true", "capabilities.studioSpriteBackdropInk is true", "studio-orbit-lights (Orbit lights)", "Lens", "Cobalt", "addPin", "subtractPin", "darkest", "lightest", "notReverse", "notTransparent", "notGhost"} {
		if !strings.Contains(mcpAPIGuide, term) {
			t.Errorf("Missing Ink guidance for %q", term)
		}
	}
}

func TestStudioSpriteColorInkForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000033","changes":{"ink":{"kind":"darken","foreground":"#101010","background":"#e0c0a0"}}},
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000044","changes":{"ink":{"kind":"lighten","foreground":"#000000","background":"#ffa040"}}},
		{"type":"sprite.update","spriteId":"00000000-0000-4000-8000-000000000055","changes":{"ink":{"kind":"mask","castId":"00000000-0000-4000-8000-000000000066","colorMode":"rgb"}}}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000033"},{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000044"},{"type":"sprite.update","id":"00000000-0000-4000-8000-000000000055"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":3}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, term := range []string{"capabilities.studioSpriteColorInk is true", `"darken"`, `"lighten"`, "foreground", "background", `"colorMode":"rgb"`} {
		if !strings.Contains(mcpAPIGuide, term) {
			t.Errorf("Missing color Ink guidance for %q", term)
		}
	}
}

func TestStudioFilmLoopForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[
		{"type":"filmLoop.capture","name":"Flap","sceneId":"00000000-0000-4000-8000-000000000033","firstFrame":0,"endFrame":5,"spanIds":["00000000-0000-4000-8000-000000000051"]},
		{"type":"filmLoop.update","castId":"00000000-0000-4000-8000-000000000099","changes":{"framing":"center","audio":false}},
		{"type":"sprite.filmLoop","spriteId":"00000000-0000-4000-8000-000000000029","settings":null},
		{"type":"filmLoop.restore","castId":"00000000-0000-4000-8000-000000000099","sceneId":"00000000-0000-4000-8000-000000000033","firstFrame":10}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[
		{"type":"filmLoop.capture","id":"00000000-0000-4000-8000-000000000002"},
		{"type":"filmLoop.update","id":"00000000-0000-4000-8000-000000000099"},
		{"type":"sprite.filmLoop","id":"00000000-0000-4000-8000-000000000029"},
		{"type":"filmLoop.restore","id":"00000000-0000-4000-8000-000000000003","spanIds":["00000000-0000-4000-8000-000000000003"],"audioClipIds":[]}
	]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":4}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, phrase := range []string{"filmLoop.capture", "filmLoop.restore", "filmLoop.update", "sprite.filmLoop", "offsetFrames", "audioClipIds", "20,000 active sprite frames", "settings null"} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Film Loop guidance for %q", phrase)
		}
	}
}

func TestStudioMotionForwarding(t *testing.T) {
	const batch = `{"baseVersion":3,"actions":[
		{"type":"span.recordMotion","sceneId":"00000000-0000-4000-8000-000000000033","firstFrame":0,"keySpacing":2,
		 "takes":[{"spanId":"00000000-0000-4000-8000-000000000051","positions":[{"xPx":2.5,"yPx":0},{"xPx":10,"yPx":2}]}]},
		{"type":"track.positionTween","trackId":"00000000-0000-4000-8000-000000000099","tween":{"curvature":1,"smoothChanges":true},
		 "segments":[{"keyframeId":"00000000-0000-4000-8000-000000000021","curvature":null}]}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"span.recordMotion","id":"00000000-0000-4000-8000-000000000051"},{"type":"track.positionTween","id":"00000000-0000-4000-8000-000000000099"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":2}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, phrase := range []string{
		"span.recordMotion", "keySpacing", "20,000 positions", "track.positionTween", "curvature from 0 to 2", "continuous", "smoothChanges", "null tween", "null curvature", "omitted curvature",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Score motion guidance for %q", phrase)
		}
	}
}

func TestStudioSpaceToTimeForwarding(t *testing.T) {
	const ids = `"sceneId":"00000000-0000-4000-8000-000000000033","spanIds":["00000000-0000-4000-8000-000000000052","00000000-0000-4000-8000-000000000051"]`
	const batch = `{"baseVersion":3,"actions":[{"type":"span.spaceToTime",` + ids + `,"separation":0,"exposure":2}]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"span.spaceToTime","id":"00000000-0000-4000-8000-000000000051"}]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, phrase := range []string{
		"capabilities.authoringActions for span.spaceToTime", "adjacent channels", "ascending Score channel order", "Omit exposure", "separation 2 take 16 frames", "retained span UUID",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Space to Time guidance for %q", phrase)
		}
	}
}

func TestStudioScoreFramesForwarding(t *testing.T) {
	const scene = `"00000000-0000-4000-8000-000000000033"`
	const target = `"00000000-0000-4000-8000-000000000034"`
	const channel = `"00000000-0000-4000-8000-000000000051"`
	const batch = `{"baseVersion":3,"actions":[
		{"type":"frames.insert","sceneId":` + scene + `,"frame":0,"count":3},
		{"type":"frames.copy","sceneId":` + scene + `,"firstFrame":1,"endFrame":4,"targetSceneId":` + target + `,"targetFrame":0,"channelIds":[` + channel + `],"effects":["audio","frameCode"],"truncate":true},
		{"type":"frames.delete","sceneId":` + scene + `,"firstFrame":1,"endFrame":4,"shift":false}
	]}`
	const result = `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[
		{"type":"frames.insert","id":` + scene + `},{"type":"frames.copy","id":` + target + `},{"type":"frames.delete","id":` + scene + `}
	]}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath + "/commands/validate", "POST", batch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":3}`, 200},
		{studioFixturePath + "/commands", "POST", batch, result, 200},
	})
	for _, phrase := range []string{"frames.insert", "frames.delete", "frames.copy", "shift:false", "truncate:true", "targetChannelId", "sourceOffsetFrames"} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Score frame guidance for %q", phrase)
		}
	}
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

func TestStudioCastFramesMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioCastFrames", "span.upsert with span.castFrames", "256 entries",
		"relative to firstFrame", "strictly increasing", "castFrames: []", "Matte requires PNG",
		"capabilities.studioPanoramas", "cast.panorama.import", "capabilities.studioPanoramaScripts", "stage-panorama", "ptToHotSpotID", "cancelNavigation", "sprite.pivot", "Cast to Time", "capabilities.studioAnimatedGifs", "cast.gif.import", "lockStep", "changes.gif", "state.score.gifFrames",
		"capabilities.studioGifPalettes", "imageOptions", "content.frames[].paletteIndices", `"mode":"convert"`,
		"pause gif sprite light", "resume gif sprite light", "rewind gif sprite light", "set gifFrame of sprite light to 1", "widthScale", "heightScale", "mix shapes and images",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Cast frame guidance for %q", phrase)
		}
	}
}

func TestStudioVectorMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioVectorShapes", "member.content.kind=\"vector\"", "intrinsicSize",
		"relative in and out handles", "strokeWidthPx", "even-odd", "linear or radial", "offsetX and offsetY",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing vector Cast guidance for %q", phrase)
		}
	}
}

func TestStudioSpriteRegistrationMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioSpriteRegistration", "studio-semaphore (Signal yard)", "Signal arm", "content.regPoint", "changes.pivot", "sprite.placeAtPlayhead",
		"spriteLoc", "cast.upsert", "cast.image.replace", "from -8 through 9", "transform center",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing sprite registration guidance for %q", phrase)
		}
	}
}

func TestStudioSpriteHitsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioSpriteHits", "studio-matte (Matte lab)", "changes.matte", "intersects(event.spriteId, target)", "within(event.spriteId, target)",
		"spriteHits", "32 distinct ordered pairs", "firstId", "secondId", "transformed boxes", "spriteGeometry",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing sprite hit guidance for %q", phrase)
		}
	}
}

func TestStudioGeometryValuesMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioGeometryValues", "studio-minimap (Map explorer)", "point(x, y)", "rect(left, top, right, bottom)",
		"spriteLoc(event.spriteId)", "spriteRect(event.spriteId)", "setSpritePosition", "setSpriteRect",
		"state.behaviors.spritePosition", "widthPx and heightPx", "spriteGeometry",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing geometry value guidance for %q", phrase)
		}
	}
}

func TestStudioMoveableSpritesMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioMoveableSprites", "studio-moveable (Parcel sorting)", "span.moveable",
		"moveableSprite(event.spriteId)", "spriteConstraint(event.spriteId)", "setSpriteMoveable",
		"state.behaviors.moveableSprites", "state.behaviors.spritePosition", "empty instanceId",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing moveable sprite guidance for %q", phrase)
		}
	}
}

func TestStudioScorePuppetsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioScorePuppets", "studio-handoff (Score handoff)", "state.behaviors.puppetChannels",
		"puppetSprite 1, true", "puppetSprite 1, false", "set puppet of sprite to true",
		"state.score.activeSpanIds", "state.score.activeSpriteIds", "state.preview", "scene exit",
		"Runtime sprites use a separate channel field", "Only the numbered form includes scoreChannel",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Score puppet guidance for %q", phrase)
		}
	}
}

func TestStudioRuntimeVectorMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioRuntimeVectors", "studio-vector-wings (Vector wings)", "Butterfly wings",
		"state.behaviors.runtimeVectors", "vectorPointCount", "vectorClosed", "vectorInHandle", "vectorOutHandle",
		"place sprite 1 from vector", "add path to vector", "copy vector", "256 points per vector",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing runtime vector guidance for %q", phrase)
		}
	}
}

func TestStudioRuntimeBitmapsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioRuntimeBitmaps", "studio-pixel-arcade (Pixel arcade)", "state.behaviors.runtimeBitmaps",
		`create bitmap "Lamp" size 40, 30`, `draw rectangle on bitmap "Lamp"`, `fill ellipse on bitmap "Lamp"`,
		`set pixel of bitmap "Lamp"`, `getPixel("Lamp", 5, 6)`, `copy pixels from bitmap "Lamp" to bitmap "Sign" at 0, 0 mask "Mask"`,
		`place sprite 1 from bitmap "Lamp"`, "pngBase64", "262144 pixels per tick", "Trials start empty",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing runtime bitmap guidance for %q", phrase)
		}
	}
}

func TestStudioFieldScrollMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioFieldScroll", "state.behaviors.observeFieldScroll", "stage-field-scroll",
		"scrollTop(target)", "scrollByLine target, 1", "scrollByPage target, -1", "set scrollTop of target to 0",
		"setScrollTop", "lineTops", "maxTop", "scrollMeasured", "scrollRevision", "observedRevision",
		"capabilities.studioBooleanExpressions", "capabilities.studioFieldMetrics", "lineCount(id)", "lineHeight(id, n)", "pageHeight(id)",
		"linePosToLocV(id, n)", "locVToLinePos(id, y)", "lastLineHeight", "scrollLayouts",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing field scroll guidance for %q", phrase)
		}
	}
}

func TestStudioTextPointsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioTextPoints", "state.behaviors.fields.observeTextPoints", "locToCharPos(id, point)",
		"charPosToLoc(id, n)", "pointToChar(id, point)", "pointToWord(id, point)", "pointToLine(id, point)", "pointToParagraph(id, point)",
		"pointToItem(id, point)", "pointInHyperlink(id, point)", "pointToLink(id, point)", "glyphs", "box", "stageQuad", "link name", "pointOnlyIds",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing text point guidance for %q", phrase)
		}
	}
}

func TestStudioLingoBranchesMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioLingoBranches", "case lane of", "1, 2: put 10", "otherwise: put 0", "end case",
		"first match", "if lane = 2 then put 15", "else if",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Studio branch guidance for %q", phrase)
		}
	}
}

func TestStudioListCommandsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioLingoLoops", "repeat with i = 1 to 3", "repeat with i = 3 down to 1", "repeat with n in [2, 4, 6]",
		"repeat while total < 10", "next repeat", "exit repeat", "end repeat", "32 iterations",
		"capabilities.studioListCommands", "property words as list of symbol = []",
		"append words, #red", "words.addAt(1, #blue)", "getAt(words, 1)", "words[1]",
		"sort words", "add words, #green", `{"sorted":["blue","green","red"]}`,
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing list command guidance for %q", phrase)
		}
	}
}

func TestStudioShowVariablesMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"set answer to visit * 5", "answer = visit * 5",
		"capabilities.studioShowVariables", "showLocals", "showGlobals", "name = value",
		"shares the put budget in result.output", "A trial inspects its own variables",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing variable inspection guidance for %q", phrase)
		}
	}
}

func TestStudioScriptTraceMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioScriptTrace", "the trace = TRUE", `the traceLogFile = "Run.txt"`,
		"state.behaviors.traceSettings", "result.nextTraceSettings", `category "statement"`,
		"The bridge never reads live log entries", "Trials omit load records",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing script trace guidance for %q", phrase)
		}
	}
}

func TestStudioPropertyListsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioPropertyLists", `property player as propList = [#name:"Johan", #score:0, #rounds:[1,"two"]]`,
		"player.score = player.score + 5", "player.rounds[1] = player.score", "result.properties.player",
		`{"type":"symbol","value":"score"}`, "Preserve duplicate keys",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing property list guidance for %q", phrase)
		}
	}
}

func TestStudioTextChunksMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioTextChunks", "char 1 to 3 of label", "label.char[1..3]", "the number of words in label", "label.word.count",
		"the last line of label", "item 2 of label", `set the itemDelimiter to "|"`, `put "box" into word 2 of label`,
		"chars(label, 1, 3)", `offset("box", label)`, "Unicode code points", `put "red pen" into label`, `put "!" after fieldText(event.spriteId)`,
		"capabilities.studioRichTextChunks", "delete word 1 of label", "delete label.line[2].word[1]",
		"delete char 1 of fieldText(event.spriteId)", `put "Open" into word 2 of fieldText(event.spriteId)`,
		"setFieldText with the complete text and updated runs", "clears the inline runs",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing text chunk guidance for %q", phrase)
		}
	}
}

func TestStudioTextHitMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioTextHits", "observedRevision", "state.behaviors.itemDelimiter",
		"mouseChar()", "mouseLine()", "mouseWord()", "mouseItem()", "select mouseParagraph", "select mouseField",
		`set itemDelimiter to "|"`, "itemDelimiter()", "setItemDelimiter", "setFieldSelection",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing field hit guidance for %q", phrase)
		}
	}
}

func TestStudioEditShortCutsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioEditShortCuts", "state.behaviors.editShortCutsEnabled",
		"capabilities.studioRichPaste", "1–64 sorted, non-overlapping StudioTextRun ranges",
		"studio-print-desk (Print desk)", "Masthead", "Print controls", "HTML proof", "RTF proof",
		"capabilities.studioFieldFormats", "fieldHTML(id)", "fieldRTF(id)", "set fieldHTML of sprite to",
		"set fieldRTF of sprite to", "setFieldText with spriteId, decoded text and optional runs",
		"relative to the pasted text", "Omit runs to inherit formatting",
		"set editShortCutsEnabled to false", "editShortCutsEnabled()", "setEditShortCutsEnabled",
		`"input":"paste"`, `"input":"composition"`,
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing field clipboard guidance for %q", phrase)
		}
	}
}

func TestStudioKeyboardMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioKeyboardEvents", "stage-key", "state.behaviors.keyTargets", "heldCodes", "lastKeyCode()",
		"capabilities.studioLingoKeyHandlers", "on keyDown", "end keyDown", "on keyUp", "end keyUp",
		"the controlDown", "the commandDown", "the shiftDown", "the optionDown", "editable text fields",
		"keyboard.commandModifier", "meta on Apple platforms", "ctrl elsewhere",
		"capabilities.studioKeyNavigation", "primaryKey, spriteKey, castKey, frameKey and movieKey",
		"case (the keyCode) of", "124: go to frame 15", "gotoScoreFrame", "go to the frame", "go to marker target",
		"capabilities.studioLingoKeys", "the keyPressed", "keyPressed()", "the keyCode", "keyPressed(0)",
		`keyPressed("KeyA")`, `keyPressed("q")`, `"heldKeys":["b","q"]`, "fixed snapshot even inside repeat",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing keyboard guidance for %q", phrase)
		}
	}
}

func TestStudioPointerNavigationMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioPointerEvents", "studio-postcards (Coast postcards)", "Turn card",
		"capabilities.studioPlaySequences", "state.score.sequenceDepth", "play done",
		"capabilities.studioPlayContinuations", "resumedFromLine", "suspendedAtLine",
		"capabilities.studioAudioFormats", "audio/wav", "audio/mpeg for MP3", "audio/ogg for one Vorbis or Opus stream", "audio/flac for native FLAC",
		"capabilities.studioMediaTransport", "state.behaviors.media.videos", "state.behaviors.media.sounds", "set movieTime of sprite screen to 180",
		"capabilities.studioVectorDirectToStage", "changes.directToStage", "state.behaviors.spriteDirectToStage", "runtimeSprites[].directToStage", "trace[].spriteDirectToStageSamples", "setSpriteDirectToStage", "setChannelDirectToStage",
		"capabilities.studioDirectToStage", "content.directToStage", "state.behaviors.directToStage", "state.behaviors.trace[].directToStageSamples", "setDirectToStage", "set directToStage of member",
		"capabilities.studioVideoTracks", "content.audioTrack", "content.textTrack", "stage-track", "state.behaviors.media.tracks", "setTrackEnabled", "trackText",
		"capabilities.studioMediaRanges", "set startTime of sprite screen to 60", "set stopTime of sprite screen to 180",
		`play sound 1 member "Theme" from 1000 ms to 3000 ms`, `queue sound 1 member "Theme" to 500 ms`, "queueRanges",
		"capabilities.studioMediaCues", "content.cuePoints", "event.cuePointNumber", "event.cuePointName", "event.channel", "event.timeMs", "bind an audio member by castId",
		"capabilities.studioMediaCueReads", "embedded WAV markers", "cuePointCount", "cuePointNames", "cuePointTimes", "mostRecentCuePoint", "isPastCuePoint", "state.behaviors.trace[].mediaCuePositions",
		"cuePassed", "mediaEnded", "frameCuePassed", "frameMediaEnded", "castCuePassed", "castMediaEnded", "spriteCuePassed", "spriteMediaEnded", `signal score "release"`,
		"capabilities.studioInputWaits", `"kind":"waitInput"`, `"kind":"waitTime"`, `"durationMs":1250`, "state.score.inputWait", "state.score.timeWait", `"kind":"wait-input"`, "timeReady",
		"capabilities.studioMediaWaits", "cue.upsert", `"kind":"waitMedia"`, "cuePointMs", "nextCue:true", "state.score.mediaWait", "state.score.mediaOffsets", "mediaReady",
		"capabilities.studioSoundMix", "set pan of sound 1 to -100", "fade in sound 1 over 2000 ms", "fade out sound 1 over 1500 ms", "fade sound 1 to 0.6 over 2000 ms", "pendingPan",
		"studio-keyboard (Color keys)", "Play keys", "MP3, Ogg Vorbis, Ogg Opus and FLAC", "keys 1 to 4",
		"studio-postcards, studio-night-mix, studio-keyboard, studio-sunrise", "studio-night-mix (Night mix)", "Tape start and Mix", "Bass line and Bells", "Bass, Bells, Both, Swap, Fade out and Fade in",
		"capabilities.studioScoreEffects", "scoreEffects.set", "project.disabledScoreEffects", "disabled:[]", "frameCode",
		"capabilities.studioBitmapConversion", "cast.image.convert", "sourceCastId", `"depth":1`, `"depth":"rgba","dither":false`, "trimWhite",
		"capabilities.studioIndexedPng", "cast.image.palette", "content.paletteIndices", `"mode":"nearest"`, `"mode":"index"`, `"mode":"original"`, `"useAsMovie":true`,
		"capabilities.studioPalettes", `"kind":"palette"`, "palette.set", "palette.upsert", "palette.remove", "project.paletteCastId", "project.palettePoints", "intervalFrames", "STUDIO_PALETTE_FRAME_IN_USE",
		"capabilities.studioPaletteTransitions", `"betweenMs":1500`, `"fadeVia":"black"`, "state.score.paletteWait", "paletteReady",
		"capabilities.studioPictureTransitions", "transition.upsert", "dissolve, wipe or push", "from:{sceneId,frame}", "area:{x,y,width,height}", "STUDIO_TRANSITION_OVERLAP",
		"capabilities.studioTempoFps", "tempo.upsert", "exactly one of rate or fps", "23.976", "project.tempoPoints", "tempo.remove",
		"capabilities.studioScoreTransport", "state.score.scriptTempoFps", "frameTempo()", "step score forward", "puppetTempo 0", "authoredFrameTempo",
		"capabilities.studioLingoClock", "the milliseconds", "the ticks", "startTimer", "resetElapsedTimer", "state.behaviors.timerStartTick", "put the long time", "epochMs at tick zero, locale and timeZone",
		"capabilities.studioDateObjects", `date("20240229")`, "date(2024, 2, 29)", "set today to the systemDate", "put today.seconds", "put date(20240301) - date(20240228)",
		"capabilities.studioNumericConversions", "float(value)", "integer(value)", "floatP(value)", "integerP(value)", "string(value)",
		"capabilities.studioMath", "7 mod 4", "sqrt(3)", "sqrt(3.0)", "sin(PI / 2)", "power(2, 3)", "exp(1)", "log(2.0)",
		"capabilities.studioRandom", "random(limit)", "the randomSeed = 42", "set the randomSeed to 42", "state.behaviors.randomSeed", "nextRandomSeed", "setRandomSeed",
		"capabilities.studioFloatPrecision", "set the floatPrecision to 3", "the floatPrecision = -3", "state.behaviors.floatPrecision", "nextFloatPrecision", "setFloatPrecision",
		"capabilities.studioValueExpressions", "value(text)", `put value("3 + 2 * 4")`, `value("the sqrt of" && "9")`, `voidP(value("penny"))`,
		"capabilities.studioDecimalState", "property factor as decimal = 1.25", "global subtotal as decimal = 0.125",
		"capabilities.studioFrameNavigation", "go the frame", "go loop", "gotoScoreFrame", "loopScoreMarker",
		"on castPointer", "go to marker target", `event.phase == "up"`, "upOutside",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Stage pointer navigation guidance for %q", phrase)
		}
	}
}

func TestStudioPrimaryScriptsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioPrimaryScripts", "state.behaviors.primaryScripts", "state.inputs[].flushed",
		"studio-constellation (Constellation)",
		`set mouseDownScript to "gate"`, "mouseUpScript", "keyDownScript", "keyUpScript", "flushInputEvents()",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing primary script guidance for %q", phrase)
		}
	}
}

func TestStudioInputStateMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioInputState", "state.behaviors.inputState", "observeKeyActivity",
		"hitSpriteId and inside together", "mouseSprite()", "clickOn()", "lastEventTicks()",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing input state guidance for %q", phrase)
		}
	}
}

func TestStudioRuntimeSpritesMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioRuntimeSprites", "studio-pinwheels (Pinwheels)", "state.behaviors.runtimeSprites",
		"capabilities.studioRuntimeGifs", "set gifFrame of sprite 1 to 2", "state.score.gifFrames by spriteId",
		"pauseChannelGif", "resumeChannelGif", "rewindChannelGif", "setChannelGifFrame", "trace[].runtimeGifSamples",
		"capabilities.studioTimerObjects", "studio-launch-clock (Launch clock)", "timerRemainingMs", "set handler of timer",
		"capabilities.studioLingoTimeouts", "state.behaviors.timeoutState", "timeoutLength", "timeoutLapsed", "timeoutMouse",
		"timeoutKeyDown", "timeoutPlay", "pauseState", `set the timeoutScript to "wake"`, `on timeOut "wake"`, "setTimeoutProperty",
		`place sprite 1 from member "Badge" at 40, 50 size 60, 60`, "remove sprite 1", "spriteChannel(event.spriteId)",
		"set angle of sprite 1", "set visible of sprite 1", "set layer of sprite 1", "set text of sprite 1",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing runtime sprite guidance for %q", phrase)
		}
	}
}

func TestStudioDrawingsMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioDrawings", "studio-sunrise (Scripted sunrise)", "On startmovie", "end startMovie",
		"draw rectangle", "draw ellipse", "draw line", "erase drawing", "state.behaviors.drawings",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing scripted Stage guidance for %q", phrase)
		}
	}
}

func TestStudioSpriteEditabilityMCPGuide(t *testing.T) {
	for _, phrase := range []string{
		"capabilities.studioSpriteEditability", "studio-proof (Proof sheet)", "changes.editable",
		"state.behaviors.fields.values[].editable", "fieldEditable(id)",
		"set editable of sprite to enabled", "set editable of member to enabled",
	} {
		if !strings.Contains(mcpAPIGuide, phrase) {
			t.Errorf("Missing Studio field guidance for %q", phrase)
		}
	}
}

func TestStudioEndpointDiscoveryResolvesBundledContract(t *testing.T) {
	handler, full := bundledMCPServer(t)
	bundle := decodeEndpointDocument(t, []byte(full))
	const studio = "/diagrams/{diagramId}/studio"
	const frameJob = studio + "/frame-exports/{jobId}"
	const castCatalog = studio + "/cast-collections"
	const castPreview = castCatalog + "/{collectionId}/preview"
	for _, endpoint := range []struct {
		method, path, request, status, response string
		dependencies                            []string
	}{
		{"GET", studio, "", "200", "StudioDocument", []string{"StudioAuthoringCapabilities", "StudioProjectRecord", "StudioSprite", "StudioCastFrame", "StudioFilmLoopSource", "StudioSpriteFilmLoop", "StudioPositionTween", "StudioPropertyBindingSource", "StudioPropertyBindingTarget", "StudioTextRun"}},
		{"POST", studio + "/commands", "StudioCommandBatch", "200", "StudioCommandResult", []string{"StudioAction", "StudioSpan", "StudioCastFrame", "StudioSpriteChanges", "StudioBehaviorTarget", "StudioImageData", "StudioGifData", "StudioGifFrame", "StudioGifPlayback", "StudioBodyPoseChanges", "StudioSpanRangeEdit", "StudioPropertyBinding", "StudioTextRun", "StudioFilmLoopSource", "StudioFilmLoopChanges", "StudioFilmLoopBounds", "StudioMotionTake", "StudioPositionSegmentEdit"}},
		{"POST", studio + "/commands/validate", "StudioCommandBatch", "200", "StudioCommandValidation", []string{"StudioAction", "StudioSpan", "StudioCastFrame", "StudioSpriteChanges", "StudioBehaviorTarget", "StudioImageData", "StudioGifData", "StudioGifFrame", "StudioGifPlayback", "StudioBodyPoseChanges", "StudioSpanRangeEdit", "StudioPropertyBinding", "StudioFilmLoopSource", "StudioFilmLoopChanges", "StudioFilmLoopBounds", "StudioMotionTake", "StudioPositionSegmentEdit"}},
		{"POST", studio + "/duplicate", "StudioDuplicateInput", "201", "StudioDuplicateResult", nil},
		{"POST", studio + "/behavior-trials", "StudioBehaviorTrialInput", "200", "StudioBehaviorTrial", []string{"StudioBehaviorTrialSavedSelector", "StudioBehaviorTrialCapturedSelector", "StudioBehaviorTrialEffect", "StudioSpriteGeometry", "StudioDrawRectangle", "StudioDrawEllipse", "StudioDrawLine", "StudioBehaviorTrialDiagnostic", "StudioFieldValue", "StudioFieldStyle", "StudioTextRun", "StudioFieldLayout"}},
		{"GET", castCatalog, "", "200", "StudioCastCollectionCatalog", []string{"StudioCastCollectionSummary", "StudioCastCollectionMember", "StudioCastCollectionBehavior"}},
		{"POST", castCatalog, "StudioCastCollectionCreate", "201", "StudioCastCollectionSummary", []string{"StudioCastCollectionMember", "StudioCastCollectionBehavior"}},
		{"POST", castPreview, "StudioCastCollectionSelection", "200", "StudioCastCollectionPreview", []string{"StudioCastCollectionSourceMarker", "StudioCastCollectionBehaviorReference", "StudioMarker"}},
		{"POST", castCatalog + "/{collectionId}/import", "StudioCastCollectionImport", "201", "StudioCastCollectionImportResult", nil},
		{"POST", "/studio/project-imports", "StudioProjectImportInput", "201", "StudioProjectUpload", nil},
		{"PUT", "/studio/project-imports/{transferId}", "StudioProjectUploadChunk", "200", "StudioProjectUpload", nil},
		{"POST", "/studio/project-imports/{transferId}/commit", "StudioProjectImportCommit", "201", "StudioProjectImportResult", nil},
		{"POST", "/studio/project-exports", "StudioProjectExportInput", "201", "StudioProjectDownload", nil},
		{"GET", "/studio/project-exports/{transferId}", "", "200", "StudioProjectDownloadChunk", nil},
		{"POST", studio + "/player-packages/prepare", "StudioPlayerPackageInput", "200", "StudioPreparedPlayerPackage", []string{"StudioPlayerSelection", "StudioPlayerRunOptions"}},
		{"POST", studio + "/runs", "StudioRunInput", "201", "StudioRun", []string{"StudioPosition", "StudioPreviewReplacement", "StudioReadyReplacement", "StudioRunState"}},
		{"GET", studio + "/runs/{runId}", "", "200", "StudioRun", []string{"StudioRunState", "StudioScoreTraceRow", "StudioScoreInputWait", "StudioScoreTimeWait", "StudioScoreMediaWait", "StudioScoreMediaOffset", "StudioBehaviorEvent", "StudioMediaCuePosition", "StudioPuppetChannel", "StudioRuntimeBitmap", "StudioRuntimeVector", "StudioRuntimeSprite", "StudioSpriteGeometry", "StudioDrawing", "StudioDrawRectangle", "StudioDrawEllipse", "StudioDrawLine", "StudioFieldValue", "StudioFieldStyle", "StudioTextRun", "StudioFieldLayout"}},
		{"POST", studio + "/runs/{runId}/controls", "StudioRunControl", "200", "StudioRun", []string{"StudioRunState", "StudioPhysicsRunProjection", "SimulationState", "StudioSpriteActivationInput", "StudioScoreTraceRow", "StudioScoreInputWait", "StudioScoreTimeWait", "StudioScoreMediaWait", "StudioScoreMediaOffset", "StudioBehaviorEvent", "StudioMediaCuePosition", "StudioFieldLayout"}},
		{"POST", studio + "/frame-exports", "StageFrameExportInput", "201", "StageFrameExportJob", []string{"StageFrameExportSource", "StudioPosition"}},
		{"GET", frameJob, "", "200", "StageFrameExportJob", []string{"StageFrameExportSource"}},
		{"DELETE", frameJob, "", "200", "StageFrameExportJob", []string{"StageFrameExportSource"}},
		{"GET", frameJob + "/result", "", "200", "StageFrameExportResult", nil},
		{"GET", "/presentation", "", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/open", "PresentationOpenInput", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/seek", "PresentationSeek", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/play", "PresentationEmptyInput", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/pause", "PresentationEmptyInput", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/rewind", "PresentationEmptyInput", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/forward", "PresentationEmptyInput", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/restart", "PresentationEmptyInput", "200", "PresentationRuntime", nil},
		{"POST", "/presentation/close", "PresentationEmptyInput", "200", "PresentationRuntime", nil},
	} {
		t.Run(endpoint.method+" "+endpoint.path, func(t *testing.T) {
			params, err := json.Marshal(map[string]any{
				"name": "visual_nerve_api_docs",
				"arguments": map[string]string{
					"document": "endpoint", "path": endpoint.path, "method": endpoint.method,
				},
			})
			if err != nil {
				t.Fatal(err)
			}
			result := resultMCP(t, callMCP(t, handler, "tools/call", params))
			content := asAnySlice(result["content"])
			if result["isError"] != false || len(content) != 1 {
				t.Fatal(result)
			}
			doc := decodeEndpointDocument(t, []byte(asAnyObject(content[0])["text"].(string)))
			method := strings.ToLower(endpoint.method)
			paths := asAnyObject(doc["paths"])
			item := asAnyObject(paths[endpoint.path])
			operation := asAnyObject(item[method])
			original := asAnyObject(asAnyObject(bundle["paths"])[endpoint.path])
			if len(paths) != 1 || operation == nil || !reflect.DeepEqual(operation, original[method]) {
				t.Fatal("scoped operation differs from the bundled contract")
			}
			for _, other := range []string{"get", "post", "put", "delete"} {
				if other != method && item[other] != nil {
					t.Fatal("endpoint slice exposed a second method", other)
				}
			}
			studioRequired := strings.HasPrefix(endpoint.path, studio) || strings.HasPrefix(endpoint.path, "/studio/project-") || endpoint.path == "/presentation/restart"
			if (operation["x-visual-nerve-studio-required"] == true) != studioRequired {
				t.Fatal("MCP endpoint discovery changed the development gate")
			}
			request := asAnyObject(operation["requestBody"])
			if endpoint.request == "" && request != nil ||
				endpoint.request != "" && (request["required"] != true || studioDiscoveryJSONRef(request) != "#/components/schemas/"+endpoint.request) {
				t.Fatal("unexpected request contract", request)
			}
			responses := asAnyObject(operation["responses"])
			if studioDiscoveryJSONRef(asAnyObject(responses[endpoint.status])) != "#/components/schemas/"+endpoint.response {
				t.Fatal("unexpected success contract", responses[endpoint.status])
			}
			for code, schema := range map[string]string{"401": "Error", "403": "Error", "404": "Error", "423": "WorkspaceLockedError"} {
				if studioDiscoveryJSONRef(asAnyObject(responses[code])) != "#/components/schemas/"+schema {
					t.Fatal("unexpected access error contract", code, responses[code])
				}
			}
			receipt := endpoint.method != "GET" && endpoint.path != studio+"/commands/validate" && endpoint.path != castPreview && endpoint.path != studio+"/behavior-trials"
			requireStudioDiscoveryParameters(t, operation, endpoint.path, receipt)
			if receipt {
				for code, name := range map[string]string{"409": "OperationConflict", "410": "OperationExpired", "422": "OperationValidation", "426": "OperationProtocolRequired", "429": "OperationLimit", "502": "OperationInvalidAcknowledgment", "503": "OperationUnavailable", "504": "OperationTimeout"} {
					if asAnyObject(responses[code])["$ref"] != "#/components/responses/"+name {
						t.Fatal("unexpected operation receipt error contract", code, responses[code])
					}
				}
			}
			if endpoint.path == studio+"/frame-exports" && !strings.Contains(operation["description"].(string), "429 STAGE_EXPORT_BUSY") {
				t.Fatal("Stage export discovery omitted the browser job-limit error")
			}
			requireResolvedEndpointReferences(t, doc)
			components := asAnyObject(doc["components"])
			fromBundle := asAnyObject(bundle["components"])
			for section, group := range components {
				for name, definition := range asAnyObject(group) {
					if !reflect.DeepEqual(definition, asAnyObject(fromBundle[section])[name]) {
						t.Fatal("scoped component differs from the bundled contract", section, name)
					}
				}
			}
			schemas := asAnyObject(components["schemas"])
			for _, name := range endpoint.dependencies {
				if schemas[name] == nil {
					t.Fatal("MCP endpoint discovery dropped a transitive component", name)
				}
			}
		})
	}
	if len(handler.peers) != 0 {
		t.Fatal("Studio and Explain endpoint contracts must be available offline")
	}
}

func studioDiscoveryJSONRef(body map[string]any) any {
	content := asAnyObject(body["content"])
	media := asAnyObject(content["application/json"])
	return asAnyObject(media["schema"])["$ref"]
}

func requireStudioDiscoveryParameters(t *testing.T, operation map[string]any, path string, receipt bool) {
	t.Helper()
	expected := map[string]string{}
	for _, id := range []string{"diagramId", "runId", "jobId", "collectionId", "transferId"} {
		if strings.Contains(path, "{"+id+"}") {
			expected[id] = "path"
		}
	}
	if receipt {
		expected["X-Visual-Nerve-Operation-Id"] = "header"
	}
	if strings.HasSuffix(path, "/frame-exports/{jobId}/result") || path == "/studio/project-exports/{transferId}" {
		expected["offset"] = "query"
		expected["limit"] = "query"
	}
	for _, parameter := range asAnySlice(operation["parameters"]) {
		field := asAnyObject(parameter)
		name, _ := field["name"].(string)
		location, ok := expected[name]
		if !ok || field["in"] != location || field["required"] != (location == "path") {
			t.Fatal("unexpected endpoint parameter", field)
		}
		delete(expected, name)
	}
	if len(expected) != 0 {
		t.Fatal("missing endpoint parameters", expected)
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

func TestStudioForwardsVideoTrackSelections(t *testing.T) {
	const controls = studioFixtureActivationRun + "/controls"
	const input = `{"kind":"stage-track","spriteId":"00000000-0000-4000-8000-000000000055",`
	const ack = `{"id":"00000000-0000-4000-8000-000000000044","status":"running","acceptedActivationTick":2}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{controls, "POST", input + `"track":1,"enabled":false}`, ack, 200},
		{controls, "POST", input + `"track":4,"enabled":true}`, ack, 200},
		{controls, "POST", input + `"track":5,"enabled":true}`, `{"error":"Choose an existing track on a video sprite."}`, 422},
		{controls, "POST", input + `"track":2,"enabled":true}`, `{"error":"Play the live Stage before switching tracks."}`, 409},
	})
}

func TestStudioPanoramaForwardsLiveControls(t *testing.T) {
	const controls = studioFixtureActivationRun + "/controls"
	const camera = `{"kind":"stage-panorama","spriteId":"00000000-0000-4000-8000-000000000055","nodeId":1,`
	const ack = `{"id":"00000000-0000-4000-8000-000000000044","status":"running","acceptedActivationTick":2}`
	assertSemanticTransportParity(t, []semanticTransportCase{
		{controls, "POST", camera + `"action":"view","pan":-32.5,"tilt":0,"fieldOfView":90}`, ack, 200},
		{controls, "POST", camera + `"action":"hover","hotspotId":0}`, ack, 200},
		{controls, "POST", camera + `"action":"click","hotspotId":1}`, ack, 200},
		{controls, "POST", camera + `"action":"click","hotspotId":0}`, `{"error":"Choose a panorama sprite and a valid camera or hotspot action."}`, 422},
		{controls, "POST", camera + `"action":"click","hotspotId":1}`, `{"error":"Play the live Stage before navigating a panorama."}`, 409},
	})
}
