import { describeError } from '../../domain/instagram-error';
import type { TokenState } from '../../domain/models';
import { daysUntil } from '../../domain/token';
import type {
  ClockPort,
  InstagramPort,
  NotifierPort,
  SettingsRepository,
  TokenRepository,
} from '../ports';

export interface RefreshTokenResult {
  refreshed: boolean;
  message: string;
}

/** A refresh that moves the expiry by less than this did not really extend the token. */
const MIN_EXTENSION_MS = 24 * 60 * 60 * 1000;

export class RefreshTokenUseCase {
  constructor(
    private readonly tokens: TokenRepository,
    private readonly settings: SettingsRepository,
    private readonly instagram: InstagramPort,
    private readonly notifier: NotifierPort,
    private readonly clock: ClockPort,
  ) {}

  /** Daily check: refresh when fewer than `tokenRefreshThresholdDays` remain (or always, when forced). */
  async execute(options: { force?: boolean } = {}): Promise<RefreshTokenResult> {
    const token = await this.tokens.get();
    if (!token) return { refreshed: false, message: 'Token tanımlı değil' };
    if (token.neverExpires)
      return { refreshed: false, message: 'Token süresiz, yenileme gerekmiyor' };

    const now = this.clock.now();
    const { tokenRefreshThresholdDays } = await this.settings.get();
    const daysLeft = daysUntil(token.expiresAt, now);
    if (!options.force && daysLeft !== null && daysLeft >= tokenRefreshThresholdDays) {
      return {
        refreshed: false,
        message: `Yenileme gerekmiyor (${Math.floor(daysLeft)} gün kaldı)`,
      };
    }

    let refreshed;
    try {
      refreshed = await this.instagram.refreshLongLivedToken(token.accessToken);
    } catch (error) {
      return this.fail(token, describeError(error).message, now);
    }

    // Meta answers fb_exchange_token for an already long-lived user token with the same token
    // and the same expiry: that is not a refresh, and the token will still die on its date.
    if (
      token.expiresAt &&
      refreshed.expiresAt &&
      refreshed.expiresAt.getTime() - token.expiresAt.getTime() < MIN_EXTENSION_MS
    ) {
      return this.fail(
        token,
        `Meta token süresini uzatmadı (bitiş hâlâ ${refreshed.expiresAt.toISOString().slice(0, 10)}). ` +
          'Ayarlar sayfasından yeni bir token girin (tercihen süresiz system user token).',
        now,
      );
    }

    await this.tokens.saveRefreshed(refreshed.accessToken, refreshed.expiresAt, now);
    return { refreshed: true, message: 'Token yenilendi' };
  }

  private async fail(token: TokenState, message: string, now: Date): Promise<RefreshTokenResult> {
    await this.tokens.recordRefreshFailure(message, now);
    await this.notifier.notify({
      type: 'token_refresh_failed',
      error: message,
      expiresAt: token.expiresAt,
    });
    return { refreshed: false, message: `Token yenilenemedi: ${message}` };
  }
}
