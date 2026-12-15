import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  extractYouTubeVideoId,
  filterAndSortForumThreads,
} from '@/src/components/social/ForumView';
import {
  FORUM_SYNC_CACHE_KEY,
  getForumCommentVotesMap,
  getForumUserVotesMap,
  isForumSchemaMissingColumnError,
  isUserForumThread,
  resolveForumIdentityScope,
  setForumCommentVote,
  setForumUserVote,
  fetchForumThreadsAndComments,
} from '@/src/services/forumHighlightService';
import { invalidateSupabaseQueryCache } from '@/src/lib/supabaseQueryCache';

const UPGRADE_SAMPLE_THREADS = [
  {
    id: 'u-1',
    title: 'Raw Chainsaw HM-2 Settings',
    content: 'All knobs dimed into a clean tube power amp.',
    category: 'Gear & Rig',
    genre: 'Death Metal',
    primaryGenre: 'Extreme Metal',
    author: '@HM2Worship',
    votes: 42,
    createdAt: '2026-12-01T10:00:00.000Z',
    comments: [
      {
        id: 'c-1',
        author: '@PedalFreak',
        text: 'Try Boss MT-2 stacked before it.',
        replies: [
          {
            id: 'r-1',
            author: '@TubeAmp',
            text: 'Celestion V30 speaker cone breaks up nicely.',
          },
        ],
      },
    ],
  },
  {
    id: 'u-2',
    title: 'Underground Tape Demo Trade',
    content: 'Looking for early rehearsal cassettes.',
    category: 'Recommendations',
    genre: 'Black Metal',
    primaryGenre: 'Extreme Metal',
    author: '@CassetteCrypt',
    votes: 110,
    createdAt: '2026-12-02T10:00:00.000Z',
    comments: [],
  },
  {
    id: 'u-3',
    title: 'Blast Beat Foot Technique',
    content: 'Swivel vs heel-toe above 250 bpm.',
    category: 'Show & Fest',
    genre: 'Grindcore',
    primaryGenre: 'Extreme Metal',
    author: '@SnarePing',
    votes: 110,
    createdAt: '2026-12-03T10:00:00.000Z',
    comments: [],
  },
];

