// League codes, tidied the same way on the device and the server (audit M-01, 13 Dec 2026: the device kept an O
// or an I as typed, which the server reads as 0 and 1, so the box could show a code that never matches).

/** A league code as typed: upper case, letters and digits only, O read as 0 and I or L as 1 (codes use neither). */
export const normaliseCode = (raw: string): string =>
  raw.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
