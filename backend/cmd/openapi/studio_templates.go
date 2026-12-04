package main

const studioTemplatePolicy = "The Studio templates are available only in a connected, enabled loopback Studio development workspace. POST /diagrams with name and template creates an independent copy. Optional type must match the template, and only name, template and type are accepted. Source review is local to the new diagram."

var studioTemplateKeys = []string{"studio-whiteboard", "studio-queue", "studio-countdown", "studio-redundancy", "studio-bouncing-ball", "studio-mass-and-impulse"}

func studioTemplateConstraint() object {
	alternatives := []any{object{"not": object{
		"required":   []string{"template"},
		"properties": object{"template": object{"enum": studioTemplateKeys}},
	}}}
	for _, category := range []struct {
		diagramType string
		keys        []string
	}{
		{"flowchart", []string{"studio-whiteboard"}},
		{"process-simulator", []string{"studio-queue", "studio-redundancy"}},
		{"freeform", []string{"studio-countdown"}},
		{"blank", []string{"studio-bouncing-ball", "studio-mass-and-impulse"}},
	} {
		branch := strictObject([]string{"name", "template"}, object{
			"name":     object{"type": "string", "minLength": 1, "maxLength": 500, "pattern": `\S`},
			"template": object{"type": "string", "enum": category.keys},
			"type":     simEnum(category.diagramType),
		})
		branch["x-visual-nerve-dev-only"] = true
		alternatives = append(alternatives, branch)
	}
	return object{"anyOf": alternatives}
}
