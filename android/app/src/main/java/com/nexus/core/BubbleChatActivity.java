package com.nexus.core;

import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

/**
 * Embedded Capacitor BridgeActivity hosted inside Android 11+ Conversation Bubbles.
 * Loads the Nexus thread route (?bubbleMode=1&chatWith=...&workspaceType=...&bandId=...&promoterId=...)
 * from the trusted local Capacitor origin and provides an Expand handoff to MainActivity.
 */
public class BubbleChatActivity extends BridgeActivity {
    private String currentChatWith = "";
    private String currentThreadId = "";
    private String currentGroupId = "";
    private String currentGroupName = "";
    private String currentSenderName = "Direct Signal";
    private String currentSenderAvatar = "";
    private String currentWorkspaceType = "personal";
    private String currentBandId = "";
    private String currentPromoterId = "";
    private String currentRecipientWorkspaceType = "personal";
    private String currentRecipientEntityId = "";
    private TextView headerTitleView = null;
    private TextView headerSubtitleView = null;

    public class BubbleWindowBridge {
        @JavascriptInterface
        public boolean expandToMainApp(String payloadJson) {
            runOnUiThread(() -> expandToMainActivity(payloadJson));
            return true;
        }

        @JavascriptInterface
        public void closeBubble() {
            runOnUiThread(BubbleChatActivity.this::finish);
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        captureIntentExtras(getIntent());
        attachCompactBubbleHeader();
        configureBubbleWebView();
        loadCurrentBubbleRoute();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureIntentExtras(intent);
        updateHeaderLabels();
        dispatchDeeplinkToBubbleWebView(intent);
    }

