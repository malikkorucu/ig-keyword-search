import {
  FakeClock,
  FakeInstagram,
  InMemorySettings,
  InMemoryTokens,
  RecordingNotifier,
} from '../../../test/fakes';
import { InstagramApiError } from '../../domain/instagram-error';
import { BootstrapTokenUseCase } from './bootstrap-token.use-case';
import { RefreshTokenUseCase } from './refresh-token.use-case';
import { ReplaceTokenUseCase } from './replace-token.use-case';
import { toTokenStatus } from './token-status';

const DAY = 24 * 60 * 60 * 1000;

function setup(daysLeft: number | null, neverExpires = false) {
  const clock = new FakeClock();
  const tokens = new InMemoryTokens({
    accessToken: 'old',
    expiresAt: daysLeft === null ? null : new Date(clock.now().getTime() + daysLeft * DAY),
    neverExpires,
    lastRefreshedAt: null,
    lastRefreshAttemptAt: null,
    lastRefreshError: null,
  });
  const instagram = new FakeInstagram();
  const notifier = new RecordingNotifier();
  const settings = new InMemorySettings();
  return {
    clock,
    tokens,
    instagram,
    notifier,
    settings,
    useCase: new RefreshTokenUseCase(tokens, settings, instagram, notifier, clock),
  };
}

describe('RefreshTokenUseCase', () => {
  it('does nothing while more than the threshold remains', async () => {
    const t = setup(30);
    const r = await t.useCase.execute();
    expect(r.refreshed).toBe(false);
    expect(t.tokens.value?.accessToken).toBe('old');
  });

  it('refreshes when fewer than 10 days remain', async () => {
    const t = setup(9);
    const newExpiry = new Date(t.clock.now().getTime() + 60 * DAY);
    t.instagram.refreshResult = { accessToken: 'fresh', expiresAt: newExpiry };
    const r = await t.useCase.execute();
    expect(r.refreshed).toBe(true);
    expect(t.tokens.value).toMatchObject({
      accessToken: 'fresh',
      expiresAt: newExpiry,
      lastRefreshError: null,
    });
  });

  it('uses the threshold from settings', async () => {
    const t = setup(15);
    await t.settings.update({ tokenRefreshThresholdDays: 20 });
    expect((await t.useCase.execute()).refreshed).toBe(true);
  });

  it('refreshes when the expiry is unknown, and always when forced', async () => {
    expect((await setup(null).useCase.execute()).refreshed).toBe(true);
    expect((await setup(50).useCase.execute({ force: true })).refreshed).toBe(true);
  });

  it('treats a refresh that returns the same expiry as a failure', async () => {
    const t = setup(2);
    const sameExpiry = t.tokens.value!.expiresAt;
    t.instagram.refreshResult = { accessToken: 'old', expiresAt: sameExpiry };
    const r = await t.useCase.execute();
    expect(r.refreshed).toBe(false);
    expect(t.tokens.value?.lastRefreshError).toMatch(/uzatmadı/);
    expect(t.notifier.events[0]).toMatchObject({ type: 'token_refresh_failed' });
    expect(toTokenStatus(t.tokens.value, t.clock.now()).critical).toBe(true);
  });

  it('never refreshes a token that does not expire, even when forced', async () => {
    const t = setup(null, true);
    t.instagram.refreshResult = new Error('must not be called');
    const r = await t.useCase.execute({ force: true });
    expect(r.refreshed).toBe(false);
    expect(t.tokens.value?.lastRefreshError).toBeNull();
    expect(toTokenStatus(t.tokens.value, t.clock.now()).critical).toBe(false);
  });

  it('records the failure, notifies, and the status turns critical', async () => {
    const t = setup(5);
    t.instagram.refreshResult = new InstagramApiError('auth', 'Error validating access token', 190);
    const r = await t.useCase.execute();
    expect(r.refreshed).toBe(false);
    expect(t.tokens.value).toMatchObject({
      accessToken: 'old',
      lastRefreshError: 'Error validating access token',
    });
    expect(t.notifier.events[0]).toMatchObject({ type: 'token_refresh_failed' });
    expect(toTokenStatus(t.tokens.value, t.clock.now()).critical).toBe(true);
  });
});

describe('BootstrapTokenUseCase', () => {
  it('seeds the token from env once and resolves its expiry', async () => {
    const tokens = new InMemoryTokens(null);
    const instagram = new FakeInstagram();
    const expiry = new Date('2026-12-01T00:00:00Z');
    instagram.tokenInfo = { isValid: true, expiresAt: expiry, neverExpires: false };
    const useCase = new BootstrapTokenUseCase(tokens, instagram);

    expect(await useCase.execute('env-token')).toBe('initialized');
    expect(tokens.value).toMatchObject({
      accessToken: 'env-token',
      expiresAt: expiry,
    });

    await tokens.saveRefreshed('refreshed', new Date('2027-01-01T00:00:00Z'), new Date());
    expect(await useCase.execute('env-token')).toBe('existing');
    expect(tokens.value?.accessToken).toBe('refreshed');
  });
});

describe('BootstrapTokenUseCase without env token', () => {
  it('reports missing and stores nothing', async () => {
    const tokens = new InMemoryTokens(null);
    expect(await new BootstrapTokenUseCase(tokens, new FakeInstagram()).execute(undefined)).toBe(
      'missing',
    );
    expect(tokens.value).toBeNull();
  });
});

describe('ReplaceTokenUseCase', () => {
  it('stores a valid never-expiring token and clears the previous failure', async () => {
    const t = setup(1);
    await t.tokens.recordRefreshFailure('Meta token süresini uzatmadı', t.clock.now());
    t.instagram.tokenInfo = { isValid: true, expiresAt: null, neverExpires: true };
    const r = await new ReplaceTokenUseCase(t.tokens, t.instagram, t.clock).execute(
      '  system-token ',
    );
    expect(r.replaced).toBe(true);
    expect(t.tokens.value).toMatchObject({
      accessToken: 'system-token',
      neverExpires: true,
      lastRefreshError: null,
    });
    expect(toTokenStatus(t.tokens.value, t.clock.now()).critical).toBe(false);
  });

  it('rejects a token Meta reports as invalid and keeps the old one', async () => {
    const t = setup(1);
    t.instagram.tokenInfo = { isValid: false, expiresAt: null, neverExpires: false };
    const r = await new ReplaceTokenUseCase(t.tokens, t.instagram, t.clock).execute('bad-token');
    expect(r.replaced).toBe(false);
    expect(t.tokens.value?.accessToken).toBe('old');
  });
});
