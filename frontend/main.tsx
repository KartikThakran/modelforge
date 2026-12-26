import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Boxes,
  Rocket,
  SquareTerminal,
  Activity,
  ChartNoAxesCombined,
  Settings,
  BookOpen,
  ArrowRight,
  Plus,
  ChevronRight,
  RefreshCw,
  Moon,
  Sun,
  LogOut,
  Menu,
  X,
  Database,
  Layers,
  Timer,
  Check,
  CircleAlert,
  GitCompareArrows,
  ExternalLink,
  Download,
  Upload,
  Play,
  Undo2,
  Square,
  Hexagon,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  stats,
  bins,
  parseRows,
  type Dashboard,
  type Health,
  type User,
  type Version,
} from "./data";
import "@fontsource-variable/manrope";
import "@fontsource/ibm-plex-mono/400.css";
import "./style.css";

const nav = [
  ["Overview", LayoutDashboard],
  ["Model registry", Boxes],
  ["Deployments", Rocket],
  ["Playground", SquareTerminal],
  ["Monitoring", Activity],
  ["Data drift", ChartNoAxesCombined],
  ["Compare", GitCompareArrows],
  ["Settings", Settings],
] as const;
const date = (s: string) =>
  new Date(s).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
const algo = (s: string) =>
  s === "xgboost"
    ? "XGBoost"
    : s === "linear"
      ? "Linear regression"
      : "Logistic regression";
const metric = (v: Version) =>
  Object.entries(v.metrics)
    .map(([k, x]) => k.toUpperCase() + " " + x.toFixed(3))
    .join(" · ") || "—";
