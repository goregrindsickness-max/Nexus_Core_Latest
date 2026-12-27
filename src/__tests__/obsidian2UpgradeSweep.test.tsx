import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('../utils/audioEngine', () => ({
  universalAudio: {
    subscribe: () => () => {},
    play: () => Promise.resolve(),
    pause: () => {},
    stop: () => {},
    seek: () => {},
    getState: () => ({ isPlaying: false, currentTime: 0, duration: 0 }),
  },
}));

import {
  OBSIDIAN_WORKSPACE_THEMES,
  normalizeObsidianWorkspaceKey,
  resolveObsidianWorkspaceTheme,
} from '../utils/obsidianWorkspaceTheme';
import ObsidianToggleSwitch from '../components/ui/ObsidianToggleSwitch';
import { ClipsOverlaysModal } from '../components/social/modals/ClipsOverlaysModal';
import { FloatingCartBubble } from '../components/social/FloatingCartBubble';
import { PollCreateModal } from '../components/social/modals/PollCreateModal';
import { MerchDropModal } from '../components/social/modals/MerchDropModal';
import { NewSongModal } from '../components/studio/NewSongModal';
import { InviteCollaboratorModal } from '../components/studio/InviteCollaboratorModal';

describe('Obsidian 2.0 shared workspace theme & toggle switch', () => {
  it('resolves all 6 canonical workspaces with distinct hex accents and darker purple for industry_pro', () => {
    const keys = ['band', 'label', 'promoter', 'creative', 'fan', 'industry_pro'] as const;
    const hexes = new Set(keys.map((k) => OBSIDIAN_WORKSPACE_THEMES[k].hex));
    expect(hexes.size).toBe(6);

    expect(resolveObsidianWorkspaceTheme('band').hex).toBe('#39ff14');
    expect(resolveObsidianWorkspaceTheme('label').hex).toBe('#f97316');
    expect(resolveObsidianWorkspaceTheme('promoter').hex).toBe('#f59e0b');
    expect(resolveObsidianWorkspaceTheme('creative').hex).toBe('#ec4899');
    expect(resolveObsidianWorkspaceTheme('fan').hex).toBe('#06b6d4');
    expect(resolveObsidianWorkspaceTheme('industry_pro').hex).toBe('#a855f7');
    expect(resolveObsidianWorkspaceTheme('industry_pro').ctaSolid).toContain('bg-purple-700');

    expect(normalizeObsidianWorkspaceKey('artist')).toBe('band');
    expect(normalizeObsidianWorkspaceKey('venue')).toBe('promoter');
    expect(normalizeObsidianWorkspaceKey('photographer')).toBe('creative');
    expect(normalizeObsidianWorkspaceKey('record_label')).toBe('label');
    expect(normalizeObsidianWorkspaceKey('listener')).toBe('fan');
    expect(normalizeObsidianWorkspaceKey('manager')).toBe('industry_pro');
  });

  it('renders ObsidianToggleSwitch with accessible role="switch", aria-checked, and optional badge', () => {
    const htmlOn = renderToStaticMarkup(
      <ObsidianToggleSwitch
        checked={true}
        onChange={() => {}}
        label="Enable Countdown Timer"
        description="Auto-close poll after the timer ends."
        badge="Fast"
        trackOnClassName="bg-purple-700"
      />
    );
    expect(htmlOn).toContain('role="switch"');
    expect(htmlOn).toContain('aria-checked="true"');
    expect(htmlOn).toContain('Enable Countdown Timer');
    expect(htmlOn).toContain('Fast');
    expect(htmlOn).toContain('bg-purple-700');

    const htmlOff = renderToStaticMarkup(
      <ObsidianToggleSwitch checked={false} onChange={() => {}} label="Allow Fan Price Offers" />
    );
    expect(htmlOff).toContain('aria-checked="false"');
    expect(htmlOff).toContain('Allow Fan Price Offers');
  });
});

