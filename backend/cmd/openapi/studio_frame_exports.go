package main

const (
	studioFrameExportPath       = studioPath + "/frame-exports"
	studioFrameExportMaxBytes   = 32 * 1024 * 1024
	studioFrameExportChunkBytes = 786432
	studioFrameExportPolicy     = "Stage frames are rendered in the connected browser with the Studio renderer. Read only or Read + write is sufficient for these exact routes. Each job uses the original unlocked vault session and grant. Jobs and artifacts are transient browser memory and are discarded on expiry or loss of the original authority. Export leaves the authored project and its run intact."
)

func addStudioFrameExportSchemas(schemas object) {
	id := studioUUID()
	format := behaviorChoice("svg", "png")
	byteOffset := object{"type": "integer", "minimum": 0, "maximum": studioFrameExportMaxBytes}
	dimension := object{"type": "integer", "minimum": 1, "maximum": 8192}
	timestamp := object{"type": "string", "format": "date-time"}
	text := object{"type": "string"}
	saved := studioShape("saved", []string{"baseVersion"}, object{
		"baseVersion": behaviorInteger(1), "position": ref("StudioPosition"),
	})
	saved["description"] = "Render the saved project revision without live sprite trails. Supply a valid position when the project has any Score scenes. Omit position to render a project without Score scenes."
	run := studioShape("run", []string{"baseVersion", "runId", "snapshotId"}, object{
		"baseVersion": behaviorInteger(1), "runId": id, "snapshotId": behaviorInteger(0),
	})
	run["description"] = "Render the observed snapshot of the captured run. Use the baseVersion and snapshotId from the same run GET response. Live sprite trails are visible with animations enabled outside Score preview. SVG and PNG include visible runtime sprites above authored sprites, including placements of temporary bitmaps, followed by active script drawings."
	schemas["StageFrameExportSource"] = object{"oneOf": []any{saved, run}}
	schemas["StageFrameExportInput"] = strictObject([]string{"format", "source"}, object{
		"format": format, "source": ref("StageFrameExportSource"),
		"transparentBackground": object{"type": "boolean", "default": false, "description": "True omits the backdrop and preserves the artwork. Omission or false preserves the authored background."},
		"animationsEnabled":     object{"type": "boolean", "default": true, "description": "True or omission samples Score keyframes. False hides sprite trails and uses authored values in the active spans, as with Animate keyframes turned off in Studio. The specified frame, active Cast image and captured run effects still apply."},
	})
	schemas["StageFrameExportJob"] = strictObject([]string{
		"jobId", "diagramId", "source", "format", "state", "widthPx", "heightPx", "createdAt", "updatedAt",
	}, object{
		"jobId": id, "diagramId": id, "source": ref("StageFrameExportSource"), "format": format,
		"state":   behaviorChoice("queued", "running", "succeeded", "failed", "cancelled"),
		"widthPx": dimension, "heightPx": dimension, "createdAt": timestamp, "updatedAt": timestamp,
		"bytes": byteOffset,
		"error": strictObject([]string{"code", "message"}, object{"code": text, "message": text}),
	})
	schemas["StageFrameExportResult"] = strictObject([]string{
		"jobId", "format", "mimeType", "encoding", "offset", "nextOffset", "totalBytes", "data", "complete",
	}, object{
		"jobId": id, "format": format, "mimeType": behaviorChoice("image/png", "image/svg+xml"), "encoding": behaviorChoice("base64"),
		"offset": byteOffset, "nextOffset": byteOffset, "totalBytes": byteOffset,
		"data":     object{"type": "string", "format": "byte", "maxLength": 1048576, "description": "Standard padded base64 for this chunk only. Decode each chunk separately."},
		"complete": object{"type": "boolean", "description": "True when nextOffset equals totalBytes."},
	})
}

