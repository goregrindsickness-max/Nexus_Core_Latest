import React, { useState, useEffect } from 'react';
import {
  isRetiredNonExtremeMock,
  reconcileSeededMockThread,
} from '../../../services/forumHighlightService';

export const isValidForumAvatarUrl = (url?: string): boolean => {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.length <= 5) return false;
  if (trimmed.includes('undefined') || trimmed.includes('null') || trimmed.includes('ui-avatars.com')) {
    return false;
  }
  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('blob:')
  );
};

export function isUUID(str: any): boolean {
  return (
    typeof str === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str.trim())
  );
}

export function generateUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch (_) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function loadForumCache(): any[] | null {
  try {
    const saved = localStorage.getItem('nexus_forum_threads_cache');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const cleaned = parsed
          .filter((t) => t && !isRetiredNonExtremeMock(t))
          .map((t) => reconcileSeededMockThread(t));
        const serialized = JSON.stringify(cleaned);
        if (serialized !== saved) {
          localStorage.setItem('nexus_forum_threads_cache', serialized);
        }
        return cleaned.length > 0 ? cleaned : null;
      }
    }
  } catch (_) {}
  return null;
}

export interface ForumAuthorAvatarProps {
  name: string;
  candidates: string[];
}

export const ForumAuthorAvatar: React.FC<ForumAuthorAvatarProps> = ({ name, candidates }) => {
  const [failedIdx, setFailedIdx] = useState(0);
  const candidateKey = candidates.join('|');

  useEffect(() => {
    setFailedIdx(0);
  }, [candidateKey]);

  const initials =
    (name || 'SM')
      .replace(/@/g, '')
      .split(/[\s_]+/)
      .filter(Boolean)
      .map((n: string) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase() || 'SM';

  const activeSrc = candidates[failedIdx];

  if (activeSrc) {
    return (
      <div className="w-5 h-5 rounded-full overflow-hidden shrink-0 border border-[#00ffcc]/40 bg-[#090a0f] flex items-center justify-center">
        <img
          src={activeSrc}
          alt={name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
          onError={() => setFailedIdx((idx) => idx + 1)}
        />
      </div>
    );
  }

  return (
    <div className="w-5 h-5 rounded-full bg-[#a855f7]/20 border border-[#a855f7]/50 text-[9px] font-black text-purple-200 flex items-center justify-center shrink-0">
      {initials}
    </div>
  );
};