describe('Obsidian 2.0 upgraded overlays, cart bubble, and composer/studio modals', () => {
  it('renders ClipsOverlaysModal Analytics & My Clips without legacy #00ffcc tokens', () => {
    const html = renderToStaticMarkup(
      <ClipsOverlaysModal
        showClipsAnalyticsModal={true}
        setShowClipsAnalyticsModal={() => {}}
        showMyClipsModal={true}
        setShowMyClipsModal={() => {}}
        showUploadClipModal={false}
        setShowUploadClipModal={() => {}}
        activeClipComments={null}
        setActiveClipComments={() => {}}
        activeClipShare={null}
        setActiveClipShare={() => {}}
        activeClipMetrics={null}
        setActiveClipMetrics={() => {}}
        clips={[]}
        newClipTitle=""
        setNewClipTitle={() => {}}
        newClipCaption=""
        setNewClipCaption={() => {}}
        newClipVideoUrl=""
        setNewClipVideoUrl={() => {}}
        newClipSongTitle=""
        setNewClipSongTitle={() => {}}
        newClipBandName=""
        setNewClipBandName={() => {}}
        newClipTags=""
        setNewClipTags={() => {}}
        selectedClipFile={null}
        setSelectedClipFile={() => {}}
        userProfile={{ id: 'u1', name: 'Alex', active_workspace: 'industry_pro' }}
        portalRole="industry_pro"
      />
    );
    expect(html).toContain('Clips Analytics');
    expect(html).toContain('My Clips');
    expect(html).not.toContain('#00ffcc');
  });

  it('renders FloatingCartBubble in Obsidian 2.0 chrome and suppresses it when hiddenForClips is true', () => {
    const visibleHtml = renderToStaticMarkup(
      <FloatingCartBubble
        itemCount={3}
        savedCount={1}
        isCartOpen={false}
        isDismissed={false}
        hiddenForClips={false}
        onOpenCart={() => {}}
        onDismiss={() => {}}
      />
    );
    expect(visibleHtml).toContain('bg-[#0d0f17]/95');
    expect(visibleHtml).toContain('Open shopping cart (3 items)');
    expect(visibleHtml).not.toContain('#00ffcc');

    const hiddenHtml = renderToStaticMarkup(
      <FloatingCartBubble
        itemCount={3}
        isCartOpen={false}
        isDismissed={false}
        hiddenForClips={true}
        onOpenCart={() => {}}
        onDismiss={() => {}}
      />
    );
    expect(hiddenHtml).toBe('');
  });

  it('renders PollCreateModal and MerchDropModal with ObsidianToggleSwitch and Obsidian 2.0 chrome', () => {
    const pollHtml = renderToStaticMarkup(
      <PollCreateModal
        isOpen={true}
        onClose={() => {}}
        pollVariant="standard"
        setPollVariant={() => {}}
        pollQuestion="Next opener?"
        setPollQuestion={() => {}}
        pollOptions={['Option A', 'Option B']}
        setPollOptions={() => {}}
        pollIsTimed={true}
        setPollIsTimed={() => {}}
        pollTimerDays="1"
        setPollTimerDays={() => {}}
        pollTimerHours="0"
        setPollTimerHours={() => {}}
      />
    );
    expect(pollHtml).toContain('Create Poll');
    expect(pollHtml).toContain('role="switch"');
    expect(pollHtml).toContain('bg-purple-700');

    const merchHtml = renderToStaticMarkup(
      <MerchDropModal
        isOpen={true}
        onClose={() => {}}
        merchDropName="Tour Longsleeve"
        setMerchDropName={() => {}}
        merchDropPrice="35"
        setMerchDropPrice={() => {}}
        merchDropIsTimed={false}
        setMerchDropIsTimed={() => {}}
        merchDropTimerHours="24"
        setMerchDropTimerHours={() => {}}
        merchDropTimerMinutes="0"
        setMerchDropTimerMinutes={() => {}}
        merchDropThumbnail=""
        setMerchDropThumbnail={() => {}}
        merchDropAllowNegotiation={true}
        setMerchDropAllowNegotiation={() => {}}
      />
    );
    expect(merchHtml).toContain('Attach Merch Drop');
    expect(merchHtml).toContain('role="switch"');
    expect(merchHtml).not.toContain('from-rose-600 to-orange-600');
  });

  it('renders NewSongModal and InviteCollaboratorModal with Obsidian 2.0 borders and dark purple CTA', () => {
    const songHtml = renderToStaticMarkup(
      <NewSongModal isOpen={true} onClose={() => {}} onCreate={() => {}} />
    );
    expect(songHtml).toContain('border-white/10');
    expect(songHtml).not.toContain('from-emerald-500 via-cyan-500 to-purple-500');

    const inviteHtml = renderToStaticMarkup(
      <InviteCollaboratorModal
        isOpen={true}
        onClose={() => {}}
        onInvite={() => {}}
        songTitle="Riftbreaker"
      />
    );
    expect(inviteHtml).toContain('border-white/10');
    expect(inviteHtml).toContain('bg-purple-700');
    expect(inviteHtml).not.toContain('from-purple-500 via-pink-500 to-emerald-500');
  });

  it('guarantees zero legacy #00ffcc hex tokens across all 14 upgraded views and modals', () => {
    const upgradedFiles = [
      'src/components/social/modals/ClipsOverlaysModal.tsx',
      'src/components/social/PhotoPitView.tsx',
      'src/components/social/StorefrontView.tsx',
      'src/components/social/ForumView.tsx',
      'src/components/messaging/InboxTerminal.tsx',
      'src/components/social/FloatingCartBubble.tsx',
      'src/components/social/drawers/CartDrawer.tsx',
      'src/components/social/modals/StripeCartCheckoutModal.tsx',
      'src/components/social/modals/TicketEscrowModal.tsx',
      'src/components/social/modals/PollCreateModal.tsx',
      'src/components/social/modals/MerchDropModal.tsx',
      'src/components/social/modals/UploadStoryModal.tsx',
      'src/components/social/modals/EventsDirectoryModal.tsx',
      'src/components/social/modals/EventCompanionModal.tsx',
    ];

    const rootDir = process.cwd();
    for (const relPath of upgradedFiles) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      expect(content.toLowerCase(), `${relPath} should not contain legacy #00ffcc`).not.toContain('#00ffcc');
    }
  });
});
