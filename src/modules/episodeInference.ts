import { findNumberTokens, normalizeLabel, parseNumberToken } from './episodeNumber';
import type { NicoCandidate } from './videoMatching';

export const inferEpisodeNumbers = (workTitle: string, videos: Iterable<NicoCandidate>): Map<string, number> => {
  const work = normalizeLabel(workTitle).replace(/ /g, '');
  const groups = new Map<string, { contentId: string; number: number }[]>();
  if (!work) return new Map();

  for (const { title, channelId, contentId } of videos) {
    const normalized = normalizeLabel(title);
    const workIndex = normalized.replace(/ /g, '').indexOf(work);
    if (!channelId || workIndex < 0) continue;

    let prefix = '';
    let previousEnd = 0;
    for (const token of findNumberTokens(normalized)) {
      const start = token.index;
      if (start === undefined) continue;
      const end = start + token[0].length;
      const compactStart = normalized.slice(0, start).replace(/ /g, '').length;
      if (compactStart < workIndex + work.length && compactStart + token[0].length > workIndex) continue;

      const number = parseNumberToken(token[0]);
      if (number === undefined) continue;
      prefix += normalized.slice(previousEnd, start);
      const suffix = normalized.slice(end).match(/^\p{L}+/u)?.[0] ?? '';
      const key = JSON.stringify([channelId, prefix.replace(/ /g, ''), suffix]);
      prefix += '{n}';
      previousEnd = end;
      const group = groups.get(key) ?? [];
      group.push({ contentId, number });
      groups.set(key, group);
    }
  }

  const inferred = new Map<string, number>();
  const ambiguous = new Set<string>();
  for (const group of groups.values()) {
    if (group.length < 3 || new Set(group.map(({ number }) => number)).size !== group.length) continue;

    for (const { contentId, number } of group) {
      if (inferred.has(contentId)) ambiguous.add(contentId);
      inferred.set(contentId, number);
    }
  }
  for (const contentId of ambiguous) inferred.delete(contentId);
  return inferred;
};
