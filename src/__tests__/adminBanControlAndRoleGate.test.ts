import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  LOCAL_BLACKLIST_STORAGE_KEY,
  LOCAL_REPORTS_STORAGE_KEY,
  AdminBlacklistRecord,
  AdminModerationReport,
  normalizeRestrictionTarget,
  createAdminBlacklistEntry,
  removeAdminBlacklistEntry,
  resolveAdminModerationReport,
  fetchAdminModerationState,
  isBlacklistTargetMatched,
  isRecordExpired,
} from '../services/adminModerationService';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Role-Gated Admin Access & Obsidian 2.0 Ban Control Modal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('1. Role-Gated Access Wiring (No Broken Client PIN Wall)', () => {
    it('gates the 5-tap header logo shortcut strictly to verified admins and opens the console directly', () => {
      const headerSrc = readProjectFile('src/components/social/navigation/FeedTopHeader.tsx');
      expect(headerSrc).toContain('isClientAdmin');
      expect(headerSrc).toContain('if (!isClientAdmin(userProfile)) return;');
      expect(headerSrc).toContain('onOpenAdminConsole');
    });

    it('exposes Ban Control & Moderation in LeftProfileDrawer strictly for verified admins', () => {
      const drawerSrc = readProjectFile('src/components/social/drawers/LeftProfileDrawer.tsx');
      expect(drawerSrc).toContain('isClientAdmin(userProfile) && onOpenAdminConsole');
      expect(drawerSrc).toContain('Ban Control & Moderation');
    });

    it('gates AdminConsoleModal open state in SocialModalsOverlay on verified admin role', () => {
      const overlaySrc = readProjectFile('src/components/social/modals/SocialModalsOverlay.tsx');
      expect(overlaySrc).toContain('isOpen={isAdminMode && isClientAdmin(userProfile)}');
      expect(overlaySrc).toContain('portalRole={portalRole}');
    });

    it('protects every /api/admin/moderation/* server route with requireAdmin', () => {
      const adminRouteSrc = readProjectFile('server/routes/admin.ts');
      expect(adminRouteSrc).toContain("'/api/admin/moderation/state', requireAdmin");
      expect(adminRouteSrc).toContain("'/api/admin/moderation/blacklist',\n  requireAdmin");
      expect(adminRouteSrc).toContain("'/api/admin/moderation/blacklist/:id',\n  requireAdmin");
      expect(adminRouteSrc).toContain("'/api/admin/moderation/reports/:id',\n  requireAdmin");
      expect(adminRouteSrc).toContain("'/api/moderation/reports',\n  requireAuth");

      const serverIndexSrc = readProjectFile('server/index.ts');
      expect(serverIndexSrc).toContain('app.use(adminRouter);');
    });
  });

  describe('2. Obsidian 2.0 Visual Hygiene in AdminConsoleModal', () => {
    it('uses canonical Obsidian 2.0 workspace theming and removes legacy slop/roleplay artifacts', () => {
      const modalSrc = readProjectFile('src/components/social/modals/AdminConsoleModal.tsx');
      expect(modalSrc).toContain('resolveObsidianWorkspaceTheme');
      expect(modalSrc).toContain('Ban Control & Moderation');
      expect(modalSrc).not.toContain('OMEGA LEVEL ACCESS');
      expect(modalSrc).not.toContain('animate-ping');
      expect(modalSrc).not.toContain('border-l-2');
      expect(modalSrc).not.toContain('border-l-4');
      expect(modalSrc).not.toContain('window.confirm');
      expect(modalSrc).not.toContain('window.alert');
    });
  });

  describe('3. Offline-Safe Blacklist & Moderation Workflows', () => {
    it('normalizes email and handle restriction targets consistently', () => {
      expect(normalizeRestrictionTarget('email', '  Spammer@Example.COM  ')).toBe('spammer@example.com');
      expect(normalizeRestrictionTarget('handle', 'TrollUser')).toBe('@trolluser');
      expect(normalizeRestrictionTarget('handle', '@AlreadyPrefixed')).toBe('@alreadyprefixed');
      expect(normalizeRestrictionTarget('band', '  Fake Band  ')).toBe('fake band');
    });

    it('creates, deduplicates, matches, and revokes blacklist entries offline', async () => {
      const created = await createAdminBlacklistEntry({
        type: 'email',
        value: 'badactor@test.io',
        reason: 'Ticket scammer',
        duration: '30d',
        actorEmail: 'goregrindsickness@gmail.com',
        offlineReadOnly: true,
        currentRecords: [],
      });

      expect(created.error).toBeUndefined();
      expect(created.source).toBe('offline-local');
      expect(created.record?.value).toBe('badactor@test.io');
      expect(created.record?.expires_at).toBeTruthy();
      expect(created.records).toHaveLength(1);

      const persisted = JSON.parse(localStorage.getItem(LOCAL_BLACKLIST_STORAGE_KEY) || '[]');
      expect(persisted).toHaveLength(1);

      const dup = await createAdminBlacklistEntry({
        type: 'email',
        value: 'BADACTOR@TEST.IO',
        duration: 'permanent',
        offlineReadOnly: true,
        currentRecords: created.records,
      });
      expect(dup.error).toContain('already restricted');
      expect(dup.records).toHaveLength(1);

      expect(
        isBlacklistTargetMatched(created.records, { email: 'badactor@test.io' })?.id
      ).toBe(created.record?.id);

      const expiredRecord: AdminBlacklistRecord = {
        id: 'expired-1',
        type: 'handle',
        value: '@oldban',
        expires_at: new Date(Date.now() - 60_000).toISOString(),
        created_at: new Date(Date.now() - 120_000).toISOString(),
      };
      expect(isRecordExpired(expiredRecord)).toBe(true);
      expect(isBlacklistTargetMatched([expiredRecord], { handle: '@oldban' })).toBeNull();

      const afterRevoke = await removeAdminBlacklistEntry({
        id: created.record!.id,
        offlineReadOnly: true,
        currentRecords: created.records,
      });
      expect(afterRevoke.records).toHaveLength(0);
    });

    it('resolves moderation reports, syncs bans to blacklist, and supports reopening', async () => {
      const sampleReport: AdminModerationReport = {
        id: 'rep-101',
        reportedProfileName: '@scalper99',
        targetType: 'handle',
        targetValue: '@scalper99',
        reason: 'Fake ticket resale links',
        status: 'pending',
        timestamp: new Date().toISOString(),
      };

      const banned = await resolveAdminModerationReport({
        report: sampleReport,
        action: 'ban_14d',
        notes: 'Verified fake checkout URLs',
        alsoBlacklist: true,
        targetType: 'handle',
        targetValue: '@scalper99',
        actorEmail: 'goregrindsickness@gmail.com',
        offlineReadOnly: true,
        currentReports: [sampleReport],
        currentBlacklist: [],
      });

      expect(banned.blacklistAdded).toBe(true);
      expect(banned.reports[0].status).toBe('resolved');
      expect(banned.reports[0].resolution).toBe('14-Day Ban');
      expect(banned.reports[0].resolutionNotes).toBe('Verified fake checkout URLs');
      expect(banned.blacklist).toHaveLength(1);
      expect(banned.blacklist[0].value).toBe('@scalper99');
      expect(banned.blacklist[0].duration).toBe('14d');

      const storedReports = JSON.parse(localStorage.getItem(LOCAL_REPORTS_STORAGE_KEY) || '[]');
      expect(storedReports[0].status).toBe('resolved');

      const reopened = await resolveAdminModerationReport({
        report: banned.reports[0],
        action: 'reopen',
        offlineReadOnly: true,
        currentReports: banned.reports,
        currentBlacklist: banned.blacklist,
      });
      expect(reopened.reports[0].status).toBe('pending');
      expect(reopened.reports[0].resolution).toBeUndefined();
    });

    it('hydrates user-submitted local reports into the admin moderation queue while offline', async () => {
      localStorage.setItem(
        'nexus_user_reports_fan-42',
        JSON.stringify([
          {
            id: 'user-rep-1',
            reportedProfileName: 'Spam Account',
            reason: 'Harassment in pit wall',
            status: 'pending',
            submittedAt: new Date().toISOString(),
          },
        ])
      );

      const state = await fetchAdminModerationState({ offlineReadOnly: true });
      expect(state.source).toBe('offline-local');
      expect(state.reports.some((r) => r.id === 'user-rep-1')).toBe(true);
    });
  });
});
