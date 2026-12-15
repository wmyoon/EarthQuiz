// What the public pages say of some places by hand, where a plain line from the data would mislead or leave a question: a
// second capital, two continents, a border far from the rest of the country. By the app's ids for places. Checked against
// the data and the quiz, as far as it can be, by scripts/tests/places.test.ts.

/** Where a place is, if its region alone doesn't say it: the islands in no region, and places on two continents. */
export const WHERE: Record<string, string> = {
  ARM: 'where Europe meets Asia',
  AZE: 'where Europe meets Asia',
  CYP: 'in the eastern Mediterranean',
  EGY: 'in Africa, with its north-east corner in Asia',
  GEO: 'where Europe meets Asia',
  KAZ: 'in Asia, with its western edge in Europe',
  MDV: 'in the Indian Ocean',
  MUS: 'in the Indian Ocean',
  SYC: 'in the Indian Ocean',
  TUR: 'in Asia, with its north-west corner in Europe',
};

/** The parts of China, as people there speak of them (东北, 华北 and so on), not the four groups the games have. */
export const PARTS_OF_CHINA: Record<string, string[]> = {
  'north-east': ['CN-HL', 'CN-JL', 'CN-LN'],
  north: ['CN-BJ', 'CN-HE', 'CN-NM', 'CN-SX', 'CN-TJ'],
  east: ['CN-AH', 'CN-FJ', 'CN-JS', 'CN-JX', 'CN-SD', 'CN-SH', 'CN-ZJ'],
  centre: ['CN-HA', 'CN-HB', 'CN-HN'],
  south: ['CN-GD', 'CN-GX', 'CN-HI'],
  'south-west': ['CN-CQ', 'CN-GZ', 'CN-SC', 'CN-XZ', 'CN-YN'],
  'north-west': ['CN-GS', 'CN-NX', 'CN-QH', 'CN-SN', 'CN-XJ'],
};

/**
 * Capitals with a second right answer (data/world-aliases.ts): a second capital, where the capital was, or another name
 * for it. Not every spelling the quiz takes: the ones worth telling a reader.
 */
export const ALSO: Record<string, string[]> = {
  BEN: ['Cotonou'],
  BDI: ['Bujumbura'],
  BOL: ['Sucre'],
  GNQ: ['Malabo'],
  GUM: ['Hagåtña'],
  ISR: ['Tel Aviv'],
  LKA: ['Sri Jayawardenepura Kotte'],
  MYS: ['Putrajaya'],
  NLD: ['The Hague'],
  SWZ: ['Lobamba'],
  TCA: ['Cockburn Town'],
  ZAF: ['Cape Town', 'Bloemfontein'],
};

/** In place of "Its capital is …", where that isn't the whole story. The quiz's second answers are in ALSO. */
export const CAPITALS: Record<string, string> = {
  BDI: 'Its capital has been Gitega since 2019. Before that it was Bujumbura, still its largest city.',
  BEN: 'Its official capital is Porto-Novo, and its government sits in Cotonou.',
  BOL: 'Its government sits in La Paz, and its constitution names Sucre as the capital.',
  GNQ: 'Its capital has been Ciudad de la Paz since January 2026. Before that it was Malabo.',
  GUM: 'Its capital is Agana, now officially Hagåtña.',
  ISR: 'EarthQuiz gives its capital as Jerusalem and also accepts Tel Aviv, as the status of Jerusalem is contested.',
  LKA: 'Its government is in Colombo, and its parliament just outside, in Sri Jayawardenepura Kotte.',
  MYS: 'Its capital is Kuala Lumpur, and its government’s offices are in Putrajaya.',
  NLD: 'Its capital is Amsterdam, and its government sits in The Hague.',
  NRU: 'It has no official capital. Its government is in Yaren District.',
  SWZ: 'Its government is in Mbabane, and its king and parliament are in Lobamba.',
  TCA: 'Their capital is Cockburn Town, on the island of Grand Turk.',
  ZAF: 'It has three capitals: Pretoria for the government, Cape Town for parliament and Bloemfontein for the courts.',
};

/** What a plain list of neighbours, or of the nearest places, leaves out or would leave a reader wondering about. */
export const BESIDE: Record<string, string> = {
  ATG: 'Guadeloupe is part of France.',
  AZE: 'Its border with Turkey is at Nakhchivan, apart from the rest of Azerbaijan.',
  BRB: 'Martinique is part of France.',
  BRA: 'Its border with France is at French Guiana, which is part of France.',
  CAN: 'In 2022 Canada and Denmark agreed to divide Hans Island, so Canada also meets Greenland there.',
  COD: 'Tanzania is across Lake Tanganyika.',
  CUW: 'Bonaire is part of the Netherlands.',
  DMA: 'Guadeloupe and Martinique are part of France.',
  DOM: 'The two share the island of Hispaniola.',
  ESP: 'Its border with Morocco is at Ceuta and Melilla, on the African coast.',
  FRA: 'Brazil and Suriname border French Guiana, which is part of France.',
  GRL: 'In 2022 Canada and Denmark agreed to divide Hans Island, so Greenland meets Canada there.',
  HTI: 'The two share the island of Hispaniola.',
  LCA: 'Martinique is part of France.',
  LTU: 'Its border with Russia is at Kaliningrad, apart from the rest of Russia.',
  MAF: 'The two share one island.',
  MAR: 'Its border with Spain is at Ceuta and Melilla, on the African coast.',
  MUS: 'Réunion is part of France.',
  POL: 'Its border with Russia is at Kaliningrad, apart from the rest of Russia.',
  RUS: 'Its borders with Lithuania and Poland are at Kaliningrad, apart from the rest of Russia.',
  SUR: 'Its border with France is at French Guiana, which is part of France.',
  SXM: 'The two share one island.',
  TUR: 'Its border with Azerbaijan is at Nakhchivan, apart from the rest of Azerbaijan.',
  TZA: 'DR Congo is across Lake Tanganyika.',
  VCT: 'Martinique is part of France.',
};
