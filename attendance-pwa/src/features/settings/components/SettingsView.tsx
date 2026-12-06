import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Badge, Button, Card, Icon, PageHeader, Switch } from '@/components';
import { DEFAULT_ATTENDANCE_TARGET, ROUTES } from '@/constants';
import {
  useDatabaseHealth,
  useOnlineStatus,
  usePwaStatus,
  useStudentProfile,
  useTheme,
} from '@/hooks';
import {
  applyPwaUpdate,
  checkForPwaUpdate,
  loadStoredAppPreferences,
  promptPwaInstall,
  requestPersistentLocalStorage,
  saveAppPreferences,
} from '@/services';

export function SettingsView() {
  const { theme, toggleTheme } = useTheme();
  const { health } = useDatabaseHealth();
  const isOnline = useOnlineStatus();
  const pwa = usePwaStatus();
  const { profile, updateThreshold, isSaving } = useStudentProfile();

  const [pwaNotice, setPwaNotice] = useState<string | null>(null);

  const [draftGoal, setDraftGoal] = useState<number | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [splitTheoryPractical, setSplitTheoryPractical] = useState(
    () => loadStoredAppPreferences().splitTheoryPractical,
  );
  const [morningReminders, setMorningReminders] = useState(
    () => loadStoredAppPreferences().morningReminders,
  );
  const [lowAttendanceAlerts, setLowAttendanceAlerts] = useState(
    () => loadStoredAppPreferences().lowAttendanceAlerts,
  );

  const handleTogglePreference = (
    key: 'splitTheoryPractical' | 'morningReminders' | 'lowAttendanceAlerts',
    next: boolean,
  ) => {
    if (key === 'splitTheoryPractical') setSplitTheoryPractical(next);
    if (key === 'morningReminders') setMorningReminders(next);
    if (key === 'lowAttendanceAlerts') setLowAttendanceAlerts(next);
    saveAppPreferences({ [key]: next });
  };

  const activeThreshold =
    draftGoal ?? profile?.defaultTargetPercentage ?? DEFAULT_ATTENDANCE_TARGET;

  const handleSaveThreshold = async (nextValue: number) => {
    setDraftGoal(nextValue);
    setSavedToast(false);
    if (profile) {
      await updateThreshold(nextValue);
      setSavedToast(true);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Personalize theme, attendance thresholds & reminders"
        backTo={ROUTES.PROFILE}
        backLabel="Profile"
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Appearance */}
        <Card className="space-y-3">
          <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
            Appearance
          </h2>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#102442] text-aos-yellow dark:border dark:border-[#26262a] dark:bg-[#1a1a1d]">
                <Icon name={theme === 'dark' ? 'moon' : 'sun'} className="h-4.5 w-4.5" />
              </span>
              <div>
                <p className="text-sm font-bold text-aos-navy">Dark Navy Theme</p>
                <p className="text-xs text-aos-muted">
                  Switch between warm cream day mode and dark navy night mode
                </p>
              </div>
            </div>
            <Switch
              checked={theme === 'dark'}
              onChange={toggleTheme}
              ariaLabel="Enable dark theme"
            />
          </div>
        </Card>

        {/* Attendance Thresholds */}
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
              Attendance Threshold
            </h2>
            <Badge variant="primary">{activeThreshold}% Minimum</Badge>
          </div>

          <div>
            <input
              type="range"
              min={50}
              max={95}
              step={5}
              value={activeThreshold}
              disabled={isSaving}
              onChange={(event) => handleSaveThreshold(Number(event.target.value))}
              aria-label="Minimum attendance percentage threshold"
              className="w-full accent-[#ffb900]"
            />
            <div className="mt-1 flex justify-between text-[11px] font-semibold text-aos-muted">
              <span>50%</span>
              <span>75% Default</span>
              <span>95%</span>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {[65, 75, 80, 85].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSaveThreshold(preset)}
                  className={
                    activeThreshold === preset
                      ? 'rounded-full bg-aos-yellow px-3.5 py-1.5 text-xs font-extrabold text-[#102442] shadow-xs dark:text-[#000000]'
                      : 'rounded-full border border-aos-border bg-aos-bg px-3.5 py-1.5 text-xs font-bold text-aos-text hover:border-aos-yellow'
                  }
                >
                  {preset}%
                </button>
              ))}
            </div>
            {savedToast ? (
              <p className="mt-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                Threshold saved to IndexedDB — dashboard warnings updated.
              </p>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-aos-border pt-3">
            <div>
              <p className="text-sm font-bold text-aos-navy">
                Track Theory &amp; Practical Separately
              </p>
              <p className="text-xs text-aos-muted">Warn when lab attendance drops independently</p>
            </div>
            <Switch
              checked={splitTheoryPractical}
              onChange={(next) => handleTogglePreference('splitTheoryPractical', next)}
              ariaLabel="Track theory and practical separately"
            />
          </div>
        </Card>

        {/* Notifications */}
        <Card className="space-y-4">
          <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
            Reminders (UI Preview)
          </h2>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-aos-yellow/25 text-[#102442] dark:text-aos-yellow">
                <Icon name="bell" className="h-4.5 w-4.5" />
              </span>
              <div>
                <p className="text-sm font-bold text-aos-navy">Daily Class Summary</p>
                <p className="text-xs text-aos-muted">Morning briefing at 8:00 AM</p>
              </div>
            </div>
            <Switch
              checked={morningReminders}
              onChange={(next) => handleTogglePreference('morningReminders', next)}
              ariaLabel="Daily class summary reminder"
            />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-aos-border pt-3">
            <div>
              <p className="text-sm font-bold text-aos-navy">Low-Attendance Alerts</p>
              <p className="text-xs text-aos-muted">
                Highlight subjects dipping below {activeThreshold}%
              </p>
            </div>
            <Switch
              checked={lowAttendanceAlerts}
              onChange={(next) => handleTogglePreference('lowAttendanceAlerts', next)}
              ariaLabel="Low attendance alerts"
            />
          </div>
        </Card>

        {/* Local Storage & Backup */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
              Offline Storage
            </h2>
            <Badge variant={health?.isReady ? 'success' : 'neutral'}>
              {health?.isReady ? `${health.databaseName} Ready` : 'IndexedDB'}
            </Badge>
          </div>
          <p className="text-xs text-aos-muted">
            Dexie.js local storage is active for offline persistence. Student records never enter
            shared HTTP caches.
          </p>
          <Link to={ROUTES.BACKUP} className="block pt-1">
            <Button variant="secondary" fullWidth>
              Open Backup &amp; Restore
            </Button>
          </Link>
        </Card>

        {/* Offline-First PWA Status & Safe Updates */}
        <Card className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold tracking-widest text-aos-muted uppercase">
              Offline-First PWA &amp; Updates
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={isOnline ? 'success' : 'warning'}>
                {isOnline ? 'Online' : 'Offline Mode'}
              </Badge>
              <Badge variant={pwa.isOfflineReady ? 'success' : 'neutral'}>
                {pwa.isOfflineReady ? 'App Shell Cached' : 'SW Active'}
              </Badge>
              {pwa.isStandalone ? <Badge variant="primary">Installed PWA</Badge> : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
            <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
              <p className="text-[10px] font-bold text-aos-muted">App Mode</p>
              <p className="mt-0.5 font-extrabold text-aos-navy">
                {pwa.isStandalone ? 'Standalone PWA' : 'Web Browser'}
              </p>
            </div>
            <div className="rounded-xl border border-aos-border bg-aos-bg/65 p-2.5">
              <p className="text-[10px] font-bold text-aos-muted">Storage Protection</p>
              <p className="mt-0.5 font-extrabold text-aos-navy">
                {pwa.persistentStorage ? 'Persistent' : 'Standard IndexedDB'}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-aos-border bg-aos-bg/65 p-2.5 sm:col-span-1">
              <p className="text-[10px] font-bold text-aos-muted">Update Policy</p>
              <p className="mt-0.5 font-extrabold text-aos-navy">
                {pwa.needRefresh ? 'Update Ready' : 'Safe Prompted'}
              </p>
            </div>
          </div>

          {pwaNotice ? <p className="text-xs font-bold text-aos-navy">{pwaNotice}</p> : null}

          <div className="flex flex-wrap gap-2">
            {pwa.needRefresh ? (
              <Button
                size="sm"
                variant="primary"
                disabled={pwa.isUpdating}
                onClick={applyPwaUpdate}
              >
                {pwa.isUpdating ? 'Updating...' : 'Apply Safe Update'}
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={!isOnline}
                onClick={async () => {
                  const status = await checkForPwaUpdate();
                  setPwaNotice(
                    status === 'updated'
                      ? 'Update downloaded and ready to apply.'
                      : status === 'up-to-date'
                        ? 'You are running the latest offline version.'
                        : 'Update check unavailable offline.',
                  );
                }}
              >
                <Icon name="refresh" className="h-3.5 w-3.5" />
                Check for Updates
              </Button>
            )}

            {pwa.canInstall && !pwa.isStandalone ? (
              <Button
                size="sm"
                variant="primary"
                onClick={async () => {
                  const outcome = await promptPwaInstall();
                  if (outcome === 'accepted') {
                    setPwaNotice('AttendanceOS installed for standalone offline launch.');
                  }
                }}
              >
                <Icon name="download" className="h-3.5 w-3.5" />
                Install App
              </Button>
            ) : null}

            {pwa.persistentStorage === false ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  const granted = await requestPersistentLocalStorage();
                  setPwaNotice(
                    granted
                      ? 'Persistent storage enabled to protect local attendance data.'
                      : 'Browser kept standard IndexedDB storage quota.',
                  );
                }}
              >
                Protect Offline Storage
              </Button>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  );
}