func addStudioFrameExportPaths(add func(string, string, string, string, string, string), paths object) {
	job := studioFrameExportPath + "/{jobId}"
	result := job + "/result"
	add("POST", studioFrameExportPath, "Start a Studio Stage PNG or SVG export", "StageFrameExportInput", "StageFrameExportJob", "201")
	add("GET", job, "Inspect a retained Studio Stage frame export job", "", "StageFrameExportJob", "200")
	add("DELETE", job, "Cancel and discard a Studio Stage frame export", "", "StageFrameExportJob", "200")
	add("GET", result, "Retrieve a binary chunk from a successful Stage frame export", "", "StageFrameExportResult", "200")

	start := paths[studioFrameExportPath].(object)["post"].(object)
	status := paths[job].(object)["get"].(object)
	cancel := paths[job].(object)["delete"].(object)
	read := paths[result].(object)["get"].(object)
	for _, operation := range []object{start, status, cancel, read} {
		operation["tags"] = []string{"Studio"}
		operation["x-visual-nerve-studio-required"] = true
	}
	describe := func(operation object, policy string, errors map[string]string) {
		operation["description"] = studioDevPolicy + " " + studioFrameExportPolicy + " " + policy
		for code, message := range errors {
			operation["responses"].(object)[code] = object{"description": message, "content": object{"application/json": object{"schema": ref("Error")}}}
		}
	}
	describe(start, "Use capabilities.stageFrameExport to discover support. Supply the saved revision and a valid Score position if the project has any scenes. Omit position for a saved project without Score scenes. For a run snapshot, use the captured baseVersion and current snapshotId. With capabilities.stageFrameExportAnimationToggle, set animationsEnabled to false for authored sprite values within the chosen frame. Keyframe sampling defaults to true. An admitted job returns 201 with status only. The ordinary operation receipt applies. The browser allows two active jobs, retains four completed jobs within 64 MiB total, and caps each result at 32 MiB. Jobs expire after ten minutes and have a 90-second deadline. Invalid options, an invalid position, a position missing for a project with scenes, or an absent Stage frame returns 422. A stale revision or snapshot returns 409. Busy export slots return 429 STAGE_EXPORT_BUSY. Query parameters are rejected.", map[string]string{
		"404": "Studio endpoint, diagram or requested run unavailable",
		"405": "Use POST to start a Stage frame export job",
		"428": "Source baseVersion is required (VERSION_REQUIRED)",
	})
	describe(status, "Poll until state=succeeded or failed. A retained failed job returns 200 with error.code and error.message. Cancellation removes the job. Omit the operation ID and query parameters.", map[string]string{
		"404": "Stage frame export job unavailable",
		"405": "Use GET or DELETE on a Stage frame export job",
		"422": "Unexpected query parameters or arguments",
	})
	describe(cancel, "Returns the cancelled job status and discards any result. The ordinary operation receipt applies. Omit the request body and query parameters.", map[string]string{
		"404": "Stage frame export job unavailable",
		"405": "Use GET or DELETE on a Stage frame export job",
	})
	describe(read, "Retrieve only after success. Follow nextOffset and concatenate the separately decoded bytes until complete=true. Use the returned MIME type for the assembled file. Only offset and limit query parameters are supported. Omit the operation ID.", map[string]string{
		"404": "Stage frame export job unavailable",
		"405": "Use GET to retrieve a Stage frame export result",
		"409": "Stage frame export result is unavailable because the job has not succeeded (STAGE_EXPORT_NOT_READY)",
		"422": "Invalid, repeated or unknown query parameter or offset beyond the result",
	})
	read["parameters"] = append(read["parameters"].([]any),
		object{"name": "offset", "in": "query", "required": false, "schema": object{"type": "integer", "minimum": 0, "maximum": studioFrameExportMaxBytes, "default": 0}, "description": "Starting offset in raw bytes."},
		object{"name": "limit", "in": "query", "required": false, "schema": object{"type": "integer", "minimum": 1, "maximum": studioFrameExportChunkBytes, "default": studioFrameExportChunkBytes}, "description": "Maximum raw bytes in one independently encoded chunk."},
	)
}
