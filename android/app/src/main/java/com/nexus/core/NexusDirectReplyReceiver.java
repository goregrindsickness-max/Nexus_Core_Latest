package com.nexus.core;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import org.json.JSONObject;

/**
 * Non-exported BroadcastReceiver handling inline Direct Reply (RemoteInput) from
 * Android MessagingStyle / Chat Bubble notifications.
 */
public class NexusDirectReplyReceiver extends BroadcastReceiver {
    private static final String TAG = "NexusDirectReply";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        Bundle remoteInput = RemoteInput.getResultsFromIntent(intent);
        if (remoteInput == null) return;

        CharSequence rawReply = remoteInput.getCharSequence(NexusBubbleHelper.KEY_TEXT_REPLY);
        String replyText = rawReply != null ? rawReply.toString().trim() : "";
        if (replyText.isEmpty()) return;

        String threadId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_THREAD_ID));
        String senderId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_SENDER_ID));
        String groupId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_GROUP_ID));
        String groupName = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_GROUP_NAME));
        String senderName = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_SENDER_NAME));
        String workspaceType = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_WORKSPACE_TYPE));
        String bandId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_BAND_ID));
        String promoterId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_PROMOTER_ID));
        String recipientWorkspaceType = NexusBubbleHelper.safeTrim(
            intent.getStringExtra(NexusBubbleHelper.EXTRA_RECIPIENT_WORKSPACE_TYPE)
        );
        String recipientEntityId = NexusBubbleHelper.safeTrim(
            intent.getStringExtra(NexusBubbleHelper.EXTRA_RECIPIENT_ENTITY_ID)
        );
        int notifId = intent.getIntExtra(
            NexusBubbleHelper.EXTRA_NOTIFICATION_ID,
            NexusBubbleHelper.computeNotificationId(!groupId.isEmpty() ? groupId : (!threadId.isEmpty() ? threadId : senderId))
        );
        String shortcutId = NexusBubbleHelper.safeTrim(intent.getStringExtra(NexusBubbleHelper.EXTRA_SHORTCUT_ID));

        try {
            JSONObject replyPayload = new JSONObject();
            replyPayload.put("threadId", !threadId.isEmpty() ? threadId : senderId);
            replyPayload.put("senderId", senderId);
            replyPayload.put("groupId", groupId);
            replyPayload.put("groupName", groupName);
            replyPayload.put("replyText", NexusBubbleHelper.safeClamp(replyText, 1000));
            replyPayload.put("workspaceType", workspaceType);
            replyPayload.put("bandId", bandId);
            replyPayload.put("promoterId", promoterId);
            replyPayload.put("recipientWorkspaceType", recipientWorkspaceType);
            replyPayload.put("recipientEntityId", recipientEntityId);
            replyPayload.put("timestamp", System.currentTimeMillis());

            // Queue persistently so cold-started MainActivity also drains if not currently running
            NexusBubbleHelper.queuePendingDirectReply(context, replyPayload);

            // Broadcast package-scoped intent so running MainActivity immediately dispatches via JS
            Intent liveReplyIntent = new Intent(NexusBubbleHelper.ACTION_DIRECT_REPLY);
            liveReplyIntent.setPackage(context.getPackageName());
            liveReplyIntent.putExtra("replyPayloadJson", replyPayload.toString());
            context.sendBroadcast(liveReplyIntent);
        } catch (Exception e) {
            Log.w(TAG, "Failed recording inline direct reply", e);
        }

        // Update the notification shade immediately so the Android reply spinner resolves cleanly
        if (NexusBubbleHelper.hasPostNotificationsPermission(context)) {
            try {
                Person selfPerson = new Person.Builder()
                    .setKey("nexus_self_user")
                    .setName("You")
                    .build();

                NotificationCompat.MessagingStyle style = new NotificationCompat.MessagingStyle(selfPerson)
                    .addMessage(replyText, System.currentTimeMillis(), selfPerson);

                if (!groupId.isEmpty()) {
                    style.setGroupConversation(true);
                    style.setConversationTitle(!groupName.isEmpty() ? groupName : "Group Thread");
                } else if (!senderName.isEmpty()) {
                    style.setConversationTitle(senderName);
                }

                NotificationCompat.Builder updated = new NotificationCompat.Builder(
                    context,
                    NexusBubbleHelper.CHANNEL_ID_BUBBLES
                )
                    .setSmallIcon(R.drawable.ic_stat_notification)
                    .setColor(Color.parseColor("#10B981"))
                    .setStyle(style)
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(true);

                if (!shortcutId.isEmpty()) {
                    updated.setShortcutId(shortcutId);
                }

                NotificationManagerCompat.from(context).notify(notifId, updated.build());
            } catch (SecurityException ignored) {
            } catch (Exception e) {
                Log.w(TAG, "Error updating notification after direct reply", e);
            }
        }
    }
}
