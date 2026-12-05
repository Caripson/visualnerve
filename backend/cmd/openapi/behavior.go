package main

const behaviorPolicyDescription = "Visual Nerve Script is compiled in the connected browser. Saved definitions and enabled bindings are portable diagram data. The browser requires separate, explicit review of each saved source in the current open diagram before execution. These endpoints validate and configure Behaviors without running code, changing local trust, or exposing private user templates. Modeling is available with the corresponding browser grant even when execution is unavailable in the connected tab. Active collaboration rooms do not support Behavior reads or writes for any role."

func behaviorText(limit int) object {
	return object{"type": "string", "maxLength": limit}
}

func behaviorInteger(minimum int) object {
	return object{"type": "integer", "minimum": minimum, "maximum": 9007199254740991}
}

func behaviorChoice(values ...string) object {
	return object{"type": "string", "enum": values}
}

func behaviorArray(item object) object {
	return object{"type": "array", "items": item}
}

func behaviorID() object {
	return object{"type": "string", "minLength": 1, "maxLength": 200, "description": "Stable ID from the diagram. Imported IDs can be non-UUID strings. Send these IDs in JSON rather than as path segments."}
}

func behaviorAction(kind string, required []string, fields object) object {
	fields["type"] = behaviorChoice(kind)
	return strictObject(append([]string{"type"}, required...), fields)
}

