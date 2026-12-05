// Each function below breaks exactly one limit from CODING_STANDARDS.md.

export function long(n: number): number {
  let total = 0;
  total += n * 1;
  total += n * 2;
  total += n * 3;
  total += n * 4;
  total += n * 5;
  total += n * 6;
  total += n * 7;
  total += n * 8;
  total += n * 9;
  total += n * 10;
  total += n * 11;
  total += n * 12;
  total += n * 13;
  total += n * 14;
  total += n * 15;
  total += n * 16;
  total += n * 17;
  total += n * 18;
  total += n * 19;
  total += n * 20;
  total += n * 21;
  total += n * 22;
  total += n * 23;
  total += n * 24;
  total += n * 25;
  total += n * 26;
  total += n * 27;
  total += n * 28;
  total += n * 29;
  total += n * 30;
  total += n * 31;
  total += n * 32;
  total += n * 33;
  total += n * 34;
  total += n * 35;
  total += n * 36;
  total += n * 37;
  total += n * 38;
  total += n * 39;
  total += n * 40;
  total += n * 41;
  total += n * 42;
  return total;
}

export function area(a: number, b: number, c: number, d: number): number {
  return a * b * c * d;
}

export function deep(rows: number[][]): number {
  let total = 0;
  for (const row of rows) {
    for (const cell of row) {
      if (cell > 0) {
        if (cell % 2 === 0) {
          total += cell;
        }
      }
    }
  }
  return total;
}

export function grade(n: number): string {
  if (n === 1) return "g1";
  if (n === 2) return "g2";
  if (n === 3) return "g3";
  if (n === 4) return "g4";
  if (n === 5) return "g5";
  if (n === 6) return "g6";
  if (n === 7) return "g7";
  if (n === 8) return "g8";
  if (n === 9) return "g9";
  if (n === 10) return "g10";
  return "none";
}

export const sign = (n: number): string => (n > 0 ? "plus" : n < 0 ? "minus" : "zero");

export const loose: any = 1;

export const first = (list: number[]): number => list[0]!;

// TODO tidy this up
