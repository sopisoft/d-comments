import { type EpisodeIdentity, normalizeText } from './search';

const decimal = String.raw`\d+(?:\.\d+)?`;
const kanjiDigits = '〇零一壱二弐三参四肆五伍六陸七漆八捌九玖';
const kanji = `[${kanjiDigits}十拾百佰千仟]+`;
const roman = '[IVXLCDMivxlcdm]+';
const numberToken = `${decimal}|${kanji}|${roman}`;
const standardNumber = new RegExp(
  `(?:#\\s*|Episode\\s+)(${numberToken})(?![\\d.a-z])(?:\\s*話)?|(?<![\\d.])(${decimal}|${kanji})\\s*話|(?<![a-z])(${roman})\\s*話`,
  'i'
);
const titleNumber = new RegExp(`[\\d０-９]+(?:[.．][\\d０-９]+)?|[⓪①-⑳㉑-㉟㊱-㊿]+|[Ⅰ-ⅿ]+|${kanji}`, 'g');

const digitValues = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9];
const kanjiUnits: Record<string, number> = { 十: 10, 拾: 10, 百: 100, 佰: 100, 千: 1000, 仟: 1000 };
const romanValues: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };

export const parseNumberToken = (token: string): number | undefined => {
  const text = normalizeText(token);
  if (new RegExp(`^${decimal}$`).test(text)) return Number(text);

  if (new RegExp(`^[${kanjiDigits}]+$`).test(text)) {
    return Number(Array.from(text, (char) => digitValues[kanjiDigits.indexOf(char)]).join(''));
  }
  if (new RegExp(`^${kanji}$`).test(text)) {
    let total = 0;
    let digit: number | undefined;
    let previousUnit = Infinity;
    for (const char of text) {
      const unit = kanjiUnits[char];
      if (unit !== undefined) {
        if (unit >= previousUnit || digit === 0) return undefined;
        total += (digit ?? 1) * unit;
        previousUnit = unit;
        digit = undefined;
      } else {
        if (digit !== undefined) return undefined;
        digit = digitValues[kanjiDigits.indexOf(char)];
      }
    }
    return total + (digit ?? 0);
  }

  const uppercase = text.toUpperCase();
  if (!uppercase || !/^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/.test(uppercase)) {
    return undefined;
  }
  const values = Array.from(uppercase, (char) => romanValues[char] ?? 0);
  return values.reduce((sum, value, index) => sum + (value < (values[index + 1] ?? 0) ? -value : value), 0);
};

export const parseEpisodeNumber = (value: string): number | undefined => {
  const title = normalizeText(value);
  const match = title.match(standardNumber);
  return parseNumberToken(match?.[1] ?? match?.[2] ?? match?.[3] ?? title);
};

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const matchDisplayNumber = (title: string, prefix: string, suffix: string): number | undefined => {
  const boundary = suffix ? '' : '(?![\\d.a-z])';
  const exact = new RegExp(`^${escapeRegExp(prefix)}(${numberToken})${escapeRegExp(suffix)}${boundary}`, 'i');
  const token = title.match(exact)?.[1];
  return token === undefined ? undefined : parseNumberToken(token);
};

export const normalizeLabel = (value: string): string =>
  value
    .replace(/[^Ⅰ-ⅿ]+/g, (part) => part.normalize('NFKC'))
    .replace(/\s+/g, ' ')
    .trim();

export const findNumberTokens = (text: string): IterableIterator<RegExpMatchArray> => text.matchAll(titleNumber);

const findSingleNumber = (text: string): RegExpMatchArray | undefined => {
  const numbers = [...findNumberTokens(text)];
  return numbers.length === 1 ? numbers[0] : undefined;
};

export const getEpisodeNumbers = (
  episode: EpisodeIdentity,
  candidateTitle: string
): { expected: number | undefined; actual: number | undefined } => {
  const display = normalizeLabel(episode.partDispNumber);
  const number = findSingleNumber(display);
  if (number?.index === undefined) {
    return { expected: parseEpisodeNumber(display), actual: parseEpisodeNumber(candidateTitle) };
  }

  const prefix = display.slice(0, number.index);
  const suffix = display.slice(number.index + number[0].length);
  const work = normalizeText(episode.workTitle);
  const title = normalizeText(candidateTitle);
  const workIndex = work ? title.indexOf(work) : -1;
  const sameFormat =
    (prefix || suffix) && workIndex >= 0
      ? matchDisplayNumber(title.slice(workIndex + work.length).trimStart(), prefix, suffix)
      : undefined;
  return {
    expected: parseNumberToken(number[0]),
    actual: sameFormat ?? parseEpisodeNumber(candidateTitle),
  };
};
