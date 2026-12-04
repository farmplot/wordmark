/**
 * 标注决策层（纯函数，便于单测）。
 *
 * 「生词」的判定完全由数据决定，而不是猜用户会不会：
 * 1) 词元的难度等级低于阈值 → 视为已知，跳过（阈值就是「生词线」）；
 * 2) 命中用户的已知词表 → 跳过；
 * 3) 其余命中词典的词 → 标注。
 */

import type { RepeatMode } from './settings.js';
import { LEVEL_RANK, type Level } from './types.js';

export interface AnnotatePolicy {
  annotateFrom: Level;
  knownWords: ReadonlySet<string>;
}

/**
 * 按每 100 个候选词的配额控制标注密度。
 *
 * 语料侧的目标是每 100 词 3-5 处；运行时长期只靠 maxPerPage 防卡顿，
 * 真实页面实测到 23.8/100，是观感「满屏中文」的直接原因。
 * `seen` 计所有候选词（含未命中词典的），`used` 计实际标注数，
 * 允许量随文本推进增长，天然把标注摊开到全文。
 */
export class DensityGovernor {
  #seen = 0;
  #used = 0;

  constructor(private readonly per100: number) {}

  noteWords(count: number): void {
    if (count > 0) this.#seen += count;
  }

  get allowance(): number {
    return Math.floor((this.#seen * this.per100) / 100);
  }

  canAnnotate(): boolean {
    return this.#used < this.allowance;
  }

  noteGloss(): void {
    this.#used += 1;
  }

  get seen(): number {
    return this.#seen;
  }

  get used(): number {
    return this.#used;
  }

  reset(): void {
    this.#seen = 0;
    this.#used = 0;
  }
}

const PARTICLES = new Set([
  'out', 'up', 'off', 'on', 'in', 'down', 'over', 'into', 'through', 'about',
  'around', 'back', 'away', 'ahead', 'forth', 'along', 'across', 'apart',
  'aside', 'past', 'round',
]);

const PHRASAL_HEADS = new Set([
  'figure', 'work', 'give', 'take', 'put', 'turn', 'come', 'go', 'get', 'make',
  'set', 'look', 'bring', 'carry', 'break', 'point', 'end', 'show', 'call',
  'keep', 'let', 'run', 'hold', 'pull', 'push', 'pick', 'hand', 'pass', 'pay',
  'cut', 'fall', 'lay', 'stand', 'sit', 'throw', 'write', 'check', 'count',
  'deal', 'drop', 'fill', 'hang', 'hit', 'knock', 'mix', 'move', 'open',
  'sort', 'stick', 'stop', 'tear', 'tie', 'touch', 'try', 'wake', 'walk',
  'wash', 'wear', 'build', 'clear', 'shake', 'shut', 'slow', 'smooth',
]);

/**
 * 该词出现在短语动词里时不单独标注：`figure it out` 里给 figure 标
 * 「数字」是在教错误语义。判定用「头词 + 后方 3 个词内出现小品词」，
 * 因为短语动词的宾语常插在中间（give it up / figure it out）。
 */
export function isPhrasalVerbUse(lemma: string, following: readonly string[]): boolean {
  if (!PHRASAL_HEADS.has(lemma)) return false;
  return following.some((text) => PARTICLES.has(text));
}

export function isHardEnough(level: Level | undefined, annotateFrom: Level): boolean {
  // 没有等级信息（例如在线释义）时不做难度过滤，交给用户开关决定。
  if (level === undefined) return true;
  return LEVEL_RANK[level] >= LEVEL_RANK[annotateFrom];
}

export function shouldAnnotate(
  lemma: string,
  level: Level | undefined,
  policy: Pick<AnnotatePolicy, 'annotateFrom' | 'knownWords'>,
): boolean {
  if (policy.knownWords.has(lemma)) return false;
  return isHardEnough(level, policy.annotateFrom);
}

/** 控制同页重复标注：默认每个词元只标第一次，避免整页都是中文。 */
export class RepeatTracker {
  readonly #counts = new Map<string, number>();

  constructor(private readonly mode: RepeatMode) {}

  /** 该词元现在是否还应该标注（不改变状态）。 */
  allows(lemma: string): boolean {
    if (this.mode === 'all') return true;
    return (this.#counts.get(lemma) ?? 0) === 0;
  }

  /** 记录一次已插入的标注。 */
  note(lemma: string): void {
    this.#counts.set(lemma, (this.#counts.get(lemma) ?? 0) + 1);
  }

  count(lemma: string): number {
    return this.#counts.get(lemma) ?? 0;
  }

  clear(): void {
    this.#counts.clear();
  }
}
