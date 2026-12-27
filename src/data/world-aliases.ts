// Curated answer aliases and display names for the World scope.
// The generated registry carries official names, and capital aliases for only two of its 212 countries,
// so everyday answers ("USA", "UK", "Kyiv", "Washington") scored zero without this table.
//
// display: short everyday name shown in prompts and feedback (the official name stays an accepted answer)
// names:   extra accepted answers for the country name
// capital: corrected primary capital, in spelling or since it moved (the old value becomes an alias)
// capitals: extra accepted answers for the capital

type AliasEntry = {
  display?: string;
  /**
   * Outline preview frame [minLng, minLat, maxLng, maxLat]: only polygons centred inside it are drawn in
   * the "name this outline" question. The map still shows the whole territory.
   */
  outlineFrame?: [number, number, number, number];
  names?: string[];
  capital?: string;
  capitals?: string[];
};

export const WORLD_ALIASES: Record<string, AliasEntry> = {
  USA: { display: 'United States', names: ['USA', 'US', 'U.S.', 'U.S.A.', 'America', 'United States'], capitals: ['Washington', 'Washington DC', 'Washington, D.C.'] },
  GBR: { names: ['UK', 'U.K.', 'Britain', 'Great Britain', 'England'] },
  CHN: { display: 'China', names: ['PRC', 'China'], capitals: ['Peking'] },
  ARE: { names: ['UAE', 'Emirates'] },
  COD: { display: 'DR Congo', names: ['DRC', 'DR Congo', 'Congo-Kinshasa', 'Democratic Republic of Congo'] },
  COG: { names: ['Congo-Brazzaville', 'Congo Republic'] },
  CAF: { names: ['CAR'] },
  MMR: { names: ['Burma'], capitals: ['Nay Pyi Taw', 'Naypyitaw', 'Nay Pyi Daw'] },
  // Countries with more than one capital / a separate seat of government: all accepted.
  // Mainland Norway only: Svalbard (74–81°N) and Jan Mayen (8°W) shrink the familiar shape to a sliver.
  NOR: { outlineFrame: [4, 57, 32, 72] },
  NLD: { names: ['Holland', 'The Netherlands'], capitals: ['The Hague'] },
  BOL: { capitals: ['Sucre'] },
  ZAF: { capitals: ['Cape Town', 'Bloemfontein'] },
  BEN: { capitals: ['Cotonou'] },
  VNM: { capitals: ['Ha Noi'] },
  SWZ: { names: ['Swaziland'], capitals: ['Lobamba'] }, // royal and legislative capital
  LKA: { capitals: ['Sri Jayawardenepura Kotte', 'Kotte'] }, // official legislative capital
  MYS: { capitals: ['Putrajaya'] }, // federal administrative capital
  // WM decision (Gate 1): accept both, since the status of Jerusalem is contested.
  ISR: { capitals: ['Tel Aviv', 'Tel Aviv-Yafo', 'Tel Aviv-Jaffa'] },
  // Moved since the registry's source list was made. The old capital is still accepted.
  BDI: { capital: 'Gitega' }, // political capital since 16 January 2019; Bujumbura is the economic one
  GNQ: { capital: 'Ciudad de la Paz' }, // by decree of 2 January 2026, from Malabo
  MKD: { names: ['Macedonia'] },
  TUR: { names: ['Türkiye', 'Turkiye'] },
  CZE: { names: ['Czechia'] },
  CPV: { names: ['Cabo Verde'] },
  TLS: { names: ['Timor-Leste', 'Timor Leste'] },
  CIV: { names: ["Côte d'Ivoire", "Cote d'Ivoire"] },
  GMB: { names: ['Gambia'] },
  BHS: { names: ['Bahamas'] },
  KOR: { names: ['Korea', 'Republic of Korea'] },
  PRK: { names: ['DPRK'] },
  RUS: { names: ['Russian Federation'] },
  FSM: { display: 'Micronesia' },
  VAT: { names: ['Vatican'] },
  BIH: { names: ['Bosnia'] },
  LAO: { names: ['Lao PDR'] },
  STP: { names: ['Sao Tome'] },
  UKR: { capital: 'Kyiv', capitals: ['Kiev'] },
  ALB: { capital: 'Tirana' },
  KIR: { capitals: ['South Tarawa'] },
  TCA: { capitals: ['Cockburn Town'] }, // the town on Grand Turk
  IND: { capitals: ['Delhi'] },
  KAZ: { capitals: ['Nur-Sultan', 'Nursultan'] },
  ATG: { capitals: ["St John's", "St. John's", 'St Johns'] },
  GRD: { capitals: ["St George's", "St. George's"] },
  NCL: { capital: 'Nouméa', capitals: ['Noumea'] },
  TON: { capitals: ['Nukualofa'] },
  YEM: { capitals: ['Sanaa'] },
  TCD: { capitals: ['Ndjamena'] },
  GUM: { capitals: ['Hagåtña', 'Hagatna'] },
  NRU: { capitals: ['Yaren'] },
};
