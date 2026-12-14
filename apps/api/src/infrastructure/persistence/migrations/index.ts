import { Init1792080000000 } from './1792080000000-Init';
import { TelegramChats1792090000000 } from './1792090000000-TelegramChats';
import { TokenNeverExpires1792100000000 } from './1792100000000-TokenNeverExpires';

/** Explicit list (no globs) so the same array works under ts-node, Jest and compiled dist. */
export const MIGRATIONS = [
  Init1792080000000,
  TelegramChats1792090000000,
  TokenNeverExpires1792100000000,
];
