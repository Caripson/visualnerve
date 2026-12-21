package studiodto

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestBrowserPayloadRoundTrips(t *testing.T) {
	// Captured from bridge.spec.ts in Chrome against the Go loopback bridge.
	// Each field is a REST body, MCP structuredContent body, or its named subpayload;
	// the surrounding fixture object groups samples from the same browser scenario.
	tests := []struct {
		fixture string
		fields  map[string]any
	}{
		{"checkout", map[string]any{
			"batch":         &StudioCommandBatch{},
			"validation":    &StudioCommandValidation{},
			"result":        &StudioCommandResult{},
			"document":      &StudioDocument{},
			"runInput":      &StudioRunInput{},
			"run":           &StudioRun{},
			"guardedSignal": &StudioRunControl{},
		}},
		{"preview-replacement", map[string]any{
			"runInput":       &StudioRunInput{},
			"run":            &StudioRun{},
			"operationError": &OperationError{},
		}},
		{"sprite-message", map[string]any{
			"run": &StudioRun{},
		}},
		{"frame-export", map[string]any{
			"savedInput":     &StageFrameExportInput{},
			"stageOnlyInput": &StageFrameExportInput{},
			"runInput":       &StageFrameExportInput{},
			"job":            &StageFrameExportJob{},
			"result":         &StageFrameExportResult{},
		}},
		{"behavior-error", map[string]any{
			"error": &Error{},
			"fault": &StudioBehaviorFault{},
		}},
		{"explain", map[string]any{
			"open":         &PresentationOpenInput{},
			"opened":       &PresentationRuntime{},
			"seekIndex":    &PresentationSeek{},
			"seekStep":     &PresentationSeek{},
			"seekError":    &PresentationRuntime{},
			"seekFinished": &PresentationRuntime{},
			"closed":       &PresentationRuntime{},
		}},
		{"player-package", map[string]any{
			"input":   &StudioPlayerPackageInput{},
			"summary": &StudioPreparedPlayerPackage{},
		}},
	}
	for _, test := range tests {
		t.Run(test.fixture, func(t *testing.T) {
			raw, err := os.ReadFile(filepath.Join("testdata", test.fixture+".json"))
			if err != nil {
				t.Fatal(err)
			}
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(raw, &fields); err != nil {
				t.Fatal(err)
			}
			if len(fields) != len(test.fields) {
				t.Fatalf("fixture has %d payloads, want %d", len(fields), len(test.fields))
			}
			for name, target := range test.fields {
				t.Run(name, func(t *testing.T) {
					roundTrip(t, fields[name], target)
				})
			}
		})
	}
}

func TestStageCastButtonsRoundTripBeforeAndAfterAssigningAnAction(t *testing.T) {
	for _, payload := range []string{
		`{"kind":"button","text":"Open details"}`,
		`{"kind":"button","text":"Open details","action":{"kind":"goto","markerId":"575f9636-c50e-439e-ac56-02090ee6562f"}}`,
	} {
		roundTrip(t, []byte(payload), &StudioCastMemberContent{})
	}
}

func TestOptionalRunScalarsDistinguishZeroFromOmission(t *testing.T) {
	tests := []struct {
		name        string
		input       string
		wantPresent bool
	}{
		{"omitted", `{"baseVersion":7}`, false},
		{"explicit zero and false", `{"baseVersion":7,"seed":0,"useModelBehaviors":false}`, true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var input StudioRunInput
			roundTrip(t, []byte(test.input), &input)
			if test.wantPresent {
				if input.Seed == nil || *input.Seed != 0 || input.UseModelBehaviors == nil || *input.UseModelBehaviors {
					t.Fatalf("explicit seed or useModelBehaviors lost: %#v", input)
				}
			} else if input.Seed != nil || input.UseModelBehaviors != nil {
				t.Fatalf("omitted seed or useModelBehaviors populated: %#v", input)
			}
		})
	}
}

func TestStudioAnimatedGIFRoundTrip(t *testing.T) {
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const sprite = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const scene = `"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const asset = `"650e5864-9da2-4027-a8c0-22d178813fd8"`
	const playback = `{"mode":"fixed","fixedRate":12,"loopCount":0,"startFrame":0,"paused":false}`
	const batch = `{"baseVersion":7,"actions":[
		{"type":"cast.gif.import","castId":` + member + `,"name":"Lights","data":"R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAkQBADs="},
		{"type":"sprite.place","spriteId":` + sprite + `,"castId":` + member + `,"position":{"xPx":0,"yPx":0},"gif":` + playback + `},
		{"type":"sprite.update","spriteId":` + sprite + `,"changes":{"gif":{"mode":"lockStep"}}},
		{"type":"sprite.update","spriteId":` + sprite + `,"changes":{"gif":null}}
	]}`
	roundTrip(t, []byte(batch), &StudioCommandBatch{})
	roundTrip(t, []byte(`{"kind":"animatedGif","frames":[{"assetId":`+asset+`,"delayMs":0},{"assetId":`+asset+`,"delayMs":100}],"loopCount":0}`), &StudioCastMemberContent{})
	roundTrip(t, []byte(`{"id":`+sprite+`,"castId":`+member+`,"name":"Lights","gif":`+playback+`,"transform":{"xPx":0,"yPx":0,"widthPx":18,"heightPx":18,"rotationRad":0},"opacity":1}`), &StudioSprite{})
	roundTrip(t, []byte(`{"position":{"sceneId":`+scene+`,"frame":0},"activeSpanIds":[],"activeSpriteIds":[`+sprite+`],"tick":0,"arrivalOrdinal":1,"started":true,"held":false,"waits":[],"gifFrames":[{"spriteId":`+sprite+`,"frame":0,"status":"playing"}]}`), &StudioScoreState{})
	for _, effect := range []string{`"kind":"pauseGif"`, `"kind":"resumeGif"`, `"kind":"rewindGif"`, `"kind":"setGifFrame","frame":0`} {
		roundTrip(t, []byte(`{"line":3,"column":3,"spriteId":`+sprite+`,`+effect+`}`), &StudioBehaviorTrialEffect{})
	}
	const event = `{"kind":"frameExited","sceneId":` + scene + `,"frame":0,"tick":3600,"arrivalOrdinal":1}`
	const sample = `{"channel":128,"spriteId":` + sprite + `,"castId":` + member + `}`
	const trace = `{"instanceId":` + member + `,"definitionId":"listener","name":"Pause light","event":` + event + `,"outcome":"handled","line":2,"column":3,"runtimeGifSamples":[` + sample + `]}`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+trace+`]}`), &StudioBehaviorRunProjection{})
	for _, effect := range []string{`"kind":"pauseChannelGif"`, `"kind":"resumeChannelGif"`, `"kind":"rewindChannelGif"`, `"kind":"setChannelGifFrame","frame":0`} {
		roundTrip(t, []byte(`{"line":3,"column":3,"channel":128,`+effect+`}`), &StudioBehaviorTrialEffect{})
	}
}

func TestStudioGIFPaletteRoundTrip(t *testing.T) {
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const palette = `"d625f5a1-742a-488f-90ef-d0636a853a73"`
	const asset = `"650e5864-9da2-4027-a8c0-22d178813fd8"`
	const command = `{"type":"cast.gif.import","castId":` + member + `,"name":"Lights","data":"R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAkQBADs=","imageOptions":`
	for _, options := range []string{
		`{"mode":"original"}`, `{"mode":"index"}`, `{"mode":"nearest"}`,
		`{"mode":"import","paletteId":` + palette + `,"name":"Lights","useAsMovie":true}`,
		`{"mode":"import","paletteId":` + palette + `,"name":"Lights","useAsMovie":false}`,
		`{"mode":"convert","depth":2,"dither":true,"trimWhite":false}`,
		`{"mode":"convert","depth":"rgba","dither":false,"trimWhite":true}`,
	} {
		roundTrip(t, []byte(command+options+`}`), &StudioAction{})
	}
	for _, bad := range []string{
		`{"mode":"original","depth":1}`, `{"mode":"other"}`,
		`{"mode":"import","name":"Lights","useAsMovie":true}`,
		`{"mode":"convert","depth":4,"dither":true}`,
		`{"mode":"convert","depth":true,"dither":false,"trimWhite":true}`,
	} {
		if err := json.Unmarshal([]byte(command+bad+`}`), &StudioAction{}); err == nil {
			t.Error("Accepted malformed GIF image options", bad)
		}
	}
	const content = `{"kind":"animatedGif","frames":[{"assetId":` + asset + `,"delayMs":0,"paletteIndices":[0,255,0]},{"assetId":` + asset + `,"delayMs":120,"paletteIndices":[1,1,1]}],"loopCount":0}`
	roundTrip(t, []byte(content), &StudioCastMemberContent{})
	roundTrip(t, []byte(`{"type":"cast.upsert","member":{"id":`+member+`,"name":"Lights","content":`+content+`}}`), &StudioAction{})
}

func TestStudioAudioFormatsRoundTrip(t *testing.T) {
	const capabilities = `{"authoringActions":["cast.media.import","cast.media.replace"],"maxBatchActions":32,"validateBatch":true,"preparePlayerPackage":true,"spriteActivation":true,"spanBehaviorBindings":true,"studioAudioFormats":["audio/wav","audio/mpeg","audio/ogg","audio/flac"]}`
	roundTrip(t, []byte(capabilities), &StudioAuthoringCapabilities{})
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	for _, mime := range []string{"audio/wav", "audio/mpeg", "audio/ogg", "audio/flac"} {
		const fields = `"kind":"audio","id":"0cb33c81-b159-49ee-9cfc-2252b6765be0","formatVersion":1,"encoding":"base64","byteLength":4096,"durationMs":1524,"sha256":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"`
		roundTrip(t, []byte(`{`+fields+`,"mime":"`+mime+`"}`), &StudioMediaAssetMetadata{})
		args := `"castId":` + member + `,"mime":"` + mime + `","data":"AA=="`
		batch := `{"baseVersion":7,"actions":[{"type":"cast.media.import","name":"Theme",` + args + `},{"type":"cast.media.replace",` + args + `}]}`
		roundTrip(t, []byte(batch), &StudioCommandBatch{})
	}
}

func TestStudioMediaRangeRoundTrip(t *testing.T) {
	const sprite = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	for _, effect := range []string{
		`{"kind":"setMovieStartTime","spriteId":` + sprite + `,"time":0,"line":2,"column":3}`,
		`{"kind":"setMovieStopTime","spriteId":` + sprite + `,"time":180,"line":3,"column":3}`,
		`{"kind":"playSound","channel":1,"member":"Theme","startTimeMs":1000,"endTimeMs":3000,"line":4,"column":3}`,
		`{"kind":"queueSound","channel":1,"member":"Theme","line":5,"column":3}`,
		`{"kind":"queueSound","channel":1,"member":"Theme","endTimeMs":500,"line":6,"column":3}`,
		`{"kind":"queueSound","channel":1,"member":"Theme","startTimeMs":0,"line":7,"column":3}`,
	} {
		roundTrip(t, []byte(effect), &StudioBehaviorTrialEffect{})
	}
	// Repeated Cast IDs retain independent ranges, including an untrimmed sound.
	const snapshot = `{
		"videos":[{"spriteId":` + sprite + `,"startTime":0,"stopTime":180,"movieTime":60,"movieRate":1,"timeSeconds":1,"status":"playing","revision":2}],
		"sounds":[{"channel":1,"castId":` + member + `,"startTimeMs":1000,"endTimeMs":3000,
			"queue":[` + member + `,` + member + `,` + member + `],"queueRanges":[{},{"endTimeMs":500},{"startTimeMs":0}],
			"volume":1,"pan":0,"loop":false,"muted":false,"timeSeconds":2,"status":"playing","revision":3}]
	}`
	roundTrip(t, []byte(snapshot), &StudioBehaviorRunProjectionMedia{})
}

func TestVideoTracksRoundTrip(t *testing.T) {
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const video = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const sprite = `"spriteId":"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const tracks = `,"audioTrack":3,"textTrack":4,"tracks":[
	  {"kind":"audio","name":"Svenska","assetId":"254178ca-7c27-4403-a151-3a7be7459b0a"},
	  {"kind":"text","name":"Text","cues":[{"startMs":0,"endMs":1800,"text":"Nästa hållplats\nSkärgården"}]}]`
	for _, fields := range []string{"", `,"audioTrack":0,"textTrack":0,"tracks":[]`, tracks} {
		payload := `{"baseVersion":7,"actions":[{"type":"cast.upsert","member":{"id":` + member + `,"name":"Ferry","content":{"kind":"media","assetId":` + video + fields + `}}}]}`
		roundTrip(t, []byte(payload), &StudioCommandBatch{})
	}
	for _, toggle := range []string{`"track":1,"enabled":false`, `"track":18,"enabled":true`} {
		control := []byte(`{"kind":"stage-track",` + sprite + `,` + toggle + `}`)
		roundTrip(t, control, &StudioRunControl{})
		roundTrip(t, control, &StudioRunStateInputsItemIntent{})
		roundTrip(t, []byte(`{"kind":"setTrackEnabled","line":2,"column":3,`+sprite+`,`+toggle+`}`), &StudioBehaviorTrialEffect{})
	}
	const choice = sprite + `,"castId":` + member + `,"audioTrack":0,"textTrack":4,"frozenTimeMs":0`
	roundTrip(t, []byte(`{"videos":[],"sounds":[],"tracks":[{`+choice+`}]}`), &StudioBehaviorRunProjectionMedia{})
	const trace = `{"instanceId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","definitionId":"listener","name":"Read tracks",
		"event":{"kind":"frameExited","sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0,"tick":3600,"arrivalOrdinal":1},
		"outcome":"handled","line":2,"column":3,"mediaTrackSamples":[{` + choice + `,"timeMs":1200}]}`
	roundTrip(t, []byte(trace), &StudioBehaviorRunProjectionTraceItem{})
}

func TestStudioMediaCuesRoundTrip(t *testing.T) {
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const asset = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	for _, points := range []string{"", `,"cuePoints":[]`, `,"cuePoints":[{"name":"","timeMs":0},{"name":"Återkomst","timeMs":1200}]`} {
		payload := `{"baseVersion":7,"actions":[{"type":"cast.upsert","member":{"id":` + member + `,"name":"Theme","content":{"kind":"media","assetId":` + asset + points + `}}}]}`
		roundTrip(t, []byte(payload), &StudioCommandBatch{})
	}

	const position = `"sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0,"tick":0,"arrivalOrdinal":1,"castId":` + member + `,"spanId":"","bodyId":""`
	const audio = `"mediaKind":"audio","channel":8,"spriteId":""`
	const video = `"mediaKind":"video","channel":0,"spriteId":"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	for _, event := range []string{
		`{"kind":"cuePassed",` + position + `,` + audio + `,"timeMs":0,"cuePointNumber":1,"cuePointName":""}`,
		`{"kind":"castMediaEnded",` + position + `,` + audio + `,"timeMs":3500}`,
		`{"kind":"spriteCuePassed",` + position + `,` + video + `,"timeMs":1200,"cuePointNumber":256,"cuePointName":"Återkomst"}`,
		`{"kind":"frameMediaEnded",` + position + `,` + video + `,"timeMs":2800}`,
	} {
		roundTrip(t, []byte(event), &StudioBehaviorEvent{})
		roundTrip(t, []byte(event), &StudioBehaviorTrialEvent{})
	}
}

func TestStudioMediaCuePositionRoundTrip(t *testing.T) {
	const trace = `"instanceId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","definitionId":"listener","name":"Watch cues",
		"event":{"kind":"frameExited","sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0,"tick":3600,"arrivalOrdinal":1},
		"outcome":"handled","line":2,"column":3`
	for _, samples := range []string{
		"",
		`,"mediaCuePositions":[]`,
		`,"mediaCuePositions":[
			{"channel":8,"castId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","timeMs":0},
			{"spriteId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","castId":"ec2da2f2-6183-4f82-a367-316cdca379d2","timeMs":1200}
		]`,
	} {
		roundTrip(t, []byte(`{`+trace+samples+`}`), &StudioBehaviorRunProjectionTraceItem{})
	}
}

func TestReadyRunReplacementRoundTrip(t *testing.T) {
	for _, payload := range []string{
		`{"baseVersion":7,"replaceReady":{"runId":"254178ca-7c27-4403-a151-3a7be7459b0a","snapshotId":2,"resetRevision":0}}`,
		`{"baseVersion":7,"start":{"markerId":"575f9636-c50e-439e-ac56-02090ee6562f"},"replaceReady":{"runId":"254178ca-7c27-4403-a151-3a7be7459b0a","snapshotId":12,"resetRevision":2}}`,
	} {
		roundTrip(t, []byte(payload), &StudioRunInput{})
	}
	roundTrip(t, []byte(`{"id":"254178ca-7c27-4403-a151-3a7be7459b0a","diagramId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","baseVersion":7,"seed":4,"durationSeconds":10,"status":"paused","snapshotId":1,"resetRevision":0}`), &StudioRun{})
}

func TestScoreCopyRoundTrip(t *testing.T) {
	var batch StudioCommandBatch
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"span.copy","spanIds":["6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"],"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","channelId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":0}]}`), &batch)
	var result StudioCommandResult
	roundTrip(t, []byte(`{"diagramId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","baseVersion":8,"results":[{"type":"span.copy","id":"5046e1bf-19d1-457f-8224-23a5e2896cb0","spanIds":["5046e1bf-19d1-457f-8224-23a5e2896cb0"],"rewrittenBehaviorCount":1}]}`), &result)
}