describe('Invariant 11: Forum Upgrade P0/P1/P2 Safety & Filters', () => {
  beforeEach(() => {
    localStorage.clear();
    invalidateSupabaseQueryCache();
  });

  it('supports Top sorting (with recency tie-breaker), Unanswered filtering, and search across category, genre, and comments/replies', () => {
    const topSorted = filterAndSortForumThreads(UPGRADE_SAMPLE_THREADS, {
      category: 'All',
      sort: 'top',
      primaryGenre: 'All',
      microGenre: 'All',
      subscribedSpaces: [],
      searchQuery: '',
    });
    expect(topSorted.map((t) => t.id)).toEqual(['u-3', 'u-2', 'u-1']);

    const unanswered = filterAndSortForumThreads(UPGRADE_SAMPLE_THREADS, {
      category: 'All',
      sort: 'unanswered',
      primaryGenre: 'All',
      microGenre: 'All',
      subscribedSpaces: [],
      searchQuery: '',
    });
    expect(unanswered.map((t) => t.id)).toEqual(['u-3', 'u-2']);

    const byCommentText = filterAndSortForumThreads(UPGRADE_SAMPLE_THREADS, {
      category: 'All',
      sort: 'hot',
      primaryGenre: 'All',
      microGenre: 'All',
      subscribedSpaces: [],
      searchQuery: 'mt-2',
    });
    expect(byCommentText.map((t) => t.id)).toEqual(['u-1']);

    const byReplyText = filterAndSortForumThreads(UPGRADE_SAMPLE_THREADS, {
      category: 'All',
      sort: 'hot',
      primaryGenre: 'All',
      microGenre: 'All',
      subscribedSpaces: [],
      searchQuery: 'celestion v30',
    });
    expect(byReplyText.map((t) => t.id)).toEqual(['u-1']);

    const byCategory = filterAndSortForumThreads(UPGRADE_SAMPLE_THREADS, {
      category: 'All',
      sort: 'hot',
      primaryGenre: 'All',
      microGenre: 'All',
      subscribedSpaces: [],
      searchQuery: 'recommendations',
    });
    expect(byCategory.map((t) => t.id)).toEqual(['u-2']);
  });

  it('extracts valid 11-char YouTube IDs and rejects invalid/non-YouTube URLs with null', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/T1guyOBl880?si=xyz')).toBe('T1guyOBl880');
    expect(extractYouTubeVideoId('https://youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(extractYouTubeVideoId('T1guyOBl880')).toBe('T1guyOBl880');

    expect(extractYouTubeVideoId('')).toBeNull();
    expect(extractYouTubeVideoId('https://example.com/video/12345678901')).toBeNull();
    expect(extractYouTubeVideoId('not a valid link')).toBeNull();
    expect(extractYouTubeVideoId('https://youtube.com/watch?v=short')).toBeNull();
  });

  it('isolates Band vs Personal identity scopes and removes hardcoded owner bypasses', () => {
    const bandScope = resolveForumIdentityScope(
      { id: 'user-1', name: 'Alex Member', console_handle: 'alex' },
      { id: 'band-99', name: 'Virulent Excision', custom_slug: 'virulent-excision', avatar_url: '/band.png' },
      'band',
      'alex',
      '/personal.png'
    );
    expect(bandScope.isBandWorkspace).toBe(true);
    expect(bandScope.bandId).toBe('band-99');
    expect(bandScope.workspaceType).toBe('band');
    expect(bandScope.authorHandle).toBe('Virulent Excision');
    expect(bandScope.avatarUrl).toBe('/band.png');

    const personalScope = resolveForumIdentityScope(
      { id: 'user-1', name: 'Alex Member', console_handle: 'alex' },
      { id: 'band-99', name: 'Virulent Excision' },
      'fan',
      'alex',
      '/personal.png'
    );
    expect(personalScope.isBandWorkspace).toBe(false);
    expect(personalScope.bandId).toBeNull();
    expect(personalScope.workspaceType).toBe('fan');
    expect(personalScope.authorHandle).toBe('@alex');
    expect(personalScope.avatarUrl).toBe('/personal.png');

    // Legacy hardcoded handles or upvoted threads must NEVER grant ownership to another user
    const strangersProfile = { id: 'other-user-999', name: 'Other Scene Member', handle: 'other_member' };
    const legacyHandles = ['@miguel', '@goregrind', '@goregrinder', '@goregrindsickness', '@bdmceo', '@fan', 'you'];
    for (const handle of legacyHandles) {
      const foreignThread = {
        id: `foreign-${handle}`,
        author: handle,
        user_id: 'different-owner-uuid',
        userVote: 'up' as const,
      };
      expect(isUserForumThread(foreignThread, strangersProfile, 'other_member')).toBe(false);
    }

    // Matching user_id or active band_id grants ownership
    expect(
      isUserForumThread(
        { id: 'mine-1', author: '@Anyone', user_id: 'other-user-999' },
        strangersProfile,
        'other_member'
      )
    ).toBe(true);
    expect(
      isUserForumThread(
        { id: 'band-thread-1', author: 'Virulent Excision', band_id: 'band-99', user_id: 'creator-1' },
        strangersProfile,
        'other_member',
        'other-user-999',
        { id: 'band-99', name: 'Virulent Excision' },
        'band'
      )
    ).toBe(true);
    expect(
      isUserForumThread(
        { id: 'band-thread-1', author: 'Virulent Excision', band_id: 'band-99', user_id: 'creator-1' },
        strangersProfile,
        'other_member',
        'other-user-999',
        { id: 'band-100', name: 'Other Band' },
        'band'
      )
    ).toBe(false);
  });

  it('persists per-user thread and comment vote state in localStorage', () => {
    setForumUserVote('uid-abc', 'thread-1', 'up');
    setForumCommentVote('uid-abc', 'comment-1', 'down');

    expect(getForumUserVotesMap('uid-abc')['thread-1']).toBe('up');
    expect(getForumCommentVotesMap('uid-abc')['comment-1']).toBe('down');
    expect(getForumUserVotesMap('uid-other')['thread-1']).toBeUndefined();
  });

  it('detects Postgres/PostgREST missing-column errors and falls back cleanly in fetchForumThreadsAndComments', async () => {
    expect(isForumSchemaMissingColumnError({ code: '42703', message: 'column primary_genre does not exist' })).toBe(true);
    expect(isForumSchemaMissingColumnError({ code: 'PGRST204', message: "Could not find the 'band_id' column" })).toBe(true);
    expect(isForumSchemaMissingColumnError({ code: '42501', message: 'permission denied' })).toBe(false);

    let threadSelectCalls = 0;
    const mockClient: any = {
      from: vi.fn((table: string) => {
        if (table === 'forum_threads') {
          return {
            select: vi.fn(() => {
              threadSelectCalls += 1;
              const isFirstAttempt = threadSelectCalls === 1;
              return {
                order: vi.fn(() => ({
                  limit: vi.fn(async () =>
                    isFirstAttempt
                      ? { data: null, error: { code: '42703', message: 'column forum_threads.band_id does not exist' } }
                      : {
                          data: [
                            {
                              id: 'db-t1',
                              title: 'Fallback Worked',
                              content: 'Loaded via core columns',
                              category: 'Discussion',
                              genre: 'Death Metal',
                              author: '@SceneUser',
                              user_id: 'uid-1',
                              votes: 3,
                              created_at: '2026-12-01T00:00:00.000Z',
                            },
                          ],
                          error: null,
                        }
                  ),
                })),
              };
            }),
          };
        }
        return {
          select: vi.fn(() => ({
            order: vi.fn(() => ({
              limit: vi.fn(async () => ({ data: [], error: null })),
            })),
          })),
        };
      }),
    };

    const result = await fetchForumThreadsAndComments(mockClient);
    expect(FORUM_SYNC_CACHE_KEY).toBe('forum:sync:default');
    expect(result.hadError).toBe(false);
    expect(Array.isArray(result.threadsData)).toBe(true);
    expect(Array.isArray(result.commentsData)).toBe(true);
    expect(result.threadsData).toHaveLength(1);
    expect(result.threadsData[0].id).toBe('db-t1');
    expect(threadSelectCalls).toBe(2);
  });
});
