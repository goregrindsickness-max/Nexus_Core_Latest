import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolvePostAuthorHeaderDisplay } from '../utils/postAuthorHeader';

vi.hoisted(() => {
  if (typeof (globalThis as any).Audio === 'undefined') {
    (globalThis as any).Audio = class {
      preload = 'auto';
      src = '';
      currentTime = 0;
      duration = 0;
      volume = 1;
      addEventListener() {}
      removeEventListener() {}
      pause() {}
      play() {
        return Promise.resolve();
      }
      load() {}
    };
  }
});

import { PostCard } from '../components/social/timeline/PostCard';

const basePostCardProps = (postOverrides: Record<string, any> = {}, extraProps: Record<string, any> = {}) => ({
  post: {
    id: 'post-1',
    timestamp: '2026-12-31T10:00:00Z',
    created_at: '2026-12-31T10:00:00Z',
    authorId: 'user-miguel',
    authorName: 'Miguel Goregrinder',
    authorRole: 'Industry Pro',
    workspace_type: 'industry_pro',
    message: 'New tour dates dropping soon.',
    likes_count: 0,
    ...postOverrides,
  },
  currentUserId: 'viewer-999',
  isCommentsOpen: false,
  commentDraft: '',
  replyingTo: null,
  isEditing: false,
  editingText: '',
  isPostMenuOpen: false,
  isReactionMenuOpen: false,
  isHypeAnimated: false,
  playingSongId: null,
  songProgress: 0,
  songVolumeMuted: false,
  playingTapeId: null,
  tapeProgress: 0,
  isTourExpanded: false,
  isRsvped: false,
  rsvpCount: 0,
  unlockedVipPosts: {},
  selectedSizesMap: {},
  offerStatusMap: {},
  activeNegotiationPostId: null,
  offerValues: {},
  shareToastActive: false,
  onTogglePostMenu: vi.fn(),
  onClosePostMenu: vi.fn(),
  onStartEditing: vi.fn(),
  onCancelEditing: vi.fn(),
  onSaveEditing: vi.fn(),
  onSetEditingText: vi.fn(),
  onShareClick: vi.fn(),
  onOpenBoostModal: vi.fn(),
  onTogglePlaySong: vi.fn(),
  onSeekSong: vi.fn(),
  onToggleMuteSong: vi.fn(),
  onOpenAlbumModalForSong: vi.fn(),
  onOpenAlbumModalForAlbum: vi.fn(),
  onBuyFormat: vi.fn(),
  onVotePoll: vi.fn(),
  onTogglePlayTape: vi.fn(),
  onSeekTape: vi.fn(),
  onStopTape: vi.fn(),
  onOpenLightbox: vi.fn(),
  onToggleTourExpand: vi.fn(),
  onSelectTicketShow: vi.fn(),
  onToggleRsvp: vi.fn(),
  setSelectedSizesMap: vi.fn(),
  setOfferStatusMap: vi.fn(),
  setActiveNegotiationPostId: vi.fn(),
  setOfferValues: vi.fn(),
  openMerchLightbox: vi.fn(),
  onCheckoutMerch: vi.fn(),
  setCartNotice: vi.fn(),
  onToggleComments: vi.fn(),
  onCommentDraftChange: vi.fn(),
  onCommentSubmit: vi.fn(),
  onSetReplyingTo: vi.fn(),
  onTriggerEmojiReact: vi.fn(),
  onOpenReactionMenu: vi.fn(),
  onCloseReactionMenu: vi.fn(),
  onOpenShareModal: vi.fn(),
  ...extraProps,
});

describe('resolvePostAuthorHeaderDisplay & PostCard two-line header', () => {
  it('renders @handle on the primary white line and real/display name in ALL CAPS underneath', () => {
    const res = resolvePostAuthorHeaderDisplay({
      post: {
        authorName: 'Miguel Goregrinder',
        author: {
          id: 'user-miguel',
          name: 'Miguel Goregrinder',
          full_name: 'Miguel Goregrinder',
          console_handle: 'bdmCEO',
        },
      },
    });
    expect(res.primaryLine).toBe('@bdmCEO');
    expect(res.secondaryLine).toBe('MIGUEL GOREGRINDER');

    const html = renderToStaticMarkup(
      <PostCard
        {...basePostCardProps({
          authorName: 'Miguel Goregrinder',
          author: {
            id: 'user-miguel',
            name: 'Miguel Goregrinder',
            full_name: 'Miguel Goregrinder',
            console_handle: '@bdmCEO',
          },
        })}
      />
    );
    expect(html).toContain('@bdmCEO');
    expect(html).toContain('MIGUEL GOREGRINDER');
    // Purple Industry Pro accent on secondary line
    expect(html).toContain('text-[#a78bfa]');
  });

  it('hydrates handle from matchedAuthorProfile when post payload only contains display name', () => {
    const html = renderToStaticMarkup(
      <PostCard
        {...basePostCardProps(
          {
            authorId: 'user-robert',
            authorName: 'Robert Torres',
            authorRole: 'Fan Supporter',
            workspace_type: 'fan_only',
          },
          {
            allProfiles: [
              {
                id: 'user-robert',
                full_name: 'Robert Torres',
                console_handle: 'robslam',
              },
            ],
          }
        )}
      />
    );
    expect(html).toContain('@robslam');
    expect(html).toContain('ROBERT TORRES');
    // Cyan/blue Fan Supporter accent on secondary line
    expect(html).toContain('text-[#00f0ff]');
  });

  it('renders band/label custom_slug on the primary line and band/label name in uppercase underneath', () => {
    const bandRes = resolvePostAuthorHeaderDisplay({
      post: {
        authorName: 'Virulent Excision',
        band_id: 'band-ve',
        author: { name: 'Virulent Excision', isBand: true },
      },
      matchedAuthorBand: {
        id: 'band-ve',
        band_name: 'Virulent Excision',
        custom_slug: 'virulent-excision',
      },
      isArtistOrBand: true,
    });
    expect(bandRes.primaryLine).toBe('@virulent-excision');
    expect(bandRes.secondaryLine).toBe('VIRULENT EXCISION');

    const labelRes = resolvePostAuthorHeaderDisplay({
      post: {
        authorName: 'Pathologically Explicit Recordings',
        author: { name: 'Pathologically Explicit Recordings', custom_slug: 'per-distro' },
      },
      isLabel: true,
    });
    expect(labelRes.primaryLine).toBe('@per-distro');
    expect(labelRes.secondaryLine).toBe('PATHOLOGICALLY EXPLICIT RECORDINGS');
  });

  it('falls back cleanly to showing display name once on primary line and hiding secondary line when no separate handle exists', () => {
    const res = resolvePostAuthorHeaderDisplay({
      post: {
        authorId: 'user-no-handle',
        authorName: 'Robert Torres',
        legalName: 'Robert Torres',
        author: { id: 'user-no-handle', name: 'Robert Torres', full_name: 'Robert Torres' },
      },
    });
    expect(res.primaryLine).toBe('Robert Torres');
    expect(res.secondaryLine).toBeNull();

    const html = renderToStaticMarkup(
      <PostCard
        {...basePostCardProps({
          authorId: 'user-no-handle',
          authorName: 'Robert Torres',
          legalName: 'Robert Torres',
          author: { id: 'user-no-handle', name: 'Robert Torres', full_name: 'Robert Torres' },
        })}
      />
    );
    expect(html).toContain('>Robert Torres<');
    expect(html).not.toContain('ROBERT TORRES');
  });
});
