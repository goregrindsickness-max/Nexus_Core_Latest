import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
  registerBackHandler,
  triggerTopBackHandler,
  clearBackHandlersForTest,
} from '../../utils/swipeBackRegistry';
import { triggerSafeRemoteFileDownload } from '../../utils/financeExport';

describe('Android Pre-APK Readiness Invariants', () => {
  beforeEach(() => {
    clearBackHandlersForTest();
  });

  it('has all required Android res icons, adaptive XMLs, splash, styles, strings, notification icon, and beep.wav', () => {
    const resRoot = path.resolve(process.cwd(), 'android/app/src/main/res');
    const requiredPaths = [
      'values/strings.xml',
      'values/styles.xml',
      'values/ic_launcher_background.xml',
      'mipmap-anydpi-v26/ic_launcher.xml',
      'mipmap-anydpi-v26/ic_launcher_round.xml',
      'mipmap-mdpi/ic_launcher.png',
      'mipmap-hdpi/ic_launcher.png',
      'mipmap-xhdpi/ic_launcher.png',
      'mipmap-xxhdpi/ic_launcher.png',
      'mipmap-xxxhdpi/ic_launcher.png',
      'mipmap-xxxhdpi/ic_launcher_round.png',
      'mipmap-xxxhdpi/ic_launcher_foreground.png',
      'drawable/splash.png',
      'drawable/ic_stat_notification.xml',
      'drawable-mdpi/ic_stat_name.png',
      'drawable-hdpi/ic_stat_name.png',
      'drawable-xhdpi/ic_stat_name.png',
      'drawable-xxhdpi/ic_stat_name.png',
      'drawable-xxxhdpi/ic_stat_name.png',
      'raw/beep.wav',
    ];

    for (const rel of requiredPaths) {
      const full = path.join(resRoot, rel);
      expect(fs.existsSync(full), `Missing Android resource: ${rel}`).toBe(true);
      expect(fs.statSync(full).size, `Empty Android resource: ${rel}`).toBeGreaterThan(0);
    }

    // Ensure no conflicting ic_stat_notification.png exists alongside ic_stat_notification.xml
    expect(
      fs.existsSync(path.join(resRoot, 'drawable/ic_stat_notification.png')),
      'Duplicate resource: drawable/ic_stat_notification.png must not coexist with drawable/ic_stat_notification.xml'
    ).toBe(false);

    const notifXml = fs.readFileSync(path.join(resRoot, 'drawable/ic_stat_notification.xml'), 'utf8');
    expect(notifXml).toContain('@drawable/ic_stat_name');

    // Guard against duplicate base names (e.g. foo.png + foo.xml) inside any res/ folder
    for (const folder of fs.readdirSync(resRoot)) {
      const folderPath = path.join(resRoot, folder);
      if (!fs.statSync(folderPath).isDirectory()) continue;
      const seenBaseNames = new Map<string, string[]>();
      for (const file of fs.readdirSync(folderPath)) {
        const ext = path.extname(file);
        const base = ext ? file.slice(0, -ext.length) : file;
        const list = seenBaseNames.get(base) || [];
        list.push(file);
        seenBaseNames.set(base, list);
      }
      for (const [base, files] of seenBaseNames.entries()) {
        expect(
          files.length,
          `Duplicate Android resource base name "${base}" in ${folder}: ${files.join(', ')}`
        ).toBe(1);
      }
    }

    const styles = fs.readFileSync(path.join(resRoot, 'values/styles.xml'), 'utf8');
    expect(styles).toContain('AppTheme.NoActionBarLaunch');
    expect(styles).toContain('#090A0F');

    const strings = fs.readFileSync(path.join(resRoot, 'values/strings.xml'), 'utf8');
    expect(strings).toContain('Nexus Core');
  });

  it('dispatches Android hardware Back to JS before moveTaskToBack in MainActivity.java', () => {
    const mainActivity = fs.readFileSync(
      path.resolve(process.cwd(), 'android/app/src/main/java/com/nexus/core/MainActivity.java'),
      'utf8'
    );
    expect(mainActivity).toContain('__nexusDispatchNativeBack');
    expect(mainActivity).toContain('dispatchBackToWebView()');
    expect(mainActivity).not.toContain('keyCode == KeyEvent.KEYCODE_BACK && isAudioActive');
  });

  it('closes overlays in strict priority order: Lightbox (35) -> SongWorkspace modals (25) -> Studio session (20) -> App root (0)', () => {
    const closed: string[] = [];

    registerBackHandler('app-root', {
      priority: 0,
      canGoBack: () => true,
      goBack: () => closed.push('app-root'),
    });
    registerBackHandler('studio-workspace-session', {
      priority: 20,
      canGoBack: () => !closed.includes('studio-session'),
      goBack: () => closed.push('studio-session'),
    });
    registerBackHandler('song-workspace-modals', {
      priority: 25,
      canGoBack: () => !closed.includes('song-modal'),
      goBack: () => closed.push('song-modal'),
    });
    registerBackHandler('photo-lightbox-modal', {
      priority: 35,
      canGoBack: () => !closed.includes('lightbox'),
      goBack: () => closed.push('lightbox'),
    });

    expect(triggerTopBackHandler()).toBe(true);
    expect(triggerTopBackHandler()).toBe(true);
    expect(triggerTopBackHandler()).toBe(true);
    expect(triggerTopBackHandler()).toBe(true);
    expect(closed).toEqual(['lightbox', 'song-modal', 'studio-session', 'app-root']);
  });

  it('gracefully rejects empty remote download URLs without throwing', async () => {
    const messages: string[] = [];
    const res = await triggerSafeRemoteFileDownload({
      url: '   ',
      filename: 'stem.wav',
      triggerNotification: (m) => messages.push(m),
    });
    expect(res).toBe('failed');
    expect(messages.length).toBeGreaterThan(0);
  });
});
