import { expect, test } from "vitest";

interface Oversize {
  number: number;
  title: string;
  estimate: number;
  calibrated: number;
}
interface SizingModule {
  SIZING_RATIO: number;
  SPLIT_OVER: number;
  oversize: (issues: object[], ratio?: number) => Oversize[];
  parkSizing: (body: string, tickets: Oversize[], ratio?: number) => string | null;
}
// A plain .mjs Project Script: imported by path, typed here.
const SIZING = "../../../scripts/agent-metrics/sizing.mjs";
const { SIZING_RATIO, SPLIT_OVER, oversize, parkSizing } = (await import(SIZING)) as SizingModule;

// Ticket sizing from measured peaks (#303, plan #297): estimate × measured ratio over 90k means split it.

const ticket = (number: number, budget: string | null) => ({
  number,
  title: `T${String(number)}`,
  body: budget === null ? "## What to build\nThings." : `## What to build\nThings.\n\n## Context budget\n${budget}\n`,
});

test("flags Tickets whose estimate times the ratio passes 90k, biggest first", () => {
  const issues = [ticket(1, "About 30k."), ticket(2, "About 50k."), ticket(3, "About 70k."), ticket(4, null)];
  expect(oversize(issues, 2).map((t) => [t.number, t.estimate, t.calibrated])).toEqual([
    [3, 70_000, 140_000],
    [2, 50_000, 100_000],
  ]);
});

test("the default ratio is the measured one, and the split line is ADR 0028's 90k", () => {
  expect(SIZING_RATIO).toBeGreaterThan(1);
  expect(SPLIT_OVER).toBe(90_000);
  expect(oversize([ticket(1, "About 40k.")]).map((t) => t.number)).toEqual([1]);
  expect(oversize([ticket(1, "About 35k.")])).toEqual([]);
});

test("pull requests in the issues listing are ignored", () => {
  expect(oversize([{ ...ticket(5, "About 80k."), pull_request: {} }], 2)).toEqual([]);
});

test("parks one #268 line, and replaces it instead of adding a second", () => {
  const body = "# Parking\n- [ ] Something else\n";
  const first = parkSizing(body, oversize([ticket(3, "About 70k."), ticket(2, "About 50k.")], 2), 2);
  expect(first).toContain("- [ ] Something else");
  expect(first?.match(/Ticket sizing/g)).toHaveLength(1);
  expect(first).toMatch(/2 open Tickets need splitting.*: #3 #2$/m);

  const second = parkSizing(first ?? "", oversize([ticket(3, "About 70k.")], 2), 2);
  expect(second?.match(/Ticket sizing/g)).toHaveLength(1);
  expect(second).toMatch(/1 open Tickets need splitting.*: #3$/m);
  expect(parkSizing(second ?? "", oversize([ticket(3, "About 70k.")], 2), 2)).toBeNull();
});

test("nothing oversize leaves #268 alone", () => {
  expect(parkSizing("# Parking\n", [])).toBeNull();
});
