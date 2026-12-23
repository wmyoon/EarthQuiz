// One-character short names (简称) of China's provincial-level divisions, with their pinyin and origin:
// asked in Characters and Pinpoint (China), in both at Short names, and listed in Learn › Tables.
//
// The list is WM's (11 Dec 2026). It replaces the 23 read from official pages on 30 Nov – 1 Dec 2026,
// whose sources are in this file's history.

export type ShortName = { char: string; pinyin: string };

export type Abbreviation = {
  /** Every one-character short name, the usual one first. */
  names: ShortName[];
  /** Where it comes from, in the names' order. */
  origin?: string;
  /** Inner Mongolia: its short name is three characters; the one on number plates is the one asked. */
  longForm?: string;
};

const one = (char: string, pinyin: string, origin?: string): Abbreviation => ({ names: [{ char, pinyin }], origin });
const two = (a: [string, string], b: [string, string], origin?: string): Abbreviation => ({
  names: [a, b].map(([char, pinyin]) => ({ char, pinyin })),
  origin,
});

export const CHINA_ABBREVIATIONS: Readonly<Record<string, Abbreviation>> = {
  // Provinces
  'CN-HE': one('冀', 'jì', 'ancient 冀州'),
  'CN-SX': one('晋', 'jìn', 'State of Jin'),
  'CN-LN': one('辽', 'liáo', 'Liao River'),
  'CN-JL': one('吉', 'jí', 'from name'),
  'CN-HL': one('黑', 'hēi', 'from name'),
  'CN-JS': one('苏', 'sū', 'from 苏州'),
  'CN-ZJ': one('浙', 'zhè', 'Zhe (Qiantang) River'),
  'CN-AH': one('皖', 'wǎn', 'Mt. 皖山 / state of Wan'),
  'CN-FJ': one('闽', 'mǐn', 'Min River'),
  'CN-JX': one('赣', 'gàn', 'Gan River'),
  'CN-SD': one('鲁', 'lǔ', 'State of Lu'),
  'CN-HA': one('豫', 'yù', 'ancient 豫州'),
  'CN-HB': one('鄂', 'è', 'state/prefecture of E'),
  'CN-HN': one('湘', 'xiāng', 'Xiang River'),
  'CN-GD': one('粤', 'yuè', '百越 (Yue)'),
  'CN-HI': one('琼', 'qióng', '琼州'),
  'CN-SC': two(['川', 'chuān'], ['蜀', 'shǔ'], 'name / State of Shu'),
  'CN-GZ': two(['贵', 'guì'], ['黔', 'qián'], 'name / 黔中郡'),
  'CN-YN': two(['云', 'yún'], ['滇', 'diān'], 'name / Dian Kingdom'),
  'CN-SN': two(['陕', 'shǎn'], ['秦', 'qín'], 'name / State of Qin'),
  'CN-GS': two(['甘', 'gān'], ['陇', 'lǒng'], 'name / Mt. 陇山'),
  'CN-QH': one('青', 'qīng', 'Qinghai Lake'),
  'CN-TW': one('台', 'tái', 'from name'),
  // Autonomous regions
  'CN-GX': one('桂', 'guì'),
  'CN-XZ': one('藏', 'zàng'),
  'CN-NX': one('宁', 'níng'),
  'CN-XJ': one('新', 'xīn'),
  'CN-NM': { names: [{ char: '蒙', pinyin: 'měng' }], longForm: '内蒙古' },
  // Municipalities
  'CN-BJ': one('京', 'jīng'),
  'CN-TJ': one('津', 'jīn'),
  'CN-SH': two(['沪', 'hù'], ['申', 'shēn']),
  'CN-CQ': one('渝', 'yú'),
  // Special administrative regions
  'CN-HK': one('港', 'gǎng'),
  'CN-MO': one('澳', 'ào'),
};
