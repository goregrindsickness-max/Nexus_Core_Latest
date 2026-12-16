import { create } from 'zustand';
import { PttTransmissionLog } from '../services/pttRadioService';

export interface PttControllerActions {
  startRecording: () => Promise<void>;
  stopRecording: () => void;
  sendText: (text: string) => Promise<void>;
  playLog: (log: PttTransmissionLog) => Promise<void>;
  clearLogs: () => void;
  resetUnread: () => void;
}

const noopAsync = async () => {};
const noop = () => {};

export interface PttStoreState {
  activeBandId: string;
  activeBandName: string;
  isRecording: boolean;
  isUploading: boolean;
  recordingElapsedMs: number;
  unreadCount: number;
  playingLogId: string | null;
  channelConnected: boolean;
  logs: PttTransmissionLog[];
  actions: PttControllerActions;

  setChannelMeta: (bandId: string, bandName: string) => void;
  setRecordingState: (isRecording: boolean, elapsedMs?: number) => void;
  setRecordingElapsedMs: (elapsedMs: number) => void;
  setIsUploading: (isUploading: boolean) => void;
  setChannelConnected: (connected: boolean) => void;
  setPlayingLogId: (logId: string | null) => void;
  setLogs: (
    updater:
      | PttTransmissionLog[]
      | ((prev: PttTransmissionLog[]) => PttTransmissionLog[])
  ) => void;
  incrementUnread: () => void;
  resetUnread: () => void;
  registerActions: (actions: PttControllerActions) => void;
}

export const usePttStore = create<PttStoreState>((set) => ({
  activeBandId: '',
  activeBandName: 'Band Channel',
  isRecording: false,
  isUploading: false,
  recordingElapsedMs: 0,
  unreadCount: 0,
  playingLogId: null,
  channelConnected: false,
  logs: [],
  actions: {
    startRecording: noopAsync,
    stopRecording: noop,
    sendText: noopAsync,
    playLog: noopAsync,
    clearLogs: noop,
    resetUnread: noop,
  },

  setChannelMeta: (bandId, bandName) =>
    set({ activeBandId: bandId, activeBandName: bandName }),
  setRecordingState: (isRecording, elapsedMs = 0) =>
    set({ isRecording, recordingElapsedMs: elapsedMs }),
  setRecordingElapsedMs: (recordingElapsedMs) => set({ recordingElapsedMs }),
  setIsUploading: (isUploading) => set({ isUploading }),
  setChannelConnected: (channelConnected) => set({ channelConnected }),
  setPlayingLogId: (playingLogId) => set({ playingLogId }),
  setLogs: (updater) =>
    set((state) => ({
      logs: typeof updater === 'function' ? updater(state.logs) : updater,
    })),
  incrementUnread: () => set((state) => ({ unreadCount: state.unreadCount + 1 })),
  resetUnread: () => set({ unreadCount: 0 }),
  registerActions: (actions) => set({ actions }),
}));
