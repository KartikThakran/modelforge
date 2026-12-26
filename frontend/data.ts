export type Model = {
  slug: string;
  description: string;
  active: number | null;
};
export type Version = {
  slug: string;
  v: number;
  kind: string;
  features: string[];
  metrics: Record<string, number>;
  example: number[];
  tracked: boolean;
  created: string;
};
export type Stat = {
  slug: string;
  v: number;
  total: number;
  demo: boolean;
  mean: number;
  p95: number;
  rpm: number;
  hits: number;
};
export type Bin = { slug: string; v: number; bin: number; total: number };
export type Health = { sandbox: boolean; worker: boolean; setup: boolean };
export type User = { id: number; email: string; role: string };
export type Dashboard = {
  user: User;
  models: Model[];
  versions: Version[];
  stats: Stat[];
  distribution: Bin[];
  health: Health;
  history: {
    slug: string;
    v: number;
    id: number;
    output: number;
    cached: boolean;
    ms: number;
    demo: boolean;
    created: string;
  }[];
  releases: {
    id: number;
    slug: string;
    v: number | null;
    actor: string;
    created: string;
  }[];
  reports: {
    id: number;
    slug: string;
    v: number;
    created: string;
    result: {
      n: number;
      reference: number;
      evidently: { value: { count: number; share: number } }[];
      columns: { feature: string; before: number; after: number; p: number }[];
    };
  }[];
};
export function bins(rows: Bin[], slug: string) {
  return Array.from({ length: 20 }, (_, i) => ({
    range: i * 5 + "%",
    count: rows
      .filter(
        (r) =>
          (!slug || r.slug === slug) &&
          Math.min(20, Math.max(1, r.bin)) === i + 1,
      )
      .reduce((a, r) => a + r.total, 0),
  }));
}
export function stats(rows: Stat[]) {
  const total = rows.reduce((a, r) => a + r.total, 0);
  return {
    total,
    mean: total ? rows.reduce((a, r) => a + r.mean * r.total, 0) / total : 0,
    synthetic: rows.filter((r) => r.demo).reduce((a, r) => a + r.total, 0),
  };
}
export function parseRows(text: string, n: number) {
  const rows = JSON.parse(text);
  if (
    !Array.isArray(rows) ||
    !rows.length ||
    rows.length > 1000 ||
    rows.some(
      (r) => !Array.isArray(r) || r.length !== n || !r.every(Number.isFinite),
    )
  )
    throw Error("Provide 1–1000 rows of " + n + " numbers each.");
  return rows;
}
