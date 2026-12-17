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
import { formatTelegramMessage, matchButtons } from './telegram-message';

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
    if (!this.telegram.isConfigured()) return;
    const chats = await this.chats.findActive();
    if (chats.length === 0) return;

    const text = formatTelegramMessage(event);
    const buttons = await this.buttonsFor(event);
    await Promise.all(
      chats.map(async (chat) => {
        try {
          await this.send(chat.chatId, text, buttons);
          await this.chats.recordResult(chat.id, null, this.clock.now());
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.error(`${chat.chatId} gönderilemedi: ${message}`);
          await this.chats.recordResult(chat.id, message, this.clock.now());
        }
      }),
    );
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
