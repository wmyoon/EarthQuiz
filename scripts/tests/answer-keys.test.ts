// Parity of the server's Daily scoring with the app's (plan: "Tests"). The server scores from the
// answer keys (server/answerKeys.ts); the app scores with the full registry in App.tsx submitAnswer.
// Both call the same engine functions; these tests prove the keys lose nothing: for 365 days × 2 scopes
// the questions are identical, and every per-question score of many generated answers is exactly equal.
import fs from 'node:fs';
import type { DailyAnswer, Scope } from '../../src/api/contract.ts';
import { cityList } from '../../src/engine/capitals.ts';
import { buildDailyQuestions, DAILY_EPOCH } from '../../src/engine/daily.ts';
import {
  evaluateChineseNameChoiceQuestion,
  evaluateLocationQuestion,
  evaluateOutlineTextQuestion,
  evaluateTextQuestion,
  skippedResult,
} from '../../src/engine/questions.ts';
import { mulberry32 } from '../../src/lib/random.ts';
import { parseHumanNumber, shortEnglishName } from '../../src/lib/strings.ts';
import type { GeoRegistryBundle, GeoUnitRecord, QuestionResult } from '../../src/types.ts';
import { scoreAnswer, scoreDaily, type AnswerKeys } from '../../server/answerKeys.ts';
import { answerKeysModule, buildAnswerKeys, daysBetween, KEY_DAYS_AHEAD, REGISTRY_FILES, registryFromBytes } from '../answer-keys.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

const PARITY_DAYS = 365;
const fileBytes = (scope: Scope): Uint8Array => fs.readFileSync(new URL(`../../public/data/${REGISTRY_FILES[scope]}`, import.meta.url));
const files = { world: fileBytes('world'), china: fileBytes('china') };
const lastDay = daysBetween(DAILY_EPOCH, '2028-12-31')[PARITY_DAYS - 1];
let cachedKeys: AnswerKeys | null = null;
/** Keys for a year from Daily #1 (built once; a deploy builds 367). */
export const yearOfKeys = (): AnswerKeys => (cachedKeys ??= buildAnswerKeys(files, DAILY_EPOCH, lastDay, 'test'));
const registries: Record<Scope, GeoRegistryBundle> = { world: registryFromBytes('world', files.world), china: registryFromBytes('china', files.china) };

/** What a capital is picked from in the app. */
const cities: Record<Scope, string[]> = { world: cityList(registries.world.units).map((city) => city.label), china: cityList(registries.china.units).map((city) => city.label) };

/** For an answer sent as a parsed number: the text the player typed, which is what the app scored. */
const typedText = new WeakMap<DailyAnswer, string>();

/** What App.tsx submitAnswer does with the full registry, for the answer as the app holds it. */
const appScore = (scope: Scope, unit: GeoUnitRecord, answer: DailyAnswer, optionIds?: string[]): QuestionResult | null => {
  const registry = registries[scope];
  const units = registry.units;
  const text = answer.input.text ?? typedText.get(answer) ?? (answer.input.pickedId ? units.find((u) => u.id === answer.input.pickedId)?.name : undefined) ?? '';
  switch (answer.dimension) {
    case 'outline':
      return evaluateOutlineTextQuestion(unit, text, answer.hintUsed, units);
    case 'location':
      return evaluateLocationQuestion(unit, answer.input.point ? { lng: answer.input.point[0], lat: answer.input.point[1] } : null, answer.hintUsed, {
        scope,
        units,
        contextLand: registry.contextLand,
      });
    case 'chineseName': {
      const choices = (optionIds ?? []).map((id) => units.find((u) => u.id === id)!);
      return evaluateChineseNameChoiceQuestion(unit, choices.find((c) => c.id === answer.input.pickedId) ?? null, answer.hintUsed);
    }
    default:
      return evaluateTextQuestion(answer.dimension, unit, text, answer.hintUsed, units);
  }
};

const misspell = (value: string, rng: () => number): string => {
  if (value.length < 3) return `${value}x`;
  const i = 1 + Math.floor(rng() * (value.length - 2));
  return rng() < 0.5 ? value.slice(0, i) + value.slice(i + 1) : value.slice(0, i) + value[i + 1] + value[i] + value.slice(i + 2);
};