func addBehaviorSchemas(schemas object) {
	version := behaviorInteger(1)
	version["description"] = "Language version. Discover supported versions with GET /behaviors/capabilities. A saved definition retains its version."
	name := behaviorText(120)
	name["minLength"] = 1
	source := behaviorText(32768)
	source["description"] = "Portable source text. The compiler imposes its own versioned length and line limits. An empty saved source leaves a draft-only definition."
	parameterType := behaviorChoice("text", "number", "boolean", "node", "resource")
	context := object{"type": "string", "description": "Execution context defined by this language version. Discover contexts in GET /behaviors/capabilities."}
	boolType := object{"type": "boolean"}
	value := object{"oneOf": []any{object{"type": "string"}, object{"type": "integer", "minimum": -9007199254740991, "maximum": 9007199254740991}, boolType}}
	params := object{"type": "object", "maxProperties": 32, "propertyNames": behaviorID(), "additionalProperties": object{"oneOf": []any{behaviorText(4096), object{"type": "integer", "minimum": -9007199254740991, "maximum": 9007199254740991}, boolType}}, "description": "Typed declared overrides. An omitted object leaves existing overrides intact on update. A supplied object replaces the previous overrides. Node and resource values use stable IDs within this diagram."}

	schemas["BehaviorDefinition"] = strictObject([]string{"id", "name", "version", "source"}, object{
		"id": behaviorID(), "name": name, "version": version, "source": source, "draftSource": source,
	})
	schemas["BehaviorBinding"] = strictObject([]string{"id", "definitionId", "nodeId", "enabled", "parameters"}, object{
		"id": behaviorID(), "definitionId": behaviorID(), "nodeId": object{"type": "string", "format": "uuid"}, "enabled": boolType, "parameters": params,
	})
	definitions, bindings := behaviorArray(ref("BehaviorDefinition")), behaviorArray(ref("BehaviorBinding"))
	definitions["maxItems"], bindings["maxItems"] = 50, 500
	schemas["BehaviorLibrary"] = strictObject([]string{"definitions", "bindings"}, object{"definitions": definitions, "bindings": bindings})
	schemas["BehaviorDocument"] = strictObject([]string{"diagramId", "baseVersion", "definitions", "bindings"}, object{
		"diagramId": object{"type": "string", "format": "uuid"}, "baseVersion": behaviorInteger(1), "definitions": definitions, "bindings": bindings,
	})

	schemas["BehaviorParameter"] = strictObject([]string{"name", "type", "line", "column"}, object{
		"name": behaviorID(), "type": parameterType, "line": behaviorInteger(1), "column": behaviorInteger(1), "defaultValue": value,
	})
	schemas["BehaviorProperty"] = strictObject([]string{"name", "type", "line", "column", "initialValue"}, object{
		"name": behaviorID(), "type": behaviorChoice("text", "number", "boolean"), "line": behaviorInteger(1), "column": behaviorInteger(1), "initialValue": value,
	})
	schemas["BehaviorValidationInput"] = strictObject([]string{"source", "version"}, object{"source": source, "version": version})
	schemas["BehaviorValidation"] = strictObject([]string{"valid", "version", "contexts", "parameters", "properties"}, object{
		"valid": object{"type": "boolean", "enum": []bool{true}}, "version": version, "contexts": behaviorArray(context),
		"parameters": behaviorArray(ref("BehaviorParameter")), "properties": behaviorArray(ref("BehaviorProperty")),
	})

	event := strictObject([]string{"context", "syntax", "fields"}, object{
		"context": context, "syntax": object{"type": "string"}, "fields": object{"type": "object", "additionalProperties": parameterType},
	})
	action := strictObject([]string{"syntax", "events", "arguments", "unavailable"}, object{
		"syntax": object{"type": "string"}, "events": behaviorArray(object{"type": "string"}),
		"arguments": object{"type": "object", "additionalProperties": parameterType}, "optionalArguments": object{"type": "object", "additionalProperties": parameterType},
		"result":      strictObject([]string{"name", "type"}, object{"name": object{"type": "string"}, "type": parameterType}),
		"unavailable": object{"type": "string"},
	})
	schemas["BehaviorLanguageContract"] = strictObject([]string{"version", "contexts", "parameterTypes", "keywords", "comparisons", "precedence", "events", "actions", "limits"}, object{
		"version": version, "contexts": behaviorArray(context), "parameterTypes": behaviorArray(parameterType),
		"keywords": behaviorArray(object{"type": "string"}), "comparisons": behaviorArray(object{"type": "string"}), "precedence": behaviorArray(behaviorArray(object{"type": "string"})),
		"events":      object{"type": "object", "additionalProperties": event},
		"actions":     object{"type": "object", "additionalProperties": action},
		"limits":      object{"type": "object", "additionalProperties": behaviorInteger(1)},
		"properties":  strictObject([]string{"context", "types", "limit"}, object{"context": behaviorChoice("simulation"), "types": behaviorArray(behaviorChoice("text", "number", "boolean")), "limit": behaviorInteger(1)}),
		"repeatCount": behaviorInteger(1), "delayedSendSeconds": behaviorInteger(1),
		"diagramSettings": object{"type": "object", "additionalProperties": strictObject([]string{"key", "type", "default"}, object{"key": object{"type": "string"}, "type": parameterType, "default": value})},
	})
	actions := []string{"definition.create", "definition.update", "definition.remove", "binding.attach", "binding.update", "binding.move", "binding.remove"}
	schemas["BehaviorCapabilities"] = strictObject([]string{"schemaVersion", "languageVersions", "documentLimits", "actions", "execution"}, object{
		"schemaVersion": object{"type": "integer", "enum": []int{1}}, "languageVersions": behaviorArray(ref("BehaviorLanguageContract")), "actions": behaviorArray(behaviorChoice(actions...)),
		"documentLimits": strictObject([]string{"definitions", "bindings", "name", "source", "parameters", "parameterText"}, object{"definitions": behaviorInteger(1), "bindings": behaviorInteger(1), "name": behaviorInteger(1), "source": behaviorInteger(1), "parameters": behaviorInteger(1), "parameterText": behaviorInteger(1)}),
		"execution":      strictObject([]string{"previewEnabled", "authorization", "sharedDiagrams"}, object{"previewEnabled": object{"type": "boolean", "description": "Whether Behavior execution is available in the connected browser tab."}, "authorization": behaviorChoice("local-review"), "sharedDiagrams": object{"type": "boolean", "enum": []bool{false}}}),
	})
	create := behaviorAction("definition.create", []string{"name", "version"}, object{"name": name, "version": version, "source": source, "draftSource": source})
	create["anyOf"] = []any{object{"required": []string{"source"}}, object{"required": []string{"draftSource"}}}
	remove := behaviorAction("definition.remove", []string{"definitionId"}, object{"definitionId": behaviorID()})
	remove["description"] = "Remove a native Behavior definition and its native bindings. For a Studio v4 definition this action returns 422 BEHAVIOR_STUDIO_DEFINITION. Use behavior.definition.remove in a Studio authoring batch."
	schemas["BehaviorAction"] = object{"oneOf": []any{
		create,
		behaviorAction("definition.update", []string{"definitionId"}, object{"definitionId": behaviorID(), "name": name, "version": version, "source": source, "draftSource": object{"oneOf": []any{source, object{"type": "null"}}}}),
		remove,
		behaviorAction("binding.attach", []string{"definitionId", "nodeId"}, object{"definitionId": behaviorID(), "nodeId": object{"type": "string", "format": "uuid"}, "enabled": boolType, "parameters": params}),
		behaviorAction("binding.update", []string{"bindingId"}, object{"bindingId": behaviorID(), "enabled": boolType, "parameters": params}),
		behaviorAction("binding.move", []string{"bindingId", "direction"}, object{"bindingId": behaviorID(), "direction": behaviorChoice("up", "down")}),
		behaviorAction("binding.remove", []string{"bindingId"}, object{"bindingId": behaviorID()}),
	}}
	schemas["BehaviorActionInput"] = strictObject([]string{"baseVersion", "action"}, object{"baseVersion": behaviorInteger(1), "action": ref("BehaviorAction")})
	schemas["BehaviorIssue"] = strictObject([]string{"path", "code", "message"}, object{
		"path": object{"type": "string"}, "code": object{"type": "string"}, "message": object{"type": "string"}, "line": behaviorInteger(1), "column": behaviorInteger(1),
	})
	schemas["BehaviorError"] = strictObject([]string{"error", "code", "issues"}, object{
		"error": object{"type": "string"}, "code": object{"type": "string"}, "issues": behaviorArray(ref("BehaviorIssue")),
	})
}

