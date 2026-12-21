package studiodto

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"
)

// Nullable preserves the difference between an omitted field, an explicit JSON
// null, and a value. Its zero value is omitted by a field's omitzero JSON tag.
type Nullable[T any] struct {
	present bool
	value   *T
}

// NullableValue constructs a present field containing value.
func NullableValue[T any](value T) Nullable[T] {
	return Nullable[T]{present: true, value: &value}
}

// NullableNull constructs a present field containing JSON null.
func NullableNull[T any]() Nullable[T] {
	return Nullable[T]{present: true}
}

// IsZero reports whether the field is omitted.
func (n Nullable[T]) IsZero() bool {
	return !n.present
}

// IsNull reports whether the field contains an explicit JSON null.
func (n Nullable[T]) IsNull() bool {
	return n.present && n.value == nil
}

// Value returns the value if the field is present and non-null.
func (n Nullable[T]) Value() (T, bool) {
	if n.value != nil {
		return *n.value, true
	}
	var zero T
	return zero, false
}

func (n Nullable[T]) MarshalJSON() ([]byte, error) {
	return json.Marshal(n.value)
}

func (n *Nullable[T]) UnmarshalJSON(data []byte) error {
	var value *T
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	*n = Nullable[T]{present: true, value: value}
	return nil
}

type jsonToken byte

const (
	anyToken    jsonToken = 0
	objectToken jsonToken = '{'
	arrayToken  jsonToken = '['
	stringToken jsonToken = '"'
	numberToken jsonToken = '0'
	boolToken   jsonToken = 't'
	nullToken   jsonToken = 'n'
)

type variantRule struct {
	token        jsonToken
	memberTokens []jsonToken
	arrayFields  []string
	path         []string
	values       []string
	required     []string
	exactFields  bool
	allowAbsent  bool
}

func selectVariant(data []byte, rules []variantRule) (int, error) {
	if !json.Valid(data) {
		return -1, errors.New("studiodto: invalid JSON for a union")
	}
	data = bytes.TrimSpace(data)
	token := leadingToken(data[0])
	var properties map[string]json.RawMessage
	if token == objectToken {
		if err := json.Unmarshal(data, &properties); err != nil {
			return -1, err
		}
	}
	selected := -1
	for index, rule := range rules {
		if !rule.matches(token, properties) {
			continue
		}
		if selected != -1 {
			return -1, errors.New("studiodto: JSON matches multiple union variants")
		}
		selected = index
	}
	if selected == -1 {
		return -1, errors.New("studiodto: JSON does not match any union variant")
	}
	return selected, nil
}

func leadingToken(first byte) jsonToken {
	if first == '-' || (first >= '0' && first <= '9') {
		return numberToken
	}
	if first == 'f' {
		return boolToken
	}
	return jsonToken(first)
}

func (rule variantRule) matches(token jsonToken, properties map[string]json.RawMessage) bool {
	if rule.token != anyToken && token != rule.token {
		return false
	}
	if rule.exactFields && len(properties) != len(rule.required) {
		return false
	}
	if len(rule.memberTokens) != 0 {
		for _, raw := range properties {
			if !slices.Contains(rule.memberTokens, leadingToken(raw[0])) {
				return false
			}
		}
	}
	for _, field := range rule.required {
		if _, exists := properties[field]; !exists {
			return false
		}
	}
	for _, key := range rule.arrayFields {
		if raw := properties[key]; len(raw) == 0 || leadingToken(raw[0]) != arrayToken {
			return false
		}
	}
	return rule.matchesDiscriminator(properties)
}

func (rule variantRule) matchesDiscriminator(properties map[string]json.RawMessage) bool {
	if len(rule.path) == 0 {
		return true
	}
	for _, field := range rule.path[:len(rule.path)-1] {
		raw, exists := properties[field]
		if !exists {
			return rule.allowAbsent
		}
		var nested map[string]json.RawMessage
		if err := json.Unmarshal(raw, &nested); err != nil || nested == nil {
			return false
		}
		properties = nested
	}
	raw, exists := properties[rule.path[len(rule.path)-1]]
	if !exists {
		return rule.allowAbsent
	}
	var value *string
	return json.Unmarshal(raw, &value) == nil && value != nil && slices.Contains(rule.values, *value)
}
