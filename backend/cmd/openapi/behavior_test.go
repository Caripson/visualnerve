package main

import "testing"

func TestBehaviorContractUsesVersionedActionsAndNoValidationReceipt(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	paths := doc["paths"].(map[string]any)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	validation := paths["/behaviors/validate"].(map[string]any)["post"].(map[string]any)
	if validation["parameters"] != nil || validation["responses"].(map[string]any)["200"].(map[string]any)["headers"] != nil {
		t.Fatal("read-only Behavior validation must not advertise a write receipt")
	}
	write := paths["/diagrams/{diagramId}/behaviors/actions"].(map[string]any)["post"].(map[string]any)
	if write["responses"].(map[string]any)["200"].(map[string]any)["headers"] == nil || write["responses"].(map[string]any)["428"] == nil {
		t.Fatal("versioned Behavior writes must preserve recoverable operation and missing-version contracts")
	}
	actions := schemas["BehaviorAction"].(map[string]any)["oneOf"].([]any)
	if len(actions) != 7 {
		t.Fatal("unexpected number of documented Behavior actions", len(actions))
	}
	for _, raw := range actions {
		action := raw.(map[string]any)
		props := action["properties"].(map[string]any)
		if action["additionalProperties"] != false || props["trust"] != nil || props["approval"] != nil {
			t.Fatal("Behavior actions must be strict and exclude local execution authority", action)
		}
		for _, key := range []string{"definitionId", "bindingId"} {
			if id, ok := props[key].(map[string]any); ok && (id["format"] != nil || id["maxLength"] != float64(200)) {
				t.Fatal("existing Behavior IDs can be non-UUID strings", id)
			}
		}
	}
}

func TestSimulationBehaviorUsesExistingRunAndEventContracts(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	paths := doc["paths"].(map[string]any)
	schemas := doc["components"].(map[string]any)["schemas"].(map[string]any)
	properties := func(name string) map[string]any {
		return schemas[name].(map[string]any)["properties"].(map[string]any)
	}
	input := properties("SimulationRunInput")
	if input["behaviorsEnabled"].(map[string]any)["default"] != false || input["behaviors"] != nil || input["source"] != nil {
		t.Fatal("an opted-in run selects saved Behavior configuration without supplying capture or source")
	}
	for _, name := range []string{"SimulationState", "SimulationResult"} {
		if properties(name)["behaviorTrace"].(map[string]any)["maxItems"] != float64(500) {
			t.Fatal("bounded Behavior trace missing from", name)
		}
	}
	if properties("SimulationRunOptions")["behaviors"].(map[string]any)["$ref"] != "#/components/schemas/SimulationBehaviorSnapshot" {
		t.Fatal("run capture must be discoverable without accepting it as request input")
	}
	const run = "/diagrams/{diagramId}/simulation/runs/{runId}"
	for _, op := range []map[string]any{
		paths["/diagrams/{diagramId}/simulation/runs"].(map[string]any)["post"].(map[string]any),
		paths[run+"/seek"].(map[string]any)["post"].(map[string]any),
	} {
		responses := op["responses"].(map[string]any)
		if responses["403"] == nil || responses["409"] == nil || responses["422"] == nil || len(op["parameters"].([]any)) < 2 {
			t.Fatal("run writes must retain permission, admission and receipt contracts")
		}
	}
	for _, raw := range paths[run+"/events"].(map[string]any)["get"].(map[string]any)["parameters"].([]any) {
		if parameter := raw.(map[string]any); parameter["name"] == "stream" {
			if parameter["schema"].(map[string]any)["default"] != "simulation" {
				t.Fatal("default event stream changed")
			}
			return
		}
	}
	t.Fatal("Behavior event stream missing")
}
