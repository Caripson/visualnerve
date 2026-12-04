package server

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
)

func validateDiagramCreateCommand(path, method string, data json.RawMessage) error {
	if end := strings.IndexAny(path, "?#"); end >= 0 {
		path = path[:end]
	}
	if method == http.MethodGet || strings.TrimRight(path, "/") != "/diagrams" {
		return nil
	}
	var fields map[string]json.RawMessage
	if json.Unmarshal(data, &fields) != nil {
		return nil
	}
	var settings map[string]json.RawMessage
	if json.Unmarshal(fields["settings"], &settings) != nil {
		return nil
	}
	if _, supplied := settings["studio"]; supplied {
		return errors.New("Use Studio commands to change the Studio project.")
	}
	return nil
}
