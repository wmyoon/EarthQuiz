// HTML as text, escaped by default: anything put into html`…` is shown as plain text unless it came from
// html`…` itself. Names, league names, answers and error messages are typed by testers, so never use Raw on them.
export class Raw {
  constructor(readonly text: string) {}
}

export const escape = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type Content = Raw | string | number | null | undefined | false | Content[];

const render = (value: Content): string => {
  if (value === null || value === undefined || value === false) return '';
  if (value instanceof Raw) return value.text;
  if (Array.isArray(value)) return value.map(render).join('');
  return escape(String(value));
};

export const html = (strings: TemplateStringsArray, ...values: Content[]): Raw =>
  new Raw(strings.reduce((out, part, i) => out + part + (i < values.length ? render(values[i]) : ''), ''));
