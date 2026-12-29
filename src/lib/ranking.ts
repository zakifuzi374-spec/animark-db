// SPEC §3: voteCount × 作品平均 = scoreSum。既定値は ranking_meta に合わせる。
export function bayesianScore(
  scoreSum: number,
  voteCount: number,
  globalMeanScore = 3.5,
  minVotesThreshold = 10,
): number {
  if (voteCount === 0) return 0
  return (scoreSum + minVotesThreshold * globalMeanScore) / (voteCount + minVotesThreshold)
}
