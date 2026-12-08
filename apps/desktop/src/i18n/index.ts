import { EN_US_MESSAGES } from '@/i18n/en-US';
import { type AppMessages, ZH_CN_MESSAGES } from '@/i18n/zh-CN';

export type Locale = 'zh-CN' | 'en-US';

export const MESSAGES: Record<Locale, AppMessages> = {
  'zh-CN': ZH_CN_MESSAGES,
  'en-US': EN_US_MESSAGES,
};

export type { AppMessages };
