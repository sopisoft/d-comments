import type { SnapShotQuery, SnapShotResponse } from '@/entrypoints/background/search';
import { err, ok, type Result } from '@/lib/types';
import { toVideoData } from '@/lib/utils';
import { type CommentSourcePolicy, selectCommentSources } from './commentSource';
import { inferEpisodeNumbers } from './episodeInference';
import { buildEpisodeSearchQueries, buildSearchQuery, type EpisodeIdentity, normalizeText } from './search';
import { type MatchedCandidate, matchEpisodeCandidate, type NicoCandidate } from './videoMatching';

type EpisodeSearchResult = { candidates: NicoCandidate[]; selected: NicoCandidate[] };

// 候補が見つかるまで段階的に検索する
export const searchEpisodeCandidates = async (
  episode: EpisodeIdentity,
  search: (query: SnapShotQuery) => Promise<Result<SnapShotResponse, Error>>,
  knownChannelId?: number,
  policy: CommentSourcePolicy = 'official-and-danime'
): Promise<Result<EpisodeSearchResult, Error>> => {
  const videos = new Map<string, NicoCandidate>();
  const hasSubtitle = Boolean(normalizeText(episode.partTitle));
  const requiredSources = policy === 'official-and-danime' ? 2 : 1;
  let selected: MatchedCandidate[] = [];
  let candidates: MatchedCandidate[] = [];
  let lastError: Error | undefined;
  let succeeded = false;
  for (const query of buildEpisodeSearchQueries(episode)) {
    const result = await search(buildSearchQuery(query));
    if (!result.ok) {
      lastError = result.error;
      continue;
    }
    succeeded = true;
    for (const video of toVideoData(result.value)) videos.set(video.contentId, video);
    const inferred = inferEpisodeNumbers(episode.workTitle, videos.values());
    candidates = [...videos.values()]
      .map((video) => ({
        video,
        match: matchEpisodeCandidate(episode, video, knownChannelId, inferred.get(video.contentId)),
      }))
      .filter(({ match }) => match.compatible);
    selected = selectCommentSources(candidates, policy);
    if (
      selected.length === requiredSources &&
      selected.every(({ match }) => match.sameEpisode && (!hasSubtitle || match.sameSubtitle))
    )
      break;
  }
  if (!succeeded && lastError) return err(lastError);
  return ok({
    candidates: candidates.map(({ video }) => video),
    selected: selected.map(({ video }) => video),
  });
};
