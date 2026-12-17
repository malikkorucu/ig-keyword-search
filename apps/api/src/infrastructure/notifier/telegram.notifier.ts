import { Injectable, Logger } from '@nestjs/common';
import {
  ClockPort,
  NotifierPort,
  SettingsRepository,
  TelegramChatRepository,
  TelegramPort,
  type NotifierEvent,
  type TelegramButton,
} from '../../application/ports';
import type { Match } from '../../domain/models';
import { formatTelegramMessage, matchButtons } from './telegram-message';

const TEST_HEADER = '🧪 <b>TEST</b> — gerçek eşleşme değil, butonları denemek için\n\n';

export interface TelegramDeliveryResult {
  /** Active chats the message was attempted on. */
  chats: number;
  failures: Array<{ chatId: string; error: string }>;
}

/** Sends every event to all active Telegram chats; one failing chat does not affect the others. */
@Injectable()
export class TelegramNotifier extends NotifierPort {
  private readonly logger = new Logger('TelegramNotifier');

  constructor(
    private readonly telegram: TelegramPort,
    private readonly chats: TelegramChatRepository,
    private readonly clock: ClockPort,
    private readonly settings: SettingsRepository,
  ) {
    super();
  }

  async notify(event: NotifierEvent): Promise<void> {
    await this.deliver(event);
  }

  /** A match alert exactly as the real one looks (buttons included), marked as a test. */
  sendTestMatch(match: Match): Promise<TelegramDeliveryResult> {
    return this.deliver({ type: 'match', match }, TEST_HEADER);
  }

  private async deliver(event: NotifierEvent, header = ''): Promise<TelegramDeliveryResult> {
    const result: TelegramDeliveryResult = { chats: 0, failures: [] };
    if (!this.telegram.isConfigured()) return result;
    const chats = await this.chats.findActive();
    result.chats = chats.length;
    if (chats.length === 0) return result;

    const text = header + formatTelegramMessage(event);
    const buttons = await this.buttonsFor(event);
    await Promise.all(
      chats.map(async (chat) => {
        try {
          await this.send(chat.chatId, text, buttons);
          await this.chats.recordResult(chat.id, null, this.clock.now());
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error(`${chat.chatId} gönderilemedi: ${message}`);
          result.failures.push({ chatId: chat.chatId, error: message });
          await this.chats.recordResult(chat.id, message, this.clock.now());
        }
      }),
    );
    return result;
  }

  private async buttonsFor(event: NotifierEvent): Promise<TelegramButton[][] | undefined> {
    if (event.type !== 'match') return undefined;
    try {
      const { dmTemplate } = await this.settings.get();
      return matchButtons(event.match, dmTemplate);
    } catch (error) {
      this.logger.warn(`DM butonları hazırlanamadı: ${String(error)}`);
      return undefined;
    }
  }

  /** The alert matters more than its buttons: if Telegram rejects them, send it plain. */
  private async send(chatId: string, text: string, buttons?: TelegramButton[][]): Promise<void> {
    if (!buttons) return this.telegram.sendMessage(chatId, text);
    try {
      await this.telegram.sendMessage(chatId, text, buttons);
    } catch (error) {
      if ((error as { code?: number }).code !== 400) throw error;
      this.logger.warn(`${chatId} butonları reddetti, butonsuz gönderiliyor: ${String(error)}`);
      await this.telegram.sendMessage(chatId, text);
    }
  }
}
