package com.nexus.core;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.GeolocationPermissions;
import android.webkit.WebChromeClient;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private boolean isAudioInterruptionReceiverRegistered = false;
    private boolean isDirectReplyReceiverRegistered = false;
    private static volatile boolean isAudioActive = false;
    private static final int REQUEST_LOCATION_PERMISSIONS = 101;
    private static final int REQUEST_NOTIFICATION_PERMISSIONS = 102;
    private static final int REQUEST_CAMERA_PERMISSION = 103;
    private PermissionRequest pendingWebPermissionRequest = null;

    private final BroadcastReceiver directReplyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !NexusBubbleHelper.ACTION_DIRECT_REPLY.equals(intent.getAction())) return;
            final String rawJson = intent.getStringExtra("replyPayloadJson");
            if (rawJson == null || rawJson.trim().isEmpty()) return;

            // Validate JSON before forwarding to WebView and clear queued duplicate
            final String safeJson;
            try {
                safeJson = new JSONObject(rawJson).toString();
                NexusBubbleHelper.consumePendingDirectRepliesJson(MainActivity.this);
            } catch (Exception e) {
                return;
            }

            runOnUiThread(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "(function(p){try{window.dispatchEvent(new CustomEvent('nexus_native_direct_reply',{detail:p}));}catch(e){}})(" + safeJson + ");",
                        null
                    );
                }
            });
        }
    };

    private final BroadcastReceiver audioInterruptionReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            final String action = intent.getAction();

            runOnUiThread(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    if ("com.nexus.core.AUDIO_INTERRUPTION_PAUSE".equals(action)) {
                        bridge.getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('nexus_native_audio_interruption', { detail: { action: 'pause' } }));",
                            null
                        );
                    } else if ("com.nexus.core.AUDIO_INTERRUPTION_RESUME".equals(action)) {
                        isAudioActive = true;
                        bridge.getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('nexus_native_audio_interruption', { detail: { action: 'resume' } }));",
                            null
                        );
                    } else if ("com.nexus.core.AUDIO_CONTROL_NEXT".equals(action)) {
                        bridge.getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('nexus_native_audio_interruption', { detail: { action: 'next' } }));",
                            null
                        );
                    } else if ("com.nexus.core.AUDIO_CONTROL_PREVIOUS".equals(action)) {
                        bridge.getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('nexus_native_audio_interruption', { detail: { action: 'previous' } }));",
                            null
                        );
                    } else if ("com.nexus.core.AUDIO_CONTROL_SEEK".equals(action)) {
                        long posMs = intent.getLongExtra("position_ms", 0L);
                        bridge.getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('nexus_native_audio_interruption', { detail: { action: 'seek', positionMs: " + posMs + " } }));",
                            null
                        );
                    } else if ("com.nexus.core.AUDIO_CONTROL_STOP".equals(action)) {
                        isAudioActive = false;
                        bridge.getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('nexus_native_audio_interruption', { detail: { action: 'stop' } }));",
                            null
                        );
                    }
                }
            });
        }
    };

    public class NativeAudioBridge {
        @JavascriptInterface
        public void setAudioActive(boolean active) {
            isAudioActive = active;
        }

        @JavascriptInterface
        public void startForegroundAudio(String title, String artist, String genre) {
            startForegroundAudioWithArtwork(title, artist, genre, null);
        }

        @JavascriptInterface
        public void startForegroundAudioWithArtwork(String title, String artist, String genre, String artworkUrl) {
            try {
                isAudioActive = true;
                Intent serviceIntent = new Intent(MainActivity.this, BackgroundAudioService.class);
                serviceIntent.setAction(BackgroundAudioService.ACTION_START);
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_TRACK_TITLE, title);
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_ARTIST, artist);
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_GENRE, genre);
                if (artworkUrl != null && !artworkUrl.trim().isEmpty()) {
                    serviceIntent.putExtra(BackgroundAudioService.EXTRA_ARTWORK_URL, artworkUrl.trim());
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        startForegroundService(serviceIntent);
                    } catch (Exception ex) {
                        startService(serviceIntent);
                    }
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void updateMetadata(String title, String artist) {
            updateMetadataWithArtwork(title, artist, null, null);
        }

        @JavascriptInterface
        public void updateMetadataWithArtwork(String title, String artist, String genre, String artworkUrl) {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, BackgroundAudioService.class);
                serviceIntent.setAction(BackgroundAudioService.ACTION_UPDATE);
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_TRACK_TITLE, title);
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_ARTIST, artist);
                if (genre != null && !genre.trim().isEmpty()) {
                    serviceIntent.putExtra(BackgroundAudioService.EXTRA_GENRE, genre.trim());
                }
                if (artworkUrl != null && !artworkUrl.trim().isEmpty()) {
                    serviceIntent.putExtra(BackgroundAudioService.EXTRA_ARTWORK_URL, artworkUrl.trim());
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    try {
                        startForegroundService(serviceIntent);
                    } catch (Exception ex) {
                        startService(serviceIntent);
                    }
                } else {
                    startService(serviceIntent);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void updatePlaybackPosition(long positionMs, long durationMs) {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, BackgroundAudioService.class);
                serviceIntent.setAction(BackgroundAudioService.ACTION_UPDATE_POSITION);
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_POSITION_MS, Math.max(0L, positionMs));
                serviceIntent.putExtra(BackgroundAudioService.EXTRA_DURATION_MS, durationMs);
                startService(serviceIntent);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void pauseForegroundAudio() {
            try {
                Intent serviceIntent = new Intent(MainActivity.this, BackgroundAudioService.class);
                serviceIntent.setAction(BackgroundAudioService.ACTION_PAUSE);
                startService(serviceIntent);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void stopForegroundAudio() {
            try {
                isAudioActive = false;
                Intent serviceIntent = new Intent(MainActivity.this, BackgroundAudioService.class);
                serviceIntent.setAction(BackgroundAudioService.ACTION_STOP);
                startService(serviceIntent);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void requestBatteryExemption() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName())) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        startActivity(intent);
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void handleUnhandledBackPress() {
            runOnUiThread(() -> handleRootBackFallback());
        }
    }

    public class NativeCameraBridge {
        @JavascriptInterface
        public boolean hasCameraPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestCameraPermission() {
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                        == PackageManager.PERMISSION_GRANTED) {
                    dispatchCameraPermissionEvent(true);
                } else {
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQUEST_CAMERA_PERMISSION);
                }
            });
        }
    }

    public class NativeChatBubbleBridge {
        @JavascriptInterface
        public String getBubbleStatusJson() {
            return NexusBubbleHelper.getBubbleStatusJson(MainActivity.this);
        }

        @JavascriptInterface
        public boolean openBubbleSettings() {
            return NexusBubbleHelper.openBubbleSettings(MainActivity.this);
        }

        @JavascriptInterface
        public boolean openChannelSettings() {
            return NexusBubbleHelper.openChannelSettings(MainActivity.this);
        }

        @JavascriptInterface
        public boolean triggerTestBubble(String senderName, String messageText, String workspaceType) {
            NexusBubbleHelper.ThreadMessagePayload payload = new NexusBubbleHelper.ThreadMessagePayload();
            payload.senderId = "nexus_test_bubble";
            payload.threadId = "nexus_test_bubble";
            payload.senderName = NexusBubbleHelper.safeClamp(
                senderName != null && !senderName.trim().isEmpty() ? senderName : "Nexus Dispatch",
                60
            );
            payload.previewText = NexusBubbleHelper.safeClamp(
                messageText != null && !messageText.trim().isEmpty()
                    ? messageText
                    : "Floating chat bubble active. Tap to reply or expand into Inbox.",
                200
            );
            payload.workspaceType = NexusBubbleHelper.safeClamp(
                workspaceType != null && !workspaceType.trim().isEmpty() ? workspaceType : "personal",
                32
            );
            payload.recipientWorkspaceType = payload.workspaceType;
            payload.timestamp = System.currentTimeMillis();
            return NexusBubbleHelper.postBubbleMessageNotification(MainActivity.this, payload, true);
        }

        @JavascriptInterface
        public void clearThreadBubble(String threadId) {
            NexusBubbleHelper.cancelThreadBubble(MainActivity.this, threadId);
        }

        @JavascriptInterface
        public void setBubblesEnabledPref(boolean enabled) {
            NexusBubbleHelper.setBubblesEnabledPref(MainActivity.this, enabled);
        }

        @JavascriptInterface
        public boolean isBubblesEnabledPref() {
            return NexusBubbleHelper.isBubblesEnabledPref(MainActivity.this);
        }

        @JavascriptInterface
        public String consumePendingDirectRepliesJson() {
            return NexusBubbleHelper.consumePendingDirectRepliesJson(MainActivity.this);
        }
    }

    private void dispatchNativeChatDeeplink(Intent intent) {
        final JSONObject payload = NexusBubbleHelper.extractThreadPayloadJson(intent);
        if (payload == null) return;
        final String safeJson = payload.toString();

        runOnUiThread(() -> {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript(
                    "(function(d){try{window.__NEXUS_PENDING_NATIVE_CHAT_DEEPLINK=d;window.dispatchEvent(new CustomEvent('nexus_native_chat_deeplink',{detail:d}));}catch(e){}})(" + safeJson + ");",
                    null
                );
            }
        });
    }

    private void dispatchCameraPermissionEvent(boolean granted) {
        runOnUiThread(() -> {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('nexus_native_camera_permission', { detail: { granted: "
                        + (granted ? "true" : "false")
                        + " } }));",
                    null
                );
            }
        });
    }

    private void handleRootBackFallback() {
        if (isAudioActive) {
            moveTaskToBack(true);
        } else {
            MainActivity.super.finish();
        }
    }

    private void dispatchBackToWebView() {
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.evaluateJavascript(
                "(function(){try{return typeof window.__nexusDispatchNativeBack==='function' ? Boolean(window.__nexusDispatchNativeBack()) : false;}catch(e){return false;}})();",
                result -> {
                    boolean handledByJs = "true".equals(result);
                    if (!handledByJs) {
                        runOnUiThread(this::handleRootBackFallback);
                    }
                }
            );
        } else {
            handleRootBackFallback();
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBars();

        // Configure CookieManager to accept third-party cookies for embedded players like Bandcamp
        try {
            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            if (this.bridge != null && this.bridge.getWebView() != null) {
                cookieManager.setAcceptThirdPartyCookies(this.bridge.getWebView(), true);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        // Configure WebView settings to enable persistent background audio, Web Audio, and media playback
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                WebView webView = this.bridge.getWebView();
                WebSettings settings = webView.getSettings();
                if (settings != null) {
                    settings.setDomStorageEnabled(true);
                    settings.setJavaScriptEnabled(true);
                    settings.setAllowFileAccess(true);
                    settings.setAllowContentAccess(true);
                    settings.setDatabaseEnabled(true);
                    settings.setGeolocationEnabled(true);
                    // Crucial: allow media playback without requiring direct user gesture per track transition
                    settings.setMediaPlaybackRequiresUserGesture(false);
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
                    }
                }

                // Grant Geolocation permissions, handle WebRTC/Camera permission requests on-demand, and handle HTML file chooser intents
                webView.setWebChromeClient(new WebChromeClient() {
                    @Override
                    public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                        callback.invoke(origin, true, false);
                    }

                    @Override
                    public void onPermissionRequest(final PermissionRequest request) {
                        if (request == null) return;
                        runOnUiThread(() -> {
                            String[] resources = request.getResources();
                            boolean needsCamera = false;
                            if (resources != null) {
                                for (String res : resources) {
                                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(res)) {
                                        needsCamera = true;
                                        break;
                                    }
                                }
                            }

                            if (needsCamera) {
                                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                                        == PackageManager.PERMISSION_GRANTED) {
                                    request.grant(resources);
                                } else {
                                    if (pendingWebPermissionRequest != null) {
                                        try {
                                            pendingWebPermissionRequest.deny();
                                        } catch (Exception ignored) {}
                                    }
                                    pendingWebPermissionRequest = request;
                                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQUEST_CAMERA_PERMISSION);
                                }
                            } else {
                                request.grant(resources);
                            }
                        });
                    }

                    @Override
                    public void onPermissionRequestCanceled(PermissionRequest request) {
                        if (pendingWebPermissionRequest != null && pendingWebPermissionRequest == request) {
                            pendingWebPermissionRequest = null;
                        }
                    }

                    @Override
                    public boolean onShowFileChooser(WebView webView, android.webkit.ValueCallback<android.net.Uri[]> filePathCallback, WebChromeClient.FileChooserParams fileChooserParams) {
                        if (uploadMessage != null) {
                            uploadMessage.onReceiveValue(null);
                            uploadMessage = null;
                        }
                        uploadMessage = filePathCallback;

                        try {
                            Intent intent = fileChooserParams.createIntent();
                            startActivityForResult(intent, REQUEST_CODE_FILE_CHOOSER);
                        } catch (Exception e) {
                            uploadMessage = null;
                            return false;
                        }
                        return true;
                    }
                });

                // Register native audio, camera, and Android Chat Bubbles bridges into JavaScript
                webView.addJavascriptInterface(new NativeAudioBridge(), "NexusNativeAudio");
                webView.addJavascriptInterface(new NativeCameraBridge(), "NexusNativeCamera");
                webView.addJavascriptInterface(new NativeChatBubbleBridge(), "NexusNativeChatBubble");
            }
        } catch (Exception e) {
            e.printStackTrace();
        }

        // Ensure Android 11+ Conversation Bubbles channel is registered for system settings & FCM
        NexusBubbleHelper.ensureBubblesChannel(this);

        // Do NOT request runtime permissions on app startup; permissions are requested only on user gesture.

        // Support for Android 13+ (API 33+) Predictive Back / OnBackPressedDispatcher:
        // Always let JS registerBackHandler stack (modals, drawers, lightboxes, SongWorkspace) run FIRST,
        // and only fall back to moveTaskToBack(true) / finish() when JS reports no handler consumed the press.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                dispatchBackToWebView();
            }
        });

        // Register interruption & control receivers for headset disconnect, audio focus & media notifications
        IntentFilter filter = new IntentFilter();
        filter.addAction("com.nexus.core.AUDIO_INTERRUPTION_PAUSE");
        filter.addAction("com.nexus.core.AUDIO_INTERRUPTION_RESUME");
        filter.addAction("com.nexus.core.AUDIO_CONTROL_NEXT");
        filter.addAction("com.nexus.core.AUDIO_CONTROL_PREVIOUS");
        filter.addAction("com.nexus.core.AUDIO_CONTROL_SEEK");
        filter.addAction("com.nexus.core.AUDIO_CONTROL_STOP");
        ContextCompat.registerReceiver(this, audioInterruptionReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
        isAudioInterruptionReceiverRegistered = true;

        // Register receiver for live inline Direct Reply broadcasts from NexusDirectReplyReceiver
        IntentFilter replyFilter = new IntentFilter(NexusBubbleHelper.ACTION_DIRECT_REPLY);
        ContextCompat.registerReceiver(this, directReplyReceiver, replyFilter, ContextCompat.RECEIVER_NOT_EXPORTED);
        isDirectReplyReceiverRegistered = true;

        // Forward initial launch intent if opened from a notification or Bubble Expand handoff
        final Intent launchIntent = getIntent();
        if (launchIntent != null && bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().postDelayed(() -> dispatchNativeChatDeeplink(launchIntent), 450);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchNativeChatDeeplink(intent);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_CAMERA_PERMISSION) {
            boolean granted = grantResults != null
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;

            if (pendingWebPermissionRequest != null) {
                PermissionRequest req = pendingWebPermissionRequest;
                pendingWebPermissionRequest = null;
                runOnUiThread(() -> {
                    try {
                        if (granted) {
                            req.grant(req.getResources());
                        } else {
                            req.deny();
                        }
                    } catch (Exception ignored) {}
                });
            }
            dispatchCameraPermissionEvent(granted);
        }
    }

    @Override
    public void onBackPressed() {
        dispatchBackToWebView();
    }

    private void keepWebViewAudioAlive() {
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                final WebView webView = this.bridge.getWebView();
                webView.onResume();
                webView.resumeTimers();
                webView.dispatchWindowVisibilityChanged(android.view.View.VISIBLE);

                // Re-assert visibility after WindowManager completes background transition
                webView.postDelayed(() -> {
                    if (isAudioActive) {
                        try {
                            webView.onResume();
                            webView.resumeTimers();
                            webView.dispatchWindowVisibilityChanged(android.view.View.VISIBLE);
                        } catch (Exception ignored) {}
                    }
                }, 150);

                webView.postDelayed(() -> {
                    if (isAudioActive) {
                        try {
                            webView.onResume();
                            webView.resumeTimers();
                            webView.dispatchWindowVisibilityChanged(android.view.View.VISIBLE);
                        } catch (Exception ignored) {}
                    }
                }, 500);
            }
        } catch (Exception ignored) {}
    }

    private void configureSystemBars() {
        try {
            Window window = getWindow();
            if (window == null) return;

            final int obsidianColor = Color.parseColor("#090A0F");
            window.clearFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);

            // Keep WebView safely below the status bar and above the navigation bar (no top nav overlap)
            WindowCompat.setDecorFitsSystemWindows(window, true);
            window.setStatusBarColor(obsidianColor);
            window.setNavigationBarColor(obsidianColor);

            View decorView = window.getDecorView();
            decorView.setBackgroundColor(obsidianColor);

            // Android 15 (API 35+) edge-to-edge fallback: pad content container by system bar insets
            // so the #090A0F status bar remains visible and never overlaps the top app header
            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                contentView.setBackgroundColor(obsidianColor);
                if (Build.VERSION.SDK_INT >= 35) {
                    ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                        Insets bars = windowInsets.getInsets(
                            WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                        );
                        v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                        return WindowInsetsCompat.CONSUMED;
                    });
                    ViewCompat.requestApplyInsets(contentView);
                }
            }

            WindowInsetsControllerCompat windowInsetsController = WindowCompat.getInsetsController(window, decorView);
            if (windowInsetsController != null) {
                windowInsetsController.show(
                    WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.navigationBars()
                );
                // Light status bar = false => white icons/clock on #090A0F dark obsidian background
                windowInsetsController.setAppearanceLightStatusBars(false);
                windowInsetsController.setAppearanceLightNavigationBars(false);
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            configureSystemBars();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        configureSystemBars();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().onResume();
            this.bridge.getWebView().resumeTimers();
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        if (isAudioActive) {
            keepWebViewAudioAlive();
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        if (isAudioActive) {
            keepWebViewAudioAlive();
        }
    }

    @Override
    public void finish() {
        if (isAudioActive) {
            moveTaskToBack(true);
            return;
        }
        super.finish();
    }

    private android.webkit.ValueCallback<android.net.Uri[]> uploadMessage;
    private static final int REQUEST_CODE_FILE_CHOOSER = 1001;

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent intent) {
        if (requestCode == REQUEST_CODE_FILE_CHOOSER) {
            if (uploadMessage == null) {
                super.onActivityResult(requestCode, resultCode, intent);
                return;
            }
            android.net.Uri[] results = null;
            if (resultCode == RESULT_OK && intent != null) {
                String dataString = intent.getDataString();
                if (dataString != null) {
                    results = new android.net.Uri[]{android.net.Uri.parse(dataString)};
                } else if (intent.getClipData() != null) {
                    int count = intent.getClipData().getItemCount();
                    results = new android.net.Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = intent.getClipData().getItemAt(i).getUri();
                    }
                }
            }
            uploadMessage.onReceiveValue(results);
            uploadMessage = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, intent);
    }

    @Override
    public void onDestroy() {
        if (pendingWebPermissionRequest != null) {
            try {
                pendingWebPermissionRequest.deny();
            } catch (Exception ignored) {}
            pendingWebPermissionRequest = null;
        }
        if (isAudioInterruptionReceiverRegistered) {
            try {
                unregisterReceiver(audioInterruptionReceiver);
                isAudioInterruptionReceiverRegistered = false;
            } catch (Exception ignored) {}
        }
        if (isDirectReplyReceiverRegistered) {
            try {
                unregisterReceiver(directReplyReceiver);
                isDirectReplyReceiverRegistered = false;
            } catch (Exception ignored) {}
        }
        super.onDestroy();
    }
}
