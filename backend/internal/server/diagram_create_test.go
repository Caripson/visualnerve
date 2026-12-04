package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDiagramCreationRejectsStudioSettingsThroughHTTPAndMCP(t *testing.T) {
	handler := New(Config{Bridge: true})
	defer handler.Close()
	const diagramPath = "/diagrams/00000000-0000-4000-8000-000000000001"
	const message = "Use Studio commands to change the Studio project."
	for _, test := range []struct {
		method, path, body string
		status             int
	}{
		{"POST", "/diagrams", `{"name":"Ordinary","settings":{"showRulers":false}}`, 503},
		{"POST", "/diagrams", `{"name":"Template","template":"studio-queue"}`, 503},
		{"POST", "/diagrams", `{"name":"Nested setting","settings":{"custom":{"studio":true}}}`, 503},
		{"POST", "/diagrams", `{"name":"Reserved key","settings":{"studio":{"schemaVersion":1}}}`, 422},
		{"POST", "/diagrams", `{"name":"Reserved key","settings":{"studio":null}}`, 422},
		{"POST", "/diagrams", `{"name":"Template","template":"studio-queue","settings":{"studio":null}}`, 422},
		{"POST", "/diagrams/?legacy=1", `{"name":"Reserved key","settings":{"studio":false}}`, 422},
		{"PUT", "/diagrams", `{"name":"Reserved key","settings":{"studio":null}}`, 422},
		{"PATCH", "/diagrams", `{"name":"Reserved key","settings":{"studio":{}}}`, 422},
		{"PATCH", diagramPath, `{"version":1,"settings":{"studio":{"schemaVersion":1}}}`, 503},
		{"PUT", diagramPath + "/graph", `{"baseVersion":1,"graph":{"diagram":{"settings":{"studio":{"schemaVersion":1}}}}}`, 503},
	} {
		t.Run(test.method+" "+test.path+" "+test.body, func(t *testing.T) {
			request := httptest.NewRequest(test.method, "http://localhost/api/v1"+test.path, strings.NewReader(test.body))
			request.RemoteAddr = "127.0.0.1:12345"
			request.Header.Set("Content-Type", "application/json")
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != test.status {
				t.Fatalf("REST status = %d, want %d: %s", response.Code, test.status, response.Body.String())
			}
			if test.status == http.StatusUnprocessableEntity && !strings.Contains(response.Body.String(), message) {
				t.Fatalf("REST returned the wrong error: %s", response.Body.String())
			}
			params := fmt.Sprintf(`{"name":"visual_nerve_request","arguments":{"path":%q,"method":%q,"data":%s}}`, test.path, test.method, test.body)
			result := resultMCP(t, callMCP(t, handler, "tools/call", json.RawMessage(params)))
			structured := result["structuredContent"].(map[string]any)
			if structured["status"] != float64(test.status) {
				t.Fatalf("MCP status = %v, want %d", structured["status"], test.status)
			}
			if test.status == http.StatusUnprocessableEntity && structured["body"].(map[string]any)["error"] != message {
				t.Fatalf("MCP returned the wrong error: %v", structured["body"])
			}
		})
	}
}
