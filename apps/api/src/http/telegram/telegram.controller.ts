import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  type CreateTelegramChatInput,
  createTelegramChatSchema,
  type DiscoveredTelegramChatDto,
  type TelegramChatDto,
  type TelegramStatusDto,
  type UpdateTelegramChatInput,
  updateTelegramChatSchema,
} from '@igw/shared';
import {
  AccountRepository,
  ClockPort,
  MatchRepository,
  TelegramChatRepository,
  TelegramPort,
} from '../../application/ports';
import type { Match } from '../../domain/models';
import { escapeHtml } from '../../infrastructure/notifier/telegram-message';
import { TelegramNotifier } from '../../infrastructure/notifier/telegram.notifier';
import { presentTelegramChat } from '../common/presenters';
import { ZodValidationPipe } from '../common/zod-validation.pipe';

@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly telegram: TelegramPort,
    private readonly chats: TelegramChatRepository,
    private readonly clock: ClockPort,
    private readonly notifier: TelegramNotifier,
    private readonly matches: MatchRepository,
    private readonly accounts: AccountRepository,
  ) {}

  @Get()
  async status(): Promise<TelegramStatusDto> {
    const chats = (await this.chats.list()).map(presentTelegramChat);
    if (!this.telegram.isConfigured())
      return { configured: false, botUsername: null, botError: null, chats };
    try {
      return {
        configured: true,
        botUsername: await this.telegram.getBotUsername(),
        botError: null,
        chats,
      };
    } catch (error) {
      return { configured: true, botUsername: null, botError: (error as Error).message, chats };
    }
  }

  @Get('discover')
  async discover(): Promise<DiscoveredTelegramChatDto[]> {
    const [found, existing] = await Promise.all([this.telegram.discoverChats(), this.chats.list()]);
    const added = new Set(existing.map((c) => c.chatId));
    return found.map((c) => ({ ...c, alreadyAdded: added.has(c.chatId) }));
  }

  @Post('chats')
  async create(
    @Body(new ZodValidationPipe(createTelegramChatSchema)) body: CreateTelegramChatInput,
  ): Promise<TelegramChatDto> {
    return presentTelegramChat(await this.chats.create(body.chatId, body.label));
  }

  @Patch('chats/:id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateTelegramChatSchema)) body: UpdateTelegramChatInput,
  ): Promise<TelegramChatDto> {
    const chat = await this.chats.setActive(id, body.active);
    if (!chat) throw new NotFoundException('Chat bulunamadı');
    return presentTelegramChat(chat);
  }

  @Delete('chats/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    if (!(await this.chats.delete(id))) throw new NotFoundException('Chat bulunamadı');
  }

  @Post('chats/:id/test')
  @HttpCode(HttpStatus.OK)
  async test(@Param('id', ParseUUIDPipe) id: string): Promise<{ ok: boolean; message: string }> {
    const chat = await this.chats.findById(id);
    if (!chat) throw new NotFoundException('Chat bulunamadı');
    const now = this.clock.now();
    try {
      await this.telegram.sendMessage(
        chat.chatId,
        `✅ <b>IG Keyword Watch</b> test mesajı${chat.label ? ` — ${escapeHtml(chat.label)}` : ''}\nBildirimler bu sohbete gelecek.`,
      );
      await this.chats.recordResult(chat.id, null, now);
      return { ok: true, message: 'Test mesajı gönderildi' };
    } catch (error) {
      const message = (error as Error).message;
      await this.chats.recordResult(chat.id, message, now);
      return { ok: false, message: `Gönderilemedi: ${message}` };
    }
  }

  /** Sends a match alert (with the DM buttons) to every active chat, marked as a test. */
  @Post('test-match')
  @HttpCode(HttpStatus.OK)
  async testMatch(): Promise<{ ok: boolean; message: string }> {
    if (!this.telegram.isConfigured())
      return { ok: false, message: 'TELEGRAM_BOT_TOKEN tanımlı değil' };
    const result = await this.notifier.sendTestMatch(await this.sampleMatch());
    if (result.chats === 0)
      return { ok: false, message: 'Aktif Telegram sohbeti yok — Bildirimler sayfasından ekleyin' };
    if (result.failures.length === result.chats)
      return { ok: false, message: `Gönderilemedi: ${result.failures[0]?.error ?? ''}` };
    return {
      ok: true,
      message:
        result.failures.length > 0
          ? `${result.chats - result.failures.length}/${result.chats} sohbete gönderildi`
          : `Test bildirimi ${result.chats} sohbete gönderildi`,
    };
  }

  /** The latest real match, or a sample on a watched account so the DM link opens a real profile. */
  private async sampleMatch(): Promise<Match> {
    const [latest] = (
      await this.matches.list({ accountId: undefined, keyword: undefined, page: 1, pageSize: 1 })
    ).items;
    if (latest) return latest;
    const [account] = await this.accounts.list();
    const now = this.clock.now();
    return {
      id: 'test',
      postId: 'test',
      accountId: account?.id ?? null,
      username: account?.username ?? 'instagram',
      keywords: ['test'],
      source: 'text',
      snippet: 'Örnek post metni — bu bir test bildirimidir.',
      ocrText: null,
      permalink: `https://www.instagram.com/${account?.username ?? 'instagram'}/`,
      postedAt: now,
      detectedAt: now,
      status: 'new',
    };
  }
}
