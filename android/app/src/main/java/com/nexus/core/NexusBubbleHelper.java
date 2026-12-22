package com.nexus.core;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.ShortcutInfoCompat;
import androidx.core.content.pm.ShortcutManagerCompat;
import androidx.core.graphics.drawable.IconCompat;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Shared native helper for Android 11+ Conversation Bubbles, MessagingStyle notifications,
 * long-lived dynamic shortcuts, inline Direct Reply (RemoteInput), and thread deep-link extras.
 */
public final class NexusBubbleHelper {
    private static final String TAG = "NexusBubbleHelper";

    public static final String CHANNEL_ID_BUBBLES = "nexus_messages_bubbles";
    public static final String CHANNEL_ID_ALERTS = "nexus_alerts";
    public static final String KEY_TEXT_REPLY = "nexus_key_text_reply";
    public static final String ACTION_DIRECT_REPLY = "com.nexus.core.ACTION_DIRECT_REPLY";
    public static final String ACTION_OPEN_THREAD = "com.nexus.core.ACTION_OPEN_THREAD";
    public static final String SHARE_CATEGORY = "com.nexus.core.category.TEXT_SHARE_TARGET";

    public static final String EXTRA_CHAT_WITH = "chatWith";
    public static final String EXTRA_THREAD_ID = "threadId";
    public static final String EXTRA_GROUP_ID = "groupId";
    public static final String EXTRA_GROUP_NAME = "groupName";
    public static final String EXTRA_SENDER_ID = "senderId";
    public static final String EXTRA_SENDER_NAME = "senderName";
    public static final String EXTRA_SENDER_AVATAR = "senderAvatar";
    public static final String EXTRA_WORKSPACE_TYPE = "workspaceType";
    public static final String EXTRA_BAND_ID = "bandId";
    public static final String EXTRA_PROMOTER_ID = "promoterId";
    public static final String EXTRA_RECIPIENT_WORKSPACE_TYPE = "recipientWorkspaceType";
    public static final String EXTRA_RECIPIENT_ENTITY_ID = "recipientEntityId";
    public static final String EXTRA_PREVIEW_TEXT = "previewText";
    public static final String EXTRA_MESSAGE_ID = "messageId";
    public static final String EXTRA_EXPAND_FROM_BUBBLE = "expandFromBubble";
    public static final String EXTRA_NOTIFICATION_ID = "notificationId";
    public static final String EXTRA_SHORTCUT_ID = "shortcutId";

    private static final String PREFS_NAME = "nexus_bubble_prefs";
    private static final String PREF_BUBBLES_ENABLED = "bubbles_enabled";
    private static final String PREF_PENDING_DIRECT_REPLIES = "pending_direct_replies";
    private static final int BUBBLE_DESIRED_HEIGHT_DP = 600;

    private NexusBubbleHelper() {}

    public static class ThreadMessagePayload {
        public String senderId = "";
        public String senderName = "Direct Message";
        public String senderAvatar = "";
        public String threadId = "";
        public String groupId = "";
        public String groupName = "";
        public String workspaceType = "personal";
        public String bandId = "";
        public String promoterId = "";
        public String recipientWorkspaceType = "personal";
        public String recipientEntityId = "";
        public String previewText = "";
        public String messageId = "";
        public long timestamp = System.currentTimeMillis();

        public String resolveThreadKey() {
            if (groupId != null && !groupId.trim().isEmpty()) return groupId.trim();
            if (threadId != null && !threadId.trim().isEmpty()) return threadId.trim();
            if (senderId != null && !senderId.trim().isEmpty()) return senderId.trim();
            return "nexus_general_dm";
        }

        public boolean isGroup() {
            return (groupId != null && !groupId.trim().isEmpty())
                || resolveThreadKey().startsWith("grp_");
        }

        public String resolveDisplayTitle() {
            if (isGroup() && groupName != null && !groupName.trim().isEmpty()) {
                return groupName.trim();
            }
            if (senderName != null && !senderName.trim().isEmpty()) {
                return senderName.trim();
            }
            return "Direct Message";
        }
    }