func TestScoreFrameEditsRoundTrip(t *testing.T) {
	const scene = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const channel = `"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const span = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const sprite = `"ec2da2f2-6183-4f82-a367-316cdca379d2"`
	const batch = `{"baseVersion":7,"actions":[
		{"type":"frames.insert","sceneId":` + scene + `,"frame":0,"count":3},
		{"type":"frames.delete","sceneId":` + scene + `,"firstFrame":0,"endFrame":1,"effects":["markers","cue","frameCode","tempo","transition","audio"],"shift":false},
		{"type":"frames.copy","sceneId":` + scene + `,"firstFrame":1,"endFrame":4,"targetSceneId":` + scene + `,"targetFrame":0,"channelIds":[` + channel + `],"targetChannelId":` + channel + `,"effects":["audio"],"shift":true}
	]}`
	roundTrip(t, []byte(batch), &StudioCommandBatch{})
	for _, mode := range []string{`"truncate":true`, `"truncate":true,"shift":false`, `"truncate":false,"shift":true`} {
		const copyRange = `"type":"frames.copy","sceneId":` + scene + `,"firstFrame":0,"endFrame":5,"targetSceneId":` + scene + `,"targetFrame":9`
		roundTrip(t, []byte(`{`+copyRange+`,`+mode+`}`), &StudioAction{})
	}
	for _, offset := range []string{"", `,"sourceOffsetFrames":0`, `,"sourceOffsetFrames":90`} {
		const fields = `"id":` + span + `,"spriteId":` + sprite + `,"channelId":` + channel + `,"firstFrame":2,"endFrame":4`
		roundTrip(t, []byte(`{"type":"span.upsert","span":{`+fields+offset+`}}`), &StudioAction{})
	}
}

func TestStudioBehaviorTrialRoundTrip(t *testing.T) {
	const event = `{"kind":"spriteActivated","sceneId":"test-scene","spriteId":"test-sprite","spanId":"","bodyId":"","frame":0,"tick":0,"arrivalOrdinal":1,"input":"keyboard"}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"test-source","scope":"sprite"},"event":`+event+`,"parameters":{"amount":52}}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":"254178ca-7c27-4403-a151-3a7be7459b0a","snapshotId":9,"traceIndex":0}}`), &StudioBehaviorTrialInput{})
	const response = `{"diagramId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","source":{"kind":"saved","baseVersion":7,"definitionId":"test-source","name":"Opacity","scope":"sprite","version":4,"source":"on spriteActivated\n  set opacity of sprite to 52\nend"},"result":`
	roundTrip(t, []byte(response+`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[{"kind":"setSpriteOpacity","spriteId":"test-sprite","percent":52,"line":2,"column":3}],"handler":{"line":1,"column":1}}}`), &StudioBehaviorTrial{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[],"output":[{"line":2,"column":3,"text":""},{"line":3,"column":3,"text":"Hej…"}],"outputTruncated":true,"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(response+`{"ok":false,"stage":"event","diagnostic":{"line":1,"column":1,"code":"context","message":"Choose a Studio event for sprite scope."},"path":"event.kind"}}`), &StudioBehaviorTrial{})
}

func TestStudioEditableFieldsRoundTrip(t *testing.T) {
	const id = "254178ca-7c27-4403-a151-3a7be7459b0a"
	const field = `"spriteId":"` + id + `"`
	const projection = `"focus":"` + id + `","values":[{` + field + `,"text":"Å🪐","start":1,"end":3}]`
	roundTrip(t, []byte(`{"kind":"stage-field","action":"focus",`+field+`,"start":0,"end":0}`), &StudioRunControl{})
	roundTrip(t, []byte(`{"kind":"stage-field","action":"cut",`+field+`,"start":1,"end":3}`), &StudioRunControl{})
	guardedCut := []byte(`{"kind":"stage-field","action":"cut",` + field + `,"start":1,"end":3,"observedRevision":0}`)
	roundTrip(t, guardedCut, &StudioRunControl{})
	roundTrip(t, guardedCut, &StudioRunStateInputsItemIntent{})
	roundTrip(t, []byte(`{"kind":"stage-field","action":"insert",`+field+`,"input":"paste","text":"123"}`), &StudioRunControl{})
	richPaste := []byte(`{"kind":"stage-field","action":"insert",` + field + `,"input":"paste","text":"Å🪐 3","runs":[{"start":0,"end":3,"fontWeight":"bold"},{"start":4,"end":5,"link":"Details"}]}`)
	roundTrip(t, richPaste, &StudioRunControl{})
	roundTrip(t, richPaste, &StudioRunStateInputsItemIntent{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":"`+id+`","snapshotId":1,"traceIndex":0},"fields":{`+projection+`}}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"fields":{"revision":2,`+projection+`}}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"kind":"setFieldText",`+field+`,"text":"","line":1,"column":3}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"kind":"setFieldText",`+field+`,"text":"Go 🪐","runs":[{"start":0,"end":2,"fontWeight":"bold","link":"Details"}],"line":2,"column":3}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"kind":"setFieldFocus","targetId":"score","line":2,"column":1}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"id":"`+id+`","name":"Label","content":{"kind":"text","editable":true,"autoTab":false,"text":""}}`), &StudioCastMember{})
}

func TestStudioChartNodeBatchRoundTrip(t *testing.T) {
	const node = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const scene = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const member = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const span = `"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const create = `{"type":"chartNode.create","nodeId":` + node + `,"nodeType":"process","title":"Pack","x":-12.5,"y":0}`
	batch := `{"baseVersion":9,"actions":[` + create + `,
		{"type":"scene.upsert","scene":{"id":` + scene + `,"name":"Dispatch","frameCount":60}},
		{"type":"cast.upsert","member":{"id":` + member + `,"name":"Package","content":{"kind":"chartNode"}}},
		{"type":"sprite.placeAtPlayhead","spriteId":"254178ca-7c27-4403-a151-3a7be7459b0a","castId":` + member + `,"nodeId":` + node + `,
		  "position":{"xPx":20,"yPx":30},"sceneId":` + scene + `,"frame":5,"spanId":` + span + `,"stillDurationFrames":21},
		{"type":"keyframe.upsert","spanId":` + span + `,"property":"position","keyframe":{"id":"263af535-54ee-466f-bfa1-d9645030b3d3","frame":0,"value":{"xPx":20,"yPx":30}}},
		{"type":"keyframe.upsert","spanId":` + span + `,"property":"position","keyframe":{"id":"2d24d674-a8e3-459b-8824-fa35c00767f4","frame":20,"value":{"xPx":220,"yPx":90}}}
	]}`
	roundTrip(t, []byte(batch), &StudioCommandBatch{})
	for _, wire := range []string{
		`{"type":"chartNode.create","nodeId":` + node + `,"nodeType":"process","title":"Pack","x":0}`,
		`{"type":"chartNode.create","nodeId":` + node + `,"nodeType":"process","title":"Pack","x":"left","y":0}`,
	} {
		if err := json.Unmarshal([]byte(wire), &StudioAction{}); err == nil {
			t.Errorf("accepted malformed Chart node command %s", wire)
		}
	}
}

func TestStudioSpriteTrailsRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const member = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const placement = `"spriteId":` + sprite + `,"castId":` + member + `,"position":{"xPx":4,"yPx":0}`
	roundTrip(t, []byte(`{"type":"sprite.place",`+placement+`,"trails":false}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"sprite.placeAtPlayhead",`+placement+`,"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","spanId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":0,"trails":true,"ink":{"kind":"blend"}}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+sprite+`,"changes":{"trails":false}}`), &StudioAction{})
	roundTrip(t, []byte(`{"id":`+sprite+`,"castId":`+member+`,"name":"Dot","trails":true,"matte":true,"transform":{"xPx":0,"yPx":0,"widthPx":18,"heightPx":18,"rotationRad":0},"opacity":1}`), &StudioSprite{})
}

func TestStudioSpriteRegistrationRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const member = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const point = `{"x":0.25,"y":1.125}`
	const placement = `"spriteId":` + sprite + `,"castId":` + member + `,"pivot":` + point + `,"position":{"xPx":4,"yPx":0}`
	roundTrip(t, []byte(`{"type":"sprite.place",`+placement+`}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"sprite.placeAtPlayhead",`+placement+`,"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","spanId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":0}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"cast.upsert","member":{"id":`+member+`,"name":"Label","content":{"kind":"asset","assetId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","regPoint":{"x":-8,"y":9}}}}`), &StudioAction{})
	roundTrip(t, []byte(`{"id":`+sprite+`,"castId":`+member+`,"name":"Label","pivot":`+point+`,"transform":{"xPx":0,"yPx":0,"widthPx":18,"heightPx":18,"rotationRad":0},"opacity":1}`), &StudioSprite{})
	for _, changes := range []string{`{"locked":true}`, `{"pivot":null}`, `{"pivot":` + point + `}`} {
		roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+sprite+`,"changes":`+changes+`}`), &StudioAction{})
	}
}

func TestStudioSpriteInkRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const member = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	inks := []string{
		`{"kind":"mask","castId":"d85b6c4a-429a-48ef-9764-f8af68774c1d"}`,
		`{"kind":"mask","castId":"d85b6c4a-429a-48ef-9764-f8af68774c1d","colorMode":"rgb"}`,
		`{"kind":"backgroundTransparent","color":"#f5a320"}`,
		`{"kind":"darken","foreground":"#101010","background":"#e0c0a0"}`,
		`{"kind":"lighten","foreground":"#000000","background":"#ffffff"}`,
	}
	for _, kind := range []string{
		"notCopy", "blend", "transparent", "reverse", "ghost", "notTransparent", "notReverse", "notGhost",
		"addPin", "add", "subtractPin", "subtract", "lightest", "darkest",
	} {
		inks = append(inks, `{"kind":"`+kind+`"}`)
	}
	for _, ink := range inks {
		placement := `"spriteId":` + sprite + `,"castId":` + member + `,"ink":` + ink + `,"position":{"xPx":4,"yPx":0}`
		roundTrip(t, []byte(`{"type":"sprite.place",`+placement+`}`), &StudioAction{})
		roundTrip(t, []byte(`{"type":"sprite.placeAtPlayhead",`+placement+`,"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","spanId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":0}`), &StudioAction{})
		roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+sprite+`,"changes":{"ink":`+ink+`}}`), &StudioAction{})
		roundTrip(t, []byte(`{"id":`+sprite+`,"castId":`+member+`,"name":"Label","ink":`+ink+`,"transform":{"xPx":0,"yPx":0,"widthPx":18,"heightPx":18,"rotationRad":0},"opacity":0.5}`), &StudioSprite{})
	}
	roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+sprite+`,"changes":{"ink":null,"matte":true}}`), &StudioAction{})
}

func TestStudioInkRejectsMissingAndStrayFields(t *testing.T) {
	for _, wire := range []string{
		`{"kind":"add","color":"#ffffff"}`,
		`{"kind":"notReverse","castId":"d85b6c4a-429a-48ef-9764-f8af68774c1d"}`,
		`{"kind":"subtractPin","opacity":0.4}`,
		`{"kind":"lighten"}`,
		`{"kind":"lighten","foreground":"#000000"}`,
		`{"kind":"darken","background":"#ffffff"}`,
		`{"kind":"mask","colorMode":"rgb"}`,
	} {
		for _, target := range []any{&StudioSpriteInk{}, &StudioSpriteChangesInk{}} {
			if err := json.Unmarshal([]byte(wire), target); err == nil {
				t.Errorf("%T accepted invalid ink %s", target, wire)
			}
		}
	}
}

func TestClosedTagOnlyVariantsRoundTrip(t *testing.T) {
	for _, kind := range []string{"play", "pause", "reset", "stop", "hold", "resume", "next", "leave-preview", "replay", "step-forward", "step-backward", "clear-loop"} {
		roundTrip(t, []byte(`{"kind":"`+kind+`"}`), &StudioRunControl{})
	}
	for _, kind := range []string{"hold", "resume", "next", "step-forward", "step-backward", "clear-loop"} {
		roundTrip(t, []byte(`{"kind":"`+kind+`"}`), &StudioRunStateInputsItemIntent{})
	}
	for _, fill := range []any{&StudioRuntimeVectorFill{}, &StudioVectorEffectFill{}, &StudioVectorFill{}} {
		roundTrip(t, []byte(`{"kind":"none"}`), fill)
	}
	roundTrip(t, []byte(`{"kind":"chartNode"}`), &StudioCastMemberContent{})
}

func TestStudioScoreLoopRangeRoundTrip(t *testing.T) {
	const scene = `"sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const frames = scene + `,"firstFrame":0,"endFrame":1`
	control := []byte(`{"kind":"loop-range",` + frames + `}`)
	for _, target := range []any{&StudioRunControl{}, &StudioRunStateInputsItemIntent{}} {
		roundTrip(t, control, target)
		for _, invalid := range []string{
			`{"kind":"loop-range",` + scene + `,"firstFrame":0}`,
			`{"kind":"clear-loop",` + frames + `}`,
			`{"kind":"step-forward","frame":1}`,
		} {
			if err := json.Unmarshal([]byte(invalid), target); err == nil {
				t.Errorf("%T accepted malformed Score control %s", target, invalid)
			}
		}
	}
	roundTrip(t, []byte(`{"position":{`+scene+`,"frame":0},"activeSpanIds":[],"activeSpriteIds":[],"tick":0,"arrivalOrdinal":1,"started":true,"held":false,"waits":[],"loopRange":{`+frames+`}}`), &StudioScoreState{})
}

func TestStudioTempoPointRoundTrip(t *testing.T) {
	const point = `"id":"0cb33c81-b159-49ee-9cfc-2252b6765be0","sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0`
	for _, speed := range []string{
		`"rate":0.25`, `"rate":0.5`, `"rate":1`, `"rate":1.25`, `"rate":2`, `"rate":4`,
		`"fps":1`, `"fps":23.976`, `"fps":30`, `"fps":3000`,
	} {
		saved := `{` + point + `,` + speed + `}`
		roundTrip(t, []byte(saved), &StudioTempoPoint{})
		roundTrip(t, []byte(`{"type":"tempo.upsert","point":`+saved+`}`), &StudioAction{})
	}
}

