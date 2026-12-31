import type { Machine } from '../data/machines.ts';
const digits = (v = '') => v.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
// 桁区切り付きの貼り付けと旧保存データは、数字だけに揃える。
// 「1.5」や「-1」から記号だけを取り除くと別の値になるので受け付けない。
export function normalizeCount(raw: string) {
  const text = digits(raw);
  if (/^\d*$/.test(text)) return text;
  return /^\d{1,3}[,，]\d{3}$/.test(text) ? text.replace(/[,，]/, '') : null;
}
const names = ['総ゲーム数', 'BB', 'RB'];
const limits = [99999, 999, 999];
type InputError = { index: number; error: string };
type Counts = { values: number[]; startGames?: number };
export function parseCounts(raw: string[], rawStart?: string): Counts | InputError {
  const values: number[] = [];
  for (const [index, name] of names.entries()) {
    const text = digits(raw[index]);
    const min = index === 0 ? 1 : 0;
    if (!/^\d+$/.test(text) || Number(text) < min) return { index, error: name + 'を入力してください。' };
    if (Number(text) > limits[index]) {
      const max = limits[index].toLocaleString('ja-JP') + (index === 0 ? 'G' : '回');
      return { index, error: name + 'は' + max + 'までです。' };
    }
    values.push(Number(text));
  }
  if (values[1] + values[2] > values[0])
    return { index: 0, error: 'BBとRBの合計が総ゲーム数を超えています。' };
  if (rawStart === undefined) {
    if (raw[3]?.trim()) return { index: 3, error: '打ち始めの総ゲーム数を入力してください。' };
    return { values };
  }
  const text = digits(rawStart) || '0';
  const startGames = Number(text);
  if (!/^\d+$/.test(text) || startGames > values[0])
    return { index: 3, error: `打ち始めは0〜${values[0].toLocaleString('ja-JP')}Gで入力してください。` };
  const grape = digits(raw[3]);
  if (!/^\d+$/.test(grape)) return { index: 4, error: 'ぶどうの回数を0以上の整数で入力してください。' };
  const count = Number(grape);
  if (count > values[0] - startGames)
    return { index: 4, error: 'ぶどうの回数が打ち始めからのゲーム数を超えています。' };
  if (count + values[1] + values[2] > values[0])
    return { index: 4, error: 'ぶどうとボーナスの合計が総ゲーム数を超えています。' };
  // 着席直後の0G・0回は未計測。1G以上回した後の0回は観測値。
  if (startGames === values[0]) return { values };
  return { values: [...values, count], startGames };
}

// 全体のボーナス回数が同じなら各配置は等確率。計測区間内のボーナス回数を
// b とし、ぶどうの位置を除いた残りの配置数 C(slots,b) C(start,bonuses-b)
// で重み付けして全ケースを足す。設定間で共通の係数は省略できる。
function grapeLogLikelihood(start: number, slots: number, bonuses: number, count: number, p: number) {
  const first = Math.max(0, bonuses - start);
  const last = Math.min(slots, bonuses);
  const miss = Math.log1p(-p);
  let term = (slots - first) * miss;
  let sum = term;
  for (let b = first; b < last; b++) {
    // 隣接する配置数の比を使い、大きな組合せ数を直接計算しない。
    const ratio = ((slots - b) * (bonuses - b)) / ((b + 1) * (start - bonuses + b + 1));
    term += Math.log(ratio) - miss;
    sum = Math.max(sum, term) + Math.log1p(Math.exp(-Math.abs(sum - term)));
  }
  return count * Math.log(p) + sum;
}

export function estimate(odds: Machine['odds'], [games, big, reg, grape]: readonly number[], startGames = 0) {
  const remaining = games - big - reg;
  const log = odds.map(([b, r, , grapeDenominator]) => {
    const nonBonus = 1 - 1 / b - 1 / r;
    const bonus = -big * Math.log(b) - reg * Math.log(r) + remaining * Math.log(nonBonus);
    if (grape === undefined) return bonus;
    const p = 1 / grapeDenominator / nonBonus;
    return bonus + grapeLogLikelihood(startGames, games - startGames - grape, big + reg, grape, p);
  });
  const peak = Math.max(...log);
  const weights = log.map((v) => Math.exp(v - peak));
  const sum = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (100 * w) / sum);
}
export const rate = (g: number, count: number, precision = 1) =>
  count ? '1/' + (g / count).toFixed(precision) : '未出現';
