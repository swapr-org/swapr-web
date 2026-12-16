export const roundLimit = 25;

function largestFirst(sizes: number[]): number[] {
  return sizes.map((_, index) => index).sort((a, b) => sizes[b] - sizes[a] || a - b);
}

function pack(sizes: number[], rounds: number, limit: number): number[] | null {
  const order = largestFirst(sizes);
  const loads = new Array<number>(rounds).fill(0);
  const placement = new Array<number>(sizes.length).fill(0);

  function place(position: number): boolean {
    if (position === order.length) {
      return true;
    }
    const group = order[position];
    const tried = new Set<number>();
    for (let round = 0; round < rounds; round++) {
      if (tried.has(loads[round]) || loads[round] + sizes[group] > limit) {
        continue;
      }
      tried.add(loads[round]);
      loads[round] += sizes[group];
      placement[group] = round;
      if (place(position + 1)) {
        return true;
      }
      loads[round] -= sizes[group];
    }
    return false;
  }

  return place(0) ? placement : null;
}

function balance(sizes: number[], rounds: number, limit: number): number[] | null {
  const order = largestFirst(sizes);
  const loads = new Array<number>(rounds).fill(0);
  const placement = new Array<number>(sizes.length).fill(0);
  for (const group of order) {
    const round = loads.indexOf(Math.min(...loads));
    loads[round] += sizes[group];
    placement[group] = round;
  }
  return loads.every((load) => load <= limit) ? placement : null;
}

export function splitRounds<T>(groups: T[][], limit: number = roundLimit): T[][][] {
  const sizes = groups.map((group) => group.length);
  if (sizes.some((size) => size > limit)) {
    throw new RangeError(`A group holds more than ${limit} items`);
  }
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (total === 0) {
    return [];
  }
  let rounds = Math.ceil(total / limit);
  let exhaustive = pack(sizes, rounds, limit);
  while (exhaustive === null) {
    rounds++;
    exhaustive = pack(sizes, rounds, limit);
  }
  const placement = balance(sizes, rounds, limit) ?? exhaustive;
  const result: T[][][] = Array.from({ length: rounds }, () => []);
  groups.forEach((group, index) => result[placement[index]].push(group));
  return result.sort((a, b) => groups.indexOf(a[0]) - groups.indexOf(b[0]));
}