func TestStudioScoreInputAndTimedWaitRoundTrip(t *testing.T) {
	const scene = `"sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0`
	const cue = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const timer = `"45c1802b-0a0d-4c80-a50f-13d115b801e0"`
	const marker = `"markerId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	for _, action := range []string{
		`{"kind":"waitInput"}`, `{"kind":"waitInput","device":"pointer",` + marker + `}`, `{"kind":"waitInput","device":"key"}`,
		`{"kind":"waitTime","durationMs":1}`, `{"kind":"waitTime","durationMs":3600000,` + marker + `}`,
	} {
		roundTrip(t, []byte(`{"type":"cue.upsert","cue":{"id":`+cue+`,`+scene+`,"action":`+action+`}}`), &StudioAction{})
	}
	const dispatch = `"kind":"wait-input","device":"pointer","arrivalOrdinal":5`
	roundTrip(t, []byte(`{`+dispatch+`,"resetRevision":0}`), &StudioRunControl{})
	roundTrip(t, []byte(`{"tick":100,"sequence":1,"intent":{`+dispatch+`}}`), &StudioRunStateInputsItem{})
	if err := json.Unmarshal([]byte(`{`+dispatch+`}`), &StudioRunControl{}); err == nil {
		t.Error("Accepted a wait-input request without resetRevision")
	}
	const pos = `"position":{` + scene + `},"arrivalOrdinal":5`
	const state = pos + `,"activeSpanIds":[],"activeSpriteIds":[],"started":true,"held":false,"waits":[],"tick":600`
	const target = `"arrivalOrdinal":5,"fromTick":600,` + marker
	roundTrip(t, []byte(`{`+state+`,"inputWait":{`+target+`,"cueId":`+cue+`,"device":"key"},"timeWait":{`+target+`,"cueId":`+timer+`,"untilTick":3600}}`), &StudioScoreState{})
	const trace = pos + `,"sequence":3,"tick":3600`
	for _, fields := range []string{
		`"kind":"waitInput","device":"pointer","outcome":"ignored"`,
		`"kind":"waitInput","device":"key","outcome":"matched","cueId":` + cue,
		`"kind":"timeReady","cueId":` + timer,
		`"kind":"arrival","via":"input","cueId":` + cue + `,` + marker,
		`"kind":"arrival","via":"time","cueId":` + timer + `,` + marker,
	} {
		roundTrip(t, []byte(`{`+trace+`,`+fields+`}`), &StudioScoreTraceRow{})
	}
}

func TestStudioScoreMediaWaitRoundTrip(t *testing.T) {
	const scene = `"sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0`
	const cue = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const marker = `"markerId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const target = `"targetId":"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const audio = `"target":"audio",` + target
	const video = `"target":"video",` + target
	const source = `"cueId":` + cue + `,"castId":"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	for _, fields := range []string{audio, audio + `,"nextCue":true`, video + `,"cuePointMs":0,` + marker} {
		action := `{"kind":"waitMedia",` + fields + `}`
		roundTrip(t, []byte(`{"type":"cue.upsert","cue":{"id":`+cue+`,`+scene+`,"action":`+action+`}}`), &StudioAction{})
	}
	for _, partial := range []string{target, `"target":"audio"`} {
		if err := json.Unmarshal([]byte(`{"kind":"waitMedia",`+partial+`}`), &StudioCueAction{}); err == nil {
			t.Errorf("Accepted a media wait with an incomplete target %s", partial)
		}
	}
	const position = `"position":{` + scene + `},"arrivalOrdinal":1`
	const state = position + `,"activeSpanIds":[],"activeSpriteIds":[],"started":true,"held":false,"waits":[]`
	const pending = source + `,` + audio + `,"arrivalOrdinal":1,"fromTick":0,"untilTick":1200,"sourceTick":300,"targetTick":1500,"nextCue":true,"cuePointMs":500`
	roundTrip(t, []byte(`{`+state+`,"tick":0,"mediaWait":{`+pending+`}}`), &StudioScoreState{})
	roundTrip(t, []byte(`{`+state+`,"tick":1200,"mediaOffsets":[{`+audio+`,"extraTicks":1200}]}`), &StudioScoreState{})
	const ready = position + `,"kind":"mediaReady","sequence":3,"tick":1200,` + source
	roundTrip(t, []byte(`{`+ready+`,`+audio+`,"timeMs":500,"cuePointMs":500}`), &StudioScoreTraceRow{})
	roundTrip(t, []byte(`{`+ready+`,`+video+`,"timeMs":400}`), &StudioScoreTraceRow{})
	roundTrip(t, []byte(`{`+position+`,"kind":"arrival","via":"media","sequence":4,"tick":1200,"cueId":`+cue+`,`+marker+`,"enteredSpanIds":[],"exitedSpanIds":[]}`), &StudioScoreTraceRow{})
}

func TestStudioSpriteHitsRoundTrip(t *testing.T) {
	const first = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const second = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const place = `"spriteId":` + first + `,"castId":` + second + `,"position":{"xPx":0,"yPx":0},"matte":true`
	roundTrip(t, []byte(`{"type":"sprite.place",`+place+`}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"sprite.placeAtPlayhead",`+place+`,"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","spanId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":0}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+first+`,"changes":{"matte":false}}`), &StudioAction{})
	roundTrip(t, []byte(`{"id":`+first+`,"castId":`+second+`,"name":"Dot","matte":true,"transform":{"xPx":0,"yPx":0,"widthPx":18,"heightPx":18,"rotationRad":0},"opacity":1}`), &StudioSprite{})
	const hits = `"spriteHits":[{"firstId":` + first + `,"secondId":` + second + `,"intersects":true,"within":true,"matte":true},{"firstId":` + second + `,"secondId":` + first + `,"intersects":true,"within":false,"matte":true}]`
	const event = `{"kind":"spriteActivated","sceneId":` + second + `,"spriteId":` + first + `,"spanId":"","bodyId":"","frame":0,"tick":0,"arrivalOrdinal":1,"input":"keyboard"}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"test","scope":"sprite"},"event":`+event+`,`+hits+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,`+hits+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"instanceId":`+first+`,"definitionId":"test","name":"Dot","event":`+event+`,`+hits+`,"outcome":"handled","line":2,"column":1}`), &StudioBehaviorRunProjectionTraceItem{})
}

func TestStudioGeometryValuesRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const instance = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const values = `{"location":{"x":-4,"y":0},"area":{"left":-4,"top":0,"right":50,"bottom":8}}`
	const event = `{"kind":"spriteActivated","sceneId":"test","spriteId":` + sprite + `,"spanId":"","bodyId":"","frame":0,"tick":0,"arrivalOrdinal":1,"input":"keyboard"}`
	const resize = `{"kind":"setSpriteRect","spriteId":` + sprite + `,"left":-4,"top":0,"right":50,"bottom":8,"line":3,"column":3}`
	const move = `{"kind":"setSpritePosition","spriteId":` + sprite + `,"x":-4,"y":0,"line":4,"column":3}`
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":`+values+`,"effects":[`+resize+`,`+move+`],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"spritePosition":[{"spriteId":`+sprite+`,"spanId":"","instanceId":`+instance+`,"xPx":-4,"yPx":0,"widthPx":13.5,"heightPx":2}],"globals":`+values+`,"instanceProperties":[{"instanceId":`+instance+`,"spriteId":`+sprite+`,"spanId":"","values":`+values+`}],"trace":[]}`), &StudioBehaviorRunProjection{})
}

func TestStudioCalendarDatesRoundTrip(t *testing.T) {
	const day = `{"year":2024,"month":2,"day":29}`
	const midnight = `{"year":2027,"month":1,"day":1,"seconds":0}`
	const last = `{"year":2026,"month":12,"day":31,"seconds":86399}`
	const dates = `{"opening":` + day + `,"deadline":` + midnight + `,"calendar":{"kind":"list","ordered":true,"entries":[
		{"item":{"type":"date","value":` + day + `}},
		{"item":{"type":"date","value":` + last + `}},
		{"item":{"type":"date","value":` + midnight + `}}
	]}}`
	const event = `{"kind":"movieStarted","sceneId":"opening","frame":0,"arrivalOrdinal":1,"tick":3000}`
	const clock = `{"epochMs":1798757999000,"locale":"sv-SE","timeZone":"Europe/Stockholm"}`
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"clock":`+clock+`,"parameters":{},"initialProperties":{"opening":`+day+`},"properties":`+dates+`,"globals":`+dates+`,"effects":[],"handler":{"line":3,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"trace":[],"instanceProperties":[{"instanceId":"254178ca-7c27-4403-a151-3a7be7459b0a","values":`+dates+`}],"globals":`+dates+`}`), &StudioBehaviorRunProjection{})
}

func TestStudioCastFramesRoundTrip(t *testing.T) {
	const ids = `"id":"5046e1bf-19d1-457f-8224-23a5e2896cb0","spriteId":"254178ca-7c27-4403-a151-3a7be7459b0a","channelId":"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const first = `{"frame":0,"castId":"9e41b120-1832-4414-9a5d-fad0392e844e"}`
	const last = `{"frame":9,"castId":"45d7e87a-24fd-4fdb-ba67-cfdc6ca46a60","widthScale":1.5,"heightScale":0.25}`
	for _, field := range []string{"", `,"castFrames":[]`, `,"castFrames":[` + first + `,` + last + `]`} {
		span := `{` + ids + `,"firstFrame":10,"endFrame":20` + field + `}`
		roundTrip(t, []byte(span), &StudioSpan{})
		roundTrip(t, []byte(`{"type":"span.upsert","span":`+span+`}`), &StudioAction{})
	}
}

func TestStudioMoveableSpritesRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const target = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const span = `"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const placement = `"spriteId":` + sprite + `,"spanId":` + span + `,"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","frame":0`
	roundTrip(t, []byte(`{"type":"sprite.placeAtPlayhead",`+placement+`,"castId":`+target+`,"position":{"xPx":0,"yPx":0},"moveable":true}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"sprite.scheduleAtPlayhead",`+placement+`,"moveable":false}`), &StudioAction{})
	roundTrip(t, []byte(`{"type":"span.upsert","span":{"id":`+span+`,"channelId":`+target+`,"spriteId":`+sprite+`,"firstFrame":0,"endFrame":10,"moveable":false}}`), &StudioAction{})
	roundTrip(t, []byte(`{"spriteId":`+sprite+`,"x":1,"y":2,"left":1,"top":2,"right":3,"bottom":4,"moveable":true,"constraintId":`+target+`}`), &StudioSpriteGeometry{})
	roundTrip(t, []byte(`{"kind":"setSpriteMoveable","enabled":false,"line":2,"column":3}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"kind":"setSpriteMoveable","scoreChannel":2,"enabled":true,"line":3,"column":3}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"moveableSprites":[`+sprite+`],"spritePosition":[{"spriteId":`+sprite+`,"spanId":`+span+`,"instanceId":"","xPx":10,"yPx":11}],"instanceProperties":[],"trace":[]}`), &StudioBehaviorRunProjection{})
}

func TestStudioScorePuppetsRoundTrip(t *testing.T) {
	for _, effect := range []string{
		`{"kind":"puppetSprite","scoreChannel":1,"enabled":true,"line":2,"column":3}`,
		`{"kind":"puppetSprite","scoreChannel":1000000,"enabled":false,"line":3,"column":3}`,
		`{"kind":"puppetSprite","enabled":false,"line":4,"column":3}`,
	} {
		roundTrip(t, []byte(effect), &StudioBehaviorTrialEffect{})
	}
	const pin = `{"scoreChannel":1,"channelId":"00000000-0000-4000-8000-000000000001","sceneId":"00000000-0000-4000-8000-000000000002","spanId":"00000000-0000-4000-8000-000000000003","spriteId":"00000000-0000-4000-8000-000000000004","frame":0}`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"puppetChannels":[`+pin+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioSpriteTransformsRoundTrip(t *testing.T) {
	const id = `"00000000-0000-4000-8000-000000000033"`
	for _, fields := range []string{
		`"flipH":true,"flipV":false,"skewDeg":-21474836.48`,
		`"skewDeg":21474836.47`,
		`"flipV":true`,
		`"flipH":false,"skewDeg":0`,
		`"quad":[{"x":0.25,"y":0.2},{"x":1,"y":0},{"x":1,"y":1},{"x":0,"y":1}],"flipH":true`,
		`"quad":[{"x":-16,"y":-16},{"x":17,"y":-16},{"x":17,"y":17},{"x":-16,"y":17}]`,
	} {
		roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+id+`,"changes":{"transform":{`+fields+`}}}`), &StudioAction{})
		roundTrip(t, []byte(`{"id":`+id+`,"castId":"00000000-0000-4000-8000-000000000044","name":"Panel","opacity":1,"transform":{"xPx":0,"yPx":0,"widthPx":120,"heightPx":50,"rotationRad":0,`+fields+`}}`), &StudioSprite{})
	}
	roundTrip(t, []byte(`{"type":"sprite.update","spriteId":`+id+`,"changes":{"transform":{"quad":null}}}`), &StudioAction{})
}

func TestStudioRuntimeVectorsRoundTrip(t *testing.T) {
	for _, effect := range []string{
		`"kind":"createVector","width":4096,"height":120`,
		`"kind":"addVectorPath","start":{"x":0,"y":0},"end":{"x":99,"y":50}`,
		`"kind":"addVectorPoint","path":1,"value":{"x":80,"y":20}`,
		`"kind":"setVectorPoint","path":1,"index":2,"value":{"x":10,"y":2}`,
		`"kind":"setVectorHandle","path":1,"index":2,"side":"in","value":{"x":-32768,"y":32768}`,
		`"kind":"deleteVectorPoint","path":1,"index":3`,
		`"kind":"setVectorClosed","path":1,"closed":false`,
		`"kind":"setVectorStroke","color":"#bAA110","width":0`,
		`"kind":"setVectorFill","fill":{"kind":"none"}`,
		`"kind":"setVectorFill","fill":{"kind":"solid","color":"#AAfF00"}`,
		`"kind":"setVectorFill","fill":{"kind":"linear","start":"#112233","end":"#FF9900","angle":360}`,
		`"kind":"setVectorFill","fill":{"kind":"radial","start":"#11AA33","end":"#EE0012","angle":-360}`,
		`"kind":"copyVector","source":"Left"`,
		`"kind":"placeVector","channel":2,"x":10,"y":-5,"width":200,"height":300`,
	} {
		roundTrip(t, []byte(`{"line":2,"column":3,"vector":"Wing",`+effect+`}`), &StudioBehaviorTrialEffect{})
	}
	const snapshot = `{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"runtimeVectors":[
		{"castId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","name":"Blank","content":{"kind":"vector","intrinsicSize":{"widthPx":100,"heightPx":50},
			"paths":[],"fill":{"kind":"none"},"stroke":"#000000","strokeWidthPx":1}},
		{"castId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","name":"Wing","content":{"kind":"vector","intrinsicSize":{"widthPx":50,"heightPx":100},
			"paths":[{"closed":true,"vertices":[{"x":5,"y":6,"out":{"x":1,"y":-3}},{"x":15,"y":20},{"x":4,"y":17}]}],
			"fill":{"kind":"linear","start":"#112233","end":"#DDff00","angle":60,"cycles":1,"spread":100,"offsetX":0,"offsetY":0},"stroke":"#FF22AA","strokeWidthPx":2}}
	]}`
	roundTrip(t, []byte(snapshot), &StudioBehaviorRunProjection{})
}

