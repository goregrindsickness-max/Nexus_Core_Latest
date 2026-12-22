package com.nexus.core;

import android.app.ActivityManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.List;
import java.util.Map;

/**
 * Custom FirebaseMessagingService for Nexus Core.
 * - Handles high-priority data-only DM/Group FCM dispatches even when backgrounded or killed,
 *   posting native Android 11+ MessagingStyle + BubbleMetadata + Direct Reply notifications.
 * - Forwards token refreshes and foreground messages directly to Capacitor's PushNotificationsPlugin.
 */
public class NexusFirebaseMessagingService extends FirebaseMessagingService {
    private static final String TAG = "NexusFCMService";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        try {
            PushNotificationsPlugin.onNewToken(token);
        } catch (Exception e) {
            Log.w(TAG, "Error forwarding refreshed FCM token to PushNotificationsPlugin", e);
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        String type = safeLower(data.get("type"));
        String category = safeLower(data.get("category"));
        String groupId = NexusBubbleHelper.safeTrim(data.get("groupId"));
        String threadId = NexusBubbleHelper.safeTrim(data.get("threadId"));
        String senderId = NexusBubbleHelper.safeTrim(data.get("senderId"));

        boolean isDmMessage = "dm".equals(type)
            || "direct_messages".equals(category)
            || "chat".equals(type)
            || !groupId.isEmpty()
            || !threadId.isEmpty();

        // When the app is actively in the foreground, delegate to Capacitor's PushNotificationsPlugin
        // so pushClient.ts applies active-thread suppression and canonical FCM/Realtime deduplication.
        if (isAppInForeground()) {
            try {
                PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
            } catch (Exception e) {
                Log.w(TAG, "Error forwarding foreground message to PushNotificationsPlugin", e);
            }
            return;
        }

        if (isDmMessage) {
            NexusBubbleHelper.ThreadMessagePayload payload = new NexusBubbleHelper.ThreadMessagePayload();
            payload.senderId = senderId;
            payload.senderName = cleanSenderName(data.get("senderName"), data.get("title"));
            payload.senderAvatar = NexusBubbleHelper.sanitizeRemoteImageUrl(data.get("senderAvatar"));
            payload.threadId = !threadId.isEmpty() ? threadId : (!groupId.isEmpty() ? groupId : senderId);
            payload.groupId = groupId;
            payload.groupName = NexusBubbleHelper.safeTrim(data.get("groupName"));
            payload.workspaceType = defaultIfEmpty(data.get("workspaceType"), "personal");
            payload.bandId = NexusBubbleHelper.safeTrim(data.get("bandId"));
            payload.promoterId = NexusBubbleHelper.safeTrim(data.get("promoterId"));
            payload.recipientWorkspaceType = defaultIfEmpty(data.get("recipientWorkspaceType"), "personal");
            payload.recipientEntityId = NexusBubbleHelper.safeTrim(data.get("recipientEntityId"));
            payload.messageId = NexusBubbleHelper.safeTrim(data.get("messageId"));

            String preview = NexusBubbleHelper.safeTrim(data.get("previewText"));
            if (preview.isEmpty()) {
                preview = NexusBubbleHelper.safeTrim(data.get("body"));
            }
            if (preview.isEmpty() && remoteMessage.getNotification() != null) {
                preview = NexusBubbleHelper.safeTrim(remoteMessage.getNotification().getBody());
            }
            payload.previewText = preview.isEmpty() ? "Sent you a message" : preview;
            payload.timestamp = System.currentTimeMillis();

            NexusBubbleHelper.postBubbleMessageNotification(getApplicationContext(), payload, false);
            return;
        }

        // Non-DM background data payload fallback -> post on standard nexus_alerts channel
        postStandardAlertNotification(remoteMessage, data);
    }

    private void postStandardAlertNotification(
        @NonNull RemoteMessage remoteMessage,
        @NonNull Map<String, String> data
    ) {
        if (!NexusBubbleHelper.hasPostNotificationsPermission(this)) {
            return;
        }
        NexusBubbleHelper.ensureAlertsChannel(this);

        String title = NexusBubbleHelper.safeTrim(data.get("title"));
        String body = NexusBubbleHelper.safeTrim(data.get("body"));
        if (title.isEmpty() && remoteMessage.getNotification() != null) {
            title = NexusBubbleHelper.safeTrim(remoteMessage.getNotification().getTitle());
        }
        if (body.isEmpty() && remoteMessage.getNotification() != null) {
            body = NexusBubbleHelper.safeTrim(remoteMessage.getNotification().getBody());
        }
        if (title.isEmpty()) title = "Nexus Core Alert";

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        for (Map.Entry<String, String> entry : data.entrySet()) {
            if (entry.getKey() != null && entry.getValue() != null) {
                openIntent.putExtra(entry.getKey(), entry.getValue());
            }
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        int notifId = (int) (System.currentTimeMillis() & 0x7fffffff);
        PendingIntent pendingIntent = PendingIntent.getActivity(this, notifId, openIntent, flags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, NexusBubbleHelper.CHANNEL_ID_ALERTS)
            .setSmallIcon(R.drawable.ic_stat_notification)
            .setColor(Color.parseColor("#E11D48"))
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent);

        try {
            NotificationManagerCompat.from(this).notify(notifId, builder.build());
        } catch (SecurityException ignored) {}
    }

    private boolean isAppInForeground() {
        try {
            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return false;
            List<ActivityManager.RunningAppProcessInfo> processes = am.getRunningAppProcesses();
            if (processes == null) return false;
            String pkg = getPackageName();
            for (ActivityManager.RunningAppProcessInfo proc : processes) {
                if (proc.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
                    && pkg.equals(proc.processName)) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static String cleanSenderName(String rawSenderName, String fallbackTitle) {
        String candidate = NexusBubbleHelper.safeTrim(rawSenderName);
        if (candidate.isEmpty()) {
            candidate = NexusBubbleHelper.safeTrim(fallbackTitle)
                .replaceFirst("(?i)^💬\\s*Direct Message from\\s+", "")
                .replaceFirst("(?i)^💬\\s*New Direct Message", "")
                .replaceFirst("^💬\\s*", "")
                .trim();
        }
        return candidate.isEmpty() ? "Direct Message" : candidate;
    }

    private static String safeLower(String val) {
        return val == null ? "" : val.trim().toLowerCase();
    }

    private static String defaultIfEmpty(String val, String fallback) {
        String trimmed = NexusBubbleHelper.safeTrim(val);
        return trimmed.isEmpty() ? fallback : trimmed;
    }
}
