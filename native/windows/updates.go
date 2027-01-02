package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/x509"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const home = "https://machine10101-vibes.github.io/Nexus-ward/"
const build = 1
const maxDownload = 32 << 20

//go:embed release.pub
var keyBytes []byte

type release struct {
	Version   int
	SHA256    string
	Signature string
}

func (r release) message() []byte {
	return []byte(fmt.Sprintf("NexusWard/Windows/amd64/%d/%s", r.Version, r.SHA256))
}

func (r release) valid(key ed25519.PublicKey) bool {
	hash, err := hex.DecodeString(r.SHA256)
	if err != nil || len(hash) != 32 || r.Version <= build {
		return false
	}
	sig, err := base64.StdEncoding.DecodeString(r.Signature)
	return err == nil && ed25519.Verify(key, r.message(), sig)
}

func publicKey() ed25519.PublicKey {
	p, _ := pem.Decode(keyBytes)
	k, err := x509.ParsePKIXPublicKey(p.Bytes)
	if err != nil {
		panic(err)
	}
	return k.(ed25519.PublicKey)
}
func (r release) path(dir string) string {
	return filepath.Join(dir, fmt.Sprintf("NexusWard-%d.exe", r.Version))
}
func (r release) matches(data []byte) bool {
	return len(data) > 2 && len(data) <= maxDownload && string(data[:2]) == "MZ" && fmt.Sprintf("%x", sha256.Sum256(data)) == r.SHA256
}

func cached(dir string, key ed25519.PublicKey) (release, bool) {
	var r release
	raw, err := os.ReadFile(filepath.Join(dir, "release.json"))
	if err != nil || json.Unmarshal(raw, &r) != nil || !r.valid(key) {
		return release{}, false
	}
	binary, err := os.ReadFile(r.path(dir))
	return r, err == nil && r.matches(binary)
}

func atomicWrite(dir, name string, b []byte) error {
	f, err := os.CreateTemp(dir, ".pending-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(b)
	closed := f.Close()
	if err != nil {
		return err
	}
	if closed != nil {
		return closed
	}
	return os.Rename(f.Name(), name)
}

// Publish the marker last. An interrupted update cannot replace a working build.
func stage(dir string, key ed25519.PublicKey, fetch func(string, int64) ([]byte, error)) bool {
	var next release
	raw, err := fetch("windows.json", 4096)
	if err != nil || json.Unmarshal(raw, &next) != nil || !next.valid(key) {
		return false
	}
	if r, ok := cached(dir, key); ok && r.Version >= next.Version {
		return false
	}
	body, err := fetch("Nexus-Ward.exe", maxDownload)
	if err != nil || !next.matches(body) {
		return false
	}
	if atomicWrite(dir, next.path(dir), body) != nil {
		return false
	}
	return atomicWrite(dir, filepath.Join(dir, "release.json"), raw) == nil
}

func fetch(name string, limit int64) ([]byte, error) {
	client := http.Client{Timeout: 40 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	url := home + "downloads/" + name + fmt.Sprintf("?t=%d", time.Now().Unix())
	resp, err := client.Get(url)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("status %d", resp.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if int64(len(data)) > limit {
		return nil, fmt.Errorf("file too large")
	}
	return data, err
}
