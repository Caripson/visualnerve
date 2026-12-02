package main

func addSimulationBehaviorRuntimeSchemas(schemas object) {
	boolSchema := object{"type": "boolean"}
	schemas["SimulationBehaviorCapabilities"] = strictObject([]string{"schemaVersion", "enabled", "runOption", "authorization", "traceStream", "sharedDiagrams"}, object{
		"schemaVersion": object{"type": "integer", "enum": []int{1}}, "enabled": boolSchema,
		"runOption": simEnum("behaviorsEnabled"), "authorization": simEnum("local-review"),
		"traceStream": simEnum("behavior"), "sharedDiagrams": object{"type": "boolean", "enum": []bool{false}},
	})
	schemas["SimulationBehaviorSnapshot"] = strictObject([]string{"definitions", "bindings"}, object{
		"definitions": object{"type": "array", "maxItems": 50, "items": ref("BehaviorDefinition")},
		"bindings": object{"type": "array", "maxItems": 500, "items": strictObject([]string{"id", "definitionId", "nodeId", "parameters"}, object{
			"id": behaviorID(), "definitionId": behaviorID(), "nodeId": simID(), "parameters": object{"type": "object", "maxProperties": 32, "additionalProperties": simulationBehaviorValue()},
		})},
		"initialState": object{"type": "object", "additionalProperties": object{"type": "object", "maxProperties": 32, "additionalProperties": simulationBehaviorValue()}},
	})
	schemas["SimulationBehaviorSnapshot"].(object)["description"] = "Immutable browser-captured source versions, stable ordered bindings with effective scenario overrides, and initial scalar state. Returned on run reads and retained in local archives. Source approval is session-local and is excluded from all captures."
	schemas["SimulationRunOptions"] = object{"type": "object", "additionalProperties": true, "description": "Frozen normalized input; behaviors is the exact source capture, present when any Behavior participates.", "properties": object{
		"runId": object{"type": "string", "format": "uuid"}, "seed": simInteger(0), "durationSeconds": simNumber(0), "scenarioId": simID(),
		"demandMultiplier": simNumber(0), "untilComplete": boolSchema, "animated": boolSchema, "startPaused": boolSchema,
		"speed":            object{"oneOf": []any{object{"type": "integer", "enum": []int{1, 10, 100}}, simEnum("max")}},
		"behaviorsEnabled": boolSchema, "behaviors": ref("SimulationBehaviorSnapshot"),
	}}
	schemas["SimulationBehaviorTrace"] = strictObject([]string{"sequence", "eventSequence", "timeSeconds", "phase", "nodeId", "kind"}, object{
		"sequence": simInteger(1), "eventSequence": simInteger(0), "timeSeconds": simNumber(0), "phase": simInteger(0), "nodeId": simID(),
		"kind":      simEnum("queueChanged", "message", "send", "discard", "reserve", "error"),
		"bindingId": behaviorID(), "definitionId": behaviorID(), "line": simInteger(1), "column": simInteger(1),
		"previousLength": simInteger(0), "length": simInteger(0), "messageId": simInteger(0), "message": object{"type": "string"},
		"causeId": simInteger(0), "parentMessageId": simInteger(0), "depth": simInteger(0), "sentAtSeconds": simNumber(0), "dueAtSeconds": simNumber(0),
		"sourceLine": simInteger(1), "sourceColumn": simInteger(1), "sourceBindingId": behaviorID(), "sourceDefinitionId": behaviorID(),
		"targetNodeId": simID(), "sourceNodeId": simID(), "resourceId": simID(), "particleId": simInteger(0), "decision": object{"type": "string"},
	})
	schemas["SimulationReserveSlot"] = strictObject([]string{"resourceId", "status"}, object{
		"resourceId": simID(), "status": simEnum("open", "closing"), "particleId": simInteger(1),
	})
	schemas["SimulationReserveClose"] = strictObject([]string{"nodeId", "timeSeconds", "processedEvents", "decision"}, object{
		"nodeId": simID(), "timeSeconds": simNumber(0), "processedEvents": simInteger(0),
		"decision": simEnum("closing-after-current", "closed", "already-closing", "already-closed"),
	})
}

func simulationBehaviorValue() object {
	return object{"oneOf": []any{object{"type": "string"}, object{"type": "integer", "minimum": -9007199254740991, "maximum": 9007199254740991}, object{"type": "boolean"}}}
}
