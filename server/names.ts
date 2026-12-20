// Player and league names (plan: "Names"). Made-up names come from the shared word list in
// src/api/names.ts; custom names are 2 to 20 characters of Latin, CJK, digits, spaces and - ' . after
// NFKC, and must not contain a word from the small blocklist below.
import { isMadeUpName, madeUpName, normaliseName, OWN_NAME_MAX } from '../src/api/names';
import type { NameKind } from '../src/api/contract';
import { hashString } from '../src/engine/daily';
import { mulberry32 } from '../src/lib/random';
import { fail } from './http';

export const NAME_MIN = 2;
export const NAME_MAX = OWN_NAME_MAX;
export const LEAGUE_NAME_MAX = 30;

// Letters from Latin (with accents, once NFKC has composed them), Han, kana and Hangul; ASCII digits;
// space, hyphen, apostrophe and full stop. No combining marks, emoji or other symbols.
const ALLOWED = /^[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}ー0-9 '.-]+$/u;
const HAS_LETTER = /[\p{L}]/u;

// Substrings that are offensive wherever they appear (checked after folding case, spaces and look-alikes).
const BLOCKED_PARTS = [
  'fuck', 'shit', 'cunt', 'nigg', 'fagg', 'whore', 'slut', 'bitch', 'wank', 'twat', 'retard', 'rapist',
  'nazi', 'hitler', 'porn', 'penis', 'vagina', 'asshole', 'dildo', 'kike', 'bollock', 'motherf',
  // Chinese
  '傻逼', '傻b', '煞笔', '沙比', '操你', '草泥马', '肏', '屄', '他妈', '你妈', '妈的', '婊子', '鸡巴', '尼玛', '王八蛋',
  '狗日', '去死', '贱人', '滚蛋', '屌',
];
// Whole words only, because they are also parts of ordinary names (Essex, Hancock, Dickens, Pakistan…).
const BLOCKED_WORDS = ['sex', 'anal', 'cock', 'dick', 'ass', 'arse', 'rape', 'chink', 'spic', 'paki', 'cum', 'tits', 'piss', 'fag', 'nig', 'jap', 'gook'];
// Names that would pass for the app itself.
const RESERVED = ['earthquiz', 'geofusion', 'admin', 'administrator', 'moderator', 'official', 'system'];

const LOOK_ALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', '$': 's' };
const fold = (value: string): string => value.toLowerCase().replace(/[0134578@$]/g, (c) => LOOK_ALIKES[c] ?? c);

/** True when the name contains a blocked word (exported for the tests). */
export const isBlockedName = (name: string): boolean => {
  const folded = fold(name);
  const squashed = folded.replace(/[^\p{L}]/gu, '');
  if (BLOCKED_PARTS.some((part) => squashed.includes(part))) return true;
  const words = folded.split(/[^\p{L}]+/u).filter(Boolean);
  return words.some((word) => BLOCKED_WORDS.includes(word) || RESERVED.includes(word)) || RESERVED.includes(squashed);
};

export { normaliseName };

/** A custom name or a league name, normalised; throws name_rejected with a message the app can show. */
export const checkCustomName = (raw: string, max = NAME_MAX): string => {
  const name = normaliseName(raw);
  const length = [...name].length;
  if (length < NAME_MIN || length > max) fail('name_rejected', `Use ${NAME_MIN} to ${max} characters.`);
  if (!ALLOWED.test(name) || !HAS_LETTER.test(name)) fail('name_rejected', "Use letters, numbers, spaces and - ' . only.");
  if (isBlockedName(name)) fail('name_rejected', 'Please choose a different name.');
  return name;
};

/**
 * A player name as sent with a kind. A name from the made-up list is stored as made-up whichever kind was
 * sent; anything else follows the own-name rules. A name sent as made-up that isn't on the list (an older
 * app sent the tester's own name that way after a refused change) is checked as an own name, not refused:
 * "That is not one of the made-up names." stopped testers posting their Daily (WM, 10 Dec 2026).
 */
export const checkPlayerName = (raw: string, kind: NameKind): { name: string; kind: NameKind } => {
  // Tidied first: a made-up name with a stray space is still one, and may be longer than an own name
  // (audit C-12, 13 Dec 2026).
  const tidy = normaliseName(raw);
  if (kind === 'madeup' && isMadeUpName(tidy)) return { name: tidy, kind };
  const name = checkCustomName(raw);
  // An own name that is exactly a made-up name is stored as one.
  return { name, kind: isMadeUpName(name) ? 'madeup' : 'own' };
};

/** The made-up name shown instead of a reported name until it is reviewed: fixed for each player id. */
export const standInName = (playerId: string): string => madeUpName(mulberry32(hashString(`geofusion:name:${playerId}`)));

/** The name others see on boards. (Nobody without a name gets onto one; if one ever did, it wouldn't be a blank row.) */
export const shownName = (row: { id: string; name: string; name_kind: string; reported: number }): string =>
  !row.name || (row.reported && row.name_kind === 'own') ? standInName(row.id) : row.name;
