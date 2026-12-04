package studiodto

import (
	"encoding/json"
	"testing"
)

func TestNullableRoundTrip(t *testing.T) {
	type document struct {
		Count Nullable[int] `json:"count,omitzero"`
	}
	cases := []struct {
		wire  string
		count Nullable[int]
	}{
		{wire: `{}`},
		{wire: `{"count":null}`, count: NullableNull[int]()},
		{wire: `{"count":0}`, count: NullableValue(0)},
		{wire: `{"count":5}`, count: NullableValue(5)},
	}
	for _, tt := range cases {
		t.Run(tt.wire, func(t *testing.T) {
			encoded, err := json.Marshal(document{Count: tt.count})
			if err != nil || string(encoded) != tt.wire {
				t.Fatalf("marshal got %s, %v; want %s", encoded, err, tt.wire)
			}
			var decoded document
			if err := json.Unmarshal([]byte(tt.wire), &decoded); err != nil {
				t.Fatal(err)
			}
			wantValue, wantOK := tt.count.Value()
			value, ok := decoded.Count.Value()
			if value != wantValue || ok != wantOK || decoded.Count.IsZero() != tt.count.IsZero() ||
				decoded.Count.IsNull() != tt.count.IsNull() {
				t.Fatalf("nullable fields differ after round trip of %s", tt.wire)
			}
		})
	}
}

func TestNullableDecodeErrorPreservesValue(t *testing.T) {
	n := NullableValue(7)
	if err := json.Unmarshal([]byte(`"bad"`), &n); err == nil {
		t.Fatal("expected a decoding error")
	}
	if value, ok := n.Value(); !ok || value != 7 {
		t.Fatal("decoding error changed the previous value")
	}
}

func TestSelectVariant(t *testing.T) {
	rules := []variantRule{
		{token: objectToken, required: []string{"target"}, path: []string{"target", "kind"}, values: []string{"edge"}},
		{token: objectToken, required: []string{"frame"}, path: []string{"target", "kind"}, values: []string{"body"}, allowAbsent: true},
		{token: numberToken},
		{token: boolToken},
		{token: nullToken},
	}
	cases := []struct {
		wire string
		want int
	}{
		{wire: `{"target":{"kind":"edge"}}`, want: 0},
		{wire: `{"target":{"kind":"body"},"frame":0}`, want: 1},
		{wire: `{"frame":0}`, want: 1},
		{wire: `{"target":{},"frame":0}`, want: 1},
		{wire: " \n-1.25", want: 2},
		{wire: `false`, want: 3},
		{wire: `null`, want: 4},
		{wire: `{"target":{"kind":"body"}}`, want: -1},
		{wire: `{"target":{"kind":null},"frame":0}`, want: -1},
		{wire: `{"target":null,"frame":0}`, want: -1},
		{wire: `{"target":{"kind":"unknown"},"frame":0}`, want: -1},
		{wire: `{}`, want: -1},
		{wire: `[]`, want: -1},
		{wire: `{"target"`, want: -1},
	}
	for _, tt := range cases {
		t.Run(tt.wire, func(t *testing.T) {
			got, err := selectVariant([]byte(tt.wire), rules)
			if got != tt.want || (err != nil) != (tt.want == -1) {
				t.Fatalf("selectVariant got %d, %v; want %d", got, err, tt.want)
			}
		})
	}
}

func TestSelectVariantRejectsAmbiguousShapes(t *testing.T) {
	rules := []variantRule{
		{token: objectToken, required: []string{"markerId"}},
		{token: objectToken, required: []string{"sceneId", "frame"}},
	}
	if _, err := selectVariant([]byte(`{"markerId":"a","sceneId":"b","frame":0}`), rules); err == nil {
		t.Fatal("expected a decoding error for an ambiguous object")
	}
}