func TestStudioRuntimeBitmapsRoundTrip(t *testing.T) {
	for _, action := range []string{
		`{"kind":"createBitmap","bitmap":"Lamp","width":256,"height":1,"line":2,"column":3}`,
		`{"kind":"paintBitmap","bitmap":"Lamp","shape":"ellipse","filled":false,"x":-256,"y":0,"width":20,"height":10,"color":"#12ABcdFF","line":3,"column":3}`,
		`{"kind":"setPixel","bitmap":"Lamp","x":0,"y":0,"color":"#face00","line":4,"column":3}`,
		`{"kind":"copyPixels","source":"Lamp","bitmap":"Sign","x":0,"y":0,"mask":"Mask","line":5,"column":3}`,
		`{"kind":"copyPixels","source":"Lamp","bitmap":"Sign","x":0,"y":0,"line":6,"column":3}`,
		`{"kind":"placeBitmap","channel":1,"bitmap":"Sign","x":20,"y":10,"width":800,"height":600,"line":7,"column":3}`,
	} {
		roundTrip(t, []byte(action), &StudioBehaviorTrialEffect{})
	}
	const bitmap = `{"castId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","name":"Lamp","width":1,"height":1,"pngBase64":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="}`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"runtimeBitmaps":[`+bitmap+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioRuntimeSpritesRoundTrip(t *testing.T) {
	const ids = `"spriteId":"254178ca-7c27-4403-a151-3a7be7459b0a","castId":"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const placement = `"channel":1,"x":40,"y":50,"width":60,"height":60`
	for _, action := range []string{
		`{"kind":"placeSprite","member":"Badge",` + placement + `,"line":2,"column":3}`,
		`{"kind":"setSpriteAngle","channel":1,"angle":-360,"line":3,"column":3}`,
		`{"kind":"setSpriteVisible","channel":1,"visible":false,"line":4,"column":3}`,
		`{"kind":"setSpriteLayer","channel":1,"layer":128,"line":5,"column":3}`,
		`{"kind":"setSpriteText","channel":1,"text":"","line":6,"column":3}`,
		`{"kind":"removeSprite","channel":1,"line":7,"column":3}`,
	} {
		roundTrip(t, []byte(action), &StudioBehaviorTrialEffect{})
	}
	const runtime = `{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"runtimeSprites":[{` + ids + `,` + placement + `,"angle":0,"visible":false,"layer":128,"text":""}]}`
	roundTrip(t, []byte(runtime), &StudioBehaviorRunProjection{})
	const moved = `"channel":1,"x":-12.25,"y":50.875,"width":60,"height":60`
	roundTrip(t, []byte(`{`+ids+`,`+moved+`,"angle":45,"visible":true,"layer":1}`), &StudioRuntimeSprite{})
	if err := json.Unmarshal([]byte(`{"kind":"placeSprite","member":"Badge",`+moved+`,"line":2,"column":3}`), &StudioBehaviorTrialEffect{}); err == nil {
		t.Fatal("placeSprite requires integer coordinates even when runtime offsets can be fractional")
	}
	const resized = `"channel":1,"x":40,"y":50,"width":62.75,"height":18.125`
	roundTrip(t, []byte(`{`+ids+`,`+resized+`,"angle":30,"visible":true,"layer":1}`), &StudioRuntimeSprite{})
	if err := json.Unmarshal([]byte(`{"kind":"placeSprite","member":"Badge",`+resized+`,"line":2,"column":3}`), &StudioBehaviorTrialEffect{}); err == nil {
		t.Fatal("placeSprite requires integer dimensions even when runtime sizes can be fractional")
	}
	const geometry = `{"spriteId":"254178ca-7c27-4403-a151-3a7be7459b0a","x":40,"y":50,"left":40,"top":50,"right":100,"bottom":110`
	for _, channel := range []string{"", `,"channel":0`, `,"channel":128`} {
		roundTrip(t, []byte(geometry+channel+`}`), &StudioSpriteGeometry{})
	}
}

func TestStudioDrawingsRoundTrip(t *testing.T) {
	const sea = `{"kind":"drawRectangle","name":"sea","x":0,"y":180,"width":640,"height":180,"color":"#20678a","line":2,"column":3}`
	const sun = `{"kind":"drawEllipse","name":"sol","x":220,"y":60,"width":100,"height":100,"color":"#FFBF44","line":3,"column":3}`
	const ray = `{"kind":"drawLine","name":"stråle","x":-4,"y":20,"x2":270,"y2":44,"width":4,"color":"#ffbf44","line":4,"column":3}`
	const erase = `{"kind":"eraseDrawing","name":"stråle","line":5,"column":3}`
	for _, action := range []string{sea, sun, ray, erase} {
		roundTrip(t, []byte(action), &StudioBehaviorTrialEffect{})
	}
	const run = `{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"drawings":[` + sea + `,` + sun + `,` + ray + `]}`
	roundTrip(t, []byte(run), &StudioBehaviorRunProjection{})
	if err := json.Unmarshal([]byte(erase), &StudioDrawing{}); err == nil {
		t.Fatal("Erasing a drawing is a trial effect only and cannot appear in the live drawing layer")
	}
}

func TestStudioSpriteEditabilityRoundTrip(t *testing.T) {
	const id = "254178ca-7c27-4403-a151-3a7be7459b0a"
	const castID = "0cb33c81-b159-49ee-9cfc-2252b6765be0"
	const sprite = `"spriteId":"` + id + `"`
	for _, test := range []struct {
		name    string
		changes string
		want    Nullable[bool]
	}{
		{"preserve", `{"locked":true}`, Nullable[bool]{}},
		{"allow entry", `{"editable":true}`, NullableValue(true)},
		{"read only", `{"editable":false}`, NullableValue(false)},
		{"inherit", `{"editable":null}`, NullableNull[bool]()},
	} {
		t.Run(test.name, func(t *testing.T) {
			var batch StudioCommandBatch
			input := `{"baseVersion":7,"actions":[{"type":"sprite.update",` + sprite + `,"changes":` + test.changes + `}]}`
			roundTrip(t, []byte(input), &batch)
			if got := batch.Actions[0].Value.(*StudioActionSpriteUpdate).Changes.Editable; !reflect.DeepEqual(got, test.want) {
				t.Fatalf("decoded editability got %+v, want %+v", got, test.want)
			}
		})
	}
	roundTrip(t, []byte(`{"id":"`+castID+`","name":"Label","content":{"kind":"text","editable":false,"text":"Info"}}`), &StudioCastMember{})
	roundTrip(t, []byte(`{"id":"`+id+`","castId":"`+castID+`","name":"Proof","locked":false,"editable":false,"transform":{"xPx":0,"yPx":0,"widthPx":100,"heightPx":50,"rotationRad":0},"opacity":1}`), &StudioSprite{})
	const fields = `"focus":"score","values":[{` + sprite + `,"text":"Info","start":0,"end":4,"editable":false}]`
	const event = `{"kind":"spriteEntered","sceneId":"` + castID + `",` + sprite + `,"spanId":"","bodyId":"","frame":0,"tick":0,"arrivalOrdinal":1}`
	const trace = `{"instanceId":"` + id + `","definitionId":"read-mode","name":"Read mode","event":` + event + `,"fields":{` + fields + `},"outcome":"handled","line":1,"column":1}`
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":"`+id+`","snapshotId":1,"traceIndex":0},"fields":{`+fields+`}}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+trace+`],"fields":{"revision":0,`+fields+`}}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"kind":"setSpriteEditable",`+sprite+`,"editable":false,"line":2,"column":3}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"kind":"setMemberEditable",`+sprite+`,"editable":true,"line":3,"column":3}`), &StudioBehaviorTrialEffect{})
}

func TestStudioTextRunsRoundTrip(t *testing.T) {
	const id = "254178ca-7c27-4403-a151-3a7be7459b0a"
	const sprite = `"spriteId":"` + id + `"`
	const styled = `"text":"a🪐cdefg","style":{"fontSizePx":18.5},"runs":[{"start":0,"end":3,"fontWeight":"bold"},{"start":3,"end":6,"fontStyle":"italic","color":"#ba4C21","fontSizePx":22}]`
	const fields = `"focus":"` + id + `","values":[{` + sprite + `,` + styled + `,"start":3,"end":6}]`
	roundTrip(t, []byte(`{"id":"`+id+`","name":"Title","content":{"kind":"text","editable":true,`+styled+`}}`), &StudioCastMember{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":"`+id+`","snapshotId":1,"traceIndex":0},"fields":{`+fields+`}}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"fields":{"revision":0,`+fields+`}}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"kind":"setFieldSelection",`+sprite+`,"start":0,"end":0,"line":2,"column":3}`), &StudioBehaviorTrialEffect{})
	roundTrip(t, []byte(`{"kind":"setSelectedText",`+sprite+`,"text":"","line":3,"column":3}`), &StudioBehaviorTrialEffect{})
}

func TestStudioKeyboardRoundTrip(t *testing.T) {
	const input = `"spriteId":"","phase":"up","key":"å","code":"BracketLeft","repeat":false,"shift":false,"ctrl":true,"alt":false,"meta":false`
	const ids = `"sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0,"arrivalOrdinal":1,"tick":60,"castId":"","spanId":"","bodyId":""`
	const event = `{"kind":"frameKey",` + ids + `,` + input + `}`
	const keys = `"keyboard":{"heldCodes":["KeyB","KeyA"],"heldKeys":["b","q"],"lastKey":"q","lastCode":"KeyA"}`
	roundTrip(t, []byte(`{"kind":"stage-key",`+input+`}`), &StudioRunControl{})
	roundTrip(t, []byte(event), &StudioBehaviorEvent{})
	roundTrip(t, []byte(event), &StudioBehaviorTrialEvent{})
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"controls","scope":"frame"},"event":`+event+`,`+keys+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},`+keys+`,"initialProperties":{},"properties":{},"effects":[],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"keyTargets":[""],`+keys+`}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"heldCodes":[],"lastKey":"","lastCode":""}`), &StudioKeyboardState{})
	roundTrip(t, []byte(`{"heldCodes":["KeyB"],"lastKey":"b","lastCode":"KeyB"}`), &StudioKeyboardState{})
	roundTrip(t, []byte(`{"heldCodes":["Digit1","Numpad1"],"heldKeys":["1","1"],"lastKey":"1","lastCode":"Numpad1"}`), &StudioKeyboardState{})
}

func TestStudioPointerRoundTrip(t *testing.T) {
	const input = `"spriteId":"","phase":"upOutside","pointerType":"pen","button":"primary","x":-4,"y":0,"shift":true,"ctrl":false,"alt":false,"meta":false`
	const ids = `"sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0,"arrivalOrdinal":1,"tick":60,"castId":"","spanId":"","bodyId":""`
	const event = `{"kind":"framePointer",` + ids + `,` + input + `,"charIndex":0,"wordIndex":0,"lineIndex":0}`
	roundTrip(t, []byte(`{"kind":"stage-pointer",`+input+`}`), &StudioRunControl{})
	roundTrip(t, []byte(event), &StudioBehaviorEvent{})
	roundTrip(t, []byte(event), &StudioBehaviorTrialEvent{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"pointerTargets":[""],"pointerPhases":["upOutside","drag"]}`), &StudioBehaviorRunProjection{})
}

func TestStudioFieldScrollRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const guard = `"kind":"stage-field-scroll","spriteId":` + id + `,"observedRevision":0,"scrollRevision":0`
	for _, payload := range []string{
		`{` + guard + `,"top":0,"layout":{"lineTops":[0,20,45,65],"height":40,"maxTop":45}}`,
		`{` + guard + `,"top":12}`,
	} {
		roundTrip(t, []byte(payload), &StudioRunControl{})
		roundTrip(t, []byte(payload), &StudioRunStateInputsItemIntent{})
	}
	const fields = `"focus":"score","values":[{"spriteId":` + id + `,"text":"News","start":0,"end":0,"scrollTop":0,"scrollRevision":0,"scrollMeasured":false}]`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"observeFieldScroll":true,"fields":{"revision":0,`+fields+`}}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"focus":"score","revision":1,"scrollLayouts":[3,0],"values":[
		{"spriteId":`+id+`,"text":"News","start":0,"end":0,"scrollTop":12,"scrollRevision":1,"scrollMeasured":true},
		{"spriteId":"254178ca-7c27-4403-a151-3a7be7459b0b","text":"More","start":0,"end":0,"scrollTop":0,"scrollRevision":0,"scrollMeasured":false}
	]}`), &StudioFieldSnapshot{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":`+id+`,"snapshotId":1,"traceIndex":0},"fields":{`+fields+`}}`), &StudioBehaviorTrialInput{})
	for _, kind := range []string{"scrollByLine", "scrollByPage", "setScrollTop"} {
		roundTrip(t, []byte(`{"kind":"`+kind+`","spriteId":`+id+`,"amount":-1,"line":2,"column":3}`), &StudioBehaviorTrialEffect{})
	}
}

func TestStudioFieldMetricsRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const layout = `{"lineTops":[0,18,40],"maxTop":20,"height":40,"lastLineHeight":20}`
	const intent = `{"kind":"stage-field-scroll","spriteId":` + id + `,"top":0,"observedRevision":0,"scrollRevision":0,"layout":` + layout + `}`
	const fields = `{"focus":"score","values":[{"spriteId":` + id + `,"text":"News","start":0,"end":0,"scrollMeasured":true,"scrollTop":12,"layout":` + layout + `}]}`
	const event = `{"kind":"framePrepared","sceneId":` + id + `,"frame":1,"arrivalOrdinal":1,"tick":120}`
	const row = `{"instanceId":` + id + `,"definitionId":"measure","name":"Measure","event":` + event + `,"outcome":"handled","line":2,"column":1,"fields":` + fields + `}`
	roundTrip(t, []byte(intent), &StudioRunControl{})
	roundTrip(t, []byte(`{"tick":1,"sequence":1,"intent":`+intent+`}`), &StudioRunStateInputsItem{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+row+`],"observeFieldScroll":true}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":`+id+`,"snapshotId":1,"traceIndex":0},"fields":`+fields+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"fields":`+fields+`,"effects":[],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
}

func TestStudioTextPointsRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const text = `"text":"🪐\nA","runs":[{"start":0,"end":2,"link":"Planet"},{"start":3,"end":4,"color":"#120abf","link":"Station A"}]`
	const member = `{"id":` + id + `,"name":"Map","content":{"kind":"text",` + text + `}}`
	const layout = `{"lineTops":[0,18],"height":32,"maxTop":4,"lastLineHeight":18,"box":[80.5,36,1,1,78,34],"glyphs":[0,2.015625,2,20.5,20,3,2,20,12,38]}`
	const intent = `{"kind":"stage-field-scroll","spriteId":` + id + `,"top":0,"observedRevision":0,"scrollRevision":0,"layout":` + layout + `}`
	const value = `"spriteId":` + id + `,` + text + `,"editable":false,"start":0,"end":0,"scrollMeasured":true,"scrollTop":2`
	const fields = `{"focus":"score","values":[{` + value + `,"layout":` + layout + `,"stageQuad":[-50.5,22,30,22,30,58,-50.5,58]}]}`
	const event = `{"kind":"framePrepared","sceneId":` + id + `,"frame":1,"arrivalOrdinal":1,"tick":120}`
	roundTrip(t, []byte(member), &StudioCastMember{})
	roundTrip(t, []byte(`{"baseVersion":1,"actions":[{"type":"cast.upsert","member":`+member+`}]}`), &StudioCommandBatch{})
	roundTrip(t, []byte(intent), &StudioRunControl{})
	roundTrip(t, []byte(`{"tick":1,"sequence":1,"intent":`+intent+`}`), &StudioRunStateInputsItem{})
	roundTrip(t, []byte(`{"revision":1,"focus":"score","values":[{`+value+`}],"scrollLayouts":[1],"observeTextPoints":true,"pointOnlyIds":[`+id+`]}`), &StudioFieldSnapshot{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":`+id+`,"snapshotId":1,"traceIndex":0},"fields":`+fields+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"fields":`+fields+`,"effects":[],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
}

func TestStudioTextHitRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const hit = `"spriteId":` + id + `,"x":35,"y":50,"button":"primary","charIndex":9,"wordIndex":3,"lineIndex":2`
	const sample = `"itemDelimiter":"|","inputState":{` + hit + `,"castId":` + id + `,"inside":true,"clickX":35,"clickY":50,"clickSpriteId":` + id + `,"clickCastId":` + id + `,"clickTick":60,"rollTick":60,"keyTick":0}`
	const event = `{"kind":"framePrepared","sceneId":` + id + `,"frame":1,"arrivalOrdinal":1,"tick":120}`
	const row = `{"instanceId":` + id + `,"definitionId":"hit","name":"Hit","event":` + event + `,"outcome":"handled","line":2,"column":1,` + sample + `}`
	roundTrip(t, []byte(`{"kind":"stage-pointer","phase":"down","pointerType":"mouse","shift":false,"ctrl":false,"alt":false,"meta":false,"observedRevision":0,`+hit+`}`), &StudioRunControl{})
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":`+id+`,"snapshotId":7,"traceIndex":0},`+sample+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},`+sample+`,"effects":[{"kind":"setItemDelimiter","delimiter":"🪐","line":3,"column":3}],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+row+`],`+sample+`}`), &StudioBehaviorRunProjection{})
}

func TestStudioEditShortCutsRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"movieStarted","sceneId":` + id + `,"frame":0,"arrivalOrdinal":1,"tick":0}`
	const row = `{"instanceId":` + id + `,"definitionId":"gate","name":"Gate","event":` + event + `,"outcome":"handled","line":2,"column":1,"editShortCutsEnabled":false}`
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":`+id+`,"snapshotId":7,"traceIndex":0},"editShortCutsEnabled":false}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"editShortCutsEnabled":false,"effects":[{"kind":"setEditShortCutsEnabled","enabled":false,"line":3,"column":3}],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+row+`],"editShortCutsEnabled":false}`), &StudioBehaviorRunProjection{})
}

func TestStudioPrimaryScriptsRoundTrip(t *testing.T) {
	const binding = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"primaryKey","handler":"once","sceneId":` + binding + `,"frame":0,"arrivalOrdinal":1,"tick":4,"spriteId":"","spanId":"","castId":"","bodyId":"","phase":"down","key":"a","code":"KeyA","repeat":false,"shift":false,"ctrl":false,"alt":false,"meta":false}`
	const scripts = `{"mouseDownScript":"primaryPointer","mouseUpScript":"finish","keyDownScript":"","keyUpScript":"primaryKey"}`
	const row = `{"instanceId":` + binding + `,"definitionId":"gate","name":"Gate","event":` + event + `,"outcome":"handled","line":2,"column":1}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"gate","scope":"movie"},"event":`+event+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[{"kind":"setPrimaryScript","slot":"keyDownScript","handler":"","line":3,"column":3},{"kind":"flushInputEvents","line":4,"column":3}],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+row+`],"primaryScripts":`+scripts+`}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"tick":4,"sequence":2,"intent":{"kind":"stage-activity","input":"keyboard"},"flushed":true}`), &StudioRunStateInputsItem{})
}

func TestStudioInputStateRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const hit = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const drag = `{"kind":"stage-pointer","spriteId":` + sprite + `,"phase":"drag","pointerType":"mouse","button":"primary","x":34,"y":0,"shift":false,"ctrl":false,"alt":false,"meta":false,`
	roundTrip(t, []byte(drag+`"hitSpriteId":`+hit+`,"inside":true}`), &StudioRunControl{})
	roundTrip(t, []byte(drag+`"hitSpriteId":"","inside":false}`), &StudioRunControl{})
	const state = `"inputState":{"inside":true,"x":34,"y":0,"button":"primary","spriteId":` + hit + `,"castId":"blue","clickSpriteId":` + sprite + `,"clickCastId":"red","clickX":-4,"clickY":5,"clickTick":12,"rollTick":60,"keyTick":0}`
	const event = `{"kind":"framePrepared","sceneId":"stage","frame":0,"arrivalOrdinal":1,"tick":60}`
	const row = `{"instanceId":` + sprite + `,"definitionId":"probe","name":"Probe","event":` + event + `,"outcome":"handled","line":2,"column":1,` + state + `}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"probe","scope":"frame"},"event":`+event+`,`+state+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},`+state+`,"initialProperties":{},"properties":{},"effects":[],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+row+`],"observePointer":true,"observeKeyActivity":true,`+state+`}`), &StudioBehaviorRunProjection{})
}

func TestStudioSpriteMotionRoundTrip(t *testing.T) {
	const sprite = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const track = `"9e41b120-1832-4414-9a5d-fad0392e844e"`
	const geometry = `"spriteGeometry":[{"spriteId":` + track + `,"x":-4,"y":0,"left":-4,"top":0,"right":50,"bottom":8}]`
	const event = `{"kind":"spriteActivated","sceneId":"test","spriteId":` + sprite + `,"spanId":"","bodyId":"","frame":0,"tick":0,"arrivalOrdinal":1,"input":"keyboard"}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"slide","scope":"sprite"},"event":`+event+`,`+geometry+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{"track":`+track+`},`+geometry+`,"initialProperties":{},"properties":{},"effects":[{"kind":"setSpriteConstraint","spriteId":`+sprite+`,"targetId":`+track+`,"line":3,"column":3},{"kind":"setSpritePosition","spriteId":`+sprite+`,"x":0,"line":4,"column":3},{"kind":"setSpriteConstraint","spriteId":`+sprite+`,"line":5,"column":3}],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"spritePosition":[{"spriteId":`+sprite+`,"spanId":"","instanceId":`+sprite+`,"xPx":0,"yPx":3.5,"constraintId":`+track+`}],"instanceProperties":[],"trace":[]}`), &StudioBehaviorRunProjection{})
}

func TestStudioLingoClockRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"framePrepared","sceneId":` + id + `,"frame":3,"arrivalOrdinal":4,"tick":300}`
	const sample = `"clock":{"epochMs":1735689600000,"locale":"sv-SE","timeZone":"Europe/Stockholm"},"timerStartTick":0`
	const reset = `{"kind":"resetElapsedTimer","line":2,"column":3}`
	const row = `{"instanceId":` + id + `,"definitionId":"watch","name":"Watch","event":` + event + `,` + sample + `,"line":1,"column":1,"outcome":"applied"}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"watch","scope":"movie"},"event":`+event+`,`+sample+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,`+sample+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[`+reset+`],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"timerStartTick":300,"trace":[`+row+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioRandomRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"framePrepared","sceneId":` + id + `,"frame":3,"arrivalOrdinal":4,"tick":300}`
	const action = `{"kind":"setRandomSeed","line":2,"column":3,"seed":4294967295}`
	const row = `{"instanceId":` + id + `,"definitionId":"dice","name":"Dice","event":` + event + `,"randomSeed":0,"line":2,"column":3,"outcome":"applied"}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"dice","scope":"movie"},"event":`+event+`,"randomSeed":0}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"randomSeed":0,"nextRandomSeed":4294967295,"parameters":{},"initialProperties":{},"properties":{},"effects":[`+action+`],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"randomSeed":4294967295,"trace":[`+row+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioFloatPrecisionRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"framePrepared","sceneId":` + id + `,"frame":3,"arrivalOrdinal":4,"tick":300}`
	const action = `{"kind":"setFloatPrecision","line":2,"column":3,"precision":-15}`
	const row = `{"instanceId":` + id + `,"definitionId":"format","name":"Format","event":` + event + `,"floatPrecision":0,"line":2,"column":3,"outcome":"applied"}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"format","scope":"movie"},"event":`+event+`,"floatPrecision":0}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"floatPrecision":0,"nextFloatPrecision":-15,"parameters":{},"initialProperties":{},"properties":{},"effects":[`+action+`],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"floatPrecision":-15,"trace":[`+row+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioScriptTraceRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"movieStarted","sceneId":` + id + `,"frame":0,"arrivalOrdinal":1,"tick":0}`
	const initial = `{"trace":false,"traceLoad":0,"traceLogFile":""}`
	const active = `{"trace":true,"traceLoad":2,"traceLogFile":"Run.txt"}`
	const row = `{"instanceId":` + id + `,"definitionId":"debug","name":"Debug","event":` + event + `,"traceSettings":` + initial + `,"line":1,"column":1,"outcome":"handled"}`
	const output = `[{"line":3,"column":3,"text":"return 7","category":"statement","functionName":"score","sourceId":"scores","logFile":"Run.txt"},{"line":4,"column":3,"text":"7","logFile":"Run.txt"}]`
	roundTrip(t, []byte(`{"source":{"kind":"captured","runId":`+id+`,"snapshotId":1,"traceIndex":0},"traceSettings":`+initial+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"traceSettings":`+initial+`,"nextTraceSettings":`+active+`,"output":`+output+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"traceSettings":`+active+`,"trace":[`+row+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioTimersRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"timer","timerName":"pulse","periodMs":20,"iteration":1,"dueTick":60,"repeating":true,"persistent":false,"senderBindingId":` + id + `,"senderSpriteId":"","sceneId":` + id + `,"frame":0,"arrivalOrdinal":1,"tick":60}`
	roundTrip(t, []byte(`{"kind":"stage-activity","input":"keyboard"}`), &StudioRunControl{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[{"kind":"startTimer","name":"blink","periodMs":250,"repeating":true,"persistent":false,"spriteId":`+id+`,"line":2,"column":3},{"kind":"setTimerPeriod","name":"pulse","periodMs":50,"line":3,"column":3},{"kind":"cancelTimer","name":"blink","line":4,"column":3},{"kind":"setTimeout","periodMs":50,"activity":"both","line":5,"column":3},{"kind":"cancelTimeout","line":6,"column":3}],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"timers":[{"name":"pulse","periodMs":20,"iteration":2,"dueTick":120,"repeating":true,"persistent":false,"senderBindingId":`+id+`,"senderSpriteId":""}],"inactivity":{"periodMs":1000,"dueTick":3000,"iteration":1,"activity":"both"},"trace":[{"instanceId":`+id+`,"definitionId":"pulse","name":"Pulse","event":`+event+`,"line":1,"column":1,"outcome":"applied","timerOutcome":"unhandled"}]}`), &StudioBehaviorRunProjection{})
}

func TestStudioLingoTimeoutRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const state = `"timeoutState":{"timeoutLength":60,"timeoutLapsed":0,"timeoutMouse":false,"timeoutKeyDown":false,"timeoutPlay":true,"timeoutScript":"wake","pauseState":true}`
	const event = `"event":{"kind":"timeOut","handler":"wake","periodMs":1000,"dueTick":3000,"iteration":1,"activity":"none","sceneId":` + id + `,"frame":0,"arrivalOrdinal":1,"tick":3000}`
	const row = `{"instanceId":` + id + `,"definitionId":"idle","name":"Idle",` + event + `,` + state + `,"line":8,"column":1,"outcome":"handled"}`
	const effects = `[{"kind":"setTimeoutProperty","property":"timeoutLapsed","value":0,"line":9,"column":3},{"kind":"setTimeoutProperty","property":"timeoutScript","value":"","line":10,"column":3},{"kind":"setTimeoutProperty","property":"pauseState","value":false,"line":11,"column":3}]`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"idle","scope":"movie"},`+event+`,`+state+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,`+event+`,`+state+`,"parameters":{},"initialProperties":{},"properties":{},"effects":`+effects+`,"handler":{"line":8,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],`+state+`,"inactivity":{"periodMs":1000,"dueTick":6000,"iteration":2,"activity":"none"},"trace":[`+row+`]}`), &StudioBehaviorRunProjection{})
}

func TestStudioTimerObjectsRoundTrip(t *testing.T) {
	const id = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const method = `"instance":"bell","handler":"ring"`
	const schedule = `"periodMs":30,"iteration":2,"dueTick":180,"repeating":true,"persistent":false,"senderBindingId":` + id + `,"senderSpriteId":""`
	const timers = `[{"name":"pulse",` + method + `,` + schedule + `}]`
	const event = `{"kind":"framePrepared","instance":"bell","sceneId":` + id + `,"frame":1,"arrivalOrdinal":2,"tick":90}`
	const timer = `{"kind":"timer","timerName":"pulse",` + method + `,` + schedule + `,"sceneId":` + id + `,"frame":1,"arrivalOrdinal":2,"tick":180}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"pulse","scope":"movie"},"event":`+event+`,"timers":`+timers+`}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+timer+`,"timers":`+timers+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[{"kind":"startTimer","name":"call","periodMs":10,"repeating":false,"persistent":false,`+method+`,"line":3,"column":3},{"kind":"setTimerHandler","name":"pulse","handler":"stop","line":4,"column":3}],"handler":{"line":2,"column":1}}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"timers":`+timers+`,"trace":[{"instanceId":`+id+`,"definitionId":"pulse","name":"Pulse","event":`+event+`,"timers":`+timers+`,"line":1,"column":1,"outcome":"handled"}]}`), &StudioBehaviorRunProjection{})
}

func TestStudioCastMessageRoundTrip(t *testing.T) {
	const member = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const binding = `"ff8b9123-fcc4-461c-9a5d-e36540c5a723"`
	const event = `{"kind":"castMessage","sceneId":` + member + `,"spriteId":` + binding + `,"castId":` + member + `,"spanId":"","message":"update","senderSpriteId":"","senderBindingId":` + binding + `,"frame":0,"tick":42,"arrivalOrdinal":1,"payload":{"type":"number","value":2}}`
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"behavior.binding.upsert","target":{"castId":`+member+`},"binding":{"id":`+binding+`,"definitionId":"test-source","enabled":true,"parameters":{}}}]}`), &StudioCommandBatch{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{},"properties":{},"effects":[],"handler":{"line":1,"column":1},"propagation":"pass"}`), &StudioBehaviorTrialSuccess{})
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[{"instanceId":`+binding+`,"definitionId":"test-source","name":"Catch","event":`+event+`,"line":1,"column":1,"outcome":"handled","propagation":"stopEvent"}]}`), &StudioBehaviorRunProjection{})
}

func TestStudioBroadcastTrialRoundTrip(t *testing.T) {
	const args = `[{"type":"number","value":-2},{"type":"text","value":""},{"type":"decimal","value":1},{"type":"boolean","value":false}]`
	const event = `{"kind":"spriteMessage","sceneId":"test","spriteId":"test-sprite","spanId":"","bodyId":"","message":"update","senderSpriteId":"","senderBindingId":"sender","frame":0,"tick":42,"arrivalOrdinal":1,"args":` + args + `}`
	roundTrip(t, []byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"test-source","scope":"sprite"},"event":`+event+`,"listenerSpriteIds":[]}`), &StudioBehaviorTrialInput{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"listenerSpriteIds":[],"initialProperties":{},"properties":{},"effects":[{"kind":"spriteBroadcast","name":"relay","spriteIds":[],"args":`+args+`,"line":2,"column":3}],"handler":{"line":1,"column":1}}`), &StudioBehaviorTrialSuccess{})
}

