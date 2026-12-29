import { describe, expect, it } from 'vitest'
import { bayesianScore } from './ranking'

describe('bayesianScore', () => {
  it('未投票は未集計とする', () => {
    expect(bayesianScore(0, 0)).toBe(0)
  })

  it('10票では作品平均と全体平均の中間になる', () => {
    expect(bayesianScore(45, 10)).toBe(4)
  })

  it('満点1票より平均4点の100票が上位になる', () => {
    expect(bayesianScore(5, 1)).toBeLessThan(bayesianScore(400, 100))
  })

  it('変更した全体平均としきい値を反映し、表示用に丸めない', () => {
    expect(bayesianScore(4, 2, 4, 5)).toBeCloseTo(24 / 7, 8)
  })
})
