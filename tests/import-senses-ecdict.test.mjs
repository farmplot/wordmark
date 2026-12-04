/**
 * ECDICT → 多义项的反推规则。
 *
 * 这几条规则都是补充那 437 条缺口时靠人工抽样才定下来的，容易改坏，
 * 这里用测试钉住它们的**区别性**（不是复述实现）：
 *
 * 1. `vt.` / `vi.` 同一组同义词是**一个**义项（abate），不是两个；
 * 2. `[化] [计]` 这类领域限定行是噪声，但整词只有领域义项时不能把词丢掉（durability）；
 * 3. `gloss` 对得上的义项要排第一，好让服务端回退到 `senses[0]` 时与页内展示一致；
 * 4. 同义词集互相包含的义项要合并（shove 的 `推/挤` 与 `推挤/猛推/强使` 不是两条）。
 */

import { describe, expect, it } from 'vitest';
import { alignToGloss, coalesce, sensesFromTranslation } from '../scripts/import-senses-ecdict.mjs';

describe('sensesFromTranslation', () => {
  it('按词性行拆义项，同组同义词合并成一条', () => {
    expect(sensesFromTranslation('n. 原因, 目标\nvt. 引起, 使产生, 使遭受')).toEqual([
      '原因/目标',
      '引起/使产生/使遭受',
    ]);
  });

  it('vt. 与 vi. 给同一组同义词时不产生两个义项', () => {
    expect(
      sensesFromTranslation('vt. 减少, 减轻, 减弱\nvi. 减轻, 减弱, 减少'),
    ).toEqual(['减少/减轻/减弱']);
  });

  it('丢掉领域限定行，但整词只有领域义项时退而用它', () => {
    expect(sensesFromTranslation('n. 偏离\n[化] 光行差; 像差')).toEqual(['偏离']);
    expect(sensesFromTranslation('[计] 耐久性, 耐用性, 持久性')).toEqual(['耐久性/耐用性/持久性']);
  });

  it('gloss 与任何义项都对不上时不伪造义项', () => {
    expect(sensesFromTranslation('n. 衣橱, 衣室, 全部衣服', '衣柜')).toEqual([
      '衣橱/衣室/全部衣服',
    ]);
  });
});

describe('alignToGloss', () => {
  it('共享原子最多的义项提到首位', () => {
    expect(alignToGloss(['实行/引起/完成', '结果/影响/效果'], '影响')).toEqual([
      '结果/影响/效果',
      '实行/引起/完成',
    ]);
  });

  it('一个都对不上时保持原顺序，不把 gloss 伪造成一条义项', () => {
    expect(alignToGloss(['拥挤/充血'], '拥堵')).toEqual(['拥挤/充血']);
    expect(alignToGloss(['衣橱/衣室/全部衣服'], '衣柜')).toEqual(['衣橱/衣室/全部衣服']);
  });

  it('只有一条义项时不动它', () => {
    expect(alignToGloss(['减少/减轻/减弱'], '减少')).toEqual(['减少/减轻/减弱']);
  });
});

describe('coalesce', () => {
  it('共享原子的义项合并成一条，保留词最多的', () => {
    expect(coalesce(['推/挤', '推挤/猛推/强使'])).toEqual(['推挤/猛推/强使']);
    expect(coalesce(['扫除/打扫/肃清', '扫/打扫/袭击'])).toEqual(['扫除/打扫/肃清']);
  });

  it('完全不共享原子的义项是不同的义项，必须留着', () => {
    expect(coalesce(['原因/目标', '引起/使产生/使遭受'])).toEqual([
      '原因/目标',
      '引起/使产生/使遭受',
    ]);
  });

  it('不重叠的义项全部保留', () => {
    expect(coalesce(['原因/目标', '引起/使产生/使遭受'])).toEqual([
      '原因/目标',
      '引起/使产生/使遭受',
    ]);
  });
});
