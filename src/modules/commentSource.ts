import { DANIME_NICO_CHANNEL_ID, type MatchedCandidate } from './videoMatching';

export type CommentSourcePolicy = 'general' | 'official-channel' | 'danime-channel' | 'official-and-danime';

export const matchesCommentSource = (video: { channelId?: number | null }, policy: CommentSourcePolicy): boolean => {
  if (policy === 'general') return true;
  if (policy === 'danime-channel') return video.channelId === DANIME_NICO_CHANNEL_ID;
  if (policy === 'official-channel') return Boolean(video.channelId && video.channelId !== DANIME_NICO_CHANNEL_ID);
  return Boolean(video.channelId);
};

export const selectCommentSources = (
  candidates: Iterable<MatchedCandidate>,
  policy: CommentSourcePolicy
): MatchedCandidate[] => {
  const sorted = [...candidates]
    .filter(({ video }) => matchesCommentSource(video, policy))
    .sort(
      (a, b) =>
        Number(b.match.sameEpisode) - Number(a.match.sameEpisode) ||
        Number(b.match.sameSubtitle) - Number(a.match.sameSubtitle) ||
        b.video.commentCounter - a.video.commentCounter
    );
  const selected =
    policy === 'official-and-danime'
      ? [
          sorted.find(({ video }) => matchesCommentSource(video, 'official-channel')),
          sorted.find(({ video }) => matchesCommentSource(video, 'danime-channel')),
        ]
      : [sorted[0]];
  return selected.filter((candidate) => candidate !== undefined);
};