func TestStudioDecimalStateRoundTrip(t *testing.T) {
	const instance = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const event = `{"kind":"frameEntered","sceneId":"shop","frame":0,"tick":0,"arrivalOrdinal":1}`
	const properties = `{"factor":2.5,"discount":-0.125}`
	const globals = `{"subtotal":2.625}`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"trace":[],"instanceProperties":[{"instanceId":`+instance+`,"values":`+properties+`}],"globals":`+globals+`}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"ok":true,"event":`+event+`,"parameters":{},"initialProperties":{"factor":1.25,"discount":0},"properties":`+properties+`,"initialGlobals":{"subtotal":0.125},"globals":`+globals+`,"effects":[],"handler":{"line":3,"column":1}}`), &StudioBehaviorTrialSuccess{})
}

func TestStudioBehaviorCollectionsRoundTrip(t *testing.T) {
	const values = `{"scores":[-5,0,10],"answers":{"1":"42","__proto__":"A"},"flags":[false,true],"rates":{"a":1.5},"attempt":2,"passed":true,"label":"Quiz"}`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"trace":[],"instanceProperties":[{"instanceId":"254178ca-7c27-4403-a151-3a7be7459b0a","values":`+values+`}]}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"ok":true,"event":{"kind":"frameEntered","sceneId":"quiz","frame":0,"tick":0,"arrivalOrdinal":1},"parameters":{"key":"42"},"initialProperties":{"scores":[],"answers":{},"flags":[],"rates":{},"attempt":0,"passed":false,"label":""},"properties":`+values+`,"effects":[],"handler":{"line":8,"column":1}}`), &StudioBehaviorTrialSuccess{})

	for _, invalid := range []string{`[[]]`, `{"nested":{"bad":1}}`, `[null]`} {
		var property StudioBehaviorPropertyValue
		if err := json.Unmarshal([]byte(invalid), &property); err == nil {
			t.Errorf("accepted a non-scalar collection entry in %s", invalid)
		}
	}
	for _, collection := range []string{`[]`, `{"a":1}`} {
		var trial StudioBehaviorTrialInput
		if err := json.Unmarshal([]byte(`{"source":{"kind":"saved","baseVersion":7,"definitionId":"quiz","scope":"sprite"},"parameters":{"arg":`+collection+`}}`), &trial); err == nil {
			t.Errorf("accepted a collection parameter %s", collection)
		}
	}
}

func TestStudioSortedListRoundTrip(t *testing.T) {
	const values = `{"words":{"sorted":["blue","green","red"]},"selected":"green","empty":{"sorted":[]},"scores":{"sorted":[-1,2.5]},"flags":{"sorted":[false,true]},"map":{"sorted":"yes"},"options":{"sorted":false,"other":true}}`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"trace":[],"instanceProperties":[{"instanceId":"254178ca-7c27-4403-a151-3a7be7459b0a","values":`+values+`}],"globals":`+values+`}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"ok":true,"event":{"kind":"frameEntered","sceneId":"quiz","frame":0,"tick":0,"arrivalOrdinal":1},"parameters":{},"initialProperties":{"words":[]},"properties":`+values+`,"effects":[],"handler":{"line":8,"column":1}}`), &StudioBehaviorTrialSuccess{})

	for _, input := range []string{
		`{"sorted":[[]]}`, `{"sorted":[null]}`, `{"sorted":{}}`, `{"sorted":null}`,
		`{"other":["red"]}`, `{"sorted":[],"extra":"value"}`, `{"sorted":[],"other":[]}`,
	} {
		var value StudioBehaviorPropertyValue
		if err := json.Unmarshal([]byte(input), &value); err == nil {
			t.Errorf("invalid sorted list accepted: %s", input)
		}
	}
}

func TestStudioNestedListRoundTrip(t *testing.T) {
	const values = `{
        "map":{"kind":"list","ordered":"no","entries":"x"},
        "player":{"kind":"propList","ordered":false,"entries":[
            {"key":{"type":"symbol","value":"score"},"item":{"type":"number","value":0}},
            {"key":{"type":"symbol","value":"score"},"item":{"type":"decimal","value":1.5}},
            {"key":{"type":"text","value":"score"},"item":{"type":"boolean","value":false}},
            {"key":{"type":"symbol","value":"rounds"},"item":{"type":"list","value":{"kind":"list","ordered":false,"entries":[
                {"item":{"type":"text","value":"two"}},
                {"item":{"type":"symbol","value":"two"}},
                {"item":{"type":"void","value":"VOID"}},
                {"item":{"type":"point","value":{"x":-3,"y":0}}},
                {"item":{"type":"rect","value":{"left":0,"top":0,"right":10,"bottom":20}}},
                {"item":{"type":"propList","value":{"kind":"propList","ordered":true,"entries":[]}}}
            ]}}}
        ]},
        "empty":{"kind":"list","ordered":true,"entries":[]}
    }`
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"trace":[],"instanceProperties":[{"instanceId":"254178ca-7c27-4403-a151-3a7be7459b0a","values":`+values+`}],"globals":`+values+`}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{"ok":true,"event":{"kind":"frameEntered","sceneId":"quiz","frame":0,"tick":0,"arrivalOrdinal":1},"parameters":{},"initialProperties":`+values+`,"properties":`+values+`,"effects":[],"handler":{"line":8,"column":1}}`), &StudioBehaviorTrialSuccess{})
	for _, input := range []string{
		`{"kind":"unknown","ordered":false,"entries":[]}`,
		`{"kind":"list","entries":[]}`,
		`{"kind":"list","ordered":true,"entries":[],"stale":"value"}`,
		`{"kind":"list","ordered":false,"entries":[{"item":{"type":"unknown","value":1}}]}`,
		`{"kind":"propList","ordered":false,"entries":[{"key":{"type":"number","value":1},"item":{"type":"number","value":1}}]}`,
	} {
		var value StudioBehaviorPropertyValue
		if err := json.Unmarshal([]byte(input), &value); err == nil {
			t.Errorf("invalid nested list accepted: %s", input)
		}
	}
}

func TestScheduleAdditionalSpanRoundTrip(t *testing.T) {
	action := `{"type":"sprite.scheduleAtPlayhead","spriteId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","spanId":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":12`
	for _, option := range []string{``, `,"allowAdditionalSpan":false`, `,"allowAdditionalSpan":true`} {
		roundTrip(t, []byte(`{"baseVersion":7,"actions":[`+action+option+`}]}`), &StudioCommandBatch{})
	}
}

func TestScoreSpaceToTimeRoundTrip(t *testing.T) {
	const ids = `"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","spanIds":["6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","5046e1bf-19d1-457f-8224-23a5e2896cb0"]`
	for _, timing := range []string{`"separation":0`, `"separation":4,"exposure":1`} {
		roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"span.spaceToTime",`+ids+`,`+timing+`}]}`), &StudioCommandBatch{})
	}
	roundTrip(t, []byte(`{"diagramId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","baseVersion":8,"results":[{"type":"span.spaceToTime","id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"}]}`), &StudioCommandResult{})
}

func TestFilmLoopRoundTrip(t *testing.T) {
	const sceneID = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const spanID = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const castID = `"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const spriteID = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const channelID = `"45d7e87a-24fd-4fdb-ba67-cfdc6ca46a60"`
	const clipID = `"ba909176-e1ef-44c1-8c99-cc7881c410ff"`
	const transform = `{"xPx":-2.5,"yPx":0,"widthPx":12,"heightPx":6,"rotationRad":0}`
	const source = `{"scene":{"id":` + sceneID + `,"name":"Loop","frameCount":6},
		"channels":[{"id":` + channelID + `,"sceneId":` + sceneID + `,"name":"Wing"}],
		"sprites":[{"id":` + spriteID + `,"castId":"bc8de96f-78e2-40c5-ad78-33940561b506","name":"Wing","transform":` + transform + `,"opacity":1}],
		"spans":[{"id":` + spanID + `,"channelId":` + channelID + `,"spriteId":` + spriteID + `,"firstFrame":0,"endFrame":6}],
		"tracks":[],"stageLayerOrder":"score",
		"audioClips":[{"id":` + clipID + `,"sceneId":` + sceneID + `,"castId":"9e41b120-1832-4414-9a5d-fad0392e844e","name":"Tap","firstFrame":0,"endFrame":4,"offsetFrames":2,"volume":0.5}]}`
	const settings = `{"startFrame":0,"loop":false,"audio":true}`
	roundTrip(t, []byte(`{"id":`+castID+`,"name":"Flap","content":{"kind":"filmLoop","source":`+source+`,"bounds":{"xPx":-2.5,"yPx":0,"widthPx":12,"heightPx":6},"framing":"center","loop":true,"audio":false}}`), &StudioCastMember{})
	roundTrip(t, []byte(`{"id":`+spriteID+`,"castId":`+castID+`,"name":"Flap","transform":`+transform+`,"opacity":1,"filmLoop":`+settings+`}`), &StudioSprite{})
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[
		{"type":"filmLoop.capture","sceneId":`+sceneID+`,"spanIds":[`+spanID+`],"audioClipIds":[`+clipID+`],"firstFrame":0,"endFrame":6,"name":"Flap","audio":false,"loop":true,"framing":"crop"},
		{"type":"filmLoop.update","castId":`+castID+`,"changes":{"source":`+source+`,"loop":false}},
		{"type":"sprite.filmLoop","spriteId":`+spriteID+`,"settings":`+settings+`},
		{"type":"sprite.filmLoop","spriteId":`+spriteID+`,"settings":null},
		{"type":"filmLoop.restore","castId":`+castID+`,"sceneId":`+sceneID+`,"firstFrame":5}
	]}`), &StudioCommandBatch{})
	roundTrip(t, []byte(`{"diagramId":"bc8de96f-78e2-40c5-ad78-33940561b506","baseVersion":8,"results":[{"type":"filmLoop.restore","id":`+spanID+`,"spanIds":[`+spanID+`],"audioClipIds":[`+clipID+`]}]}`), &StudioCommandResult{})
}

func TestScoreMotionRoundTrip(t *testing.T) {
	const trackID = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const spanID = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const keyID = `"5046e1bf-19d1-457f-8224-23a5e2896cb0"`
	const tween = `{"curvature":1.5,"continuous":false,"smoothChanges":true}`
	const key = `{"id":` + keyID + `,"frame":0,"value":{"xPx":-2.25,"yPx":0},"easing":"ease-in","curvature":0}`
	roundTrip(t, []byte(`{"id":`+trackID+`,"spanId":`+spanID+`,"property":"position","positionTween":`+tween+`,"keyframes":[`+key+`]}`), &StudioTrack{})
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[
		{"type":"keyframe.upsert","spanId":`+spanID+`,"property":"position","keyframe":`+key+`},
		{"type":"track.positionTween","trackId":`+trackID+`,"tween":`+tween+`,"segments":[{"keyframeId":`+keyID+`,"curvature":0}]},
		{"type":"track.positionTween","trackId":`+trackID+`,"tween":null,"segments":[{"keyframeId":`+keyID+`,"curvature":null}]},
		{"type":"span.recordMotion","sceneId":"ba909176-e1ef-44c1-8c99-cc7881c410ff","firstFrame":0,"keySpacing":2,
		 "takes":[{"spanId":`+spanID+`,"positions":[{"xPx":0,"yPx":1},{"xPx":1.25,"yPx":-1},{"xPx":10,"yPx":2}]}]}
	]}`), &StudioCommandBatch{})
}

func TestScoreReverseRoundTrip(t *testing.T) {
	var batch StudioCommandBatch
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"span.reverse","spanIds":["6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"],"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0"}]}`), &batch)
	var track StudioTrack
	roundTrip(t, []byte(`{"id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","spanId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","property":"position","reversedSampling":true,"keyframes":[{"id":"5046e1bf-19d1-457f-8224-23a5e2896cb0","frame":4,"value":{"xPx":15,"yPx":90},"easing":"ease-out"}]}`), &track)
}

func TestExploreReceiptDistinguishesZeroTickFromOmission(t *testing.T) {
	base := `{"id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","diagramId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","baseVersion":7,"seed":0,"durationSeconds":1,"status":"paused"`
	var projection, receipt StudioRun
	roundTrip(t, []byte(base+`}`), &projection)
	roundTrip(t, []byte(base+`,"acceptedExploreTick":0}`), &receipt)
	if projection.AcceptedExploreTick != nil || receipt.AcceptedExploreTick == nil || *receipt.AcceptedExploreTick != 0 {
		t.Fatalf("omitted and zero Explore ticks were not preserved: %v, %v", projection.AcceptedExploreTick, receipt.AcceptedExploreTick)
	}
}

func TestExplainMarkerJournalRoundTrip(t *testing.T) {
	const row = `{"tick":7,"sequence":3,"intent":{"kind":"goto","markerId":"575f9636-c50e-439e-ac56-02090ee6562f"}`
	var ordinary, explain StudioRunStateInputsItem
	roundTrip(t, []byte(row+`}`), &ordinary)
	roundTrip(t, []byte(row+`,"explainMarkerOrdinal":1}`), &explain)
	if ordinary.ExplainMarkerOrdinal != nil || explain.ExplainMarkerOrdinal == nil || *explain.ExplainMarkerOrdinal != 1 {
		t.Fatal("the Explain ordinal must round-trip on the jump that carries it")
	}
}

func TestStudioLifecycleTargetRoundTrip(t *testing.T) {
	for _, wire := range []string{
		`{"movie":true}`,
		`{"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0"}`,
		`{"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","frame":0}`,
	} {
		var target StudioBehaviorTarget
		roundTrip(t, []byte(wire), &target)
	}
	var invalid StudioBehaviorTarget
	if json.Unmarshal([]byte(`{"movie":true,"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0"}`), &invalid) == nil {
		t.Fatal("mixed movie and scene target was accepted")
	}
}

func TestStudioDecimalAttachmentRoundTrip(t *testing.T) {
	const input = `{"baseVersion":7,"actions":[{"type":"behavior.binding.upsert","target":{"sceneId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","frame":0},"binding":{"id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","definitionId":"decimal-load","enabled":false,"parameters":{"rate":1800.5}}}]}`
	var batch StudioCommandBatch
	roundTrip(t, []byte(input), &batch)
}

func TestSpriteGroupChangesRoundTrip(t *testing.T) {
	var batch StudioCommandBatch
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"sprite.group.update","spriteIds":["0cb33c81-b159-49ee-9cfc-2252b6765be0","5046e1bf-19d1-457f-8224-23a5e2896cb0"],"changes":{"opacity":0,"locked":false}}]}`), &batch)
}

func TestSpriteCastSourceRoundTrip(t *testing.T) {
	const castID = "0cb33c81-b159-49ee-9cfc-2252b6765be0"
	var batch StudioCommandBatch
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"sprite.update","spriteId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","changes":{"castId":"`+castID+`"}}]}`), &batch)
	change := batch.Actions[0].Value.(*StudioActionSpriteUpdate).Changes.CastID
	if change == nil || *change != castID {
		t.Fatalf("decoded Cast source got %v, want %s", change, castID)
	}
}

func TestSpriteColorRoundTrip(t *testing.T) {
	const color = "#AF2544"
	cases := []struct {
		name    string
		changes string
		want    Nullable[string]
	}{
		{"preserve", `{"name":"Renamed tile"}`, Nullable[string]{}},
		{"set", `{"color":"` + color + `"}`, NullableValue(color)},
		{"clear", `{"color":null}`, NullableNull[string]()},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			var batch StudioCommandBatch
			input := `{"baseVersion":7,"actions":[{"type":"sprite.update","spriteId":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","changes":` + test.changes + `}]}`
			roundTrip(t, []byte(input), &batch)
			action := batch.Actions[0].Value.(*StudioActionSpriteUpdate)
			if !reflect.DeepEqual(action.Changes.Color, test.want) {
				t.Fatalf("decoded color change got %+v, want %+v", action.Changes.Color, test.want)
			}
		})
	}
	const saved = `{"id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","castId":"0cb33c81-b159-49ee-9cfc-2252b6765be0","name":"Tile","transform":{"xPx":0,"yPx":0,"widthPx":100,"heightPx":50,"rotationRad":0},"opacity":1`
	var withoutColor, withColor StudioSprite
	roundTrip(t, []byte(saved+`}`), &withoutColor)
	roundTrip(t, []byte(saved+`,"color":"`+color+`"}`), &withColor)
	if withoutColor.Color != nil || withColor.Color == nil || *withColor.Color != color {
		t.Fatalf("saved color was not preserved: %v, %v", withoutColor.Color, withColor.Color)
	}
}

