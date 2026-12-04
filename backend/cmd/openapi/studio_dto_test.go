package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestStudioDTOsMatchGeneratedOpenAPI(t *testing.T) {
	document, err := json.Marshal(generatedCollaborationDocument(t))
	if err != nil {
		t.Fatal(err)
	}
	generated, err := generateStudioDTO(document)
	if err != nil {
		t.Fatal(err)
	}
	committed, err := os.ReadFile(filepath.Join("..", "..", "internal", "studiodto", "contract_gen.go"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(committed, generated) {
		t.Fatal("Studio DTOs differ from OpenAPI. Run go generate ./internal/studiodto from backend.")
	}
}
