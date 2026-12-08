// Strict validation for request bodies: every field checked, unknown fields rejected.
import { fail } from './http';

type Obj = Record<string, unknown>;

export const isObject = (value: unknown): value is Obj => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export const object = (value: unknown, what: string): Obj => (isObject(value) ? value : fail('bad_request', `${what} must be an object.`));

/** Rejects fields that the request type doesn't have. */
export const onlyKeys = (value: Obj, allowed: readonly string[], what: string): void => {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail('bad_request', `Unknown field "${key}" in ${what}.`);
  }
};

export const string = (value: unknown, what: string, maxLength: number, minLength = 0): string => {
  if (typeof value !== 'string') return fail('bad_request', `${what} must be text.`);
  if (value.length > maxLength || value.length < minLength) return fail('bad_request', `${what} must be ${minLength} to ${maxLength} characters.`);
  return value;
};

export const number = (value: unknown, what: string, min: number, max: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return fail('bad_request', `${what} must be a number from ${min} to ${max}.`);
  }
  return value;
};

export const integer = (value: unknown, what: string, min: number, max: number): number => {
  const n = number(value, what, min, max);
  return Number.isInteger(n) ? n : fail('bad_request', `${what} must be a whole number.`);
};

export const boolean = (value: unknown, what: string): boolean =>
  typeof value === 'boolean' ? value : fail('bad_request', `${what} must be true or false.`);

export const oneOf = <T extends string>(value: unknown, options: readonly T[], what: string): T =>
  typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fail('bad_request', `${what} is not valid.`);

/** A real calendar day, YYYY-MM-DD. */
export const isDay = (value: string): boolean => {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
};
