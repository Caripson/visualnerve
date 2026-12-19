package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestStudioDTOUnionDispatchForms(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "docs", "openapi.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	schemas, err := studioDTOComponents(data)
	if err != nil {
		t.Fatal(err)
	}
	g := studioDTOGenerator{schemas: schemas}
	branches := func(name string, shapes []*studioDTOSchema) []studioDTOUnionVariant {
		t.Helper()
		variants, err := g.studioDTOUnionVariants(shapes)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		return variants
	}

	explore := branches("StudioExploreControl", schemas["StudioExploreControl"].OneOf)
	if key := studioDTOUnionDiscriminator(explore); key != "target.kind" ||
		len(explore) != 3 || !slices.Equal(explore[2].tags[key].values, []string{"work-capacity"}) {
		t.Fatalf("Explore needs a nested discriminator, got %q with %#v", key, explore)
	}
	open := branches("PresentationOpenInput", schemas["PresentationOpenInput"].OneOf)
	if key := studioDTOUnionDiscriminator(open); key != "source" ||
		len(open) != 2 || !open[0].tags[key].allowAbsent || open[1].tags[key].allowAbsent {
		t.Fatalf("only the ordinary presentation variant may omit its discriminator, got %q with %#v", key, open)
	}
	target := branches("StudioBehaviorTarget", schemas["StudioBehaviorTarget"].OneOf)
	if key := studioDTOUnionDiscriminator(target); key != "" || len(target) != 6 ||
		!slices.Equal(target[1].resolved.Required, []string{"spanId"}) ||
		!slices.Equal(target[2].resolved.Required, []string{"sceneId", "frame"}) ||
		!slices.Equal(target[3].resolved.Required, []string{"movie"}) ||
		!slices.Equal(target[4].resolved.Required, []string{"sceneId"}) ||
		!slices.Equal(target[5].resolved.Required, []string{"castId"}) {
		t.Fatalf("binding selectors need required fields, got %q with %#v", key, target)
	}
	reflectValue := branches("StudioExploreValue", schemas["StudioExploreValue"].OneOf)
	if len(reflectValue) != 2 || reflectValue[0].token != "boolToken" || reflectValue[1].token != "numberToken" {
		t.Fatalf("Explore scalar types need distinct JSON token rules, got %#v", reflectValue)
	}
	sender := branches("StudioBehaviorMessageTrace.senderSpriteId", schemas["StudioBehaviorMessageTrace"].Properties["senderSpriteId"].OneOf)
	if len(sender) != 1 || sender[0].resolved.Type != "string" {
		t.Fatalf("UUID or empty sender must remain a Go string, got %#v", sender)
	}
}