const sample = {
  slug: "renewal-score",
  description: "Probability of renewal",
  artifact: {
    kind: "logistic",
    features: ["months", "visits"],
    weights: [0.05, 0.1],
    bias: -2,
  },
  metrics: {},
  baseline: Array.from({ length: 40 }, (_, i) => [i + 2, i % 9]),
};
function download(data: unknown, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.download = name + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
async function api(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
) {
  const token = sessionStorage.getItem("forge");
  const r = await fetch("/api/" + path, {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (r.status === 401 && token) {
    sessionStorage.removeItem("forge");
    location.reload();
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok)
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : data.detail?.[0]?.msg ||
            (r.status === 429
              ? "Too many requests. Try again in one minute."
              : "Request failed (" + r.status + ")"),
    );
  return data;
}
function Brand() {
  return (
    <div className="brand">
      <svg width="32" height="34" viewBox="0 0 32 34">
        <path
          fill="#55e2c4"
          d="M1 9 16 1l15 8-15 8zM1 14l15 8 15-8v6l-15 8-15-8z"
        />
        <path fill="#30b29f" d="M1 23l15 8 15-8v3l-15 8-15-8z" />
      </svg>
      ModelForge
    </div>
  );
}
function Art() {
  return (
    <svg className="art" viewBox="0 0 600 500" aria-hidden="true">
      <defs>
        <linearGradient id="tile" x2="1" y2="1">
          <stop stopColor="#53efd3" stopOpacity=".58" />
          <stop offset="1" stopColor="#14748a" stopOpacity=".15" />
        </linearGradient>
        <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse">
          <path
            d="M0 32V0H32"
            fill="none"
            stroke="#90fff0"
            strokeOpacity=".42"
          />
        </pattern>
      </defs>
      {[3, 2, 1, 0].map((i) => (
        <g
          key={i}
          transform={
            "translate(300 " + (140 + i * 68) + ") scale(1 .5) rotate(45)"
          }
        >
          <rect
            x="-150"
            y="-150"
            width="300"
            height="300"
            rx="20"
            fill="#102639"
            stroke="#45bdaf"
            strokeWidth="3"
          />
          <rect
            x="-150"
            y="-150"
            width="300"
            height="300"
            rx="20"
            fill="url(#tile)"
          />
          <rect x="-128" y="-128" width="256" height="256" fill="url(#grid)" />
          {Array.from({ length: 32 }, (_, j) => (
            <circle
              key={j}
              cx={(((j * 7) % 9) - 4) * 32}
              cy={(((j * j * 3 + j) % 7) - 3) * 32}
              r={(j % 3) + 3}
              fill="#95ffed"
            />
          ))}
        </g>
      ))}
    </svg>
  );
}
function Auth() {
  const [signup, setSignup] = useState(false),
    [sandbox, setSandbox] = useState<boolean>(),
    [setup, setSetup] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api("health")
      .then((x: Health) => {
        setSandbox(x.sandbox);
        setSetup(x.setup);
        setSignup(x.setup);
      })
      .catch(() => setError("Cannot reach ModelForge. Reload to reconnect."));
  }, []);
  return (
    <main className="auth">
      <section>
        <Brand />
        <Art />
        <div>
          <h1>From registry to runtime.</h1>
          <p>Version, serve and monitor your models in one workspace.</p>
        </div>
      </section>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const res = sandbox
              ? await api("guest", {})
              : await api(
                  signup ? "register" : "login",
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
            sessionStorage.setItem("forge", res.token);
            location.reload();
          } catch (e) {
            setError(String(e));
            setBusy(false);
          }
        }}
      >
        <div className="mobile">
          <Brand />
        </div>
        {sandbox === undefined ? (
          <p>{error || "Connecting to workspace…"}</p>
        ) : sandbox ? (
          <>
            <h1>Explore ModelForge</h1>
            <p>
              This public workspace is shared and temporary. Everyone can view
              and change its models, predictions and reports. Use synthetic data
              only.
            </p>
            {error && <p role="alert">{error}</p>}
            <button className="primary w-full" disabled={busy}>
              Enter demo <ArrowRight />
            </button>
          </>
        ) : (
          <>
            {" "}
            <h1>{signup ? "Create account" : "Welcome back"}</h1>
            <p>
              {signup
                ? setup
                  ? "The first account will administer this workspace."
                  : "New accounts start with viewer access."
                : "Sign in to your ModelForge workspace."}
            </p>
            <label>
              Email address
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={signup ? "new-password" : "current-password"}
                minLength={12}
                maxLength={128}
                placeholder="At least 12 characters"
                required
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="primary w-full" disabled={busy}>
              {busy ? "Connecting…" : signup ? "Create account" : "Sign in"}
              <ArrowRight />
            </button>
            <button
              type="button"
              className="link w-full"
              onClick={() => {
                setSignup(!signup);
                setError("");
              }}
            >
              {signup ? "Already registered? Sign in" : "Create an account"}
            </button>
          </>
        )}
      </form>
    </main>
  );
}

