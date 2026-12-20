package main

const studioTemplatePolicy = "Studio templates require a connected and unlocked Studio workspace with accepted storage and an explicit MCP grant. " + studioWorkspacePolicy + " POST /diagrams with name and template creates an independent copy and requires Read + write. Optional type must match the template, and only name, template and type are accepted. Use studio-headline for the freeform Headline editor example with inline text styling and selection scripts. Try studio-proof (Proof sheet) for two freeform text sprites sharing one Cast member, one editable and one read-only. Try studio-print-desk (Print desk) to compare HTML and RTF copies of the editable Draft field in a freeform project. Review Masthead and Print controls, play and click a proof to refresh its text and styles. Try studio-postcards (Coast postcards) for a freeform example with two scenes. Two Cast buttons share Turn card and bind different markers for pointer releases. Try studio-night-mix (Night mix) for a freeform sound mixer with two eight-second mono WAVs. Review Tape start and Mix, then play and use six Stage buttons to adjust levels and stereo placement while the Score holds. Try studio-keyboard (Color keys) for a freeform keyboard that plays MP3, Ogg Vorbis, Ogg Opus and FLAC notes from Cast. Review Play keys, press Play, then use keys 1 to 4 or click the colored spots. Use studio-sunrise (Scripted sunrise) for a freeform movie script that draws the scene at startup. Use studio-pinwheels (Pinwheels) for a freeform example of runtime sprite channels. Use studio-launch-clock (Launch clock) to inspect active timers and change handlers during playback. Use studio-constellation (Constellation) to draw six connected stars and reset the drawing with primary input scripts. Use studio-pixel-arcade (Pixel arcade) to repaint two robots that share a temporary bitmap. Use studio-vector-wings (Vector wings) to create and change a butterfly wing from a movie script. Use studio-handoff (Score handoff) to pin and release a saved Score placement in a freeform project. Use studio-moveable (Parcel sorting) to drag parcels freely or within a scripted constraint. Use studio-minimap (Map explorer) for a freeform example that maps points and rectangles between views. Use studio-matte (Matte lab) to drag a disc across a notched tile. Its color shows whether it is clear, touching or fully inside the tile. Use studio-semaphore (Signal yard) to rotate two signals around one shared image registration point using Score keyframes. Use studio-orbit-lights (Orbit lights) to combine three tinted placements of one PNG on a freeform Stage. Compare Add Pin with Add on Cobalt during the animation. Try studio-light-trails (Light trails) to draw paths with Aurora and Ember on a freeform Stage, then drag Light pen and Eraser without scripts. Source review is local to the new diagram."

var studioTemplateKeys = []string{"studio-blank", "studio-whiteboard", "studio-queue", "studio-countdown", "studio-quiz", "studio-slider", "studio-fields", "studio-headline", "studio-proof", "studio-print-desk", "studio-postcards", "studio-night-mix", "studio-keyboard", "studio-sunrise", "studio-pinwheels", "studio-launch-clock", "studio-constellation", "studio-pixel-arcade", "studio-vector-wings", "studio-handoff", "studio-moveable", "studio-minimap", "studio-matte", "studio-semaphore", "studio-orbit-lights", "studio-light-trails", "studio-redundancy", "studio-bouncing-ball", "studio-mass-and-impulse"}

func studioTemplateConstraint() object {
	alternatives := []any{object{"not": object{
		"required":   []string{"template"},
		"properties": object{"template": object{"enum": studioTemplateKeys}},
	}}}
	for _, category := range []struct {
		diagramType string
		keys        []string
	}{
		{"flowchart", []string{"studio-whiteboard", "studio-quiz"}},
		{"process-simulator", []string{"studio-queue", "studio-redundancy"}},
		{"freeform", []string{"studio-countdown", "studio-slider", "studio-fields", "studio-headline", "studio-proof", "studio-print-desk", "studio-postcards", "studio-night-mix", "studio-keyboard", "studio-sunrise", "studio-pinwheels", "studio-launch-clock", "studio-constellation", "studio-pixel-arcade", "studio-vector-wings", "studio-handoff", "studio-moveable", "studio-minimap", "studio-matte", "studio-semaphore", "studio-orbit-lights", "studio-light-trails"}},
		{"blank", []string{"studio-blank", "studio-bouncing-ball", "studio-mass-and-impulse"}},
	} {
		branch := strictObject([]string{"name", "template"}, object{
			"name":     object{"type": "string", "minLength": 1, "maxLength": 500, "pattern": `\S`},
			"template": object{"type": "string", "enum": category.keys},
			"type":     simEnum(category.diagramType),
		})
		branch["x-visual-nerve-studio-required"] = true
		alternatives = append(alternatives, branch)
	}
	return object{"anyOf": alternatives}
}
