package main

import (
	"reflect"
	"testing"
)

func TestStageFrameExportContractPinsSourceAndChunks(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	schemas := doc["components"].(object)["schemas"].(object)
	properties := func(name string) object { return schemas[name].(object)["properties"].(object) }
	input := properties("StageFrameExportInput")
	animation := input["animationsEnabled"].(object)
	capabilities := properties("StudioAuthoringCapabilities")
	if input["source"].(object)["$ref"] != "#/components/schemas/StageFrameExportSource" ||
		input["transparentBackground"].(object)["default"] != false ||
		properties("StudioRun")["snapshotId"].(object)["minimum"] != float64(0) ||
		capabilities["stageFrameExport"].(object)["type"] != "boolean" {
		t.Fatal("Stage frame exports must discover a pinned source and preserve authored backgrounds by default")
	}
	if animation["type"] != "boolean" || animation["default"] != true ||
		capabilities["stageFrameExportAnimationToggle"].(object)["type"] != "boolean" ||
		!reflect.DeepEqual(schemas["StageFrameExportInput"].(object)["required"], []any{"format", "source"}) {
		t.Fatal("Stage frame exports must discover an optional animation choice and sample keyframes by default")
	}

	variants := schemas["StageFrameExportSource"].(object)["oneOf"].([]any)
	saved, run := variants[0].(object), variants[1].(object)
	if !reflect.DeepEqual(saved["required"], []any{"kind", "baseVersion"}) ||
		!reflect.DeepEqual(run["required"], []any{"kind", "baseVersion", "runId", "snapshotId"}) ||
		saved["additionalProperties"] != false || run["additionalProperties"] != false {
		t.Fatalf("Unexpected export source shapes: saved=%#v run=%#v", saved, run)
	}
	if run["properties"].(object)["snapshotId"].(object)["minimum"] != float64(0) ||
		run["properties"].(object)["baseVersion"].(object)["minimum"] != float64(1) ||
		run["properties"].(object)["runId"].(object)["format"] != "uuid" ||
		saved["properties"].(object)["position"].(object)["$ref"] != "#/components/schemas/StudioPosition" {
		t.Fatal("Stage frame exports must identify the saved revision, supplied position or exact run snapshot")
	}
	if properties("StageFrameExportJob")["bytes"].(object)["maximum"] != float64(studioFrameExportMaxBytes) ||
		properties("StageFrameExportResult")["data"].(object)["format"] != "byte" ||
		properties("StageFrameExportResult")["data"].(object)["maxLength"] != float64(1048576) {
		t.Fatal("Stage frame exports must bound files and base64 chunks")
	}

	paths := doc["paths"].(object)
	job := studioFrameExportPath + "/{jobId}"
	for _, entry := range []struct {
		path, method, success string
		queryCount            int
	}{
		{studioFrameExportPath, "post", "201", 0},
		{job, "get", "200", 0},
		{job, "delete", "200", 0},
		{job + "/result", "get", "200", 2},
	} {
		op := paths[entry.path].(object)[entry.method].(object)
		if op["x-visual-nerve-studio-required"] != true || op["responses"].(object)[entry.success] == nil {
			t.Fatalf("Unexpected Stage frame export endpoint: %s %s", entry.method, entry.path)
		}
		queries := map[string]object{}
		receipt := false
		for _, raw := range op["parameters"].([]any) {
			param := raw.(object)
			if param["in"] == "query" {
				queries[param["name"].(string)] = param["schema"].(object)
			}
			if param["in"] == "header" && param["name"] == "X-Visual-Nerve-Operation-Id" {
				receipt = true
			}
		}
		if receipt != (entry.method != "get") {
			t.Fatalf("Unexpected operation receipt support on %s %s", entry.method, entry.path)
		}
		if len(queries) != entry.queryCount {
			t.Fatalf("Unexpected query parameters on %s %s: %#v", entry.method, entry.path, queries)
		}
		if entry.queryCount > 0 && (queries["offset"]["default"] != float64(0) ||
			queries["limit"]["default"] != float64(studioFrameExportChunkBytes) ||
			queries["limit"]["maximum"] != float64(studioFrameExportChunkBytes)) {
			t.Fatalf("Unexpected Stage frame result range: %#v", queries)
		}
	}
}
