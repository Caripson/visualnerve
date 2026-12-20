package main

import (
	"reflect"
	"slices"
	"strings"
	"testing"
)

func TestStudioTemplateContractUsesExistingRoutesAndExactCreationInputs(t *testing.T) {
	doc := generatedCollaborationDocument(t)
	paths := doc["paths"].(object)
	for _, path := range []string{"/templates", "/templates/{templateId}"} {
		op := paths[path].(object)["get"].(object)
		if !strings.Contains(op["description"].(string), "Studio workspace") || op["x-visual-nerve-studio-required"] != nil {
			t.Fatal("ordinary template reads remain available, with studio-only template records", path)
		}
		if !strings.Contains(op["description"].(string), "studio-night-mix (Night mix)") {
			t.Fatal("Studio template discovery must name the sound mixer", path)
		}
		if !strings.Contains(op["description"].(string), "studio-keyboard (Color keys)") {
			t.Fatal("Studio template discovery must name the keyboard example", path)
		}
	}
	schemas := doc["components"].(object)["schemas"].(object)
	input := schemas["DiagramInput"].(object)
	properties := input["properties"].(object)
	settings := properties["settings"].(object)
	if settings["additionalProperties"] != true || !reflect.DeepEqual(settings["not"].(object)["required"], []any{"studio"}) {
		t.Fatal("creation must keep ordinary settings and reject an explicit Studio project", settings)
	}
	for _, name := range []string{"Diagram", "DiagramPatch"} {
		if schemas[name].(object)["properties"].(object)["settings"].(object)["not"] != nil {
			t.Fatalf("%s must preserve its existing saved Studio shape", name)
		}
	}
	enum := properties["template"].(object)["enum"].([]any)
	want := map[string]string{
		"studio-blank":         "blank",
		"studio-quiz":          "flowchart",
		"studio-slider":        "freeform",
		"studio-fields":        "freeform",
		"studio-headline":      "freeform",
		"studio-proof":         "freeform",
		"studio-print-desk":    "freeform",
		"studio-postcards":     "freeform",
		"studio-night-mix":     "freeform",
		"studio-keyboard":      "freeform",
		"studio-sunrise":       "freeform",
		"studio-pinwheels":     "freeform",
		"studio-launch-clock":  "freeform",
		"studio-constellation": "freeform",
		"studio-pixel-arcade":  "freeform",
		"studio-vector-wings":  "freeform",
		"studio-handoff":       "freeform",
		"studio-moveable":      "freeform",
		"studio-minimap":       "freeform",
		"studio-matte":         "freeform",
		"studio-semaphore":     "freeform",
		"studio-orbit-lights":  "freeform",
		"studio-light-trails":  "freeform",
		"studio-whiteboard":    "flowchart", "studio-queue": "process-simulator", "studio-countdown": "freeform",
		"studio-redundancy": "process-simulator", "studio-bouncing-ball": "blank", "studio-mass-and-impulse": "blank",
	}
	for key := range want {
		if !slices.Contains(enum, any(key)) {
			t.Fatal("missing supported Studio key", key)
		}
	}
	if slices.Index(enum, "studio-night-mix") != slices.Index(enum, "studio-postcards")+1 {
		t.Fatal("Night mix must follow Coast postcards in the Studio template catalog")
	}
	if slices.Index(enum, "studio-keyboard") != slices.Index(enum, "studio-night-mix")+1 ||
		slices.Index(enum, "studio-sunrise") != slices.Index(enum, "studio-keyboard")+1 {
		t.Fatal("Color keys must sit between Night mix and Scripted sunrise")
	}
	constraints := input["allOf"].([]any)
	var found map[string]string
	for _, raw := range constraints {
		for _, choice := range raw.(object)["anyOf"].([]any) {
			candidate := choice.(object)
			if candidate["x-visual-nerve-studio-required"] != true {
				continue
			}
			fields := candidate["properties"].(object)
			if candidate["additionalProperties"] != false || len(fields) != 3 || !reflect.DeepEqual(candidate["required"], []any{"name", "template"}) {
				t.Fatal("Studio creation accepts only name, template and a matching optional type", candidate)
			}
			if found == nil {
				found = make(map[string]string)
			}
			for _, key := range fields["template"].(object)["enum"].([]any) {
				found[key.(string)] = fields["type"].(object)["enum"].([]any)[0].(string)
			}
		}
	}
	if !reflect.DeepEqual(found, want) {
		t.Fatal("unexpected Studio template and native type pairs", found)
	}
}
