package main

func addPresentationSchemas(schemas object) {
	schemas["PresentationDefinition"] = object{
		"type": "object", "additionalProperties": false,
		"required":    []string{"version", "nodeIds", "secondsPerNode", "transitionMs"},
		"description": "Ordered native node UUIDs, unique and existing in the same diagram, maximum 20,000. Array positions are contiguous presentation numbers starting at 1. Missing settings use an empty sequence and default timings.",
		"properties": object{
			"version":        object{"type": "integer", "enum": []int{1}},
			"nodeIds":        object{"type": "array", "uniqueItems": true, "maxItems": 20000, "items": object{"type": "string", "format": "uuid"}},
			"secondsPerNode": object{"type": "number", "minimum": 2, "maximum": 600, "default": 8},
			"transitionMs":   object{"type": "number", "minimum": 0, "maximum": 10000, "default": 1200},
		},
	}
	schemas["PresentationUpdate"] = object{"type": "object", "additionalProperties": false, "required": []string{"baseVersion", "presentation"}, "properties": object{"baseVersion": object{"type": "integer", "minimum": 1}, "presentation": ref("PresentationDefinition")}}
	schemas["PresentationEmptyInput"] = object{"type": "object", "additionalProperties": false, "properties": object{}}
	diagramID := object{"type": "string", "format": "uuid", "description": "Defaults to the currently open diagram."}
	stepID := object{"type": "string", "format": "uuid", "description": "Saved Explain step UUID."}
	schemas["PresentationOpenInput"] = object{
		"description": "Open a numbered or storyboard sequence, or use Explain playback when the private Studio development workspace advertises capabilities.explainPlayback. Explain temporarily reveals each step's Charts or Stage view. Closing Explain reapplies the workspace layout.",
		"oneOf": []any{
			strictObject(nil, object{"diagramId": diagramID, "source": object{"type": "string", "enum": []string{"nodes", "storyboard"}, "default": "nodes"}}),
			strictObject([]string{"source"}, object{"diagramId": diagramID, "source": object{"type": "string", "enum": []string{"explain"}}, "stepId": stepID}),
		},
	}
	schemas["PresentationSeek"] = object{
		"description": "Use one selector. Numbered and storyboard seek previews paused. Explain seek follows the step's authored playback settings and accepts an index or step UUID.",
		"oneOf": []any{
			strictObject([]string{"index"}, object{"index": object{"type": "integer", "minimum": 0, "maximum": 9007199254740991, "description": "Zero-based existing step in the active presentation source."}}),
			strictObject([]string{"stepId"}, object{"stepId": stepID}),
		},
	}
	schemas["PresentationOptions"] = object{"type": "object", "additionalProperties": false, "minProperties": 1, "properties": object{"audio": object{"type": "boolean", "default": false}, "subtitles": object{"type": "boolean", "default": true}, "preload": object{"type": "boolean", "default": false}, "minimized": object{"type": "boolean", "description": "Minimize or expand the same player shown in the UI. Does not pause playback or disable canvas captions. Transient; excluded from graph settings and backups."}}}
	schemas["PresentationRuntime"] = object{
		"type": "object", "additionalProperties": false,
		"required":    []string{"open", "diagramId", "status", "index", "total", "nodeId", "audio", "subtitles", "preload", "minimized", "buffered", "progress", "message"},
		"description": "Transient connected-browser playback state in the current 2D or 3D view. The player controls can be minimized independently of video-style canvas captions when subtitles are enabled. Explain transitions that fail inside the player return status error and a message. The saved presentation sequence remains intact.",
		"properties": object{
			"open": object{"type": "boolean"}, "diagramId": object{"type": "string", "format": "uuid", "nullable": true},
			"status": object{"type": "string", "enum": []string{"idle", "loading", "moving", "playing", "paused", "ended", "error"}},
			"index":  object{"type": "integer", "minimum": -1, "description": "Zero-based active index, -1 for an empty sequence."},
			"total":  object{"type": "integer", "minimum": 0, "maximum": 20000}, "nodeId": object{"type": "string", "format": "uuid", "nullable": true},
			"audio": object{"type": "boolean"}, "subtitles": object{"type": "boolean"}, "preload": object{"type": "boolean"},
			"minimized": object{"type": "boolean", "description": "Current player panel state shared by UI, REST and MCP. Opening defaults to expanded on desktop and minimized in compact layouts. PATCH can expand or minimize during playback without pausing. Not persisted in the diagram."},
			"buffered":  object{"type": "integer", "minimum": 0, "description": "Prepared narration clips retained for this presentation; deduplicated text may share a clip."},
			"progress":  object{"type": "number", "minimum": 0, "maximum": 1, "description": "Current operation fraction. Explicit preload prepares the entire selected sequence from its first step, regardless of the cursor. Progress reaches 1 only when all required narration for every step is ready; failures do not report completion. Message identifies overall ready count and download-byte or synthesis-chunk percentage; initialization is indeterminate. Prepared audio uses a 32 MiB RAM cache and encrypted temporary local spill capped at 1 GiB of ciphertext including IV/tag overhead, subject to browser quota. One synthesized/decrypted clip can temporarily add up to 32 MiB; total browser/inference memory is separate. Audio is excluded from backups."}, "message": object{"type": "string"},
		},
	}
	schemas["PresentationVideoInput"] = object{
		"type": "object", "additionalProperties": false,
		"description": "Optional audio and subtitles override the current player options for this export; omitted values use those options (initially audio false and subtitles true). Starts the whole numbered sequence from its first node in the current 2D or 3D view.",
		"properties":  object{"audio": object{"type": "boolean"}, "subtitles": object{"type": "boolean"}},
	}
	schemas["PresentationVideoState"] = object{
		"type": "object", "additionalProperties": false,
		"required":    []string{"status", "progress", "nodeIndex", "total", "format", "message", "fileName"},
		"description": "Transient browser-local fixed 1280x720, 30 fps export state. MP4 is preferred; WebM is used only when the required video and optional audio codecs are supported. Completion downloads the video in the connected browser, with Save video again available; no video bytes are returned through REST or MCP. Long descriptions use subtitle pages and dwell extends to at least 3 seconds per page. Output is capped at 256 MiB and the final timeline at 30 minutes. Native 2D rendering supports at most 5,000 visible cards per frame and a 128 MiB card texture cache. 3D export requires a complete visible projection of at most 8,000 objects and 16,000 relationships; truncated projections and exceeded limits fail explicitly without omitting objects or truncating content. Keep the tab visible; manual camera interaction, diagram edits or closing the player cancel export. Competing player controls and new exports return 409 during export or cancellation cleanup. Canonical graph content is unchanged.",
		"properties": object{
			"status":    object{"type": "string", "enum": []string{"idle", "preparing", "exporting", "complete", "cancelled", "error"}},
			"progress":  object{"type": "number", "minimum": 0, "maximum": 1},
			"nodeIndex": object{"type": "integer", "minimum": -1, "description": "Zero-based active node index, -1 before a node is active."},
			"total":     object{"type": "integer", "minimum": 0, "maximum": 20000},
			"format":    object{"type": "string", "enum": []any{"mp4", "webm", nil}, "nullable": true},
			"message":   object{"type": "string"},
			"fileName":  object{"type": "string", "nullable": true},
		},
	}
	voice := object{"type": "string", "enum": []string{"en_GB-alan-medium", "en_US-ljspeech-high", "en_GB-cori-high", "sv_SE-nst-medium", "en_US-libritts-high", "en_US-joe-medium", "en_US-kristin-medium", "en_US-norman-medium", "en_GB-alba-medium", "en_GB-northern_english_male-medium", "en_GB-jenny_dioco-medium", "en_GB-cori-medium", "fr_FR-siwis-medium", "es_ES-davefx-medium", "pt_PT-tugão-medium", "pt_BR-faber-medium", "no_NO-talesyntese-medium", "da_DK-talesyntese-medium", "fi_FI-harri-medium", "de_DE-thorsten-high"}, "default": "en_GB-alan-medium"}
	schemas["PresentationVoiceId"] = voice
	schemas["PresentationVoiceSetting"] = object{"type": "object", "additionalProperties": false, "required": []string{"value"}, "properties": object{"value": ref("PresentationVoiceId")}}
	schemas["PresentationVoice"] = object{"type": "object", "additionalProperties": false, "required": []string{"id", "label", "language", "locale", "quality", "speakerCount", "speakerId", "sampleRate", "modelBytes", "license", "source"}, "properties": object{
		"id": ref("PresentationVoiceId"), "label": object{"type": "string"}, "language": object{"type": "string", "enum": []string{"en", "sv", "fr", "es", "pt", "no", "da", "fi", "de"}},
		"locale":       object{"type": "string", "enum": []string{"en-GB", "en-US", "sv-SE", "fr-FR", "es-ES", "pt-PT", "pt-BR", "no-NO", "da-DK", "fi-FI", "de-DE"}},
		"quality":      object{"type": "string", "enum": []string{"medium", "high"}, "description": "Actual upstream Piper tier; no high+ tier exists."},
		"speakerCount": object{"type": "integer", "minimum": 1}, "speakerId": object{"type": "integer", "minimum": 0, "description": "Fixed selected model speaker; LibriTTS uses speaker 0. Changing it is not currently supported."},
		"sampleRate": object{"type": "integer", "minimum": 1}, "modelBytes": object{"type": "integer", "minimum": 1}, "license": object{"type": "string"}, "source": object{"type": "string", "format": "uri"},
	}}
	schemas["PresentationVoices"] = object{"type": "object", "additionalProperties": false, "required": []string{"defaultVoiceId", "voices"}, "properties": object{"defaultVoiceId": ref("PresentationVoiceId"), "voices": object{"type": "array", "items": ref("PresentationVoice")}}}
}

