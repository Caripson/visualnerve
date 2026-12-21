package main

import (
	"encoding/json"
	"fmt"
	"slices"
	"sort"
	"strings"
)

type studioDTOUnionVariant struct {
	shape    *studioDTOSchema
	resolved *studioDTOSchema
	suffix   string
	token    string
	tags     map[string]studioDTOUnionTag
}

type studioDTOUnionTag struct {
	values      []string
	allowAbsent bool
}

func (g *studioDTOGenerator) emitUnion(name string, variants []*studioDTOSchema) error {
	branches, err := g.studioDTOUnionVariants(variants)
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	if len(branches) == 1 && branches[0].resolved.Type == "string" {
		// UUID-or-empty strings have the same Go representation.
		g.emit("type %s string\n\n", name)
		return nil
	}
	path := studioDTOUnionDiscriminator(branches)
	hasMap := path == "" && slices.ContainsFunc(branches, func(branch studioDTOUnionVariant) bool {
		return branch.token == "objectToken" && isStudioDTOMap(branch.resolved)
	})
	rules := "rulesFor" + name
	names := make([]string, len(branches))
	usedNames := make(map[string]bool, len(branches))
	for i, variant := range branches {
		suffix := variant.suffix
		if tag, ok := variant.tags[path]; ok {
			suffix = ""
			for j, value := range tag.values {
				if j > 0 {
					suffix += "Or"
				}
				suffix += studioDTOIdentifier(value)
			}
		}
		variantName := name + suffix
		if usedNames[variantName] {
			return fmt.Errorf("%s: duplicate Go variant name %s", name, variantName)
		}
		usedNames[variantName] = true
		names[i] = variantName
		if err := g.add(variantName, variant.shape); err != nil {
			return fmt.Errorf("%s: %w", variantName, err)
		}
	}

	g.emit("type %s struct { Value %sVariant }\n\n", name, name)
	g.emit("type %sVariant interface { is%sVariant() }\n\n", name, name)
	for _, variantName := range names {
		g.emit("func (*%s) is%sVariant() {}\n", variantName, name)
	}
	g.emit("\nvar %s = []variantRule{\n", rules)
	for _, branch := range branches {
		g.emit("{token: %s", branch.token)
		selector := path
		if hasMap && branch.token == "objectToken" {
			// A scalar map has no common discriminator with structured list
			// variants. Require their own tags and array fields so maps with
			// scalar values named kind, ordered, entries or sorted stay maps.
			selector = studioDTOUnionDiscriminator([]studioDTOUnionVariant{branch})
			var arrays []string
			for _, key := range branch.resolved.Required {
				field := branch.resolved.Properties[key]
				if field != nil && field.Type == "array" && !field.Nullable {
					arrays = append(arrays, key)
				}
			}
			if len(arrays) > 0 {
				g.emit(", arrayFields: %#v", arrays)
			}
			tokens, err := g.untaggedMemberTokens(branch.resolved)
			if err != nil {
				return err
			}
			if len(tokens) > 0 {
				g.emit(", memberTokens: []jsonToken{%s}", strings.Join(tokens, ", "))
			}
		}
		if len(branch.resolved.Required) > 0 {
			g.emit(", required: %#v", branch.resolved.Required)
			// Closed selectors and tag-only variants must match their full
			// field set. A tag-only Ink would otherwise drop stale mask fields.
			tagOnly := len(branch.resolved.Required) == 1 && branch.resolved.Required[0] == path
			if (path == "" || tagOnly) && string(branch.resolved.AdditionalProperties) == "false" &&
				len(branch.resolved.Required) == len(branch.resolved.Properties) {
				g.emit(", exactFields: true")
			}
		}
		if tag, ok := branch.tags[selector]; ok {
			g.emit(", path: %#v, values: %#v", strings.Split(selector, "."), tag.values)
			if tag.allowAbsent {
				g.emit(", allowAbsent: true")
			}
		}
		g.emit("},\n")
	}
	g.emit("}\n\n")

	g.emit("func (value *%s) UnmarshalJSON(data []byte) error {\n", name)
	g.emit("index, err := selectVariant(data, %s)\n", rules)
	g.emit("if err != nil { return fmt.Errorf(%q, err) }\n", name+": %w")
	g.emit("var decoded %sVariant\nswitch index {\n", name)
	for i, variantName := range names {
		g.emit("case %d: decoded = new(%s)\n", i, variantName)
	}
	g.emit("}\nif err := json.Unmarshal(data, decoded); err != nil { return fmt.Errorf(%q, err) }\n", name+": %w")
	g.emit("value.Value = decoded\nreturn nil\n}\n\n")

	g.emit("func (value %s) MarshalJSON() ([]byte, error) {\n", name)
	g.emit("var expected int\nswitch value.Value.(type) {\n")
	for i, variantName := range names {
		g.emit("case *%s: expected = %d\n", variantName, i)
	}
	g.emit("default: return nil, fmt.Errorf(%q)\n}\n", name+" needs a variant")
	g.emit("data, err := json.Marshal(value.Value)\nif err != nil { return nil, err }\n")
	g.emit("index, err := selectVariant(data, %s)\n", rules)
	g.emit("if err != nil { return nil, fmt.Errorf(%q, err) }\n", name+": %w")
	g.emit("if index != expected { return nil, fmt.Errorf(%q) }\n", name+" variant does not match its JSON discriminator")
	g.emit("return data, nil\n}\n\n")
	return nil
}

