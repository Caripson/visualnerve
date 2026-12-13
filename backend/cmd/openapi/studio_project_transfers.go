package main

const studioProjectImports = "/studio/project-imports"
const studioProjectExports = "/studio/project-exports"
const studioProjectImport = studioProjectImports + "/{transferId}"
const studioProjectExport = studioProjectExports + "/{transferId}"
const studioTransferChunkBytes = 4 << 20

func addStudioProjectTransferSchemas(schemas object) {
	id := studioUUID()
	fileBytes := object{"type": "integer", "minimum": 1, "maximum": 1 << 30}
	offset := object{"type": "integer", "minimum": 0, "maximum": 1 << 30}
	chunk := object{"type": "integer", "enum": []int{studioTransferChunkBytes}}
	revision := behaviorInteger(1)
	schemas["StudioProjectImportInput"] = strictObject([]string{"bytes"}, object{"bytes": fileBytes})
	schemas["StudioProjectUpload"] = strictObject([]string{"id", "bytes", "nextOffset", "chunkBytes"}, object{
		"id": id, "bytes": fileBytes, "nextOffset": offset, "chunkBytes": chunk,
	})
	schemas["StudioProjectUploadChunk"] = strictObject([]string{"offset", "data"}, object{
		"offset": offset,
		"data": object{"type": "string", "format": "byte", "minLength": 4,
			"maxLength": 4 * ((studioTransferChunkBytes + 2) / 3), "description": "A nonempty, independently padded standard base64 chunk."},
	})
	schemas["StudioProjectImportCommit"] = strictObject(nil, object{})
	schemas["StudioProjectImportResult"] = strictObject([]string{"diagramId", "baseVersion", "name"}, object{
		"diagramId": id, "baseVersion": revision, "name": object{"type": "string", "minLength": 1},
	})
	schemas["StudioProjectExportInput"] = strictObject([]string{"diagramId", "baseVersion"}, object{
		"diagramId": id, "baseVersion": revision,
	})
	schemas["StudioProjectDownload"] = strictObject([]string{"id", "diagramId", "baseVersion", "bytes", "chunkBytes"}, object{
		"id": id, "diagramId": id, "baseVersion": revision, "bytes": fileBytes, "chunkBytes": chunk,
	})
	schemas["StudioProjectDownloadChunk"] = strictObject([]string{"id", "encoding", "offset", "nextOffset", "totalBytes", "data", "complete"}, object{
		"id": id, "encoding": behaviorChoice("base64"), "offset": offset, "nextOffset": offset, "totalBytes": fileBytes,
		"data": object{"type": "string", "format": "byte"}, "complete": object{"type": "boolean"},
	})
}

func addStudioProjectTransferPaths(add func(string, string, string, string, string, string), paths object) {
	add("POST", studioProjectImports, "Open a temporary Studio project upload", "StudioProjectImportInput", "StudioProjectUpload", "201")
	add("GET", studioProjectImport, "Read the accepted offset of a Studio project upload", "", "StudioProjectUpload", "200")
	add("PUT", studioProjectImport, "Append a Studio project upload chunk", "StudioProjectUploadChunk", "StudioProjectUpload", "200")
	add("DELETE", studioProjectImport, "Discard a temporary Studio project upload", "", "", "204")
	add("POST", studioProjectImport+"/commit", "Verify and import the uploaded Studio project file", "StudioProjectImportCommit", "StudioProjectImportResult", "201")
	add("POST", studioProjectExports, "Prepare a native Studio project download from a saved revision", "StudioProjectExportInput", "StudioProjectDownload", "201")
	add("GET", studioProjectExport, "Read a native Studio project file chunk", "", "StudioProjectDownloadChunk", "200")
	add("DELETE", studioProjectExport, "Release a temporary Studio project download", "", "", "204")

	for _, entry := range []struct{ path, method, policy string }{
		{studioProjectImports, "post", "Read + write. Declare the native file's UTF-8 byte length. The browser checks the saved workspace import limit and allows one transient upload for ten minutes under this grant."},
		{studioProjectImport, "get", "Use the originating Read + write grant. Read nextOffset to resume an interrupted upload."},
		{studioProjectImport, "put", "Read + write. Send {offset,data} with the returned nextOffset and up to 4 MiB of independently padded standard base64. A noncurrent offset returns 409. Each response reports the next accepted byte offset. Retry an identical append with the original operation ID."},
		{studioProjectImport, "delete", "Read + write. Release the temporary upload and its bytes. Wait for an active commit to finish before discarding that upload."},
		{studioProjectImport + "/commit", "post", "Read + write. With exact {}, verify the complete native Studio JSON envelope and all media originals, then save an independent diagram through the same import transaction as the editor. Saved references to missing Chart nodes and connections receive fresh target IDs. Imported scripts need explicit local execution approval. Incomplete uploads return 409. Invalid files return 422 and over-limit files return 413. Retry an identical completed import with the original operation ID."},
		{studioProjectExports, "post", "Read only or Read + write. Send {diagramId,baseVersion} for one saved Studio project. A stale revision returns 409 and a missing revision returns 428. The browser retains the exact prepared native UTF-8 file and returns its size. Use an operation receipt to recover the same download."},
		{studioProjectExport, "get", "Use the originating Read only or Read + write grant. Advance by nextOffset and independently decode each base64 chunk. Concatenate bytes to produce the editor-compatible JSON file."},
		{studioProjectExport, "delete", "Read only or Read + write. Release the temporary download and its bytes."},
	} {
		op := paths[entry.path].(object)[entry.method].(object)
		op["description"] = studioDevPolicy + " Discover support through capabilities.projectTransfers. " + entry.policy
		op["tags"] = []string{"Studio development"}
		op["x-visual-nerve-dev-only"] = true
		op["responses"].(object)["413"] = object{"description": "Studio file or chunk exceeds the transfer limit", "content": object{"application/json": object{"schema": ref("Error")}}}
	}

	download := paths[studioProjectExport].(object)["get"].(object)
	params := download["parameters"].([]any)
	download["parameters"] = append(params,
		object{"name": "offset", "in": "query", "required": false, "schema": object{"type": "integer", "minimum": 0, "default": 0}},
		object{"name": "limit", "in": "query", "required": false, "schema": object{"type": "integer", "minimum": 1, "maximum": studioTransferChunkBytes, "default": studioTransferChunkBytes}},
	)
}
