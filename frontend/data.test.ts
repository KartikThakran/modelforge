import { it, expect } from "vitest";
import { bins, stats, parseRows } from "./data";
it("includes probability 1 and isolates models", () => {
  const rows = [
    { slug: "a", bin: 21, total: 4, v: 1 },
    { slug: "b", bin: 20, total: 5, v: 1 },
  ];
  expect(bins(rows, "a")[19].count).toBe(4);
  expect(bins(rows, "")[19].count).toBe(9);
});
it("weights averages by observation count and separates demo traffic", () => {
  const x = {
    slug: "a",
    v: 1,
    demo: true,
    mean: 1,
    total: 3,
    p95: 1,
    hits: 0,
    rpm: 0,
  };
  expect(stats([x, { ...x, total: 1, mean: 5, demo: false }])).toEqual({
    total: 4,
    mean: 2,
    synthetic: 3,
  });
  expect(stats([]).mean).toBe(0);
});
it("checks every row before queueing", () => {
  expect(parseRows("[[0,1]]", 2)).toHaveLength(1);
  for (const value of ["[[1,2],[1]]", "[]", "[[1,null]]"])
    expect(() => parseRows(value, 2)).toThrow();
});
