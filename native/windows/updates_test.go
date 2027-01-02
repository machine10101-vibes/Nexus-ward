package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"testing"
)

func TestUpdate(t *testing.T) {
	if len(publicKey()) != ed25519.PublicKeySize {
		t.Fatal("embedded key")
	}
	key, secret, _ := ed25519.GenerateKey(nil)
	dir := t.TempDir()
	binary := []byte("MZ-test-package")
	next := release{Version: build + 1, SHA256: fmt.Sprintf("%x", sha256.Sum256(binary))}
	sign := func() { next.Signature = base64.StdEncoding.EncodeToString(ed25519.Sign(secret, next.message())) }
	fetch := func(name string, _ int64) ([]byte, error) {
		if name == "windows.json" {
			return json.Marshal(next)
		}
		return binary, nil
	}
	if stage(dir, key, fetch) {
		t.Fatal("unsigned release")
	}
	sign()
	if !stage(dir, key, fetch) {
		t.Fatal("new signed release")
	}
	if stage(dir, key, fetch) {
		t.Fatal("duplicate release")
	}
	if r, ok := cached(dir, key); !ok || r.Version != build+1 {
		t.Fatal("invalid cache")
	}
	next.Version++
	sign()
	binary = []byte("MZ-incomplete")
	if stage(dir, key, fetch) {
		t.Fatal("bad download")
	}
	if r, ok := cached(dir, key); !ok || r.Version != build+1 {
		t.Fatal("lost good version")
	}
	next.Version = build
	sign()
	if next.valid(key) {
		t.Fatal("rollback")
	}
}