/** Answers a player could give: right, nearly right, another place's, wrong; numbers near and far; pins all over. */
const answersFor = (scope: Scope, unit: GeoUnitRecord, dimension: DailyAnswer['dimension'], optionIds: string[] | undefined, rng: () => number): DailyAnswer[] => {
  const units = registries[scope].units;
  const other = () => units[Math.floor(rng() * units.length)];
  const make = (input: DailyAnswer['input']): DailyAnswer => ({ dimension, input, hintUsed: rng() < 0.3, seconds: 5 + rng() * 20 });
  switch (dimension) {
    case 'outline': {
      const names = [unit.name, shortEnglishName(unit.name), ...unit.aliases.slice(0, 2), unit.nameLocal ?? unit.code, misspell(unit.name, rng), other().name, unit.name.toUpperCase(), 'Atlantis', ` ${unit.name}  `];
      return [...names.map((text) => make({ text })), make({ pickedId: unit.id }), make({ pickedId: other().id })];
    }
    case 'capital':
      return [
        unit.capitalPrimary,
        ...unit.capitalAliases.slice(0, 2),
        misspell(unit.capitalPrimary, rng),
        unit.capitalPrimary.toLowerCase(),
        'Nowhere',
        ...Array.from({ length: 3 }, () => cities[scope][Math.floor(rng() * cities[scope].length)]),
      ].map((text) => make({ text }));
    case 'population':
    case 'area': {
      const actual = dimension === 'population' ? unit.population.value : unit.areaKm2.value;
      const texts = [0.2, 0.5, 0.8, 0.95, 1, 1.08, 1.2, 1.6, 2.5, 3.5, 8].map((f) => String(Number((actual * f * (0.97 + rng() * 0.06)).toPrecision(3))));
      texts.push(`${(actual / 1e6).toFixed(1)}m`, `${Math.round(actual / 1e3)}k`, '1,234,567');
      // The app sends the text and the number it parsed from it: each is tried here alone.
      return texts.flatMap((text) => {
        const sent = make({ number: parseHumanNumber(text)! });
        typedText.set(sent, text);
        return [make({ text }), sent];
      });
    }
    case 'location': {
      const c = unit.centroid;
      const ring = (unit.geometry.type === 'Polygon' ? unit.geometry.coordinates[0] : unit.geometry.coordinates[0][0]) as number[][];
      const vertex = ring[Math.floor(rng() * ring.length)];
      const points: Array<[number, number]> = [
        [c.lng, c.lat],
        [vertex[0] + (rng() - 0.5) * 0.4, vertex[1] + (rng() - 0.5) * 0.4],
        [c.lng + (rng() - 0.5) * 8, Math.max(-89, Math.min(89, c.lat + (rng() - 0.5) * 8))],
        [rng() * 360 - 180, rng() * 170 - 85],
      ];
      return points.map((point) => make({ point }));
    }
    case 'chineseName':
      return (optionIds ?? []).map((pickedId) => make({ pickedId }));
  }
};