func TestVectorCastRoundTrip(t *testing.T) {
	const gradient = `"start":"#112233","end":"#EEDDCC","angle":12.5,"cycles":4,"spread":85.5,"offsetX":-15.5,"offsetY":50`
	for _, fill := range []string{
		`{"kind":"none"}`,
		`{"kind":"solid","color":"#09A3b4"}`,
		`{"kind":"linear",` + gradient + `}`,
		`{"kind":"radial",` + gradient + `}`,
	} {
		var action StudioAction
		input := `{"type":"cast.upsert","member":{"id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","name":"Leaf","content":{
			"kind":"vector","intrinsicSize":{"widthPx":100,"heightPx":50},"regPoint":{"x":0.1,"y":0.5},
			"paths":[{"closed":true,"vertices":[{"x":4,"y":4,"out":{"x":15.5,"y":-2}},{"x":80,"y":5,"in":{"x":-6,"y":10}},{"x":10,"y":40}]},
				{"closed":false,"vertices":[{"x":6,"y":7},{"x":20,"y":11}]}],
			"stroke":"#215C24","strokeWidthPx":1.5,"fill":` + fill + `}}}`
		roundTrip(t, []byte(input), &action)
		content := action.Value.(*StudioActionCastUpsert).Member.Content.Value.(*StudioCastMemberContentVector)
		if content.Paths[0].Vertices[0].Out.X != 15.5 || content.Paths[0].Vertices[1].In.X != -6 || content.Paths[1].Closed {
			t.Fatal("Unexpected vector geometry", content.Paths)
		}
	}
}

func TestCastIntrinsicSizeRoundTrip(t *testing.T) {
	const size = `"intrinsicSize":{"widthPx":42.5,"heightPx":20}`
	tests := []struct {
		name    string
		content string
		want    *StudioShapeIntrinsicSize
	}{
		{"shape", `{"kind":"shape","shape":"rectangle",` + size + `}`, &StudioShapeIntrinsicSize{WidthPx: 42.5, HeightPx: 20}},
		{"text", `{"kind":"text","text":"Heading",` + size + `}`, &StudioShapeIntrinsicSize{WidthPx: 42.5, HeightPx: 20}},
		{"button", `{"kind":"button","text":"Open details","action":{"kind":"goto","markerId":"0cb33c81-b159-49ee-9cfc-2252b6765be0"},` + size + `}`, &StudioShapeIntrinsicSize{WidthPx: 42.5, HeightPx: 20}},
		{"legacy text", `{"kind":"text","text":"Heading"}`, nil},
		{"legacy button", `{"kind":"button","text":"Open details"}`, nil},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var batch StudioCommandBatch
			input := `{"baseVersion":7,"actions":[{"type":"cast.upsert","member":{"id":"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd","name":"Reusable artwork","content":` + test.content + `}}]}`
			roundTrip(t, []byte(input), &batch)
			action := batch.Actions[0].Value.(*StudioActionCastUpsert)
			var got *StudioShapeIntrinsicSize
			switch content := action.Member.Content.Value.(type) {
			case *StudioCastMemberContentShape:
				got = content.IntrinsicSize
			case *StudioCastMemberContentText:
				got = content.IntrinsicSize
			case *StudioCastMemberContentButton:
				got = content.IntrinsicSize
			default:
				t.Fatalf("unexpected Cast content %T", content)
			}
			if !reflect.DeepEqual(got, test.want) {
				t.Fatalf("Cast dimensions got %+v, want %+v", got, test.want)
			}
		})
	}
}

func TestNullableStageFrameAndExplainReset(t *testing.T) {
	// Clearing the frame is an action with a required null. The saved checkout
	// document has no authored stageFrame and must round-trip with it omitted.
	t.Run("clear Stage frame", func(t *testing.T) {
		const input = `{"baseVersion":7,"actions":[{"type":"stageFrame.set","frame":null}]}`
		var batch StudioCommandBatch
		roundTrip(t, []byte(input), &batch)
		action, ok := batch.Actions[0].Value.(*StudioActionStageFrameSet)
		if !ok || action.Frame != nil {
			t.Fatalf("want a Stage frame clear action, got %#v", batch.Actions[0].Value)
		}
	})
	const reset = `{"mode":"reset","markerId":"145b8bca-65ba-4414-bcc3-6886947d2487"`
	const scenarioID = "a6bfeebc-5fc0-477e-a9ce-836bfc75dbf8"
	tests := []struct {
		name  string
		input string
		want  Nullable[string]
	}{
		{"inherit playback selection", reset + `}`, Nullable[string]{}},
		{"start all bodies", reset + `,"physicsScenarioId":null}`, NullableNull[string]()},
		{"start named body set", reset + `,"physicsScenarioId":"` + scenarioID + `"}`, NullableValue(scenarioID)},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			var target StudioExplainScoreTarget
			roundTrip(t, []byte(test.input), &target)
			action, ok := target.Value.(*StudioExplainScoreTargetReset)
			if !ok || !reflect.DeepEqual(action.PhysicsScenarioID, test.want) {
				t.Fatalf("reset lost the decoded physics scenario choice: %#v", target.Value)
			}
		})
	}
}

func TestPhysicsLinkRoundTripsRequiredNullableBodyID(t *testing.T) {
	const spriteID = "145b8bca-65ba-4414-bcc3-6886947d2487"
	const bodyID = "a6bfeebc-5fc0-477e-a9ce-836bfc75dbf8"
	const action = `{"type":"physics.link","spriteId":"` + spriteID + `"`
	for _, test := range []struct {
		name  string
		input string
		want  *string
	}{
		{"link", action + `,"bodyId":"` + bodyID + `"}`, new(bodyID)},
		{"detach", action + `,"bodyId":null}`, nil},
	} {
		t.Run(test.name, func(t *testing.T) {
			var envelope StudioAction
			roundTrip(t, []byte(test.input), &envelope)
			decoded, ok := envelope.Value.(*StudioActionPhysicsLink)
			if !ok || decoded.SpriteID != spriteID || !reflect.DeepEqual(decoded.BodyID, test.want) {
				t.Fatalf("unexpected physics link %#v", envelope.Value)
			}
		})
	}
	var missing StudioAction
	if err := json.Unmarshal([]byte(action+`}`), &missing); err == nil {
		t.Fatal("a missing bodyId must not become an explicit detach")
	}
}

func TestStagePlacementAtPlayheadRoundTrip(t *testing.T) {
	const spriteID = "0cb33c81-b159-49ee-9cfc-2252b6765be0"
	const spanID = "5046e1bf-19d1-457f-8224-23a5e2896cb0"
	const channelID = "145b8bca-65ba-4414-bcc3-6886947d2487"
	const sceneID = "d38be409-a47c-451b-9cf0-6fe0124ea276"
	const input = `{"type":"sprite.placeAtPlayhead","spriteId":"` + spriteID + `","castId":"4a414c8e-18a3-4f82-9c59-992978f51424","position":{"xPx":12,"yPx":16},"sceneId":"` + sceneID + `","frame":5,"spanId":"` + spanID + `","newChannelId":"` + channelID + `","stillDurationFrames":3}`
	var envelope StudioAction
	roundTrip(t, []byte(input), &envelope)
	action, ok := envelope.Value.(*StudioActionSpritePlaceAtPlayhead)
	if !ok || action.SpanID != spanID || action.Frame != 5 || action.NewChannelID == nil || *action.NewChannelID != channelID {
		t.Fatalf("unexpected timed Stage placement %#v", envelope.Value)
	}
	var result StudioCommandResult
	roundTrip(t, []byte(`{"diagramId":"`+sceneID+`","baseVersion":8,"results":[{"type":"sprite.placeAtPlayhead","id":"`+spriteID+`","spanId":"`+spanID+`","channelId":"`+channelID+`"}]}`), &result)
	placed := result.Results[0]
	if placed.SpanID == nil || *placed.SpanID != spanID || placed.ChannelID == nil || *placed.ChannelID != channelID {
		t.Fatalf("unexpected timed Stage placement result %#v", placed)
	}
}

func TestScheduleExistingSpriteAtPlayheadRoundTrip(t *testing.T) {
	const spriteID = "0cb33c81-b159-49ee-9cfc-2252b6765be0"
	const spanID = "5046e1bf-19d1-457f-8224-23a5e2896cb0"
	const channelID = "145b8bca-65ba-4414-bcc3-6886947d2487"
	const sceneID = "d38be409-a47c-451b-9cf0-6fe0124ea276"
	const input = `{"type":"sprite.scheduleAtPlayhead","spriteId":"` + spriteID + `","sceneId":"` + sceneID + `","frame":5,"spanId":"` + spanID + `","preferredChannelId":"` + channelID + `","stillDurationFrames":3}`
	var envelope StudioAction
	roundTrip(t, []byte(input), &envelope)
	action, ok := envelope.Value.(*StudioActionSpriteScheduleAtPlayhead)
	if !ok || action.SpriteID != spriteID || action.SpanID != spanID || action.Frame != 5 || action.PreferredChannelID == nil || *action.PreferredChannelID != channelID {
		t.Fatalf("unexpected existing sprite scheduling action %#v", envelope.Value)
	}
	var result StudioCommandResult
	roundTrip(t, []byte(`{"diagramId":"`+sceneID+`","baseVersion":8,"results":[{"type":"sprite.scheduleAtPlayhead","id":"`+spriteID+`","spanId":"`+spanID+`","channelId":"`+channelID+`"}]}`), &result)
	placed := result.Results[0]
	if placed.ID != spriteID || placed.SpanID == nil || *placed.SpanID != spanID || placed.ChannelID == nil || *placed.ChannelID != channelID {
		t.Fatalf("unexpected existing sprite scheduling result %#v", placed)
	}
}

func TestStageSpriteArrangementRoundTrip(t *testing.T) {
	const firstID = "0cb33c81-b159-49ee-9cfc-2252b6765be0"
	const secondID = "5046e1bf-19d1-457f-8224-23a5e2896cb0"
	const sceneID = "d38be409-a47c-451b-9cf0-6fe0124ea276"
	const action = `{"type":"sprite.arrange","operation":"align-middle","spriteIds":["` + firstID + `","` + secondID + `"]`
	for _, test := range []struct {
		name  string
		input string
		score bool
	}{
		{"untimed", action + `}`, false},
		{"authored geometry at Score frame zero", action + `,"position":{"sceneId":"` + sceneID + `","frame":0},"animationsEnabled":false}`, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			var envelope StudioAction
			roundTrip(t, []byte(test.input), &envelope)
			arrangement, ok := envelope.Value.(*StudioActionSpriteArrange)
			if !ok || arrangement.Operation != "align-middle" || !reflect.DeepEqual(arrangement.SpriteIDs, []string{firstID, secondID}) {
				t.Fatalf("unexpected Stage arrangement %#v", envelope.Value)
			}
			if !test.score {
				if arrangement.Position != nil || arrangement.AnimationsEnabled != nil {
					t.Fatalf("omitted sample fields should remain absent: %#v", arrangement)
				}
				return
			}
			if arrangement.Position == nil || arrangement.Position.SceneID != sceneID || arrangement.Position.Frame != 0 ||
				arrangement.AnimationsEnabled == nil || *arrangement.AnimationsEnabled {
				t.Fatalf("explicit frame zero and false should be retained: %#v", arrangement)
			}
		})
	}
	const diagramID = "145b8bca-65ba-4414-bcc3-6886947d2487"
	var result StudioCommandResult
	roundTrip(t, []byte(`{"diagramId":"`+diagramID+`","baseVersion":8,"results":[{"type":"sprite.arrange","id":"`+diagramID+`"}]}`), &result)
	if len(result.Results) != 1 || result.Results[0].Type != "sprite.arrange" || result.Results[0].ID != diagramID {
		t.Fatalf("expected the ordinary result with diagram ID: %#v", result)
	}
}

func TestStudioScoreEffectsRoundTrip(t *testing.T) {
	const project = `{"schemaVersion":1,"assets":[],"cast":[],"sprites":[],"scenes":[],"channels":[],"spans":[]`
	const effects = `["cues","frameCode","tempo","palette","transition","audio"]`
	var batch StudioCommandBatch
	roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"scoreEffects.set","disabled":`+effects+`},{"type":"scoreEffects.set","disabled":[]}]}`), &batch)
	for i, expected := range [][]string{{"cues", "frameCode", "tempo", "palette", "transition", "audio"}, {}} {
		action, ok := batch.Actions[i].Value.(*StudioActionScoreEffectsSet)
		if !ok || !reflect.DeepEqual(action.Disabled, expected) {
			t.Fatalf("Expected Score switches including the empty reset list, got %#v", batch.Actions[i].Value)
		}
	}
	for _, field := range []string{"", `,"disabledScoreEffects":` + effects} {
		var saved StudioProjectRecord
		roundTrip(t, []byte(project+field+`}`), &saved)
		if (field == "") != (saved.DisabledScoreEffects == nil) {
			t.Fatalf("Preserve optional Score switches, got %#v", saved.DisabledScoreEffects)
		}
	}
}

func TestStudioBitmapConversionRoundTrip(t *testing.T) {
	const prefix = `{"type":"cast.image.convert","castId":"142bcdd2-91d2-406a-99db-9862ef4a6cd4","name":"Moon",`
	const source = `"sourceCastId":"d625f5a1-742a-488f-90ef-d0636a853a73"`
	const data = `"data":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="`
	for _, input := range []string{source, data} {
		for _, depth := range []string{"1", "2", "4", "8", `"rgba"`} {
			dither := "true"
			if depth == `"rgba"` {
				dither = "false"
			}
			command := prefix + input + `,"depth":` + depth + `,"dither":` + dither + `,"trimWhite":false}`
			var action StudioAction
			roundTrip(t, []byte(command), &action)
			conversion := action.Value.(*StudioActionCastImageConvert)
			if (conversion.SourceCastID != nil) != (input == source) || (conversion.Data != nil) != (input == data) {
				t.Fatal("Lost bitmap source", command)
			}
		}
	}
	for _, malformed := range []string{`"depth":true,"dither":false,"trimWhite":true`, `"depth":2,"dither":true`, `"depth":2,"trimWhite":true`, `"dither":true,"trimWhite":false`} {
		if err := json.Unmarshal([]byte(prefix+source+","+malformed+"}"), &StudioAction{}); err == nil {
			t.Error("Accepted malformed conversion settings", malformed)
		}
	}
}

func TestStudioIndexedPNGRoundTrip(t *testing.T) {
	const image = `"142bcdd2-91d2-406a-99db-9862ef4a6cd4"`
	const palette = `"d625f5a1-742a-488f-90ef-d0636a853a73"`
	const asset = `"241baab8-d135-4329-b974-5f29a07a97f1"`
	for _, slots := range []string{"", `,"paletteIndices":[0,1,0,255]`} {
		member := `{"id":` + image + `,"name":"Map","content":{"kind":"asset","assetId":` + asset + `,"regPoint":{"x":0.5,"y":0.75}` + slots + `}}`
		roundTrip(t, []byte(member), &StudioCastMember{})
		roundTrip(t, []byte(`{"type":"cast.upsert","member":`+member+`}`), &StudioAction{})
	}
	const command = `{"type":"cast.image.palette","castId":` + image + `,"choice":`
	for _, choice := range []string{
		`{"mode":"original"}`, `{"mode":"index"}`, `{"mode":"nearest"}`,
		`{"mode":"import","paletteId":` + palette + `,"name":"Map colors","useAsMovie":true}`,
		`{"mode":"import","paletteId":` + palette + `,"name":"Map colors","useAsMovie":false}`,
	} {
		roundTrip(t, []byte(command+choice+`}`), &StudioAction{})
	}
	for _, bad := range []string{`{"mode":"original","name":"Unused"}`, `{"mode":"other"}`, `{"mode":"import","paletteId":` + palette + `,"name":"Map colors"}`} {
		if err := json.Unmarshal([]byte(command+bad+`}`), &StudioAction{}); err == nil {
			t.Errorf("Accepted invalid image palette choice %s", bad)
		}
	}
}

