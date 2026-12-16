import { useEffect, useRef, useCallback } from 'react';
import { getSupabase } from '../supabase';
import { uploadPttAudioClip } from '../lib/storageManager';
import { playPttSound, resumeAudioContext } from '../utils/audioEngine';
import { requestPauseSceneRadio } from '../components/social/utils/mediaPlaybackCoordinator';
import {
  PTT_HISTORY_LIMIT,
  PTT_MAX_DURATION_MS,
  PttTransmissionLog,
  getPttChannelName,
  getPttHistoryStorageKey,
  isOwnPttPayload,
  loadBandPttHistory,
  sanitizePttLogForStorage,
  saveBandPttHistory,
  selectSupportedPttMimeType,
  shouldAcceptIncomingPttPayload,
} from '../services/pttRadioService';
import { usePttStore } from '../store/usePttStore';

interface UseBandPttRadioParams {
  activeBand: any;
  userProfile: any;
  isPttOpen: boolean;
  triggerNotification?: (msg: string) => void;
}

export function useBandPttRadio({
  activeBand,
  userProfile,
  isPttOpen,
  triggerNotification,
}: UseBandPttRadioParams) {
  const resolvedBandId = String(activeBand?.id || '').trim();
  const resolvedBandName = String(
    activeBand?.name || activeBand?.band_name || 'Band Channel'
  ).trim();

  const channelRef = useRef<any>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartMsRef = useRef<number>(0);
  const selectedExtRef = useRef<'m4a' | 'webm' | 'ogg'>('webm');
  const selectedMimeRef = useRef<string>('audio/webm');
  const activeBandIdRef = useRef<string>(resolvedBandId);
  const userProfileRef = useRef<any>(userProfile);
  const isPttOpenRef = useRef<boolean>(isPttOpen);
  const triggerNotificationRef = useRef(triggerNotification);
  const isStartingRef = useRef<boolean>(false);
  const isRecordingRef = useRef<boolean>(false);
  const pendingStopRequestedRef = useRef<boolean>(false);
  const activeAudioElRef = useRef<HTMLAudioElement | null>(null);

  activeBandIdRef.current = resolvedBandId;
  userProfileRef.current = userProfile;
  isPttOpenRef.current = isPttOpen;
  triggerNotificationRef.current = triggerNotification;

  const stopActivePlayback = useCallback(() => {
    if (activeAudioElRef.current) {
      try {
        activeAudioElRef.current.pause();
        activeAudioElRef.current.src = '';
      } catch {}
      activeAudioElRef.current = null;
    }
    usePttStore.getState().setPlayingLogId(null);
  }, []);

  const clearTimerInterval = useCallback(() => {
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  const stopRecording = useCallback(() => {
    if (isStartingRef.current && !isRecordingRef.current) {
      pendingStopRequestedRef.current = true;
      return;
    }
    if (!isRecordingRef.current) return;

    isRecordingRef.current = false;
    clearTimerInterval();
    usePttStore.getState().setRecordingState(false, 0);
    playPttSound('beep-off');

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop();
      } catch {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    } else {
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }, [clearTimerInterval]);

  const appendAndPersistLog = useCallback(
    (bandId: string, log: PttTransmissionLog) => {
      const store = usePttStore.getState();
      if (store.activeBandId !== bandId) return;
      store.setLogs((prev) => {
        if (prev.some((item) => item.id === log.id)) {
          return prev;
        }
        const next = [log, ...prev].slice(0, PTT_HISTORY_LIMIT);
        saveBandPttHistory(bandId, next);
        return next;
      });
    },
    []
  );

  const markLogAutoplayBlocked = useCallback((bandId: string, logId: string, blocked: boolean) => {
    const store = usePttStore.getState();
    if (store.activeBandId !== bandId) return;
    store.setLogs((prev) => {
      const next = prev.map((item) =>
        item.id === logId ? { ...item, autoplayBlocked: blocked } : item
      );
      saveBandPttHistory(bandId, next);
      return next;
    });
  }, []);

  const playLog = useCallback(
    async (log: PttTransmissionLog) => {
      if (!log) return;
      requestPauseSceneRadio('ptt_radio_playback');
      stopActivePlayback();
      playPttSound('static');

      if (!log.audio_url) {
        triggerNotificationRef.current?.(`${log.sender_name}: ${log.text}`);
        return;
      }

      const store = usePttStore.getState();
      const targetBandId = activeBandIdRef.current;
      if (log.autoplayBlocked && targetBandId) {
        markLogAutoplayBlocked(targetBandId, log.id, false);
      }

      try {
        const audio = new Audio(log.audio_url);
        activeAudioElRef.current = audio;
        store.setPlayingLogId(log.id);
        audio.onended = () => {
          if (activeAudioElRef.current === audio) {
            activeAudioElRef.current = null;
          }
          usePttStore.getState().setPlayingLogId(null);
        };
        audio.onerror = () => {
          if (activeAudioElRef.current === audio) {
            activeAudioElRef.current = null;
          }
          usePttStore.getState().setPlayingLogId(null);
          triggerNotificationRef.current?.('Unable to play voice transmission.');
        };
        await audio.play();
      } catch {
        usePttStore.getState().setPlayingLogId(null);
        if (targetBandId) {
          markLogAutoplayBlocked(targetBandId, log.id, true);
        }
        triggerNotificationRef.current?.('Tap Play to hear voice transmission.');
      }
    },
    [markLogAutoplayBlocked, stopActivePlayback]
  );

  const startRecording = useCallback(async () => {
    const bandId = activeBandIdRef.current;
    if (!bandId) {
      triggerNotificationRef.current?.('Select a band workspace before transmitting.');
      return;
    }
    if (isStartingRef.current || isRecordingRef.current) return;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      triggerNotificationRef.current?.('Microphone recording is not supported on this device.');
      return;
    }

    isStartingRef.current = true;
    pendingStopRequestedRef.current = false;

    requestPauseSceneRadio('ptt_radio_transmit');
    stopActivePlayback();
    await resumeAudioContext();
    playPttSound('beep-on');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      if (pendingStopRequestedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        isStartingRef.current = false;
        pendingStopRequestedRef.current = false;
        playPttSound('beep-off');
        return;
      }

      const codec = selectSupportedPttMimeType();
      selectedExtRef.current = codec.ext;
      selectedMimeRef.current = codec.mimeType;

      let recorder: MediaRecorder;
      try {
        recorder =
          codec.mimeType && MediaRecorder.isTypeSupported(codec.mimeType)
            ? new MediaRecorder(stream, { mimeType: codec.mimeType })
            : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recordingStartMsRef.current = Date.now();
      isRecordingRef.current = true;
      isStartingRef.current = false;
      usePttStore.getState().setRecordingState(true, 0);

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        clearTimerInterval();
        isRecordingRef.current = false;
        usePttStore.getState().setRecordingState(false, 0);

        const activeStream = mediaStreamRef.current;
        if (activeStream) {
          activeStream.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }

        const chunks = audioChunksRef.current;
        audioChunksRef.current = [];
        const elapsedMs = Math.min(
          PTT_MAX_DURATION_MS,
          Math.max(0, Date.now() - recordingStartMsRef.current)
        );
        const blobType = recorder.mimeType || selectedMimeRef.current || 'audio/webm';
        const audioBlob = new Blob(chunks, { type: blobType });

        if (!chunks.length || audioBlob.size < 256 || elapsedMs < 200) {
          triggerNotificationRef.current?.('Hold Radio button slightly longer to send a voice clip.');
          return;
        }

        const targetBandId = activeBandIdRef.current;
        if (!targetBandId) return;

        usePttStore.getState().setIsUploading(true);
        try {
          const publicUrl = await uploadPttAudioClip(
            audioBlob,
            targetBandId,
            selectedExtRef.current
          );

          const profile = userProfileRef.current;
          const payload: PttTransmissionLog = {
            id: `ptt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            band_id: targetBandId,
            sender_id: String(profile?.id || profile?.user_id || ''),
            sender_name: String(
              profile?.name || profile?.full_name || profile?.email || 'Crew Member'
            ),
            sender_role: String(profile?.role || 'Crew'),
            sender_avatar:
              typeof profile?.avatar_url === 'string' && !profile.avatar_url.startsWith('data:')
                ? profile.avatar_url
                : undefined,
            type: 'voice',
            text: 'Live Voice Transmission',
            audio_url: publicUrl,
            duration_ms: elapsedMs,
            created_at: new Date().toISOString(),
          };

          appendAndPersistLog(targetBandId, payload);

          if (channelRef.current) {
            await channelRef.current.send({
              type: 'broadcast',
              event: 'ptt_transmission',
              payload,
            });
          }
          triggerNotificationRef.current?.('Voice transmission sent to band channel.');
        } catch (err: any) {
          console.error('[PTTRadio] Failed to upload/broadcast clip:', err);
          triggerNotificationRef.current?.(
            err?.message || 'Failed to upload PTT clip. Check connection.'
          );
        } finally {
          usePttStore.getState().setIsUploading(false);
        }
      };

      clearTimerInterval();
      timerIntervalRef.current = setInterval(() => {
        const elapsed = Date.now() - recordingStartMsRef.current;
        usePttStore.getState().setRecordingElapsedMs(Math.min(PTT_MAX_DURATION_MS, elapsed));
        if (elapsed >= PTT_MAX_DURATION_MS) {
          stopRecording();
        }
      }, 100);

      recorder.start(250);
    } catch (err) {
      console.error('[PTTRadio] Microphone access denied:', err);
      isStartingRef.current = false;
      isRecordingRef.current = false;
      pendingStopRequestedRef.current = false;
      clearTimerInterval();
      usePttStore.getState().setRecordingState(false, 0);
      playPttSound('beep-off');
      triggerNotificationRef.current?.('Microphone access denied. Check permissions.');
    }
  }, [appendAndPersistLog, clearTimerInterval, stopActivePlayback, stopRecording]);

  const sendText = useCallback(
    async (rawText: string) => {
      const trimmed = String(rawText || '').trim();
      const targetBandId = activeBandIdRef.current;
      if (!trimmed || !targetBandId) return;

      const profile = userProfileRef.current;
      const payload: PttTransmissionLog = {
        id: `ptt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        band_id: targetBandId,
        sender_id: String(profile?.id || profile?.user_id || ''),
        sender_name: String(
          profile?.name || profile?.full_name || profile?.email || 'Crew Member'
        ),
        sender_role: String(profile?.role || 'Crew'),
        sender_avatar:
          typeof profile?.avatar_url === 'string' && !profile.avatar_url.startsWith('data:')
            ? profile.avatar_url
            : undefined,
        type: 'text',
        text: trimmed,
        duration_ms: 0,
        created_at: new Date().toISOString(),
      };

      appendAndPersistLog(targetBandId, payload);

      if (channelRef.current) {
        try {
          await channelRef.current.send({
            type: 'broadcast',
            event: 'ptt_transmission',
            payload,
          });
        } catch (err) {
          console.error('[PTTRadio] Failed to broadcast text:', err);
        }
      }
      triggerNotificationRef.current?.('Text dispatch sent to band channel.');
    },
    [appendAndPersistLog]
  );

  const clearLogs = useCallback(() => {
    const targetBandId = activeBandIdRef.current;
    stopActivePlayback();
    usePttStore.getState().setLogs([]);
    usePttStore.getState().resetUnread();
    if (targetBandId && typeof window !== 'undefined') {
      try {
        localStorage.removeItem(getPttHistoryStorageKey(targetBandId));
      } catch {}
    }
  }, [stopActivePlayback]);

  const resetUnread = useCallback(() => {
    usePttStore.getState().resetUnread();
  }, []);

  // Register actions once into Zustand store so dock & modal share identical handlers
  useEffect(() => {
    usePttStore.getState().registerActions({
      startRecording,
      stopRecording,
      sendText,
      playLog,
      clearLogs,
      resetUnread,
    });
  }, [startRecording, stopRecording, sendText, playLog, clearLogs, resetUnread]);

  // Clear unread badge when modal opens
  useEffect(() => {
    if (isPttOpen) {
      usePttStore.getState().resetUnread();
    }
  }, [isPttOpen]);

  // Band-scoped Realtime channel subscription & clean teardown on band switch
  useEffect(() => {
    stopRecording();
    stopActivePlayback();

    const store = usePttStore.getState();
    store.setChannelMeta(resolvedBandId, resolvedBandName);
    store.setChannelConnected(false);
    store.resetUnread();

    if (!resolvedBandId || !userProfile?.id) {
      store.setLogs([]);
      return;
    }

    store.setLogs(loadBandPttHistory(resolvedBandId));

    const supabase = getSupabase();
    if (!supabase) return;

    const channelName = getPttChannelName(resolvedBandId);
    const channel = supabase.channel(channelName);

    channel.on('broadcast', { event: 'ptt_transmission' }, (envelope: any) => {
      const incoming = envelope?.payload;
      if (!shouldAcceptIncomingPttPayload(incoming, resolvedBandId)) {
        return;
      }

      const sanitized = sanitizePttLogForStorage(incoming);
      if (!sanitized) return;

      const currentStore = usePttStore.getState();
      if (currentStore.logs.some((item) => item.id === sanitized.id)) {
        return;
      }

      appendAndPersistLog(resolvedBandId, sanitized);

      if (!isOwnPttPayload(sanitized, userProfileRef.current)) {
        if (!isPttOpenRef.current) {
          usePttStore.getState().incrementUnread();
        }

        if (sanitized.type === 'voice' && sanitized.audio_url) {
          requestPauseSceneRadio('ptt_radio_incoming');
          playPttSound('static');

          const audio = new Audio(sanitized.audio_url);
          activeAudioElRef.current = audio;
          usePttStore.getState().setPlayingLogId(sanitized.id);

          audio.onended = () => {
            if (activeAudioElRef.current === audio) {
              activeAudioElRef.current = null;
            }
            usePttStore.getState().setPlayingLogId(null);
          };
          audio.onerror = () => {
            if (activeAudioElRef.current === audio) {
              activeAudioElRef.current = null;
            }
            usePttStore.getState().setPlayingLogId(null);
            markLogAutoplayBlocked(resolvedBandId, sanitized.id, true);
          };

          audio.play().catch(() => {
            if (activeAudioElRef.current === audio) {
              activeAudioElRef.current = null;
            }
            usePttStore.getState().setPlayingLogId(null);
            markLogAutoplayBlocked(resolvedBandId, sanitized.id, true);
            triggerNotificationRef.current?.(
              `Voice transmission from ${sanitized.sender_name} — tap Radio to play.`
            );
          });
        } else if (sanitized.text) {
          triggerNotificationRef.current?.(
            `${sanitized.sender_name}: ${sanitized.text}`
          );
        }
      }
    });

    channel.subscribe((status: string) => {
      usePttStore.getState().setChannelConnected(status === 'SUBSCRIBED');
    });

    channelRef.current = channel;

    return () => {
      channelRef.current = null;
      usePttStore.getState().setChannelConnected(false);
      stopRecording();
      stopActivePlayback();
      try {
        if (typeof supabase.removeChannel === 'function') {
          supabase.removeChannel(channel).catch(() => {});
        } else {
          channel.unsubscribe();
        }
      } catch {
        try {
          channel.unsubscribe();
        } catch {}
      }
    };
  }, [
    resolvedBandId,
    resolvedBandName,
    userProfile?.id,
    appendAndPersistLog,
    markLogAutoplayBlocked,
    stopActivePlayback,
    stopRecording,
  ]);
}
