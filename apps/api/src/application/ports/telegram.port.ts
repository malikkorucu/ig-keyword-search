export interface TelegramChatInfo {
  chatId: string;
  type: string;
  title: string;
}

/** Inline keyboard button: opens a link or copies text to the clipboard. */
export type TelegramButton = { text: string; url: string } | { text: string; copyText: string };

/** Telegram Bot API. */
export abstract class TelegramPort {
  /** false when no bot token is configured. */
  abstract isConfigured(): boolean;
  abstract getBotUsername(): Promise<string>;
  /** buttons: rows of inline keyboard buttons shown under the message. */
  abstract sendMessage(chatId: string, html: string, buttons?: TelegramButton[][]): Promise<void>;
  /** Chats the bot has recently seen (via getUpdates): DMs, groups, channels where it is admin. */
  abstract discoverChats(): Promise<TelegramChatInfo[]>;
}
