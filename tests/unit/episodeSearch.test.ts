import { expect, it, vi } from 'vitest';
import type { SnapShotQuery, SnapShotResponse } from '../../src/entrypoints/background/search';
import { ok } from '../../src/lib/types';
import { searchEpisodeCandidates } from '../../src/modules/episodeSearch';
import { DANIME_NICO_CHANNEL_ID } from '../../src/modules/videoMatching';

const episode = { workTitle: 'サンプルアニメ', partDispNumber: '第2話', partTitle: '新しい旅の始まり' };

const video = (contentId: string, title: string, commentCounter: number, channelId = 123) => ({
  contentId,
  title: `${episode.workTitle} ${title}`,
  commentCounter,
  channelId,
  categoryTags: null,
  description: null,
  genre: null,
  'genre.keyword': null,
  lastCommentTime: null,
  lastResBody: null,
  lengthSeconds: null,
  likeCounter: null,
  mylistCounter: null,
  startTime: null,
  tags: null,
  tagsExact: null,
  thumbnailUrl: null,
  userId: null,
  viewCounter: null,
});

const snapshot = (...data: SnapShotResponse['data']) => ok<SnapShotResponse>({ meta: { status: 200 }, data });
type Search = (query: SnapShotQuery) => Promise<ReturnType<typeof snapshot>>;

it('話数、副題、コメント数の順に比較し、必要なコメント元が揃うまで検索する', async () => {
  const search = vi.fn<Search>(async () => snapshot());
  search
    .mockResolvedValueOnce(
      snapshot(
        video('subtitle-only', episode.partTitle, 1000),
        video('wrong-subtitle', '第2話 決戦', 900),
        video('wrong-episode', `第3話 ${episode.partTitle}`, 800),
        video('danime', `第2話 ${episode.partTitle}`, 100, DANIME_NICO_CHANNEL_ID)
      )
    )
    .mockResolvedValueOnce(
      snapshot(
        video('official-low', `第2話 ${episode.partTitle}`, 10),
        video('official-high', `第2話 ${episode.partTitle}`, 20)
      )
    );

  const result = await searchEpisodeCandidates(episode, search);

  expect(search.mock.calls.map(([query]) => query.q)).toEqual(['サンプルアニメ 第2話', 'サンプルアニメ']);
  expect(result.ok && result.value.selected.map(({ contentId }) => contentId)).toEqual(['official-high', 'danime']);
  expect(result.ok && result.value.candidates.map(({ contentId }) => contentId)).not.toContain('wrong-episode');
});

it('副題がない場合は話数が一致した時点で検索を終了する', async () => {
  const search = vi.fn<Search>(async () => snapshot(video('official', '第2話', 10)));
  const result = await searchEpisodeCandidates({ ...episode, partTitle: '' }, search, undefined, 'official-channel');

  expect(search).toHaveBeenCalledTimes(1);
  expect(result.ok && result.value.selected.map(({ contentId }) => contentId)).toEqual(['official']);
});

it.each([
  ['１０本目', '10本目', '3本目'],
  ['第10章', '第10章', '第3章'],
  ['第10章', '#10', '第3章'],
  ['第①章', '第壱章', '第Ⅱ章'],
  ['第ⅰ章', '第1章', '第弐章'],
  ['十本目', '⑩本目', 'Ⅲ本目'],
])('話数表示「%s」を使って「%s」を選び、「%s」を除外する', async (display, correct, wrong) => {
  const search = vi.fn<Search>(async () =>
    snapshot(
      video('wrong', `${wrong} ${episode.partTitle}`, 1000),
      video('correct', `${correct} ${episode.partTitle}`, 10),
      video('subtitle-only', `${episode.partTitle} 1 + 2`, 2000)
    )
  );
  const result = await searchEpisodeCandidates({ ...episode, partDispNumber: display }, search, undefined, 'general');

  expect(search).toHaveBeenCalledTimes(1);
  expect(result.ok && result.value.selected.map(({ contentId }) => contentId)).toEqual(['correct']);
  expect(result.ok && result.value.candidates.map(({ contentId }) => contentId)).not.toContain('wrong');
});

it('作品名だけの検索結果をチャンネルごとに比較して話数を推定する', async () => {
  const correct = video('correct', `２期 第③日 ${episode.partTitle}`, 10);
  const search = vi.fn<Search>(async () => snapshot());
  search
    .mockResolvedValueOnce(snapshot(correct))
    .mockResolvedValueOnce(
      snapshot(
        correct,
        video('wrong', `2期 第4日 ${episode.partTitle}`, 1000),
        video('second', '2期 第２日 決戦', 100),
        video('other-channel', `2期 第4日 ${episode.partTitle}`, 2000, DANIME_NICO_CHANNEL_ID)
      )
    );

  const result = await searchEpisodeCandidates(
    { ...episode, workTitle: 'サンプル アニメ', partDispNumber: '3本目' },
    search,
    undefined,
    'general'
  );
  expect(search).toHaveBeenCalledTimes(2);
  expect(result.ok && result.value.selected.map(({ contentId }) => contentId)).toEqual(['correct']);
  expect(result.ok && result.value.candidates.map(({ contentId }) => contentId)).not.toContain('wrong');
});

it('同じ数字の並びが別チャンネルにしかない場合は副題で照合する', async () => {
  const search = vi.fn<Search>(async () =>
    snapshot(
      video('subtitle', episode.partTitle, 10),
      video('season', `2期 ${episode.partTitle}`, 5),
      video('other-channel1', '1期 前編', 100, DANIME_NICO_CHANNEL_ID),
      video('other-channel3', '3期 後編', 100, DANIME_NICO_CHANNEL_ID)
    )
  );

  const result = await searchEpisodeCandidates({ ...episode, partDispNumber: '2本目' }, search, undefined, 'general');
  expect(search).toHaveBeenCalledTimes(4);
  expect(result.ok && result.value.selected.map(({ contentId }) => contentId)).toEqual(['subtitle']);
});

it('二つの数字がともに変化する場合は副題で照合する', async () => {
  const search = vi.fn<Search>(async () =>
    snapshot(
      video('first', '壱回 前編 記録Ⅰ', 100),
      video('second', '弐回 前編 記録Ⅱ', 100),
      video('third', '参回 前編 記録Ⅲ', 100),
      video('subtitle', episode.partTitle, 10)
    )
  );

  const result = await searchEpisodeCandidates({ ...episode, partDispNumber: '2本目' }, search, undefined, 'general');
  expect(search).toHaveBeenCalledTimes(4);
  expect(result.ok && result.value.selected.map(({ contentId }) => contentId)).toEqual(['subtitle']);
});