    public static void ensureBubblesChannel(@NonNull Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID_BUBBLES,
                "Direct Messages & Chat Bubbles",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Real-time direct messages, group threads, and floating Android Chat Bubbles");
            channel.enableVibration(true);
            channel.enableLights(true);
            channel.setLightColor(Color.parseColor("#10B981"));
            channel.setShowBadge(true);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                channel.setAllowBubbles(true);
            }
            nm.createNotificationChannel(channel);
        } catch (Exception e) {
            Log.w(TAG, "Failed creating bubbles notification channel", e);
        }
    }

    public static void ensureAlertsChannel(@NonNull Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID_ALERTS);
            if (existing != null) return;

            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID_ALERTS,
                "Nexus Real-Time Alerts",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("High-priority notifications for tour alerts, offers, and show updates");
            channel.enableVibration(true);
            channel.enableLights(true);
            channel.setLightColor(Color.parseColor("#E11D48"));
            channel.setShowBadge(true);
            nm.createNotificationChannel(channel);
        } catch (Exception e) {
            Log.w(TAG, "Failed creating alerts notification channel", e);
        }
    }

    public static boolean isBubblesEnabledPref(@NonNull Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(PREF_BUBBLES_ENABLED, true);
    }

    public static void setBubblesEnabledPref(@NonNull Context context, boolean enabled) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(PREF_BUBBLES_ENABLED, enabled).apply();
    }

    public static boolean hasPostNotificationsPermission(@NonNull Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    @NonNull
    public static String getBubbleStatusJson(@NonNull Context context) {
        ensureBubblesChannel(context);
        JSONObject obj = new JSONObject();
        try {
            int api = Build.VERSION.SDK_INT;
            boolean supported = api >= Build.VERSION_CODES.R;
            boolean notificationsEnabled = NotificationManagerCompat.from(context).areNotificationsEnabled()
                && hasPostNotificationsPermission(context);
            boolean bubblesAllowed = false;
            boolean channelCanBubble = false;
            String bubblePreference = "unsupported";

            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && supported) {
                if (api >= Build.VERSION_CODES.S) {
                    int pref = nm.getBubblePreference();
                    if (pref == NotificationManager.BUBBLE_PREFERENCE_ALL) {
                        bubblePreference = "all";
                        bubblesAllowed = true;
                    } else if (pref == NotificationManager.BUBBLE_PREFERENCE_SELECTED) {
                        bubblePreference = "selected";
                        bubblesAllowed = true;
                    } else {
                        bubblePreference = "none";
                        bubblesAllowed = false;
                    }
                } else {
                    bubblesAllowed = nm.areBubblesAllowed();
                    bubblePreference = bubblesAllowed ? "all" : "none";
                }

                NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID_BUBBLES);
                if (ch != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    channelCanBubble = ch.canBubble();
                }
            }

            obj.put("supported", supported);
            obj.put("apiLevel", api);
            obj.put("notificationsEnabled", notificationsEnabled);
            obj.put("bubblesAllowed", bubblesAllowed);
            obj.put("bubblePreference", bubblePreference);
            obj.put("channelCanBubble", channelCanBubble);
            obj.put("userEnabledPref", isBubblesEnabledPref(context));
        } catch (Exception e) {
            Log.w(TAG, "Error serializing bubble status", e);
        }
        return obj.toString();
    }

    public static boolean openBubbleSettings(@NonNull Context context) {
        ensureBubblesChannel(context);
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_BUBBLE_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return true;
        } catch (Exception e) {
            Log.w(TAG, "Bubble settings intent failed, falling back to app notification settings", e);
            try {
                Intent fallback = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                fallback.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
                return true;
            } catch (Exception ex) {
                Log.w(TAG, "Fallback notification settings failed", ex);
                return false;
            }
        }
    }

    public static boolean openChannelSettings(@NonNull Context context) {
        ensureBubblesChannel(context);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, context.getPackageName());
                intent.putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL_ID_BUBBLES);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
                return true;
            }
            return openBubbleSettings(context);
        } catch (Exception e) {
            Log.w(TAG, "Channel settings intent failed", e);
            return openBubbleSettings(context);
        }
    }

    public static String buildShortcutId(@NonNull String threadKey) {
        String safe = threadKey.replaceAll("[^a-zA-Z0-9_\\-:.]", "_");
        if (safe.length() > 48) {
            safe = safe.substring(0, 48);
        }
        return "nexus_thread_" + safe;
    }

    public static int computeNotificationId(@NonNull String threadKey) {
        int hash = threadKey.hashCode();
        int positive = Math.abs(hash == Integer.MIN_VALUE ? 1337 : hash) % 900000;
        return 70000 + positive;
    }

    public static void putThreadExtras(@NonNull Intent intent, @NonNull ThreadMessagePayload payload) {
        String threadKey = payload.resolveThreadKey();
        intent.putExtra(EXTRA_CHAT_WITH, threadKey);
        intent.putExtra(EXTRA_THREAD_ID, safeClamp(payload.threadId.isEmpty() ? threadKey : payload.threadId, 128));
        intent.putExtra(EXTRA_GROUP_ID, safeClamp(payload.groupId, 128));
        intent.putExtra(EXTRA_GROUP_NAME, safeClamp(payload.groupName, 80));
        intent.putExtra(EXTRA_SENDER_ID, safeClamp(payload.senderId, 128));
        intent.putExtra(EXTRA_SENDER_NAME, safeClamp(payload.senderName, 80));
        intent.putExtra(EXTRA_SENDER_AVATAR, sanitizeRemoteImageUrl(payload.senderAvatar));
        intent.putExtra(EXTRA_WORKSPACE_TYPE, safeClamp(payload.workspaceType, 32));
        intent.putExtra(EXTRA_BAND_ID, safeClamp(payload.bandId, 128));
        intent.putExtra(EXTRA_PROMOTER_ID, safeClamp(payload.promoterId, 128));
        intent.putExtra(EXTRA_RECIPIENT_WORKSPACE_TYPE, safeClamp(payload.recipientWorkspaceType, 32));
        intent.putExtra(EXTRA_RECIPIENT_ENTITY_ID, safeClamp(payload.recipientEntityId, 128));
        intent.putExtra(EXTRA_PREVIEW_TEXT, safeClamp(payload.previewText, 240));
        intent.putExtra(EXTRA_MESSAGE_ID, safeClamp(payload.messageId, 128));
    }

    @Nullable
    public static JSONObject extractThreadPayloadJson(@Nullable Intent intent) {
        if (intent == null) return null;
        String chatWith = safeTrim(intent.getStringExtra(EXTRA_CHAT_WITH));
        String threadId = safeTrim(intent.getStringExtra(EXTRA_THREAD_ID));
        String groupId = safeTrim(intent.getStringExtra(EXTRA_GROUP_ID));
        String senderId = safeTrim(intent.getStringExtra(EXTRA_SENDER_ID));
        if (chatWith.isEmpty() && threadId.isEmpty() && groupId.isEmpty() && senderId.isEmpty()) {
            return null;
        }

        JSONObject obj = new JSONObject();
        try {
            String resolvedPartner = !groupId.isEmpty()
                ? groupId
                : (!threadId.isEmpty() ? threadId : (!chatWith.isEmpty() ? chatWith : senderId));
            obj.put("type", "dm");
            obj.put("route", "/messages");
            obj.put("targetTab", "messages");
            obj.put("targetId", resolvedPartner);
            obj.put("threadId", resolvedPartner);
            obj.put("senderId", !senderId.isEmpty() ? senderId : resolvedPartner);
            obj.put("senderName", safeTrim(intent.getStringExtra(EXTRA_SENDER_NAME)));
            obj.put("senderAvatar", sanitizeRemoteImageUrl(intent.getStringExtra(EXTRA_SENDER_AVATAR)));
            if (!groupId.isEmpty()) {
                obj.put("groupId", groupId);
                obj.put("groupName", safeTrim(intent.getStringExtra(EXTRA_GROUP_NAME)));
            }
            obj.put("workspaceType", safeTrim(intent.getStringExtra(EXTRA_WORKSPACE_TYPE)));
            obj.put("bandId", safeTrim(intent.getStringExtra(EXTRA_BAND_ID)));
            obj.put("promoterId", safeTrim(intent.getStringExtra(EXTRA_PROMOTER_ID)));
            obj.put("recipientWorkspaceType", safeTrim(intent.getStringExtra(EXTRA_RECIPIENT_WORKSPACE_TYPE)));
            obj.put("recipientEntityId", safeTrim(intent.getStringExtra(EXTRA_RECIPIENT_ENTITY_ID)));
            obj.put("previewText", safeTrim(intent.getStringExtra(EXTRA_PREVIEW_TEXT)));
            obj.put("messageId", safeTrim(intent.getStringExtra(EXTRA_MESSAGE_ID)));
            if (intent.getBooleanExtra(EXTRA_EXPAND_FROM_BUBBLE, false)) {
                obj.put("expandFromBubble", true);
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed serializing intent thread extras", e);
            return null;
        }
        return obj;
    }

    public static boolean postBubbleMessageNotification(
        @NonNull Context context,
        @NonNull ThreadMessagePayload payload,
        boolean autoExpandBubble
    ) {
        if (!hasPostNotificationsPermission(context)) {
            Log.w(TAG, "Skipping bubble notification: POST_NOTIFICATIONS permission not granted");
            return false;
        }

        ensureBubblesChannel(context);

        String threadKey = payload.resolveThreadKey();
        String shortcutId = buildShortcutId(threadKey);
        int notifId = computeNotificationId(threadKey);
        String displayTitle = payload.resolveDisplayTitle();
        String bodyText = payload.previewText != null && !payload.previewText.trim().isEmpty()
            ? payload.previewText.trim()
            : "New direct message";

        IconCompat avatarIcon = loadCircularAvatarIcon(context, payload.senderAvatar);

        Person senderPerson = new Person.Builder()
            .setKey(threadKey)
            .setName(payload.senderName != null && !payload.senderName.trim().isEmpty()
                ? payload.senderName.trim()
                : displayTitle)
            .setIcon(avatarIcon)
            .setImportant(true)
            .build();

        Person selfPerson = new Person.Builder()
            .setKey("nexus_self_user")
            .setName("You")
            .build();

        // MainActivity intent when user taps the notification body in the shade
        Intent contentIntent = new Intent(context, MainActivity.class);
        contentIntent.setAction(ACTION_OPEN_THREAD);
        contentIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        putThreadExtras(contentIntent, payload);

        int immutableFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent contentPendingIntent = PendingIntent.getActivity(
            context,
            notifId,
            contentIntent,
            immutableFlags
        );

        // Publish long-lived dynamic shortcut (required for Android 11+ Conversation Bubbles)
        try {
            Set<String> categories = new HashSet<>(Collections.singletonList(SHARE_CATEGORY));
            ShortcutInfoCompat shortcut = new ShortcutInfoCompat.Builder(context, shortcutId)
                .setShortLabel(displayTitle)
                .setLongLabel(displayTitle)
                .setIcon(avatarIcon)
                .setLongLived(true)
                .setPerson(senderPerson)
                .setCategories(categories)
                .setIntent(contentIntent)
                .build();
            ShortcutManagerCompat.pushDynamicShortcut(context, shortcut);
        } catch (Exception e) {
            Log.w(TAG, "Dynamic shortcut push warning", e);
        }

        // BubbleChatActivity intent (explicit component + FLAG_MUTABLE required by Android BubbleMetadata on API 31+)
        Intent bubbleIntent = new Intent(context, BubbleChatActivity.class);
        bubbleIntent.setAction(ACTION_OPEN_THREAD);
        putThreadExtras(bubbleIntent, payload);
        int mutableFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent bubblePendingIntent = PendingIntent.getActivity(
            context,
            notifId + 1,
            bubbleIntent,
            mutableFlags
        );

        // Inline Direct Reply (RemoteInput) targeting non-exported NexusDirectReplyReceiver
        RemoteInput remoteInput = new RemoteInput.Builder(KEY_TEXT_REPLY)
            .setLabel("Reply to " + displayTitle)
            .build();

        Intent replyIntent = new Intent(context, NexusDirectReplyReceiver.class);
        replyIntent.setAction(ACTION_DIRECT_REPLY);
        putThreadExtras(replyIntent, payload);
        replyIntent.putExtra(EXTRA_NOTIFICATION_ID, notifId);
        replyIntent.putExtra(EXTRA_SHORTCUT_ID, shortcutId);

        PendingIntent replyPendingIntent = PendingIntent.getBroadcast(
            context,
            notifId + 2,
            replyIntent,
            mutableFlags
        );

        NotificationCompat.Action replyAction = new NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_send,
            "Reply",
            replyPendingIntent
        )
            .addRemoteInput(remoteInput)
            .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
            .setShowsUserInterface(false)
            .build();

        NotificationCompat.MessagingStyle messagingStyle = new NotificationCompat.MessagingStyle(selfPerson)
            .addMessage(bodyText, payload.timestamp > 0 ? payload.timestamp : System.currentTimeMillis(), senderPerson);

        if (payload.isGroup()) {
            messagingStyle.setGroupConversation(true);
            messagingStyle.setConversationTitle(displayTitle);
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID_BUBBLES)
            .setSmallIcon(R.drawable.ic_stat_notification)
            .setColor(Color.parseColor("#10B981"))
            .setStyle(messagingStyle)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setShortcutId(shortcutId)
            .setContentIntent(contentPendingIntent)
            .addPerson(senderPerson)
            .addAction(replyAction);

        if (isBubblesEnabledPref(context) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            NotificationCompat.BubbleMetadata.Builder bubbleBuilder =
                new NotificationCompat.BubbleMetadata.Builder(bubblePendingIntent, avatarIcon)
                    .setDesiredHeight(BUBBLE_DESIRED_HEIGHT_DP)
                    .setAutoExpandBubble(autoExpandBubble)
                    .setSuppressNotification(autoExpandBubble);
            builder.setBubbleMetadata(bubbleBuilder.build());
        }

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
            return true;
        } catch (SecurityException secEx) {
            Log.w(TAG, "Missing notification permission when posting bubble", secEx);
            return false;
        } catch (Exception e) {
            Log.e(TAG, "Failed posting bubble notification", e);
            return false;
        }
    }

    public static void cancelThreadBubble(@NonNull Context context, @Nullable String threadKey) {
        if (threadKey == null || threadKey.trim().isEmpty()) return;
        try {
            int notifId = computeNotificationId(threadKey.trim());
            NotificationManagerCompat.from(context).cancel(notifId);
        } catch (Exception ignored) {}
    }

    public static synchronized void queuePendingDirectReply(
        @NonNull Context context,
        @NonNull JSONObject replyObj
    ) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String existingRaw = prefs.getString(PREF_PENDING_DIRECT_REPLIES, "[]");
            JSONArray arr = new JSONArray(existingRaw);
            // Bound queue size to prevent unbounded storage growth
            JSONArray bounded = new JSONArray();
            int start = Math.max(0, arr.length() - 19);
            for (int i = start; i < arr.length(); i++) {
                bounded.put(arr.get(i));
            }
            bounded.put(replyObj);
            prefs.edit().putString(PREF_PENDING_DIRECT_REPLIES, bounded.toString()).apply();
        } catch (Exception e) {
            Log.w(TAG, "Failed queuing direct reply", e);
        }
    }

    @NonNull
    public static synchronized String consumePendingDirectRepliesJson(@NonNull Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String existingRaw = prefs.getString(PREF_PENDING_DIRECT_REPLIES, "[]");
            prefs.edit().putString(PREF_PENDING_DIRECT_REPLIES, "[]").apply();
            return existingRaw != null ? existingRaw : "[]";
        } catch (Exception e) {
            return "[]";
        }
    }

    @NonNull
    private static IconCompat loadCircularAvatarIcon(@NonNull Context context, @Nullable String rawUrl) {
        String safeUrl = sanitizeRemoteImageUrl(rawUrl);
        if (!safeUrl.isEmpty()) {
            Bitmap downloaded = fetchRemoteAvatarBitmap(safeUrl);
            if (downloaded != null) {
                Bitmap circular = cropToCircleBitmap(downloaded);
                if (circular != downloaded) {
                    downloaded.recycle();
                }
                return IconCompat.createWithAdaptiveBitmap(circular);
            }
        }
        return IconCompat.createWithResource(context, R.mipmap.ic_launcher);
    }

    @Nullable
    private static Bitmap fetchRemoteAvatarBitmap(@NonNull String targetUrl) {
        HttpURLConnection conn = null;
        InputStream stream = null;
        try {
            URL url = new URL(targetUrl);
            String host = url.getHost();
            if (host == null || host.isEmpty()) return null;
            InetAddress addr = InetAddress.getByName(host);
            if (addr.isAnyLocalAddress()
                || addr.isLoopbackAddress()
                || addr.isSiteLocalAddress()
                || addr.isLinkLocalAddress()) {
                return null;
            }

            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(2500);
            conn.setReadTimeout(3000);
            conn.setInstanceFollowRedirects(false);
            conn.connect();
            if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) {
                return null;
            }
            stream = conn.getInputStream();
            Bitmap raw = BitmapFactory.decodeStream(stream);
            if (raw == null) return null;
            int targetSize = 192;
            Bitmap scaled = Bitmap.createScaledBitmap(raw, targetSize, targetSize, true);
            if (scaled != raw) {
                raw.recycle();
            }
            return scaled;
        } catch (Exception ignored) {
            return null;
        } finally {
            if (stream != null) {
                try { stream.close(); } catch (Exception ignored) {}
            }
            if (conn != null) {
                try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
    }

    @NonNull
    private static Bitmap cropToCircleBitmap(@NonNull Bitmap source) {
        int size = Math.min(source.getWidth(), source.getHeight());
        Bitmap output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(output);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        Rect rect = new Rect(0, 0, size, size);
        float radius = size / 2f;
        canvas.drawCircle(radius, radius, radius, paint);
        paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(source, rect, rect, paint);
        return output;
    }

    @NonNull
    public static String sanitizeRemoteImageUrl(@Nullable String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
            return trimmed.length() > 1024 ? "" : trimmed;
        }
        return "";
    }

    @NonNull
    public static String safeTrim(@Nullable String value) {
        return value == null ? "" : value.trim();
    }

    @NonNull
    public static String safeClamp(@Nullable String value, int maxLen) {
        String s = safeTrim(value);
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
    }
}
