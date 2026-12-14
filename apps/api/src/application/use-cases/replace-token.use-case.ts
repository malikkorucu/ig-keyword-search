import { describeError } from '../../domain/instagram-error';
import type { ClockPort, InstagramPort, TokenRepository } from '../ports';

export interface ReplaceTokenResult {
  replaced: boolean;
  message: string;
}

/** A token pasted in the panel: checked with Graph `debug_token`, then stored in place of the old one. */
export class ReplaceTokenUseCase {
  constructor(
    private readonly tokens: TokenRepository,
    private readonly instagram: InstagramPort,
    private readonly clock: ClockPort,
  ) {}

  async execute(accessToken: string): Promise<ReplaceTokenResult> {
    const token = accessToken.trim();
    let info;
    try {
      info = await this.instagram.inspectToken(token);
    } catch (error) {
      return { replaced: false, message: `Token doğrulanamadı: ${describeError(error).message}` };
    }
    const now = this.clock.now();
    if (!info.isValid || (info.expiresAt && info.expiresAt <= now))
      return { replaced: false, message: 'Meta bu token için geçersiz ya da süresi dolmuş diyor' };

    await this.tokens.replace(token, info.expiresAt, info.neverExpires, now);
    return {
      replaced: true,
      message: info.neverExpires ? 'Token kaydedildi (süresiz)' : 'Token kaydedildi',
    };
  }
}
