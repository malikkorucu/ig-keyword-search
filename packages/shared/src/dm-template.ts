/** Telegram's copy_text button accepts 1-256 characters. */
export const DM_TEXT_MAX = 256;

export const DEFAULT_DM_TEMPLATE =
  'Merhaba, paylaşımınızı gördüm ve ilgimi çekti. Bu konuda size yardımcı olabilirim, kısaca konuşabilir miyiz?';

export interface DmTemplateValues {
  username: string;
  keywords: string[];
  permalink: string;
}

/** Fills {kullanici}, {kelime} and {link}; the result always fits a Telegram copy button. */
export function renderDmTemplate(template: string, values: DmTemplateValues): string {
  const text = template
    .replace(/\{kullan[iı]c[iı]\}/gi, `@${values.username}`)
    .replace(/\{kelime\}/gi, values.keywords.join(', '))
    .replace(/\{link\}/gi, values.permalink)
    .trim();
  return text.length > DM_TEXT_MAX ? `${text.slice(0, DM_TEXT_MAX - 1)}…` : text;
}
