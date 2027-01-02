package online.nexusward.game;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String HOME = "https://machine10101-vibes.github.io/Nexus-ward/";
    private WebView web;
    private TextView status;
    private boolean ready, checking, prompted, awaitingPermission;
    private final int navy = Color.rgb(0,1,29);

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout layout = new FrameLayout(this);
        layout.setBackgroundColor(navy);
        if (Build.VERSION.SDK_INT >= 35) {
            layout.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return insets;
            });
        }
        web = new WebView(this);
        web.setBackgroundColor(navy);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return !request.getUrl().toString().startsWith(HOME);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame()) failed();
            }
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest req, WebResourceResponse response) {
                if (req.isForMainFrame()) failed();
            }
            @Override public void onPageFinished(WebView v,String url) {
                if (url.startsWith(HOME)) checkReady();
            }
        });
        status = new TextView(this);
        status.setTextColor(Color.rgb(140,250,219));
        status.setTextSize(19);
        status.setGravity(Gravity.CENTER);
        status.setBackgroundColor(navy);
        status.setOnClickListener(v -> openGame());
        layout.addView(web);
        layout.addView(status);
        setContentView(layout);
        openGame();
    }

    private void openGame() {
        ready = false;
        status.setVisibility(View.VISIBLE);
        status.setText("NEXUS WARD\n\nConnecting…");
        status.setEnabled(false);
        web.loadUrl(HOME+"?client=android&start="+System.currentTimeMillis());
        web.removeCallbacks(timeout);
        web.postDelayed(timeout, 30000);
    }

    private final Runnable timeout = () -> { if (!ready) failed(); };

    private void checkReady() {
        if (isDestroyed() || ready || status.isEnabled()) return;
        web.evaluateJavascript("!!(document.querySelector('.flight-cover') || document.querySelector('canvas'))", result -> {
            if (isDestroyed()) return;
            if ("true".equals(result)) {
                ready = true;
                web.removeCallbacks(timeout);
                status.setVisibility(View.GONE);
                checkUpdate();
            } else web.postDelayed(this::checkReady, 300);
        });
    }

    private void failed() {
        ready = false;
        status.setText("NEXUS WARD\n\nCould not connect. Check your internet.\nTap to retry");
        status.setEnabled(true);
        status.setVisibility(View.VISIBLE);
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        if (awaitingPermission) {
            awaitingPermission = false;
            if (getPackageManager().canRequestPackageInstalls()) install();
        } else if (ready) checkUpdate();
    }

    @Override protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override protected void onDestroy() {
        web.removeCallbacks(timeout);
        web.destroy();
        super.onDestroy();
    }

    private byte[] get(String file, int limit) throws Exception {
        HttpsURLConnection c = (HttpsURLConnection)new URL(HOME+"downloads/"+file+"?t="+System.currentTimeMillis()).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(8000);
        c.setReadTimeout(20000);
        try {
            if (c.getResponseCode()!=200) throw new IOException("Unavailable");
            try (InputStream in=c.getInputStream(); ByteArrayOutputStream bytes=new ByteArrayOutputStream()) {
                byte[] buf=new byte[8192];
                int n;
                while ((n=in.read(buf))>0) {
                    if (bytes.size()+n>limit) throw new IOException("Size limit");
                    bytes.write(buf,0,n);
                }
                return bytes.toByteArray();
            }
        } finally { c.disconnect(); }
    }

    private void checkUpdate() {
        if (checking || prompted) return;
        checking=true;
        new Thread(() -> {
            boolean verified=false;
            try {
                JSONObject info=new JSONObject(new String(get("android.json",4096),"UTF-8"));
                PackageManager pm=getPackageManager();
                PackageInfo installed=pm.getPackageInfo(getPackageName(),PackageManager.GET_SIGNING_CERTIFICATES);
                long version=info.getLong("version");
                if (version<=installed.getLongVersionCode()) return;
                byte[] bytes=get("Nexus-Ward.apk", 16*1024*1024);
                StringBuilder hash=new StringBuilder();
                for (byte b:MessageDigest.getInstance("SHA-256").digest(bytes)) hash.append(String.format(Locale.ROOT,"%02x",b & 255));
                if (!hash.toString().equals(info.getString("sha256"))) return;
                File tmp=new File(getCacheDir(),"pending.apk");
                try (FileOutputStream out=new FileOutputStream(tmp)) {out.write(bytes);}
                PackageInfo update=pm.getPackageArchiveInfo(tmp.getPath(),PackageManager.GET_SIGNING_CERTIFICATES);
                if (update==null || !getPackageName().equals(update.packageName) || update.getLongVersionCode()!=version ||
                    update.signingInfo==null || installed.signingInfo==null ||
                    !Arrays.equals(installed.signingInfo.getApkContentsSigners(),update.signingInfo.getApkContentsSigners())) return;
                verified=tmp.renameTo(new File(getCacheDir(),"Nexus-Ward.apk"));
            } catch (Exception unavailable) {
                // A missing release or a transient connection must not interrupt play.
            } finally {
                final boolean show=verified;
                runOnUiThread(() -> {
                    checking=false;
                    if (show && !isFinishing() && !isDestroyed() && hasWindowFocus()) offerInstall();
                });
            }
        },"NexusWardUpdate").start();
    }

    private void offerInstall() {
        web.evaluateJavascript("!!document.querySelector('.flight-cover')", result -> {
            if (isDestroyed() || isFinishing() || !hasWindowFocus()) return;
            if (!"true".equals(result)) {
                web.postDelayed(this::offerInstall,15000);
                return;
            }
            prompted=true;
            new AlertDialog.Builder(this).setTitle("Nexus Ward update ready")
                .setMessage("The new Android app has downloaded. Install it now or continue playing.")
                .setPositiveButton("Install",(dialog,which)->install()).setNegativeButton("Later",null).show();
        });
    }

    private void install() {
        try {
            if (!getPackageManager().canRequestPackageInstalls()) {
                awaitingPermission=true;
                startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));
                return;
            }
            startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(UpdateFile.URI, UpdateFile.TYPE)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (RuntimeException e) {
            awaitingPermission=false;
            Toast.makeText(this,"Installer unavailable. Download the APK from the Nexus Ward website.",Toast.LENGTH_LONG).show();
        }
    }
}