export const answerKeysTests = [
  {
    name: 'Beta API: answer keys hold the same five questions as buildDailyQuestions, 365 days × 2 scopes',
    run: () => {
      const keys = yearOfKeys();
      for (const scope of ['world', 'china'] as const) {
        const days = Object.keys(keys.scopes[scope].days);
        check(days.length === PARITY_DAYS, `${scope}: ${days.length} days`);
        for (const day of days) {
          const app = buildDailyQuestions(scope, registries[scope].units, day);
          const key = keys.scopes[scope].days[day];
          check(
            JSON.stringify(app.map((q) => [q.dimension, q.unit.id, ...(q.choiceOptionIds ? [q.choiceOptionIds] : [])])) === JSON.stringify(key),
            `${scope} ${day}: questions differ`,
          );
        }
      }
    },
  },
  {
    name: 'Beta API: server scoring from the keys equals app scoring for every answer, 365 days × 2 scopes',
    run: () => {
      const keys = yearOfKeys();
      const rng = mulberry32(20261208);
      let compared = 0;
      for (const scope of ['world', 'china'] as const) {
        const byId = new Map(registries[scope].units.map((u) => [u.id, u]));
        for (const [day, questions] of Object.entries(keys.scopes[scope].days)) {
          for (const question of questions) {
            const [dimension, unitId, optionIds] = question;
            for (const answer of answersFor(scope, byId.get(unitId)!, dimension, optionIds, rng)) {
              const server = scoreAnswer(keys.scopes[scope], question, answer);
              const app = appScore(scope, byId.get(unitId)!, answer, optionIds);
              check(
                (server?.finalScore ?? null) === (app?.finalScore ?? null) && (server?.rawScore ?? null) === (app?.rawScore ?? null),
                `${scope} ${day} ${dimension} ${JSON.stringify(answer.input)}: server ${server?.finalScore} app ${app?.finalScore}`,
              );
              compared += 1;
            }
          }
        }
      }
      check(compared > 20_000, `only ${compared} answers compared`);
    },
  },
  {
    name: 'Beta API: a whole Daily re-scored on the server equals the sum of the app scores; wrong shapes rejected',
    run: () => {
      const keys = yearOfKeys();
      const rng = mulberry32(7);
      for (const scope of ['world', 'china'] as const) {
        const byId = new Map(registries[scope].units.map((u) => [u.id, u]));
        for (const day of Object.keys(keys.scopes[scope].days).slice(0, 60)) {
          const questions = keys.scopes[scope].days[day];
          const answers = questions.map(([dimension, unitId, optionIds]) => {
            const options = answersFor(scope, byId.get(unitId)!, dimension, optionIds, rng);
            return options[Math.floor(rng() * options.length)];
          });
          const valid = answers.every((a, i) => appScore(scope, byId.get(questions[i][1])!, a, questions[i][2]) !== null);
          if (!valid) continue;
          const scored = scoreDaily(keys.scopes[scope], day, answers);
          const app = answers.map((a, i) => appScore(scope, byId.get(questions[i][1])!, a, questions[i][2])!.finalScore);
          check(JSON.stringify(scored.perQuestion) === JSON.stringify(app), `${scope} ${day}: per question`);
          check(scored.score === app.reduce((s, x) => s + x, 0) && scored.max === 25_000, `${scope} ${day}: total`);
          let threw = false;
          try {
            scoreDaily(keys.scopes[scope], day, [...answers].reverse());
          } catch {
            threw = true;
          }
          check(threw || answers.every((a, i) => a.dimension === answers[answers.length - 1 - i].dimension), 'answers in the wrong order are rejected');
        }
      }
    },
  },
  {
    name: 'Beta API: a skipped question scores 0 on the server as in the app; a blank or unreadable answer is still refused',
    run: () => {
      const keys = yearOfKeys();
      const refused: Record<DailyAnswer['dimension'], Array<DailyAnswer['input']>> = {
        outline: [{ text: '' }, { text: '  ' }, { pickedId: 'XXX' }],
        location: [{ text: 'France' }, { pickedId: 'FRA' }],
        capital: [{ text: '' }, { text: '  ' }, { point: [0, 0] }],
        population: [{ text: ' ' }, { text: 'lots' }, { number: 0 }, { number: -5 }],
        area: [{ text: ' ' }, { text: 'lots' }, { number: 0 }, { number: -5 }],
        chineseName: [{ pickedId: 'CN-XX' }, { text: 'Hebei' }],
      };
      const seen = new Set<string>();
      for (const scope of ['world', 'china'] as const) {
        const byId = new Map(registries[scope].units.map((u) => [u.id, u]));
        for (const [day, questions] of Object.entries(keys.scopes[scope].days).slice(0, 30)) {
          for (const question of questions) {
            const [dimension, unitId] = question;
            const score = (input: DailyAnswer['input'], hintUsed = false) => scoreAnswer(keys.scopes[scope], question, { dimension, input, hintUsed, seconds: 3 });
            for (const hint of [false, true]) {
              const [server, app] = [score({}, hint), skippedResult(dimension, byId.get(unitId)!, hint)];
              check(server?.finalScore === 0 && JSON.stringify(server) === JSON.stringify(app), `${scope} ${day} ${dimension}: ${JSON.stringify(server)} is not ${JSON.stringify(app)}`);
            }
            for (const input of refused[dimension]) {
              check(score(input) === null, `${scope} ${day} ${dimension}: ${JSON.stringify(input)} was taken as an answer`);
            }
            seen.add(`${scope} ${dimension}`);
          }
        }
      }
      check(seen.size === 11, `every kind of question, World's five and China's six: ${[...seen].join(', ')}`);
    },
  },
  {
    name: 'Beta API: the deploy window of keys fits Workers Free (a year of keys under 1.5 MB gzipped, nothing under public/)',
    run: async () => {
      const zlib = await import('node:zlib');
      const today = new Date().toISOString().slice(0, 10);
      // A year (OPS-1, 14 Dec 2026): the keys outlast the scheduled clean-up that warns about them, which
      // GitHub switches off after 60 days without activity in the repository.
      check(KEY_DAYS_AHEAD >= 365, `answer keys cover ${KEY_DAYS_AHEAD} days ahead, under a year`);
      const to = new Date(Date.parse(`${today}T00:00:00Z`) + KEY_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
      const from = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const text = answerKeysModule(buildAnswerKeys(files, from, to));
      const gzipped = zlib.gzipSync(text, { level: 9 }).length;
      check(gzipped < 1_500_000, `answer keys ${gzipped} bytes gzipped (budget 1.5 MB of the 3 MB Function limit)`);
      const ignore = fs.readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8');
      check(ignore.includes('server/generated/*.js'), 'generated keys are git-ignored');
      const publicFiles = fs.readdirSync(new URL('../../public/', import.meta.url), { recursive: true }).map(String);
      check(!publicFiles.some((f) => /answer-?keys/i.test(f)), 'no answer keys under public/');
    },
  },
];