function Playground({
  version,
  refresh,
}: {
  version: Version;
  refresh: () => void;
}) {
  const [values, set] = useState(version.example.map(String)),
    [batch, switchMode] = useState(false),
    [text, edit] = useState(JSON.stringify([version.example, version.example])),
    [result, show] = useState(""),
    [busy, wait] = useState(false);
  async function run() {
    wait(true);
    try {
      if (batch) {
        let job = await api(
          "batch/" + version.slug,
          parseRows(text, values.length),
        );
        show("Queued job #" + job.id);
        for (let i = 0; i < 60 && job.status === "queued"; i++) {
          await new Promise((r) => setTimeout(r, 500));
          job = await api("jobs/" + job.id);
        }
        show(JSON.stringify(job, null, 2));
      } else
        show(
          JSON.stringify(
            await api("predict/" + version.slug, values.map(Number)),
            null,
            2,
          ),
        );
      refresh();
    } catch (e) {
      show(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="split">
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          run();
        }}
      >
        <div className="row">
          <h2>Input features</h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              switchMode(!batch);
              show("");
            }}
          >
            {batch ? "Single prediction" : "Batch mode"}
          </button>
        </div>
        {batch ? (
          <label>
            {version.features.join(", ")}
            <textarea
              required
              value={text}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
        ) : (
          version.features.map((f, i) => (
            <label key={f}>
              {f}
              <input
                type="number"
                step="any"
                required
                value={values[i]}
                onChange={(e) =>
                  set(values.map((x, j) => (i === j ? e.target.value : x)))
                }
              />
            </label>
          ))
        )}
        <button disabled={busy} className="primary">
          <Play />
          {busy ? "Running…" : batch ? "Run batch" : "Run prediction"}
        </button>
      </form>
      <section className="panel">
        <h2>Response</h2>
        <p>
          {algo(version.kind)} · v{version.v}
        </p>
        <pre>{result || "Run a prediction to see the response."}</pre>
      </section>
    </div>
  );
}
function App() {
  const [d, set] = useState<Dashboard>(),
    [page, go] = useState(0),
    [slug, select] = useState(""),
    [modal, open] = useState(""),
    [error, fail] = useState(""),
    [note, notify] = useState(""),
    [busy, wait] = useState(false),
    [dark, theme] = useState(localStorage.theme === "dark"),
    [drawer, toggle] = useState(false),
    [filter, pick] = useState(""),
    [users, setUsers] = useState<User[]>([]);
  const refresh = async () => {
    const data: Dashboard = await api("dashboard");
    set(data);
    select((s) => s || data.models[0]?.slug);
    if (data.user.role === "admin") setUsers(await api("users"));
  };
  useEffect(() => {
    refresh().catch((e) => fail(String(e)));
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.theme = dark ? "dark" : "light";
  }, [dark]);
  useEffect(() => {
    if (note) {
      const id = setTimeout(() => notify(""), 3500);
      return () => clearTimeout(id);
    }
  }, [note]);
  const action = async (fn: () => Promise<unknown>, message: string) => {
    wait(true);
    fail("");
    notify("");
    try {
      const destination = await fn();
      open("");
      await refresh();
      if (typeof destination === "string") move(2, destination);
      notify(message);
    } catch (e) {
      fail(String(e));
    } finally {
      wait(false);
    }
  };
  if (!d)
    return (
      <div className="p-12">
        {error || "Loading workspace…"}
        {error && <button onClick={() => location.reload()}>Reload</button>}
      </div>
    );
  const { models, versions, health, user } = d;
  const model = models.find((m) => m.slug === slug)!,
    vs = versions.filter((v) => v.slug === slug),
    active = vs.find((v) => v.v === model.active);
  const summary = stats(d.stats),
    live = models.filter((m) => m.active).length,
    can = user.role !== "viewer";
  const move = (p: number, s = slug) => {
    go(p);
    select(s);
    toggle(false);
    fail("");
    notify("");
    window.scrollTo(0, 0);
  };
  const deploy = (target: string | number) =>
    action(
      () => api("deploy/" + slug + "/" + target, {}),
      "Deployment updated",
    );
  const charts = (
    <div className="charts">
      <section className="panel">
        <div className="row">
          <h2>Prediction distribution</h2>
          <select
            aria-label="Filter classifier"
            value={filter}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">All classifiers</option>
            {models
              .filter((m) =>
                versions.some((v) => v.slug === m.slug && v.kind !== "linear"),
              )
              .map((m) => (
                <option key={m.slug}>{m.slug}</option>
              ))}
          </select>
        </div>
        <p>Rows by probability · all versions</p>
        <div className="plot">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={bins(d.distribution, filter)}
              margin={{ left: -24, top: 10, right: 6 }}
            >
              <CartesianGrid
                vertical={false}
                stroke="var(--line)"
                strokeDasharray="3 4"
              />
              <XAxis
                dataKey="range"
                axisLine={false}
                tickLine={false}
                interval={3}
                fontSize={11}
                tickMargin={9}
              />
              <YAxis axisLine={false} tickLine={false} fontSize={11} />
              <Tooltip
                cursor={{ fill: "var(--soft)" }}
                contentStyle={{
                  background: "var(--panel)",
                  border: "1px solid var(--line)",
                  borderRadius: 8,
                }}
                labelFormatter={(v) => "Bin starting at " + v}
              />
              <Bar
                isAnimationActive={false}
                dataKey="count"
                name="Rows"
                fill="#12a58d"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="panel">
        <h2>Prediction volume</h2>
        <p>Share of processed rows</p>
        <div className="shares">
          {models.slice(0, 4).map((m, i) => {
            const n = stats(d.stats.filter((r) => r.slug === m.slug)).total;
            return (
              <div key={m.slug}>
                <div className="row">
                  <strong>{m.slug}</strong>
                  <code>{n.toLocaleString()}</code>
                </div>
                <div className="track">
                  <div
                    style={{
                      width: (n / Math.max(1, summary.total)) * 100 + "%",
                      background: ["#10a48d", "#5984e9", "#9974d9", "#e8984f"][
                        i
                      ],
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
  const registry = (
    <section className="panel table">
      <div className="row">
        <h2>{page ? "Registered models" : "Model registry"}</h2>
        {!page && (
          <button className="link" onClick={() => move(1)}>
            View all <ArrowRight />
          </button>
        )}
      </div>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>Algorithm</th>
              <th>Version</th>
              <th>Status</th>
              <th>Evaluation</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {models.slice(0, page ? undefined : 4).map((m, i) => {
              const v = versions.find(
                (v) => v.slug === m.slug && (!m.active || v.v === m.active),
              )!;
              return (
                <tr key={m.slug}>
                  <td>
                    <button className="plain" onClick={() => move(2, m.slug)}>
                      <span className={"glyph g" + (i % 3)}>
                        <Hexagon />
                      </span>
                      {m.slug}
                    </button>
                  </td>
                  <td>{algo(v.kind)}</td>
                  <td>
                    <code>v{v.v}</code>
                  </td>
                  <td>
                    <span className={m.active ? "badge" : "badge idle"}>
                      {m.active ? "Active" : "Offline"}
                    </span>
                  </td>
                  <td>
                    <code>{metric(v)}</code>
                  </td>
                  <td>
                    <button
                      aria-label={"Manage " + m.slug}
                      className="plain"
                      onClick={() => move(2, m.slug)}
                    >
                      <ChevronRight />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
  const history = (
    <section className="panel table">
      <h2>Prediction history</h2>
      <p>Latest 100 rows · inference time per row</p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {["Time", "Model", "Output", "Time / row", "Source"].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {d.history.map((r) => (
              <tr key={r.id}>
                <td>{date(r.created)}</td>
                <td>
                  {r.slug} · v{r.v}
                </td>
                <td>{r.output.toFixed(4)}</td>
                <td>{r.ms.toFixed(4)} ms</td>
                <td>{r.demo ? "Synthetic" : r.cached ? "Cache" : "Request"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
  const reports = d.reports.filter((r) => r.slug === slug);
  return (
    <div className="shell">
      {drawer && (
        <button
          aria-label="Close menu"
          className="shade"
          onClick={() => toggle(false)}
        />
      )}
      <aside className={drawer ? "open" : ""}>
        <Brand />
        <nav>
          {nav.map(([label, Icon], i) => (
            <React.Fragment key={label}>
              {[0, 4, 7].includes(i) && (
                <small>
                  {i === 0 ? "Workspace" : i === 4 ? "Insights" : "System"}
                </small>
              )}
              <button
                className={i === page ? "selected" : ""}
                onClick={() => move(i)}
              >
                <Icon />
                {label}
              </button>
            </React.Fragment>
          ))}
          <a href="/docs" target="_blank" rel="noreferrer">
            <BookOpen />
            API docs
            <ExternalLink className="ml-auto" />
          </a>
        </nav>
        <button className="account" onClick={() => move(7)}>
          <b>{user.email.slice(0, 2).toUpperCase()}</b>
          <div className="truncate">
            {user.email}
            <small>{user.role}</small>
          </div>
        </button>
      </aside>
      <main className="workspace">
        <header>
          <button
            aria-label="Menu"
            className="mobile plain"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <span className="crumb">
            Workspace <ChevronRight />
          </span>
          {nav[page][0]}
          <span className="grow" />
          <span className={health.worker ? "badge" : "badge idle"}>
            {health.worker ? "System online" : "Worker offline"}
          </span>
          <button
            title="Refresh data"
            aria-label="Refresh data"
            disabled={busy}
            className="plain"
            onClick={() => action(async () => {}, "Data refreshed")}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} />
          </button>
          <button
            title="Switch theme"
            aria-label="Switch theme"
            className="plain"
            onClick={() => theme(!dark)}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        <article>
          {health.sandbox && (
            <p className="notice">
              Shared public demo · Synthetic data only. Changes are visible to
              everyone and reset on redeploy.
            </p>
          )}
          <div className="row title">
            <div>
              <h1>{page === 0 ? "Workspace overview" : nav[page][0]}</h1>
              <p>
                {
                  [
                    "Model activity and serving health across your workspace.",
                    "Open a model to manage its versions and deployments.",
                    "Promote a version or restore an earlier release.",
                    "Send real inputs to a deployed model.",
                    "Serving metrics and recent inference results.",
                    "Compare the latest 500 predictions with the training reference.",
                    "Compare evaluation metrics across model versions.",
                    "Manage your account and workspace access.",
                  ][page]
                }
              </p>
            </div>
            {page <= 1 && can && (
              <button className="primary" onClick={() => open("model")}>
                <Plus />
                Register model
              </button>
            )}
            {[2, 3, 5, 6].includes(page) && (
              <select
                aria-label="Choose model"
                value={slug}
                onChange={(e) => select(e.target.value)}
              >
                {models.map((m) => (
                  <option key={m.slug}>{m.slug}</option>
                ))}
              </select>
            )}
          </div>
          {!can && (
            <p className="notice">
              Viewer access · Ask an administrator for engineer access to make
              changes or run predictions.
            </p>
          )}
          {error && !modal && (
            <p role="alert">
              <CircleAlert />
              {error}
            </p>
          )}
          {note && (
            <p className="toast">
              <Check />
              {note}
            </p>
          )}
          {page === 0 && (
            <>
              <div className="kpis">
                {[
                  [
                    Boxes,
                    "Registered models",
                    models.length,
                    versions.length + " versions",
                  ],
                  [
                    Rocket,
                    "Active deployments",
                    live,
                    models.length - live + " offline",
                  ],
                  [
                    Database,
                    "Prediction rows",
                    summary.total.toLocaleString(),
                    summary.synthetic.toLocaleString() + " synthetic",
                  ],
                  [
                    Timer,
                    "Mean inference",
                    summary.mean.toFixed(3) + " ms",
                    "Per row · includes batches",
                  ],
                ].map(([Icon, label, n, sub]: any, i) => (
                  <section key={label}>
                    <div>
                      <span className={"glyph g" + i}>
                        <Icon />
                      </span>
                      {label}
                    </div>
                    <b>{n}</b>
                    <p>{sub}</p>
                  </section>
                ))}
              </div>
              {charts}
              {registry}
            </>
          )}
          {page === 1 && registry}
          {(page === 2 || page === 6) && (
            <>
              <section className="panel">
                <div className="row">
                  <div>
                    <h2>{slug}</h2>
                    <p>{model.description}</p>
                  </div>
                  {page === 2 && can && (
                    <button onClick={() => open("version")}>
                      <Upload />
                      Add version
                    </button>
                  )}
                </div>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Version",
                          "Algorithm",
                          "Metrics",
                          "Created",
                          "MLflow",
                          "",
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {vs.map((v) => (
                        <tr key={v.v}>
                          <td>
                            v{v.v}{" "}
                            {v === active && (
                              <span className="badge">Active</span>
                            )}
                          </td>
                          <td>{algo(v.kind)}</td>
                          <td>{metric(v)}</td>
                          <td>{date(v.created)}</td>
                          <td>
                            {health.sandbox
                              ? "Local only"
                              : v.tracked
                                ? "Synced"
                                : "Pending"}
                          </td>
                          <td>
                            <div className="flex gap-2">
                              {can && (
                                <button
                                  aria-label={"Download version " + v.v}
                                  onClick={() =>
                                    action(
                                      async () =>
                                        download(
                                          await api(
                                            "models/" +
                                              slug +
                                              "/" +
                                              v.v +
                                              "/export",
                                          ),
                                          slug + "-v" + v.v,
                                        ),
                                      "Artifact downloaded",
                                    )
                                  }
                                >
                                  <Download />
                                </button>
                              )}
                              {page === 2 && can && v !== active && (
                                <button
                                  disabled={busy}
                                  onClick={() => deploy(v.v)}
                                >
                                  Deploy
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {page === 2 && can && (
                  <div className="flex flex-wrap gap-3 mt-4">
                    {active && (
                      <>
                        <button className="primary" onClick={() => move(3)}>
                          <Play />
                          Open playground
                        </button>
                        <button disabled={busy} onClick={() => deploy("stop")}>
                          <Square />
                          Stop serving
                        </button>
                      </>
                    )}
                    <button
                      disabled={
                        busy ||
                        !d.releases.some(
                          (r) => r.slug === slug && r.v && r.v !== model.active,
                        )
                      }
                      onClick={() => deploy("rollback")}
                    >
                      <Undo2 />
                      Roll back
                    </button>
                  </div>
                )}
              </section>
              {page === 2 && (
                <section className="panel">
                  <h2>Release history</h2>
                  {d.releases
                    .filter((r) => r.slug === slug)
                    .map((r) => (
                      <div className="item" key={r.id}>
                        <Layers />
                        {r.v ? "Deployed v" + r.v : "Stopped"}
                        <span>{r.actor}</span>
                        <p>{date(r.created)}</p>
                      </div>
                    ))}
                </section>
              )}
            </>
          )}
          {page === 3 &&
            (active && can ? (
              <Playground
                key={slug + active.v}
                version={active}
                refresh={() => refresh().catch((e) => fail(String(e)))}
              />
            ) : (
              <p>
                {!active
                  ? "Deploy a version to start predicting."
                  : "Engineer access required."}
              </p>
            ))}
          {page === 4 && (
            <>
              <section className="panel">
                <div className="row">
                  <h2>Serving metrics</h2>
                  {!health.sandbox && (
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={
                        "http://" + location.hostname + ":3081/d/modelforge"
                      }
                    >
                      Grafana <ExternalLink />
                    </a>
                  )}
                </div>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Model",
                          "Source",
                          "Rows",
                          "Last minute",
                          "Cache hits",
                          "P95 / row",
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {d.stats.map((r) => (
                        <tr key={r.slug + r.v + r.demo}>
                          <td>
                            {r.slug} · v{r.v}
                          </td>
                          <td>{r.demo ? "Synthetic" : "Requests"}</td>
                          <td>{r.total}</td>
                          <td>{r.rpm}</td>
                          <td>{r.hits}</td>
                          <td>{r.p95.toFixed(4)} ms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              {charts}
              {history}
            </>
          )}
          {page === 5 && (
            <>
              <section className="panel">
                <div className="row">
                  <div>
                    <h2>Distribution shift</h2>
                    <p>
                      Evidently and two-sample KS test · p &lt; 0.05 flags a
                      shift. Includes synthetic rows.
                    </p>
                  </div>
                  {can && (
                    <button
                      className="primary"
                      disabled={busy || !active}
                      onClick={() =>
                        action(
                          () => api("drift/" + slug, {}),
                          "Drift report saved",
                        )
                      }
                    >
                      {busy ? "Analyzing…" : "Run analysis"}
                    </button>
                  )}
                </div>
              </section>
              {!reports.length && (
                <p>
                  No reports for this model yet. Analysis needs an active
                  version with 20 or more predictions.
                </p>
              )}
              {reports.map((r) => (
                <section className="panel" key={r.id}>
                  <h2>
                    v{r.v} · {date(r.created)}
                  </h2>
                  <p>
                    {r.result.reference} reference rows · {r.result.n} recent
                    rows · Evidently drifted columns{" "}
                    {r.result.evidently[0]?.value.count ?? "unavailable"} of{" "}
                    {r.result.columns.length}
                  </p>
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Feature",
                            "Reference mean",
                            "Recent mean",
                            "KS p-value",
                            "Signal",
                          ].map((x) => (
                            <th key={x}>{x}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {r.result.columns.map((x) => (
                          <tr key={x.feature}>
                            <td>
                              {x.feature === "__output"
                                ? "Prediction"
                                : x.feature}
                            </td>
                            <td>{x.before.toFixed(3)}</td>
                            <td>{x.after.toFixed(3)}</td>
                            <td>{x.p.toPrecision(3)}</td>
                            <td>{x.p < 0.05 ? "Shift detected" : "Stable"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </>
          )}
          {page === 7 && (
            <section className="panel">
              <div className="row">
                <div>
                  <h2>{user.email}</h2>
                  <p>{user.role}</p>
                </div>
                <button
                  onClick={async () => {
                    await api("logout", {});
                    sessionStorage.removeItem("forge");
                    location.reload();
                  }}
                >
                  <LogOut />
                  Sign out
                </button>
              </div>
              {users.length > 0 && (
                <>
                  <h2 className="mt-8">Workspace members</h2>
                  {users.map((u) => (
                    <div key={u.id} className="item">
                      <span>{u.email}</span>
                      <select
                        disabled={u.id === user.id || busy}
                        value={u.role}
                        onChange={(e) =>
                          action(
                            () =>
                              api(
                                "users/" + u.id + "/" + e.target.value,
                                {},
                                "PUT",
                              ),
                            "Role saved",
                          )
                        }
                      >
                        {["admin", "engineer", "viewer"].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                </>
              )}
            </section>
          )}
        </article>
      </main>
      {modal && (
        <div className="overlay">
          <form
            className="panel"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              action(async () => {
                const file = data.get("file") as File;
                if (!file.size || file.size > 2000000)
                  throw Error("Choose a JSON file under 2 MB.");
                const { artifact, metrics, baseline } = JSON.parse(
                  await file.text(),
                );
                const payload = { artifact, metrics, baseline };
                const r =
                  modal === "model"
                    ? await api("models", {
                        ...payload,
                        slug: data.get("slug"),
                        description: data.get("description"),
                      })
                    : await api("models/" + slug + "/versions", payload);
                return r.slug;
              }, "Version registered");
            }}
          >
            <div className="row">
              <h2>
                {modal === "model"
                  ? "Register model"
                  : "Add version to " + slug}
              </h2>
              <button
                type="button"
                aria-label="Close"
                className="plain"
                onClick={() => {
                  open("");
                  fail("");
                }}
              >
                <X />
              </button>
            </div>
            {modal === "model" && (
              <>
                <label>
                  Model name
                  <input
                    name="slug"
                    required
                    pattern="[a-z][a-z0-9\-]{1,47}"
                    placeholder="renewal-score"
                  />
                </label>
                <label>
                  Description
                  <input required name="description" maxLength={180} />
                </label>
              </>
            )}
            <label>
              Model JSON
              <input name="file" type="file" accept=".json" required />
            </label>
            <p>
              Linear or logistic weights, named features and at least 20
              baseline rows. For a new version, keep the same features and task.
            </p>
            <button
              type="button"
              className="link"
              onClick={() => download(sample, "renewal-score")}
            >
              <Download />
              Download example
            </button>
            {error && <p role="alert">{error}</p>}
            <button className="primary w-full" disabled={busy}>
              Save version
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  sessionStorage.getItem("forge") ? <App /> : <Auth />,
);
