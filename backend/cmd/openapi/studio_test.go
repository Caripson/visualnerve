package main

import "testing"

func TestStudioContractMarksDevelopmentGateAndReusesWriteReceipts(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	paths := doc["paths"].(map[string]any)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	for _, entry := range []struct{ path, method, success, result string }{
		{studioPath, "get", "200", "StudioDocument"},
		{studioPath + "/commands", "post", "200", "StudioCommandResult"},
		{studioPath + "/runs", "post", "201", "StudioRun"},
		{studioPath + "/runs/{runId}", "get", "200", "StudioRun"},
		{studioPath + "/runs/{runId}/controls", "post", "200", "StudioRun"},
	} {
		op := paths[entry.path].(map[string]any)[entry.method].(map[string]any)
		responses := op["responses"].(map[string]any)
		success := responses[entry.success].(map[string]any)
		result := success["content"].(map[string]any)["application/json"].(map[string]any)["schema"].(map[string]any)
		if op["x-visual-nerve-dev-only"] != true || result["$ref"] != "#/components/schemas/"+entry.result {
			t.Fatal("Studio endpoint should declare its development gate and result", entry.path, op)
		}
		if (success["headers"] != nil) != (entry.method == "post") {
			t.Fatal("only Studio writes should advertise operation receipts", entry.path)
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
	if len(actions) != 13 {
		t.Fatal("unexpected number of documented Studio authoring actions", len(actions))
	}
	for _, raw := range actions {
		action := raw.(map[string]any)
		props := action["properties"].(map[string]any)
		if action["additionalProperties"] != false || props["trust"] != nil || props["approval"] != nil {
			t.Fatal("Studio actions must exclude execution authority", action)
		}
	}
	assets := schemas["StudioAssetMetadata"].(map[string]any)["properties"].(map[string]any)
	if assets["data"] != nil || assets["sha256"] == nil {
		t.Fatal("Studio inspection must expose asset metadata without original bytes", assets)
	}
	project := schemas["StudioDocument"].(map[string]any)["properties"].(map[string]any)
	state := schemas["StudioRunState"].(map[string]any)["properties"].(map[string]any)
	if project["activeRunId"] == nil || state["inputs"].(map[string]any)["maxItems"] != float64(4096) || state["pendingInputs"] == nil {
		t.Fatal("Studio inspection must expose its live run and a bounded executed input journal", project, state)
	}
	controls := schemas["StudioRunControl"].(map[string]any)["oneOf"].([]any)
	for _, raw := range controls {
		props := raw.(map[string]any)["properties"].(map[string]any)
		if props["baseVersion"] != nil || props["source"] != nil || props["kind"] == nil {
			t.Fatal("Studio runtime controls are scoped to a run ID and take no source or authored revision", props)
		}
	}
}
