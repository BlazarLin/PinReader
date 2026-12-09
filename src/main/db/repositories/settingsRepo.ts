import type { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_AI_CONFIG,
  DEFAULT_APP_SETTINGS,
  DEFAULT_SESSION_STATE,
  type AppSettings,
  type SessionState
} from '@shared/types';
import { runInTransaction } from '../connection';

const SETTINGS_KEY = 'app_settings';
const SESSION_KEY = 'session_state';

export class SettingsRepository {
  constructor(private readonly db: DatabaseSync) {}

  getRaw<T>(key: string): T | null {
    const row = this.db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .get(key) as unknown as { value_json: string } | undefined;
    if (!row) return null;
    try {
      return JSON.parse(row.value_json) as T;
    } catch {
      return null;
    }
  }

  setRaw(key: string, value: unknown): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(key, JSON.stringify(value), now);
  }

  getAll(): AppSettings {
    const saved = this.getRaw<Partial<AppSettings>>(SETTINGS_KEY) ?? {};
    const savedSession = this.getRaw<Partial<SessionState>>(SESSION_KEY) ?? saved.session ?? {};

    return {
      ...DEFAULT_APP_SETTINGS,
      ...saved,
      autoCollapseSidebarOnRead:
        typeof saved.autoCollapseSidebarOnRead === 'boolean'
          ? saved.autoCollapseSidebarOnRead
          : DEFAULT_APP_SETTINGS.autoCollapseSidebarOnRead,
      ai: {
        ...DEFAULT_AI_CONFIG,
        ...(saved.ai ?? {})
      },
      session: {
        ...DEFAULT_SESSION_STATE,
        ...savedSession
      }
    };
  }

  update(patch: Partial<AppSettings>): AppSettings {
    const current = this.getAll();
    const merged: AppSettings = {
      ...current,
      ...patch,
      ai: {
        ...current.ai,
        ...(patch.ai ?? {})
      },
      session: {
        ...current.session,
        ...(patch.session ?? {})
      }
    };

    runInTransaction(this.db, () => {
      this.setRaw(SETTINGS_KEY, merged);
      if (patch.session) {
        this.setRaw(SESSION_KEY, merged.session);
      }
    });

    return merged;
  }

  getSession(): SessionState {
    const saved = this.getRaw<Partial<SessionState>>(SESSION_KEY);
    return {
      ...DEFAULT_SESSION_STATE,
      ...(saved ?? {})
    };
  }

  saveSession(session: SessionState): SessionState {
    const normalized: SessionState = {
      ...DEFAULT_SESSION_STATE,
      ...session
    };
    this.setRaw(SESSION_KEY, normalized);
    return normalized;
  }
}