func isStudioDTOMap(schema *studioDTOSchema) bool {
	return len(schema.Properties) == 0 && len(schema.AdditionalProperties) > 0 && schema.AdditionalProperties[0] == '{'
}

func (g *studioDTOGenerator) untaggedMemberTokens(schema *studioDTOSchema) ([]string, error) {
	if !isStudioDTOMap(schema) {
		return nil, nil
	}
	var value studioDTOSchema
	if err := json.Unmarshal(schema.AdditionalProperties, &value); err != nil {
		return nil, err
	}
	resolved, err := g.resolve(&value)
	if err != nil || value.Nullable || resolved.Nullable {
		return nil, err
	}
	branches, err := g.studioDTOUnionVariants(resolved.OneOf)
	if err != nil {
		return nil, err
	}
	var tokens []string
	for _, branch := range branches {
		if branch.resolved.Nullable {
			return nil, nil
		}
		tokens = append(tokens, branch.token)
	}
	return tokens, nil
}

func (g *studioDTOGenerator) studioDTOUnionVariants(variants []*studioDTOSchema) ([]studioDTOUnionVariant, error) {
	seenTokens := make(map[string]*studioDTOSchema)
	branches := make([]studioDTOUnionVariant, 0, len(variants))
	for _, shape := range variants {
		schema, err := g.resolve(shape)
		if err != nil {
			return nil, err
		}
		branch := studioDTOUnionVariant{shape: shape, resolved: schema}
		switch schema.Type {
		case "object":
			branch.token = "objectToken"
			branch.tags = make(map[string]studioDTOUnionTag)
			if err := g.studioDTOUnionTags(schema, "", false, map[*studioDTOSchema]bool{}, branch.tags); err != nil {
				return nil, err
			}
			if shape.Ref != "" {
				branch.suffix = strings.TrimPrefix(strings.TrimPrefix(shape.Ref, studioDTOSchemaPrefix), "Studio")
			} else {
				for _, key := range schema.Required {
					branch.suffix += studioDTOIdentifier(key)
				}
				if branch.suffix == "" {
					branch.suffix = "Object"
				}
			}
		case "array":
			branch.token, branch.suffix = "arrayToken", "Array"
		case "string":
			branch.token, branch.suffix = "stringToken", "String"
		case "integer":
			branch.token, branch.suffix = "numberToken", "Integer"
		case "number":
			branch.token, branch.suffix = "numberToken", "Number"
		case "boolean":
			branch.token, branch.suffix = "boolToken", "Boolean"
		default:
			return nil, fmt.Errorf("unsupported oneOf variant type %q", schema.Type)
		}
		if prior := seenTokens[branch.token]; branch.token != "objectToken" && prior != nil {
			// Studio's UUID-or-empty strings have one lossless Go representation.
			if branch.token == "stringToken" && !prior.Nullable && !schema.Nullable {
				continue
			}
			return nil, fmt.Errorf("oneOf has multiple variants with JSON token %s", branch.token)
		}
		seenTokens[branch.token] = schema
		branches = append(branches, branch)
	}
	return branches, nil
}

func (g *studioDTOGenerator) studioDTOUnionTags(schema *studioDTOSchema, prefix string, allowAbsent bool, parents map[*studioDTOSchema]bool, tags map[string]studioDTOUnionTag) error {
	if parents[schema] {
		return nil
	}
	parents[schema] = true
	defer delete(parents, schema)
	required := make(map[string]bool, len(schema.Required))
	for _, key := range schema.Required {
		required[key] = true
	}
	for key, value := range schema.Properties {
		field, err := g.resolve(value)
		if err != nil {
			return err
		}
		path := prefix + key
		mayOmit := allowAbsent || !required[key]
		if field.Type == "object" && len(field.Properties) > 0 {
			if err := g.studioDTOUnionTags(field, path+".", mayOmit, parents, tags); err != nil {
				return err
			}
		}
		if field.Type != "string" || field.Nullable || len(field.Enum) == 0 {
			continue
		}
		values := make([]string, 0, len(field.Enum))
		for _, choice := range field.Enum {
			if text, ok := choice.(string); ok {
				values = append(values, text)
			}
		}
		if len(values) == len(field.Enum) {
			tags[path] = studioDTOUnionTag{values: values, allowAbsent: mayOmit}
		}
	}
	return nil
}

func studioDTOUnionDiscriminator(variants []studioDTOUnionVariant) string {
	var candidates []string
	for _, variant := range variants {
		if variant.token != "objectToken" {
			continue
		}
		for key := range variant.tags {
			candidates = append(candidates, key)
		}
		break
	}
	sort.Slice(candidates, func(i, j int) bool {
		left, right := candidates[i], candidates[j]
		leftDepth, rightDepth := strings.Count(left, "."), strings.Count(right, ".")
		if leftDepth != rightDepth {
			return leftDepth < rightDepth
		}
		return left < right
	})
	for _, candidate := range candidates {
		seen := make(map[string]bool)
		seenAbsent := false
		unique := true
		for _, variant := range variants {
			if variant.token != "objectToken" {
				continue
			}
			tag, ok := variant.tags[candidate]
			if !ok || (tag.allowAbsent && seenAbsent) {
				unique = false
				break
			}
			seenAbsent = seenAbsent || tag.allowAbsent
			for _, value := range tag.values {
				if seen[value] {
					unique = false
					break
				}
				seen[value] = true
			}
			if !unique {
				break
			}
		}
		if unique {
			return candidate
		}
	}
	return ""
}
