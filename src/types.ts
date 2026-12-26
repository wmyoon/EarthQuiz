export type GeoScope = 'world' | 'china';

export type QuizDimension =
  | 'outline'
  | 'location'
  | 'capital'
  | 'population'
  | 'area'
  | 'chineseName';

export type Point = {
  lat: number;
  lng: number;
};

export type RegionGeometry = {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: number[][][] | number[][][][];
  /** An accurate outline (data/outlines.ts): which islands it has is settled, so it's drawn as it is (lib/geo.ts, outlinePolygons). */
  settled?: true;
};

export type TimedMetric = {
  value: number;
  refDate: string;
  source?: string;
};

export type GeoUnitRecord = {
  id: string;
  code: string;
  name: string;
  nameLocal?: string;
  aliases: string[];
  kind: string;
  regionHint: string;
  capitalPrimary: string;
  capitalAliases: string[];
  /** Where capitalPrimary is: in units built from the facts file (lightUnitsFromFacts), not the detailed registry. */
  capitalPoint?: Point;
  centroid: Point;
  labelPoint: Point;
  population: TimedMetric;
  areaKm2: TimedMetric;
  geometry: RegionGeometry;
  /** Optional reduced geometry for the outline preview (e.g. mainland Norway without Svalbard). */
  outlineGeometry?: RegionGeometry;
};

export type GeoRegistryBundle = {
  scope: GeoScope;
  title: string;
  version: string;
  generatedAt: string;
  boundaryModel: string;
  dataNote: string;
  referenceLabel: string;
  source: Record<string, string>;
  units: GeoUnitRecord[];
  /** Land drawn on the map for context but never asked about (disputed areas, small territories). */
  contextLand?: Array<{ name: string; geometry: RegionGeometry }>;
};

export type QuestionResult = {
  dimension: QuizDimension;
  rawScore: number;
  finalScore: number;
  hintUsed: boolean;
  isCorrect: boolean;
  /** What the player said; empty when they skipped the question. */
  guessLabel: string;
  answerLabel: string;
  feedback: string;
  detail?: string;
  /**
   * Picked from options (Quick Pick) rather than recalled: weaker evidence. Schedules as Good at most in
   * Review and never counts towards a Passport stamp or medal (Phase 3g).
   */
  recognition?: boolean;
};

export type DimensionProgress = {
  attempts: number;
  totalScore: number;
  bestScore: number;
};

export type UnitProgress = {
  rounds: number;
  totalScore: number;
  bestScore: number;
  lastScore: number;
  lastPlayedAt: string;
};

export type ProgressState = {
  roundsPlayed: number;
  totalQuestions: number;
  bestRoundScore: number;
  dimensions: Record<QuizDimension, DimensionProgress>;
  units: Record<string, UnitProgress>;
  /** Consecutive local days with at least one completed round. */
  streakDays: number;
  /** Local date (YYYY-MM-DD) of the last completed round. */
  lastPlayedDay: string | null;
};
