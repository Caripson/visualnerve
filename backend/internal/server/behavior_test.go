package server

import "testing"

func TestBehaviorRESTAndMCPForwardSameCommandsAndDiagnostics(t *testing.T) {
	const diagram = "/diagrams/00000000-0000-4000-8000-000000000022/behaviors"
	assertSemanticTransportParity(t, []semanticTransportCase{
		{"/behaviors/capabilities", "GET", `null`, `{"schemaVersion":1,"languageVersions":[{"version":1},{"version":2}],"execution":{"previewEnabled":false,"authorization":"local-review","sharedDiagrams":false}}`, 200},
		{"/behaviors/validate", "POST", `{"version":999,"source":"on connectionAdded\nend"}`, `{"error":"Unsupported version","code":"BEHAVIOR_LANGUAGE_INVALID","issues":[{"path":"source","code":"version","message":"Unsupported version","line":1,"column":1}]}`, 422},
		{diagram, "GET", `null`, `{"baseVersion":9,"definitions":[{"id":"old/source?x#%","name":"Legacy","version":1,"source":"on connectionAdded\nend"}],"bindings":[]}`, 200},
		{diagram + "/actions", "POST", `{"baseVersion":9,"action":{"type":"definition.update","definitionId":"old/source?x#%","name":"Renamed"}}`, `{"diagram":{"version":10,"settings":{"behaviors":{"definitions":[{"id":"old/source?x#%","name":"Renamed","version":1,"source":"on connectionAdded\nend"}],"bindings":[]}}},"nodes":[],"edges":[],"owners":[]}`, 200},
		{diagram + "/actions", "POST", `{"baseVersion":8,"action":{"type":"binding.remove","bindingId":"legacy-binding"}}`, `{"error":"The diagram changed","code":"VERSION_CONFLICT","issues":[{"path":"baseVersion","code":"VERSION_CONFLICT","message":"The diagram changed"}]}`, 409},
		{diagram + "/actions", "POST", `{"baseVersion":10,"action":{"type":"binding.remove","bindingId":"unknown"}}`, `{"error":"Unknown binding","code":"BEHAVIOR_REFERENCE_NOT_FOUND","issues":[{"path":"action.bindingId","code":"BEHAVIOR_REFERENCE_NOT_FOUND","message":"Unknown binding"}]}`, 404},
		{diagram, "GET", `null`, `{"error":"The room is active","code":"BEHAVIOR_SHARED_UNSUPPORTED","issues":[{"path":"diagramId","code":"BEHAVIOR_SHARED_UNSUPPORTED","message":"The room is active"}]}`, 403},
	})
}

func TestSimulationBehaviorRESTAndMCPForwardCaptureTraceAndDenials(t *testing.T) {
	const simulation = "/diagrams/00000000-0000-4000-8000-000000000022/simulation"
	assertSemanticTransportParity(t, []semanticTransportCase{
		{"/simulation/capabilities", "GET", `null`, `{"behaviors":{"schemaVersion":1,"enabled":true,"runOption":"behaviorsEnabled","authorization":"local-review","traceStream":"behavior","sharedDiagrams":false}}`, 200},
		{simulation + "/runs", "POST", `{"seed":42,"durationSeconds":75,"behaviorsEnabled":true,"scenarioId":"after-lunch"}`, `{"id":"prior-run","status":"running","options":{"seed":42,"behaviorsEnabled":true,"behaviors":{"definitions":[{"id":"watch","name":"Watch","version":1,"source":"on queueChanged\nend"}],"bindings":[]}}}`, 201},
		{simulation + "/runs/prior-run/metrics", "GET", `null`, `{"completed":2,"throughputPerHour":96}`, 200},
		{simulation + "/runs/prior-run/events?stream=behavior&limit=2&offset=0", "GET", `null`, `{"events":[{"sequence":1,"eventSequence":9,"timeSeconds":0,"phase":5,"kind":"reserve","nodeId":"checkout","decision":"opened-and-allocated"}],"limit":2,"offset":0,"retained":1,"dropped":0}`, 200},
		{simulation + "/runs/prior-run/seek", "POST", `{"timeSeconds":75}`, `{"error":"Review the captured source","code":"SIMULATION_BEHAVIOR_NOT_APPROVED","issues":[{"path":"behaviorsEnabled","code":"SIMULATION_BEHAVIOR_NOT_APPROVED","message":"Review the captured source"}]}`, 403},
		{simulation + "/runs", "POST", `{"seed":42,"behaviorsEnabled":true}`, `{"error":"Work target missing","code":"SIMULATION_BEHAVIOR_INVALID","issues":[{"path":"behaviors.definitions.watch","code":"SIMULATION_BEHAVIOR_INVALID","message":"Work target missing","line":1,"column":11}]}`, 422},
		{simulation + "/compare", "POST", `{"runIds":["off","prior-run"]}`, `{"baselineRunId":"off","comparisons":[{"scenarioRunId":"prior-run","delta":{"completed":1}}]}`, 200},
	})
}
