package main

import (
	"fmt"
	webview "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
	"unsafe"
)

func alert(text string) {
	title, _ := windows.UTF16PtrFromString("Nexus Ward")
	msg, _ := windows.UTF16PtrFromString(text)
	windows.NewLazySystemDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(msg)), uintptr(unsafe.Pointer(title)), 0x30)
}
func main() {
	runtime.LockOSThread()
	dir, err := os.UserCacheDir()
	if err != nil {
		alert("Cannot open the local player profile.")
		return
	}
	dir = filepath.Join(dir, "NexusWard")
	if os.MkdirAll(dir, 0700) != nil {
		alert("Cannot create the local player profile.")
		return
	}
	key := publicKey()
	if r, ok := cached(dir, key); ok {
		if exec.Command(r.path(dir)).Start() == nil {
			return
		}
	}
	go stage(dir, key, fetch)
	if v, err := webviewloader.GetInstalledVersion(); v == "" || err != nil {
		alert("Install the Microsoft Edge WebView2 Runtime, then reopen Nexus Ward. The browser edition will open now.")
		url, _ := windows.UTF16PtrFromString(home)
		windows.ShellExecute(0, nil, url, nil, nil, 1)
		return
	}
	app := webview.NewWithOptions(webview.WebViewOptions{DataPath: filepath.Join(dir, "Profile"), AutoFocus: true, WindowOptions: webview.WindowOptions{Title: "Nexus Ward", Width: 1366, Height: 800, Center: true, IconId: 2}})
	if app == nil {
		alert("Could not start Nexus Ward. Check your WebView2 installation.")
		return
	}
	defer app.Destroy()
	app.SetSize(740, 430, webview.HintMin)
	app.Navigate(fmt.Sprintf("%s?client=windows&start=%d", home, time.Now().UnixMilli()))
	app.Run()
}
