package server

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const studioFixturePath = "/diagrams/00000000-0000-4000-8000-000000000022/studio"
const studioSceneBatch = `{"baseVersion":3,"actions":[{"type":"scene.upsert","scene":{"id":"00000000-0000-4000-8000-000000000033","name":"Checkout","frameCount":120}}]}`

func TestStudioDevelopmentRESTAndMCPForwardBrowserCommands(t *testing.T) {
	run := studioFixturePath + "/runs/00000000-0000-4000-8000-000000000044"
	assertSemanticTransportParity(t, []semanticTransportCase{
		{studioFixturePath, "GET", `null`, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"project":null,"definitions":[],"capabilities":{"authoringActions":["scene.upsert"],"maxBatchActions":32,"validateBatch":true}}`, 200},
		{studioFixturePath + "/commands/validate", "POST", studioSceneBatch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":3,"actionCount":1}`, 200},
		{studioFixturePath + "/commands", "POST", studioSceneBatch, `{"diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"results":[{"type":"scene.upsert","id":"00000000-0000-4000-8000-000000000033"}]}`, 200},
		{studioFixturePath + "/runs", "POST", `{"baseVersion":4,"seed":42,"durationSeconds":8,"useModelBehaviors":true}`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 201},
		{run, "GET", `null`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"running","state":{"tick":1000,"score":{"position":{"sceneId":"00000000-0000-4000-8000-000000000033","frame":10}},"inputs":[{"tick":450,"sequence":1,"intent":{"kind":"hold"}}]}}`, 200},
		{run + "/controls", "POST", `{"kind":"reset"}`, `{"id":"00000000-0000-4000-8000-000000000044","diagramId":"00000000-0000-4000-8000-000000000022","baseVersion":4,"seed":42,"durationSeconds":8,"status":"paused"}`, 200},
		{studioFixturePath, "GET", `null`, `{"error":"Open the opted-in Studio development workspace to use Studio commands.","code":"STUDIO_COMMAND_UNAVAILABLE"}`, 404},
		{studioFixturePath, "GET", `null`, `{"error":"Studio commands are available only in local diagrams outside an active collaboration room.","code":"STUDIO_SHARED_UNSUPPORTED"}`, 403},
		{studioFixturePath + "/commands", "POST", studioSceneBatch, `{"error":"The diagram version changed.","code":"VERSION_CONFLICT"}`, 409},
		{studioFixturePath + "/commands/validate", "POST", studioSceneBatch, `{"error":"The diagram version changed.","code":"VERSION_CONFLICT"}`, 409},
		{studioFixturePath + "/commands", "POST", `{"baseVersion":4,"actions":[{"type":"physics.enable","spriteId":"00000000-0000-4000-8000-000000000055"}]}`, `{"error":"Choose a sprite in this project."}`, 422},
	})
}

func TestStudioEndpointDiscoveryResolvesBundledContract(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "docs", "openapi.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	for path, required := range map[string][]string{
		"/diagrams/{diagramId}/studio/commands/validate":     {"StudioCommandBatch", "StudioCommandValidation", "StudioAction"},
		"/diagrams/{diagramId}/studio/runs/{runId}/controls": {"StudioRunControl", "StudioRun", "StudioRunState", "StudioPhysicsRunProjection", "SimulationState"},
	} {
		output, err := endpointOpenAPI(data, path, "POST")
		if err != nil {
			t.Fatal(err)
		}
		doc := decodeEndpointDocument(t, output)
		requireResolvedEndpointReferences(t, doc)
		post := doc["paths"].(map[string]any)[path].(map[string]any)["post"].(map[string]any)
		if post["x-visual-nerve-dev-only"] != true {
			t.Fatal("MCP endpoint discovery lost the Studio development gate", path)
		}
		schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
		for _, name := range required {
			if schemas[name] == nil {
				t.Fatal("MCP endpoint discovery dropped", name)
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
		{studioFixturePath + "/runs", `{"baseVersion":4,"seed":42}`, `{"baseVersion":4,"seed":43}`, `{"id":"00000000-0000-4000-8000-000000000044","status":"paused"}`, 201},
		{studioFixturePath + "/runs/00000000-0000-4000-8000-000000000044/controls", `{"kind":"physics-command","command":{"kind":"impulse","bodyId":"00000000-0000-4000-8000-000000000055","x":4,"y":0}}`, `{"kind":"reset"}`, `{"id":"00000000-0000-4000-8000-000000000044","acceptedPhysicsTick":50}`, 200},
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
