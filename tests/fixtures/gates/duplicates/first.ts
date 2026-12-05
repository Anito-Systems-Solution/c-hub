export function rankSessions(entries: [string, number][], rate: number): [string, number][] {
  const totals = new Map<string, number>();
  for (const [name, amount] of entries) {
    const before = totals.get(name) ?? 0;
    totals.set(name, before + amount * rate);
  }
  return [...totals.entries()].sort((left, right) => right[1] - left[1]);
}