func addExplainPlaybackDescriptions(paths object) {
	const access = studioWorkspacePolicy + " Explain requires the opted-in private Studio tab, accepted storage, an unlocked vault and Read + write. Commands use ordinary operation receipts. An unavailable Studio surface returns 404 STUDIO_COMMAND_UNAVAILABLE. Active collaboration returns 403 STUDIO_SHARED_UNSUPPORTED. An unavailable matching Studio host or interrupted transition returns 409. A Continue jump requested while Score Reset awaits publication reports status error with a message."
	paths["/presentation/open"].(object)["post"].(object)["description"] = "For source explain, omit stepId to start at the first saved step or pass its UUID. An empty Explain sequence or unknown step ID returns 422. " + access
	paths["/presentation/seek"].(object)["post"].(object)["description"] = "The stepId selector requires an active Explain player (409 otherwise) and a known saved step (422 otherwise). Seeking an Explain step applies its own camera, Continue or Reset Score mode, and experiment pause. " + access
	paths["/presentation/play"].(object)["post"].(object)["description"] = "With Explain open, Play resumes the selected step. If its Score run completed, Play resets that same run to its captured opening and plays it again with the same scenario and selected Explain step. Read the Studio run for completion and resetRevision. If Studio Stop left the selected Explain experiment open with no active run, Play starts a new run for that step. " + access
	restart := paths["/presentation/restart"].(object)["post"].(object)
	restart["x-visual-nerve-dev-only"] = true
	restart["description"] = "An inactive Explain player returns 409. Restart enters the first step and starts its Score action fresh when present. Its Reset action uses the saved scenario if specified, and its Continue action starts from the default model. " + access
}

