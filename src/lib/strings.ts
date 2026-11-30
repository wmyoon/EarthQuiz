const compact = (value: string): string =>
  value
    .normalize('NFKC')
    .toLowerCase()
    // Fold accents (Bogotá = Bogota, Türkiye = Turkiye) and drop dotted abbreviations (D.C. = DC).
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\./g, '')
    .replace(/['’ʻ`]/g, '')
    .replace(/[^\p{Letter}\p{Number}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const normalizeGuess = (value: string): string => compact(value);

export const equalsAlias = (guess: string, aliases: string[]): boolean => {
  // Spaces are ignored too, so "Ha Noi" = "Hanoi" and "Port Louis" = "Portlouis".
  const normalizedGuess = compact(guess).replace(/\s+/g, '');
  return aliases.some((item) => compact(item).replace(/\s+/g, '') === normalizedGuess);
};

export const levenshtein = (a: string, b: string): number => {
  if (a === b) {
    return 0;
  }

  const rows = a.length + 1;
  const cols = b.length + 1;
  const matrix = Array.from({ length: rows }, () => Array<number>(cols).fill(0));

  for (let i = 0; i < rows; i += 1) {
    matrix[i][0] = i;
  }

  for (let j = 0; j < cols; j += 1) {
    matrix[0][j] = j;
  }

  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j - 1] + cost);
    }
  }

  return matrix[rows - 1][cols - 1];
};

export const similarityScore = (left: string, right: string): number => {
  const a = compact(left);
  const b = compact(right);

  if (a.length === 0 || b.length === 0) {
    return 0;
  }

  const distance = levenshtein(a, b);
  return 1 - distance / Math.max(a.length, b.length);
};

export const parseHumanNumber = (value: string): number | null => {
  const nfkc = value.normalize('NFKC').trim();
  // "1,234,567" uses thousands separators; a lone "1,2" is a decimal comma (European style).
  const withoutSeparators = /^[^,]*\d{1,3}(,\d{3})+([.]\d+)?\D*$/.test(nfkc)
    ? nfkc.replace(/,/g, '')
    : /^\D*\d{1,3}(\.\d{3}){2,}\D*$/.test(nfkc)
      ? nfkc.replace(/\./g, '') // "3.000.000": dots as thousands separators (a single "3.000" stays a decimal)
    : /^[^,.]*\d,\d+\D*$/.test(nfkc)
      ? nfkc.replace(',', '.')
      : nfkc.replace(/,/g, '');
  const prepared = withoutSeparators
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/^(~|about|approx\.?|approximately|around|c\.|ca\.?)/, '')
    .replace(/people|persons/g, '')
    .replace(/km²|km2|km\^2|sqkm|sq\.km|squarekilometres|squarekilometers|平方米|平方公里|km$/g, '')
    .replace(/millions?|mio$|mil$|mn$/g, 'm')
    .replace(/billions?|bn$/g, 'b')
    .replace(/thousand/g, 'k');

  const hasYi = prepared.endsWith('亿');
  const hasWan = prepared.endsWith('万');
  const normalized = prepared.replace(/[亿万]/g, '');

  const match = normalized.match(/^(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)([kmb])?$/i);
  if (!match) {
    return null;
  }

  const base = Number.parseFloat(match[1]);
  if (Number.isNaN(base)) {
    return null;
  }

  const suffix = match[2]?.toLowerCase();
  let multiplier = 1;

  if (suffix === 'k') {
    multiplier = 1_000;
  }

  if (suffix === 'm') {
    multiplier = 1_000_000;
  }

  if (suffix === 'b') {
    multiplier = 1_000_000_000;
  }

  if (hasWan) {
    multiplier *= 10_000;
  }

  if (hasYi) {
    multiplier *= 100_000_000;
  }

  // toPrecision trims float noise such as 8.2 * 1e6 = 8199999.999999999
  const result = Number((base * multiplier).toPrecision(12));
  return Number.isFinite(result) ? result : null;
};

const trimmed = (value: number): string => String(Number(value.toFixed(2)));

export const formatCompact = (value: number): string => {
  if (Math.abs(value) >= 1_000_000_000) {
    return `${trimmed(value / 1_000_000_000)}B`;
  }

  if (Math.abs(value) >= 1_000_000) {
    return `${trimmed(value / 1_000_000)}M`;
  }

  if (Math.abs(value) >= 1_000) {
    return `${trimmed(value / 1_000)}K`;
  }

  return value.toFixed(0);
};

export const formatNumber = (value: number): string =>
  new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
  }).format(value);

const CHINESE_ADMIN_SUFFIX = /(特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|省|市)$/u;
const ENGLISH_ADMIN_SUFFIX =
  /\s+(Special Administrative Region|Zhuang Autonomous Region|Hui Autonomous Region|Uyghur Autonomous Region|Autonomous Region|Municipality|Province)$/u;

/** 广西壮族自治区 -> 广西; keeps the Chinese-name question about the characters, not the suffix. */
export const shortChineseName = (value: string): string => value.trim().replace(CHINESE_ADMIN_SUFFIX, '') || value;

/** "Guangxi Zhuang Autonomous Region" -> "Guangxi". */
export const shortEnglishName = (value: string): string => value.trim().replace(ENGLISH_ADMIN_SUFFIX, '') || value;