func addBehaviorPaths(add func(string, string, string, string, string, string), paths object) {
	add("GET", "/behaviors/capabilities", "Discover language versions, events, actions, limits and browser execution requirements", "", "BehaviorCapabilities", "200")
	add("POST", "/behaviors/validate", "Compile and validate source without saving, executing or allocating a write receipt", "BehaviorValidationInput", "BehaviorValidation", "200")
	add("GET", "/diagrams/{diagramId}/behaviors", "Read portable definitions and ordered bindings with the current diagram version", "", "BehaviorDocument", "200")
	add("POST", "/diagrams/{diagramId}/behaviors/actions", "Apply a Behavior definition or binding action at baseVersion", "BehaviorActionInput", "Graph", "200")
	for _, path := range []string{"/behaviors/capabilities", "/behaviors/validate", "/diagrams/{diagramId}/behaviors", "/diagrams/{diagramId}/behaviors/actions"} {
		for _, raw := range paths[path].(object) {
			raw.(object)["description"] = behaviorPolicyDescription
		}
	}
}

func addBehaviorErrors(paths object) {
	for _, path := range []string{"/behaviors/capabilities", "/behaviors/validate", "/diagrams/{diagramId}/behaviors", "/diagrams/{diagramId}/behaviors/actions"} {
		for _, raw := range paths[path].(object) {
			responses := raw.(object)["responses"].(object)
			for code, description := range map[string]string{
				"403": "Browser access denied or active collaboration room unsupported", "404": "Unknown Behavior endpoint, diagram, definition, binding or node", "405": "Method unsupported for this Behavior endpoint",
				"409": "Diagram baseVersion changed, binding already exists or operation receipt conflict", "413": "Behavior document limit exceeded", "422": "Invalid model action or localized language or parameter diagnostic", "428": "Current baseVersion required",
			} {
				variants := []any{ref("BehaviorError"), ref("Error")}
				if code == "409" || code == "422" || code == "413" {
					variants = append(variants, ref("OperationError"))
				}
				responses[code] = object{"description": description, "content": object{"application/json": object{"schema": object{"anyOf": variants}}}}
			}
		}
	}
}