func addPresentationPaths(add func(string, string, string, string, string, string)) {
	add("GET", "/diagrams/{diagramId}/presentation", "Read the saved ordered presentation or empty defaults", "", "PresentationDefinition", "200")
	add("PUT", "/diagrams/{diagramId}/presentation", "Save an exact presentation definition transactionally at baseVersion; stale versions return 409; write access required", "PresentationUpdate", "Graph", "200")
	add("GET", "/presentation", "Read transient playback state, including when closed; read-only access allowed", "", "PresentationRuntime", "200")
	add("PATCH", "/presentation", "Change numbered or storyboard player audio, subtitles, preload or panel state. Write access required.", "PresentationOptions", "PresentationRuntime", "200")
	add("POST", "/presentation/open", "Open presentation for the current or requested diagram. Explain playback requires an opted-in private Studio workspace. Write access required.", "PresentationOpenInput", "PresentationRuntime", "200")
	for _, action := range []string{"play", "pause", "rewind", "forward", "close", "preload"} {
		summary := "Presentation " + action + "; exact empty object body and write access required"
		if action == "close" {
			summary += "; cancels active video export"
		} else {
			summary += "; returns 409 while video export or cancellation cleanup is active"
		}
		if action == "preload" {
			summary += ". Applies to numbered and storyboard sequences."
		}
		add("POST", "/presentation/"+action, summary, "PresentationEmptyInput", "PresentationRuntime", "200")
	}
	add("POST", "/presentation/restart", "Return the active Explain presentation to its first step and restart its Score playback. Exact empty object body and write access required.", "PresentationEmptyInput", "PresentationRuntime", "200")
	add("GET", "/presentation/voices", "Discover the complete local neural voice catalog with locales, quality, fixed speaker, sizes, licenses and sources", "", "PresentationVoices", "200")
	add("GET", "/presentation/video", "Read transient browser-local video export state; read-only access allowed", "", "PresentationVideoState", "200")
	add("POST", "/presentation/video", "Start asynchronous 720p30 export of the complete numbered sequence in the current view; browser downloads MP4 or supported WebM, no video bytes in response; write access and storage acceptance required", "PresentationVideoInput", "PresentationVideoState", "200")
	add("DELETE", "/presentation/video", "Cancel video export; exact empty object body, write access and storage acceptance required", "PresentationEmptyInput", "PresentationVideoState", "200")
	add("GET", "/settings/presentation-voice", "Read selected browser-local presentation voice; missing values use British male Alan (en_GB-alan-medium)", "", "PresentationVoiceId", "200")
	add("PUT", "/settings/presentation-voice", "Select a catalogued browser-local presentation voice; write access required", "PresentationVoiceSetting", "", "200")
}
