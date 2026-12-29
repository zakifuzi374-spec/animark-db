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

// D1 batch 内で変更後の行から再集計する。並行更新でも古い票数を持ち込まない。
export const rankingUpdate = `
WITH totals AS (
 SELECT count(score) v,coalesce(sum(score),0) s,
 coalesce(sum(is_clipped),0) clips,coalesce(sum(is_marked),0) marks
 FROM user_entries WHERE work_id=?
)
UPDATE works SET (vote_count,score_sum,clip_count,mark_count,bayesian_score)=(
 SELECT v,s,clips,marks,CASE WHEN v=0 THEN 0 ELSE
 (s + min_votes_threshold * global_mean_score)/(v + min_votes_threshold) END
 FROM totals CROSS JOIN ranking_meta WHERE ranking_meta.id=1
),updated_at=datetime('now') WHERE id=?`
