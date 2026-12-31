import type { Machine } from '../data/machines';

export function machineTitle(machine: Machine) {
  return 'group' in machine
    ? machine.group.title + ' 設定判別ツール｜overslot'
    : machine.name + ' 設定判別ツール｜BB・RB・ぶどう確率｜overslot';
}

// 静的生成時だけ使う。分母と小数桁は判別ツールの設定別確率表に合わせる。
export function machineDescription(machine: Machine): string {
  const { name, alias, slug, odds } = machine;
  const [one, , , four, five, six] = odds.map(([bb, rb, combined, grape]) => ({
    bb: '1/' + bb.toFixed(1),
    rb: '1/' + rb.toFixed(1),
    combined: '1/' + combined.toFixed(1),
    grape: '1/' + grape.toFixed(2),
  }));
  const intro = name + '（' + alias + '）の設定判別ツール。';
  switch (slug) {
    case 'my-juggler-6':
      return `${name}と${machine.group.previous}（${alias}・マイジャグ5）共通の設定判別ツール。設定6はBB・RBともに${six.bb}。途中から数えたぶどうも使えます。`;
    case 'neo-im-juggler-ex':
      return `${name}と${machine.group.previous}（6号機）共通の設定判別ツール。設定5と6のRBはどちらも${five.rb}。BBとぶどうの確率も比較できます。`;
    case 'ultra-miracle-juggler':
      return (
        intro +
        `ぶどうの参考値は設定1〜4で共通の${one.grape}。総ゲーム数・BB・RBを入力して、設定ごとのボーナス確率と実践値を比較できます。`
      );
    case 'mister-juggler':
      return (
        intro +
        `ボーナス合算は設定1で${one.combined}、設定6で${six.combined}。BB・RBとぶどうの回数から設定を推測し、合算も自動計算します。`
      );
    case 'juggler-girls-ss':
      return (
        intro +
        `ぶどうの参考値は設定1〜4が${one.grape}、設定5が${five.grape}、設定6が${six.grape}。BB・RBだけでも設定を推測できます。`
      );
    case 'gogo-juggler-3':
      return (
        intro +
        `設定5・6ではそれぞれBBとRBが同じ確率で、合算は設定5が${five.combined}、設定6が${six.combined}。入力した台データと比較できます。`
      );
    case 'happy-juggler-v3':
      return (
        intro +
        `RB確率は設定4で${four.rb}、設定5で${five.rb}。総ゲーム数・BB・RBから設定を自動推測。ぶどうもカウントできます。`
      );
    case 'funky-juggler-2':
      return (
        intro +
        `RB確率は設定1で${one.rb}、設定6で${six.rb}。総ゲーム数・BB・RBに、途中から数えたぶどうを加えて設定を推測できます。`
      );
  }
}