func TestStudioPaletteRoundTrip(t *testing.T) {
	const cast = `"142bcdd2-91d2-406a-99db-9862ef4a6cd4"`
	const pointID = `"d625f5a1-742a-488f-90ef-d0636a853a73"`
	const member = `{"id":` + cast + `,"name":"Lights","content":{"kind":"palette","colors":["#006688","#ffAA00"]}}`
	const start = `{"id":` + pointID + `,"sceneId":"241baab8-d135-4329-b974-5f29a07a97f1","frame":0,"castId":` + cast
	for _, option := range []string{
		"", `,"fadeFrames":4`, `,"fadeFrames":8,"fadeVia":"white"`, `,"betweenMs":1`,
		`,"betweenMs":3600000,"fadeVia":"black"`, `,"cycle":{"first":0,"last":1,"intervalFrames":3,"reverse":false}`,
	} {
		point := start + option + "}"
		var saved StudioProjectRecord
		roundTrip(t, []byte(`{"schemaVersion":1,"assets":[],"cast":[`+member+`],"sprites":[],"scenes":[],"channels":[],"spans":[],"paletteCastId":`+cast+`,"palettePoints":[`+point+`]}`), &saved)
		var batch StudioCommandBatch
		roundTrip(t, []byte(`{"baseVersion":7,"actions":[
			{"type":"cast.upsert","member":`+member+`},
			{"type":"palette.set","castId":`+cast+`},
			{"type":"palette.upsert","point":`+point+`},
			{"type":"palette.remove","pointId":`+pointID+`},
			{"type":"palette.set"}
		]}`), &batch)
		content := batch.Actions[0].Value.(*StudioActionCastUpsert).Member.Content.Value.(*StudioCastMemberContentPalette)
		if !reflect.DeepEqual(content, saved.Cast[0].Content.Value) ||
			!reflect.DeepEqual(batch.Actions[1].Value.(*StudioActionPaletteSet).CastID, saved.PaletteCastID) ||
			!reflect.DeepEqual(batch.Actions[2].Value.(*StudioActionPaletteUpsert).Point, (*saved.PalettePoints)[0]) ||
			batch.Actions[3].Value.(*StudioActionPaletteRemove).PointID != (*saved.PalettePoints)[0].ID ||
			batch.Actions[4].Value.(*StudioActionPaletteSet).CastID != nil {
			t.Fatalf("Palette commands and saved data differ for %s", point)
		}
	}
}

func TestStudioScorePaletteWaitRoundTrip(t *testing.T) {
	const pos = `"position":{"sceneId":"241baab8-d135-4329-b974-5f29a07a97f1","frame":12},"arrivalOrdinal":13`
	const point = `"pointId":"d625f5a1-742a-488f-90ef-d0636a853a73"`
	const wait = `"paletteWait":{` + point + `,"arrivalOrdinal":13,"fromTick":1200,"untilTick":5700}`
	const timer = `"timeWait":{"cueId":"45c1802b-0a0d-4c80-a50f-13d115b801e0","arrivalOrdinal":13,"fromTick":1200,"untilTick":4200}`
	roundTrip(t, []byte(`{`+pos+`,"activeSpanIds":[],"activeSpriteIds":[],"started":true,"held":false,"waits":[],"tick":1200,`+wait+`,`+timer+`}`), &StudioScoreState{})
	roundTrip(t, []byte(`{`+pos+`,"sequence":17,"tick":5700,"kind":"paletteReady",`+point+`}`), &StudioScoreTraceRow{})
}

func TestStudioPictureTransitionRoundTrip(t *testing.T) {
	const scene = `"142bcdd2-91d2-406a-99db-9862ef4a6cd4"`
	const source = `"d625f5a1-742a-488f-90ef-d0636a853a73"`
	const start = `{"id":"241baab8-d135-4329-b974-5f29a07a97f1","sceneId":` + scene + `,"frame":0,"durationFrames":12,"kind":`
	for _, fields := range []string{
		`"fadeIn"`, `"fadeOut"`, `"dissolve"`, `"wipe","direction":"left"`,
		`"push","direction":"down","area":{"x":0,"y":12.5,"width":100,"height":87.5},"from":{"sceneId":` + source + `,"frame":0}`,
	} {
		point := start + fields + "}"
		var batch StudioCommandBatch
		roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"transition.upsert","point":`+point+`}]}`), &batch)
		var saved StudioTransitionPoint
		roundTrip(t, []byte(point), &saved)
		action, ok := batch.Actions[0].Value.(*StudioActionTransitionUpsert)
		if !ok || !reflect.DeepEqual(action.Point, saved) {
			t.Fatalf("Command and saved transition differ for %s", point)
		}
	}
}

func TestStageOrderAndScoreChannelMoveRoundTrip(t *testing.T) {
	const channelID = "145b8bca-65ba-4414-bcc3-6886947d2487"
	const input = `{"baseVersion":7,"actions":[{"type":"stageLayerOrder.set","order":"score"},{"type":"channel.move","channelId":"` + channelID + `","index":1}]}`
	var batch StudioCommandBatch
	roundTrip(t, []byte(input), &batch)
	order, ok := batch.Actions[0].Value.(*StudioActionStageLayerOrderSet)
	if !ok || order.Order != "score" {
		t.Fatalf("want Score layer order, got %#v", batch.Actions[0].Value)
	}
	move, ok := batch.Actions[1].Value.(*StudioActionChannelMove)
	if !ok || move.ChannelID != channelID || move.Index != 1 {
		t.Fatalf("want a scene-relative channel move, got %#v", batch.Actions[1].Value)
	}

	const project = `{"schemaVersion":1,"assets":[],"cast":[],"sprites":[],"scenes":[],"channels":[],"spans":[]`
	for _, field := range []string{"", `,"stageLayerOrder":"sprite"`, `,"stageLayerOrder":"score"`} {
		var saved StudioProjectRecord
		roundTrip(t, []byte(project+field+`}`), &saved)
		if (field == "") != (saved.StageLayerOrder == nil) {
			t.Fatalf("want the original optional Stage order, got %#v", saved.StageLayerOrder)
		}
	}
}

func TestPhysicsEnableRoundTripsOptionalBodyID(t *testing.T) {
	const spriteID = "145b8bca-65ba-4414-bcc3-6886947d2487"
	const bodyID = "a6bfeebc-5fc0-477e-a9ce-836bfc75dbf8"
	const action = `{"type":"physics.enable","spriteId":"` + spriteID + `"`
	for _, test := range []struct {
		name  string
		input string
		want  *string
	}{
		{"generated ID", action + `}`, nil},
		{"requested ID", action + `,"bodyId":"` + bodyID + `"}`, new(bodyID)},
	} {
		t.Run(test.name, func(t *testing.T) {
			var envelope StudioAction
			roundTrip(t, []byte(test.input), &envelope)
			decoded, ok := envelope.Value.(*StudioActionPhysicsEnable)
			if !ok || decoded.SpriteID != spriteID || !reflect.DeepEqual(decoded.BodyID, test.want) {
				t.Fatalf("unexpected physics enable action %#v", envelope.Value)
			}
		})
	}
}

func TestRejectsUnknownWireVariants(t *testing.T) {
	tests := []struct {
		name   string
		input  string
		target any
	}{
		{"authoring action", `{"type":"chart.make-it-move"}`, &StudioAction{}},
		{"run control", `{"kind":"skip-time"}`, &StudioRunControl{}},
		{"frame export source", `{"kind":"current-editor"}`, &StageFrameExportSource{}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if err := json.Unmarshal([]byte(test.input), test.target); err == nil {
				t.Fatal("decoded unknown discriminator")
			}
		})
	}
}

func roundTrip(t *testing.T, data []byte, target any) {
	t.Helper()
	if err := json.Unmarshal(data, target); err != nil {
		t.Fatalf("decode %T: %v", target, err)
	}
	encoded, err := json.Marshal(target)
	if err != nil {
		t.Fatalf("encode %T: %v", target, err)
	}
	if !reflect.DeepEqual(jsonValue(t, data), jsonValue(t, encoded)) {
		t.Fatalf("%T changed wire JSON\nwant: %s\n got: %s", target, compactJSON(t, data), encoded)
	}
}

func jsonValue(t *testing.T, data []byte) any {
	t.Helper()
	var value any
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func compactJSON(t *testing.T, data []byte) []byte {
	t.Helper()
	var compact bytes.Buffer
	if err := json.Compact(&compact, data); err != nil {
		t.Fatal(err)
	}
	return compact.Bytes()
}

func TestStudioPanoramaScriptRoundTrip(t *testing.T) {
	const sprite = `"spriteId":"00000000-0000-4000-8000-000000000055"`
	const angles = `"pan":0,"tilt":-35.25,"fieldOfView":70.5`
	const input = `{"kind":"stage-panorama",` + sprite + `,"nodeId":1,`
	for _, fields := range []string{
		`"action":"view",` + angles, `"action":"hover","hotspotId":0`, `"action":"click","hotspotId":1`,
	} {
		body := []byte(input + fields + `}`)
		roundTrip(t, body, &StudioRunControl{})
		roundTrip(t, body, &StudioRunStateInputsItemIntent{})
	}
	const state = sprite + `,"nodeId":1,"hotspotId":0,"disabledHotspots":[],` + angles
	roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[],"panoramas":[{`+state+`}]}`), &StudioBehaviorRunProjection{})
	roundTrip(t, []byte(`{`+state+`,"width":100,"height":120,"stageQuad":[0,0,100,0,100,120,0,120]}`), &StudioPanoramaSample{})
	const target = sprite + `,"castId":"00000000-0000-4000-8000-000000000066","spanId":"","bodyId":"","sceneId":"00000000-0000-4000-8000-000000000033","frame":0,"tick":1,"arrivalOrdinal":1`
	for _, event := range []string{
		`"kind":"spriteHotspotClick","hotspotId":2`, `"kind":"nodeExit","hotspotId":0`,
	} {
		record := []byte(`{` + target + `,` + angles + `,` + event + `,"panoramaNode":1,"targetNodeId":2}`)
		roundTrip(t, record, &StudioBehaviorEvent{})
		roundTrip(t, record, &StudioBehaviorTrialEvent{})
	}
	for _, effect := range []string{
		`"kind":"setPan","value":-20.5,` + sprite, `"kind":"setTilt","value":0,` + sprite,
		`"kind":"setFieldOfView","value":60,` + sprite, `"kind":"setPanoramaNode","value":2,` + sprite,
		`"kind":"enableHotspot","enabled":false,"hotspotId":1,` + sprite, `"kind":"cancelNavigation"`,
	} {
		roundTrip(t, []byte(`{"line":2,"column":3,`+effect+`}`), &StudioBehaviorTrialEffect{})
	}
}

func TestDirectToStageRoundTrip(t *testing.T) {
	const member = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const asset = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	for _, enabled := range []string{"false", "true"} {
		for _, content := range []string{
			`{"kind":"media","assetId":` + asset + `,"directToStage":` + enabled + `}`,
			`{"kind":"animatedGif","frames":[{"assetId":` + asset + `,"delayMs":10}],"directToStage":` + enabled + `}`,
		} {
			roundTrip(t, []byte(`{"baseVersion":7,"actions":[{"type":"cast.upsert","member":{"id":`+member+`,"name":"Ferry","content":`+content+`}}]}`), &StudioCommandBatch{})
		}
		roundTrip(t, []byte(`{"kind":"setDirectToStage","line":2,"column":3,"member":"Ferry","enabled":`+enabled+`}`), &StudioBehaviorTrialEffect{})
		const event = `{"kind":"frameExited","sceneId":"254178ca-7c27-4403-a151-3a7be7459b0a","frame":0,"tick":3600,"arrivalOrdinal":1}`
		mode := `[{"castId":` + member + `,"enabled":` + enabled + `}]`
		trace := `{"instanceId":` + asset + `,"definitionId":"listener","name":"Read mode","event":` + event + `,"outcome":"handled","line":2,"column":3,"directToStageSamples":` + mode + `}`
		roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+trace+`],"directToStage":`+mode+`}`), &StudioBehaviorRunProjection{})
	}
}

func TestVectorDirectToStageRoundTrip(t *testing.T) {
	const sprite = `"6dd258e6-e5d7-4486-aac1-1b7a2787e9fd"`
	const member = `"0cb33c81-b159-49ee-9cfc-2252b6765be0"`
	const scene = `"254178ca-7c27-4403-a151-3a7be7459b0a"`
	const span = `"4330082d-2ecc-4761-a60a-62474ad1e9d8"`
	for _, enabled := range []string{"false", "true"} {
		placement := `"spriteId":` + sprite + `,"castId":` + member + `,"position":{"xPx":0,"yPx":0},"directToStage":` + enabled
		for _, action := range []string{
			`{"type":"sprite.place",` + placement + `}`,
			`{"type":"sprite.placeAtPlayhead",` + placement + `,"sceneId":` + scene + `,"frame":0,"spanId":` + span + `}`,
			`{"type":"sprite.update","spriteId":` + sprite + `,"changes":{"directToStage":` + enabled + `}}`,
		} {
			roundTrip(t, []byte(`{"baseVersion":7,"actions":[`+action+`]}`), &StudioCommandBatch{})
		}
		roundTrip(t, []byte(`{"id":`+sprite+`,"castId":`+member+`,"name":"Flag","directToStage":`+enabled+`,"transform":{"xPx":0,"yPx":0,"widthPx":18,"heightPx":18,"rotationRad":0},"opacity":1}`), &StudioSprite{})
		roundTrip(t, []byte(`{"spriteId":`+sprite+`,"castId":`+member+`,"directToStage":`+enabled+`,"channel":1,"layer":1,"x":1,"y":1,"width":40,"height":30,"angle":0,"visible":true}`), &StudioRuntimeSprite{})
		roundTrip(t, []byte(`{"kind":"setSpriteDirectToStage","line":2,"column":3,"spriteId":`+sprite+`,"enabled":`+enabled+`}`), &StudioBehaviorTrialEffect{})
		roundTrip(t, []byte(`{"kind":"setChannelDirectToStage","line":3,"column":3,"channel":128,"enabled":`+enabled+`}`), &StudioBehaviorTrialEffect{})
		saved := `{"spriteId":` + sprite + `,"enabled":` + enabled + `}`
		runtime := `{"spriteId":` + span + `,"enabled":` + enabled + `,"channel":2,"vector":"Wind"}`
		cast := `{"spriteId":` + scene + `,"enabled":` + enabled + `,"channel":3,"member":"Flag"}`
		const event = `{"kind":"frameExited","sceneId":` + scene + `,"frame":0,"tick":3600,"arrivalOrdinal":1}`
		trace := `{"instanceId":` + member + `,"definitionId":"listener","name":"Read mode","event":` + event + `,"outcome":"handled","line":2,"column":3,"spriteDirectToStageSamples":[` + saved + `,` + runtime + `,` + cast + `]}`
		roundTrip(t, []byte(`{"spriteOpacity":[],"spriteColor":[],"instanceProperties":[],"trace":[`+trace+`],"spriteDirectToStage":[`+saved+`]}`), &StudioBehaviorRunProjection{})
	}
}
