#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"; rm -f resource_windows_amd64.syso' EXIT
go mod download
rsrc -arch amd64 -manifest app.manifest -ico ../../public/brand/nexus-ward.ico -o resource_windows_amd64.syso
# The game needs no clipboard permissions. Restrict native DLL lookup to System32
# and use WebView2's embedded loader when it is absent there.
dep=$(go list -m -f '{{.Dir}}' github.com/jchv/go-webview2)
node - "$dep" "$tmp" <<'JS'
const fs=require("node:fs"),path=require("node:path")
const [dep,tmp]=process.argv.slice(2)
const Replace={}
for (const [file,old,value] of [
 ["webview.go","chromium.SetPermission(edge.CoreWebView2PermissionKindClipboardRead, edge.CoreWebView2PermissionStateAllow)","chromium.SetGlobalPermission(edge.CoreWebView2PermissionStateDeny)"],
 ["webviewloader/module.go",'windows.NewLazyDLL("WebView2Loader")','windows.NewLazySystemDLL("WebView2Loader.dll")']
]) {
 const src=path.join(dep,file), dest=path.join(tmp,path.basename(file)), content=fs.readFileSync(src,'utf8')
 if (!content.includes(old)) throw Error("Review updated WebView2 dependency")
 fs.writeFileSync(dest,content.replace(old,value)); Replace[src]=dest
}
fs.writeFileSync(path.join(tmp,"overlay.json"),JSON.stringify({Replace}))
JS
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -overlay="$tmp/overlay.json" -trimpath -buildvcs=false -ldflags="-s -w -H windowsgui" -o ../../public/downloads/Nexus-Ward.exe .
