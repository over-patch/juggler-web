import type { Machine } from '../data/machines.ts';
import { estimate, rate } from './bonus.ts';

// The gauge maps settings 1…6 to a 240° sweep.
export function expectedSetting(percentages: number[]) {
  return percentages.reduce((sum, p, i) => sum + (p / 100) * (i + 1), 0);
}

function point(angle: number, r: number) {
  const rad = (angle * Math.PI) / 180;
  return [100 + r * Math.sin(rad), 100 - r * Math.cos(rad)];
}

export function sectors(percentages: number[]) {
  let start = 0;
  const peak = Math.max(...percentages);
  return percentages.map((value, index) => {
    const span = 3.6 * value;
    const end = start + span;
    const high = value === peak && percentages.filter((v) => v === peak).length === 1;
    const r = high ? 98 : 90;
    // Two arcs also work when one setting takes the full circle.
    const mid = start + span / 2;
    const d =
      span < 0.001
        ? ''
        : [
            'M100,100 L',
            point(start, r),
            'A',
            r,
            r,
            0,
            0,
            1,
            point(mid, r),
            'A',
            r,
            r,
            0,
            0,
            1,
            point(end, r),
            'Z',
          ].join(' ');
    const [x, y] = point(mid, span < 48 ? 0.73 * r : 0.62 * r);
    start = end;
    return {
      index,
      high,
      d,
      x,
      y,
      showLabel: value >= 7.5,
      compact: value < 12,
      text: value.toFixed(1) + '%',
    };
  });
}

export function rateRange(odds: Machine['odds'], index: number) {
  const digits = index === 3 ? 2 : 1;
  return '1/' + odds[0][index].toFixed(digits) + '〜1/' + odds[5][index].toFixed(digits);
}

// Same thresholds as checkLevel in the app. Each row is a single-rate comparison.
export function compareRate(odds: Machine['odds'], index: number, games: number, count: number) {
  const level = odds.filter((row) => count / games >= 1 / row[index]).length;
  const label = level === 0 ? '設定1未満' : level === 6 ? '設定6以上' : '設定' + level + '〜' + (level + 1);
  const digits = index === 3 ? 2 : 1;
  return { level, label, rate: rate(games, count, digits) };
}

export function display(odds: Machine['odds'], values: readonly number[], startGames = 0) {
  const [g, b, r, grape] = values;
  const percentages = estimate(odds, values, startGames);
  const mean = expectedSetting(percentages).toFixed(1);
  return {
    mean,
    fill: (Number(mean) - 1) * 20,
    sectors: sectors(percentages),
    rates: [b, r, b + r, grape].map((count, i) => {
      const row = compareRate(odds, i, i === 3 ? g - startGames : g, count ?? 0);
      return count === undefined ? { ...row, rate: '未計測', label: '—', level: 0 } : row;
    }),
  };
}
