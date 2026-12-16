import { describe, it, expect, beforeEach } from 'vitest';
import {
  PTT_HISTORY_LIMIT,
  PTT_MAX_DURATION_SEC,
  getPttChannelName,
  getPttHistoryStorageKey,
  loadBandPttHistory,
  sanitizePttLogForStorage,
  saveBandPttHistory,
  selectSupportedPttMimeType,
  shouldAcceptIncomingPttPayload,
  PttTransmissionLog,
} from '../services/pttRadioService';
import { uploadPttAudioClip } from '../lib/storageManager';
import { mockSupabaseClient } from './mocks/supabaseMock';
import {
  resolveQuickActionContext,
  getQuickActionIdsForContext,
} from '../components/modals/QuickShortcutsModal';

describe('PTT Radio Multi-Band Isolation, Storage & Dock Quick Actions', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('scopes Realtime channel names and incoming payloads strictly by activeBand.id', () => {
    expect(getPttChannelName('band-alpha')).toBe('ptt-radio:band-alpha');
    expect(getPttChannelName('band-beta')).toBe('ptt-radio:band-beta');
    expect(PTT_MAX_DURATION_SEC).toBe(15);

    const alphaMsg: PttTransmissionLog = {
      id: 'ptt-1',
      band_id: 'band-alpha',
      sender_id: 'u-1',
      sender_name: 'Alex',
      sender_role: 'Vocals',
      type: 'voice',
      text: 'Live Voice Transmission',
      audio_url: 'https://cdn.example.com/bands/band-alpha/ptt/clip.webm',
      duration_ms: 4200,
      created_at: '2026-12-16T00:00:00.000Z',
    };

    expect(shouldAcceptIncomingPttPayload(alphaMsg, 'band-alpha')).toBe(true);
    expect(shouldAcceptIncomingPttPayload(alphaMsg, 'band-beta')).toBe(false);
    expect(shouldAcceptIncomingPttPayload({ ...alphaMsg, band_id: '' }, 'band-alpha')).toBe(false);
    expect(shouldAcceptIncomingPttPayload(alphaMsg, '')).toBe(false);
  });

  it('selects iOS/WebKit-safe audio/mp4 or audio/aac and Android/Chromium webm opus codecs dynamically', () => {
    const iosUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const iosCodec = selectSupportedPttMimeType(
      (mime) => mime === 'audio/mp4' || mime === 'audio/aac',
      iosUa
    );
    expect(iosCodec).toEqual({ mimeType: 'audio/mp4', ext: 'm4a' });

    const iosAacFallback = selectSupportedPttMimeType(
      (mime) => mime === 'audio/aac',
      iosUa
    );
    expect(iosAacFallback).toEqual({ mimeType: 'audio/aac', ext: 'm4a' });

    const androidUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
    const androidCodec = selectSupportedPttMimeType(
      (mime) => mime === 'audio/webm;codecs=opus' || mime === 'audio/webm',
      androidUa
    );
    expect(androidCodec).toEqual({ mimeType: 'audio/webm;codecs=opus', ext: 'webm' });

    const androidWebmFallback = selectSupportedPttMimeType(
      (mime) => mime === 'audio/webm',
      androidUa
    );
    expect(androidWebmFallback).toEqual({ mimeType: 'audio/webm', ext: 'webm' });
  });

  it('caps band PTT history at 20 entries per band and strips any base64 data URIs', () => {
    const logs: PttTransmissionLog[] = Array.from({ length: 25 }, (_, i) => ({
      id: `clip-${i}`,
      band_id: 'band-alpha',
      sender_id: 'u-1',
      sender_name: 'Sam',
      sender_role: 'Drums',
      sender_avatar: i === 0 ? 'data:image/png;base64,AAAA' : 'https://cdn.example.com/avatar.png',
      type: 'voice',
      text: `Clip ${i}`,
      audio_url: i === 0 ? 'data:audio/webm;base64,BBBB' : `https://cdn.example.com/${i}.webm`,
      duration_ms: 1500,
      created_at: '2026-12-16T00:00:00.000Z',
    }));

    const saved = saveBandPttHistory('band-alpha', logs);
    expect(saved.length).toBe(PTT_HISTORY_LIMIT);
    expect(saved[0].audio_url).toBeUndefined();
    expect(saved[0].sender_avatar).toBeUndefined();
    expect(saved[1].audio_url).toBe('https://cdn.example.com/1.webm');

    const loadedAlpha = loadBandPttHistory('band-alpha');
    const loadedBeta = loadBandPttHistory('band-beta');
    expect(loadedAlpha.length).toBe(PTT_HISTORY_LIMIT);
    expect(loadedBeta).toEqual([]);
    expect(localStorage.getItem(getPttHistoryStorageKey('band-alpha'))).not.toContain('data:audio');

    const sanitized = sanitizePttLogForStorage({
      id: 'x',
      band_id: 'b',
      audio_url: 'data:audio/mp4;base64,XYZ',
    });
    expect(sanitized?.audio_url).toBeUndefined();
  });

  it('uploads PTT clips to audio-vault under bands/<bandId>/ptt/ and returns a clean public URL', async () => {
    const clipBlob = new Blob([new Uint8Array(512)], { type: 'audio/webm' });
    const url = await uploadPttAudioClip(clipBlob, 'band-42', 'webm');

    expect(mockSupabaseClient.storage.from).toHaveBeenCalledWith('audio-vault');
    expect(url).toContain('/storage/v1/object/public/audio-vault/bands/band-42/ptt/');
    expect(url.endsWith('.webm')).toBe(true);
  });

  it('resolves context-aware Quick Actions across Home, Events, Sales, Finance, and Studio', () => {
    expect(resolveQuickActionContext('home-v2', 'EVENTS')).toBe('home');
    expect(getQuickActionIdsForContext('home')).toEqual([
      'quick-merch-sale',
      'add-show',
      'log-expense',
      'new-studio-session',
    ]);

    expect(resolveQuickActionContext('shows')).toBe('events');
    expect(resolveQuickActionContext('flights')).toBe('events');
    expect(getQuickActionIdsForContext('events')).toEqual([
      'add-show',
      'add-flight',
      'share-daysheet',
    ]);

    expect(resolveQuickActionContext('home-v2', 'SALES')).toBe('sales');
    expect(resolveQuickActionContext('home-v2', 'MERCH')).toBe('sales');
    expect(resolveQuickActionContext('inventory')).toBe('sales');
    expect(getQuickActionIdsForContext('sales')).toEqual([
      'open-pos',
      'log-merch-item',
      'restock-inventory',
    ]);

    expect(resolveQuickActionContext('home-v2', 'FINANCE')).toBe('finance');
    expect(resolveQuickActionContext('reports')).toBe('finance');
    expect(getQuickActionIdsForContext('finance')).toEqual([
      'record-settlement',
      'log-expense',
      'export-ledger',
    ]);

    expect(resolveQuickActionContext('studio')).toBe('studio');
    expect(resolveQuickActionContext('home-v2', 'STUDIO')).toBe('studio');
    expect(getQuickActionIdsForContext('studio')).toEqual([
      'new-studio-session',
      'upload-stem',
      'upload-master',
    ]);
  });
});
