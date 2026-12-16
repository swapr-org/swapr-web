import { describe, expect, it } from 'vitest';
import { splitRounds } from './splitRounds';

function groups(...sizes: number[]): string[][] {
  return sizes.map((size, index) => Array.from({ length: size }, (_, item) => `g${index}-${item}`));
}

function sizesOf(rounds: string[][][]): number[][] {
  return rounds.map((round) => round.map((group) => group.length));
}

describe('splitRounds', () => {
  it('keeps a level of 25 bubbles or fewer in one round', () => {
    const level = groups(10, 15);

    expect(splitRounds(level)).toEqual([level]);
  });

  it('accepts a group of exactly the limit and rejects a larger one', () => {
    expect(splitRounds(groups(25, 3))).toHaveLength(2);
    expect(() => splitRounds(groups(26))).toThrow(RangeError);
  });

  it('returns no rounds for an empty level', () => {
    expect(splitRounds([])).toEqual([]);
  });

  it('reaches the minimum round count where placing groups in order would need an extra round', () => {
    const level = groups(10, 10, 15, 15);

    expect(sizesOf(splitRounds(level))).toEqual([
      [10, 15],
      [10, 15],
    ]);
  });

  it('never splits a group across rounds', () => {
    const level = groups(20, 20, 20);

    expect(splitRounds(level)).toEqual([[level[0]], [level[1]], [level[2]]]);
  });

  it('balances the rounds with the largest groups first when that fits', () => {
    expect(sizesOf(splitRounds(groups(9, 8, 7, 6, 5, 5, 5, 5)))).toEqual([
      [9, 6, 5, 5],
      [8, 7, 5, 5],
    ]);
  });

  it('uses the exhaustive packing when balancing would overflow a round', () => {
    expect(sizesOf(splitRounds(groups(16, 8, 6, 6, 13)))).toEqual([
      [16, 8],
      [6, 6, 13],
    ]);
  });

  it('lists groups in taxonomy order within a round and orders rounds by their first group', () => {
    const level = groups(5, 20, 5, 20);

    expect(splitRounds(level)).toEqual([
      [level[0], level[1]],
      [level[2], level[3]],
    ]);
  });

  it('gives the same output for the same input', () => {
    const level = groups(16, 8, 6, 6, 13, 12, 12, 7);

    expect(splitRounds(level)).toEqual(splitRounds(level));
  });
});