    private void captureIntentExtras(Intent intent) {
        if (intent == null) return;
        currentGroupId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_GROUP_ID));
        currentGroupName = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_GROUP_NAME));
        currentThreadId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_THREAD_ID));
        String senderId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_SENDER_ID));
        String chatWith = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_CHAT_WITH));

        currentChatWith = !currentGroupId.isEmpty()
            ? currentGroupId
            : (!currentThreadId.isEmpty() ? currentThreadId : (!chatWith.isEmpty() ? chatWith : senderId));
        if (currentThreadId.isEmpty()) {
            currentThreadId = currentChatWith;
        }

        String rawName = !currentGroupName.isEmpty()
            ? currentGroupName
            : NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_SENDER_NAME));
        if (!rawName.isEmpty()) {
            currentSenderName = rawName;
        }
        currentSenderAvatar = NexusBubbleHelper.sanitizeRemoteImageUrl(
            intent.getStringExtra(NexusBubbleHelper.EXTRA_SENDER_AVATAR)
        );
        String ws = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_WORKSPACE_TYPE));
        if (!ws.isEmpty()) currentWorkspaceType = ws;
        currentBandId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_BAND_ID));
        currentPromoterId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_PROMOTER_ID));
        String recWs = NexusBubbleHelper.safeTrim(
            intent.getStringExtra(NexusBubbleHelper.EXTRA_RECIPIENT_WORKSPACE_TYPE)
        );
        if (!recWs.isEmpty()) currentRecipientWorkspaceType = recWs;
        currentRecipientEntityId = NexusBubbleHelper.safeTrim(
            intent.getStringExtra(NexusBubbleHelper.EXTRA_RECIPIENT_ENTITY_ID)
        );
    }

    private void attachCompactBubbleHeader() {
        try {
            ViewGroup contentRoot = findViewById(android.R.id.content);
            if (contentRoot == null || contentRoot.getChildCount() == 0) return;

            View existingRoot = contentRoot.getChildAt(0);
            contentRoot.removeView(existingRoot);

            LinearLayout container = new LinearLayout(this);
            container.setOrientation(LinearLayout.VERTICAL);
            container.setBackgroundColor(Color.parseColor("#090A0F"));
            container.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ));

            LinearLayout headerBar = new LinearLayout(this);
            headerBar.setOrientation(LinearLayout.HORIZONTAL);
            headerBar.setGravity(Gravity.CENTER_VERTICAL);
            headerBar.setBackgroundColor(Color.parseColor("#0D0F17"));
            int padH = dpToPx(12);
            int padV = dpToPx(8);
            headerBar.setPadding(padH, padV, padH, padV);
            headerBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ));

            LinearLayout titleStack = new LinearLayout(this);
            titleStack.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                0,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                1f
            );
            titleStack.setLayoutParams(titleParams);

            headerTitleView = new TextView(this);
            headerTitleView.setTextColor(Color.WHITE);
            headerTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
            headerTitleView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            headerTitleView.setSingleLine(true);
            headerTitleView.setEllipsize(TextUtils.TruncateAt.END);
            titleStack.addView(headerTitleView);

            headerSubtitleView = new TextView(this);
            headerSubtitleView.setTextColor(Color.parseColor("#94A3B8"));
            headerSubtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
            headerSubtitleView.setTypeface(Typeface.MONOSPACE);
            headerSubtitleView.setSingleLine(true);
            titleStack.addView(headerSubtitleView);

            headerBar.addView(titleStack);

            TextView expandBtn = new TextView(this);
            expandBtn.setText("EXPAND ↗");
            expandBtn.setTextColor(Color.parseColor("#090A0F"));
            expandBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
            expandBtn.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            expandBtn.setBackgroundColor(Color.parseColor("#10B981"));
            expandBtn.setPadding(dpToPx(10), dpToPx(6), dpToPx(10), dpToPx(6));
            expandBtn.setOnClickListener(v -> expandToMainActivity(null));
            headerBar.addView(expandBtn);

            View divider = new View(this);
            divider.setBackgroundColor(Color.parseColor("#27272A"));
            divider.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dpToPx(1)
            ));

            LinearLayout.LayoutParams webParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            );
            existingRoot.setLayoutParams(webParams);

            container.addView(headerBar);
            container.addView(divider);
            container.addView(existingRoot);
            contentRoot.addView(container);

            updateHeaderLabels();
        } catch (Exception ignored) {}
    }

    private void updateHeaderLabels() {
        if (headerTitleView != null) {
            headerTitleView.setText(currentSenderName);
        }
        if (headerSubtitleView != null) {
            String wsLabel = !currentRecipientWorkspaceType.isEmpty() && !"personal".equalsIgnoreCase(currentRecipientWorkspaceType)
                ? currentRecipientWorkspaceType.toUpperCase() + " INBOX"
                : (!currentWorkspaceType.isEmpty() && !"personal".equalsIgnoreCase(currentWorkspaceType)
                    ? currentWorkspaceType.toUpperCase() + " THREAD"
                    : "NEXUS DIRECT SIGNAL");
            headerSubtitleView.setText(wsLabel);
        }
    }

    private void configureBubbleWebView() {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        try {
            WebView webView = this.bridge.getWebView();
            CookieManager cookieManager = CookieManager.getInstance();
            cookieManager.setAcceptCookie(true);
            cookieManager.setAcceptThirdPartyCookies(webView, true);

            WebSettings settings = webView.getSettings();
            if (settings != null) {
                settings.setDomStorageEnabled(true);
                settings.setJavaScriptEnabled(true);
                settings.setDatabaseEnabled(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
                }
            }

            webView.addJavascriptInterface(new BubbleWindowBridge(), "NexusNativeBubbleWindow");
        } catch (Exception ignored) {}
    }

    private void loadCurrentBubbleRoute() {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        String baseUrl = this.bridge.getServerUrl();
        if (baseUrl == null || (!baseUrl.startsWith("https://") && !baseUrl.startsWith("http://"))) {
            baseUrl = "https://localhost";
        }

        Uri.Builder uriBuilder = Uri.parse(baseUrl).buildUpon()
            .appendQueryParameter("bubbleMode", "1");

        if (!currentChatWith.isEmpty()) {
            uriBuilder.appendQueryParameter("chatWith", currentChatWith);
        }
        if (!currentThreadId.isEmpty()) {
            uriBuilder.appendQueryParameter("threadId", currentThreadId);
        }
        if (!currentGroupId.isEmpty()) {
            uriBuilder.appendQueryParameter("groupId", currentGroupId);
        }
        if (!currentGroupName.isEmpty()) {
            uriBuilder.appendQueryParameter("groupName", currentGroupName);
        }
        if (!currentSenderName.isEmpty()) {
            uriBuilder.appendQueryParameter("senderName", currentSenderName);
        }
        if (!currentSenderAvatar.isEmpty()) {
            uriBuilder.appendQueryParameter("senderAvatar", currentSenderAvatar);
        }
        if (!currentWorkspaceType.isEmpty()) {
            uriBuilder.appendQueryParameter("workspaceType", currentWorkspaceType);
        }
        if (!currentBandId.isEmpty()) {
            uriBuilder.appendQueryParameter("bandId", currentBandId);
        }
        if (!currentPromoterId.isEmpty()) {
            uriBuilder.appendQueryParameter("promoterId", currentPromoterId);
        }
        if (!currentRecipientWorkspaceType.isEmpty()) {
            uriBuilder.appendQueryParameter("recipientWorkspaceType", currentRecipientWorkspaceType);
        }
        if (!currentRecipientEntityId.isEmpty()) {
            uriBuilder.appendQueryParameter("recipientEntityId", currentRecipientEntityId);
        }

        final String routeUrl = uriBuilder.build().toString();
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().loadUrl(routeUrl);
            }
        });
    }

    private void dispatchDeeplinkToBubbleWebView(Intent intent) {
        JSONObject payload = NexusBubbleHelper.extractThreadPayloadJson(intent);
        if (payload == null) return;
        try {
            payload.put("bubbleMode", true);
        } catch (Exception ignored) {}

        final String jsPayload = payload.toString();
        runOnUiThread(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().evaluateJavascript(
                    "(function(d){try{window.__NEXUS_BUBBLE_MODE=true;window.__NEXUS_PENDING_NATIVE_CHAT_DEEPLINK=d;window.dispatchEvent(new CustomEvent('nexus_native_chat_deeplink',{detail:d}));}catch(e){}})(" + jsPayload + ");",
                    null
                );
            }
        });
    }

    private void expandToMainActivity(String optionalOverrideJson) {
        try {
            Intent mainIntent = new Intent(this, MainActivity.class);
            mainIntent.setAction(NexusBubbleHelper.ACTION_OPEN_THREAD);
            mainIntent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );

            NexusBubbleHelper.ThreadMessagePayload payload = new NexusBubbleHelper.ThreadMessagePayload();
            payload.senderId = currentChatWith;
            payload.threadId = currentThreadId;
            payload.groupId = currentGroupId;
            payload.groupName = currentGroupName;
            payload.senderName = currentSenderName;
            payload.senderAvatar = currentSenderAvatar;
            payload.workspaceType = currentWorkspaceType;
            payload.bandId = currentBandId;
            payload.promoterId = currentPromoterId;
            payload.recipientWorkspaceType = currentRecipientWorkspaceType;
            payload.recipientEntityId = currentRecipientEntityId;

            if (optionalOverrideJson != null && !optionalOverrideJson.trim().isEmpty()) {
                try {
                    JSONObject over = new JSONObject(optionalOverrideJson);
                    String pid = NexusBubbleHelper.safeTrim(over.optString("profile_id", ""));
                    if (!pid.isEmpty()) {
                        payload.threadId = pid;
                        payload.senderId = pid;
                    }
                    String gid = NexusBubbleHelper.safeTrim(over.optString("groupId", ""));
                    if (!gid.isEmpty()) payload.groupId = gid;
                    String name = NexusBubbleHelper.safeTrim(over.optString("name", ""));
                    if (!name.isEmpty()) payload.senderName = name;
                    String ws = NexusBubbleHelper.safeTrim(over.optString("workspaceType", ""));
                    if (!ws.isEmpty()) payload.workspaceType = ws;
                    String bId = NexusBubbleHelper.safeTrim(over.optString("bandId", ""));
                    if (!bId.isEmpty()) payload.bandId = bId;
                    String pId = NexusBubbleHelper.safeTrim(over.optString("promoterId", ""));
                    if (!pId.isEmpty()) payload.promoterId = pId;
                    String rWs = NexusBubbleHelper.safeTrim(over.optString("recipientWorkspaceType", ""));
                    if (!rWs.isEmpty()) payload.recipientWorkspaceType = rWs;
                    String rEnt = NexusBubbleHelper.safeTrim(over.optString("recipientEntityId", ""));
                    if (!rEnt.isEmpty()) payload.recipientEntityId = rEnt;
                } catch (Exception ignored) {}
            }

            NexusBubbleHelper.putThreadExtras(mainIntent, payload);
            mainIntent.putExtra(NexusBubbleHelper.EXTRA_EXPAND_FROM_BUBBLE, true);
            startActivity(mainIntent);
            finish();
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private int dpToPx(int dp) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            dp,
            getResources().getDisplayMetrics()
        ));
    }
}
