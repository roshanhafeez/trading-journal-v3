"use client";

import {
  useState,
  useEffect,
  useMemo,
  useRef,
  CSSProperties,
  ChangeEvent,
  ReactNode,
} from "react";

/* ─── TYPES ─── */
interface Contract {
  sym: string;
  name: string;
  tick: number;
  tickSize: number;
}

type Side = "Long" | "Short";
type Outcome = "" | "Win" | "Loss" | "BE";
type HtfBias = "" | "Bullish" | "Bearish" | "Neutral" | "Ranging";

interface Trade {
  id: string;
  contract: string;
  side: Side;
  qty: number;
  entryPrice: number | string; // string while editing in form, number when saved
  exitPrice: number | string;
  date: string;
  entryTime: string;
  exitTime: string;
  setup: string;
  commission: number | string;
  notes: string;
  rating: number;
  strategy: string;
  htfBias: HtfBias;
  rr: string;
  session: string;
  outcome: Outcome;
  images: string[];
}

interface SavedTrade extends Omit<Trade, "entryPrice" | "exitPrice" | "commission" | "qty"> {
  entryPrice: number;
  exitPrice: number;
  commission: number;
  qty: number;
}

interface SymStat {
  n: number;
  pnl: number;
  w: number;
}

interface SessStat {
  n: number;
  pnl: number;
  w: number;
}

interface EquityPoint {
  d: string;
  cum: number;
}

interface Stats {
  total: number;
  wr: number;
  avgW: number;
  avgL: number;
  pf: number;
  best: number;
  worst: number;
  n: number;
  w: number;
  l: number;
  be: number;
  eq: EquityPoint[];
  bySym: Record<string, SymStat>;
  bySess: Record<string, SessStat>;
}

type Page = "journal" | "stats" | "add" | "detail";

/* ─── CONSTANTS ─── */
const CONTRACTS: Contract[] = [
  { sym: "NQ", name: "E-mini Nasdaq", tick: 5, tickSize: 0.25 },
  { sym: "MNQ", name: "Micro Nasdaq", tick: 0.5, tickSize: 0.25 },
  { sym: "ES", name: "E-mini S&P 500", tick: 12.5, tickSize: 0.25 },
  { sym: "GC", name: "Gold", tick: 10, tickSize: 0.1 },
];

const SETUPS = ["Breakout", "Pullback", "Reversal", "Trend Follow", "Range", "Scalp", "News", "Other"];
const SESSIONS = ["Asia", "London", "New York AM", "New York PM", "Overnight"];
const HTF_OPTIONS: HtfBias[] = ["Bullish", "Bearish", "Neutral", "Ranging"];

const STORAGE_KEY = "ftj-v4";

/* ─── HELPERS ─── */
const calcPnL = (t: SavedTrade | Trade): number => {
  const c = CONTRACTS.find((x) => x.sym === t.contract);
  if (!c) return 0;
  const dir = t.side === "Long" ? 1 : -1;
  const entry = typeof t.entryPrice === "string" ? parseFloat(t.entryPrice) : t.entryPrice;
  const exit = typeof t.exitPrice === "string" ? parseFloat(t.exitPrice) : t.exitPrice;
  const qty = typeof t.qty === "string" ? parseInt(t.qty) : t.qty;
  const commission = typeof t.commission === "string" ? parseFloat(t.commission) : t.commission;
  if (isNaN(entry) || isNaN(exit)) return 0;
  return ((exit - entry) * dir / c.tickSize) * c.tick * (qty || 1) - (commission || 0);
};

const fmtDate = (d: string): string =>
  new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const fmtMoney = (v: number): string =>
  (v >= 0 ? "+$" : "-$") +
  Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const today = (): string => new Date().toISOString().slice(0, 10);

const uid = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ─── PERSISTENCE (SSR-SAFE) ─── */
function loadTrades(): SavedTrade[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SavedTrade[]) : [];
  } catch {
    return [];
  }
}

function persistTrades(trades: SavedTrade[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trades));
  } catch (e) {
    console.error("Failed to persist trades:", e);
  }
}

/* ─── IMAGE COMPRESSION ─── */
function compressImage(file: File, maxW = 800): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("Not in browser"));
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result;
      if (typeof result !== "string") {
        reject(new Error("Failed to read file"));
        return;
      }
      const img = new window.Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, maxW / img.width);
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("No canvas context"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      };
      img.onerror = () => reject(new Error("Failed to load image"));
      img.src = result;
    };
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

/* ─── MAIN APP ─── */
export default function App() {
  const [trades, setTrades] = useState<SavedTrade[]>([]);
  const [page, setPage] = useState<Page>("journal");
  const [editing, setEditing] = useState<SavedTrade | null>(null);
  const [viewing, setViewing] = useState<SavedTrade | null>(null);
  const [ready, setReady] = useState(false);

  // Load on mount (client-only)
  useEffect(() => {
    setTrades(loadTrades());
    setReady(true);
  }, []);

  // Persist on changes
  useEffect(() => {
    if (ready) persistTrades(trades);
  }, [trades, ready]);

  const sorted = useMemo(
    () => [...trades].sort((a, b) => b.date.localeCompare(a.date)),
    [trades]
  );

  const save = (t: SavedTrade): void => {
    setTrades((prev) => {
      const i = prev.findIndex((x) => x.id === t.id);
      if (i >= 0) {
        const c = [...prev];
        c[i] = t;
        return c;
      }
      return [...prev, t];
    });
    setPage("journal");
    setEditing(null);
  };

  const remove = (id: string): void => {
    setTrades((prev) => prev.filter((t) => t.id !== id));
    setViewing(null);
    setPage("journal");
  };

  const stats = useMemo<Stats | null>(() => {
    if (!trades.length) return null;
    const pnls = trades.map(calcPnL);
    const total = pnls.reduce((s, v) => s + v, 0);
    const wins = pnls.filter((p) => p > 0);
    const losses = pnls.filter((p) => p < 0);
    const bes = trades.filter((t) => t.outcome === "BE").length;
    const avgW = wins.length ? wins.reduce((s, v) => s + v, 0) / wins.length : 0;
    const avgL = losses.length ? Math.abs(losses.reduce((s, v) => s + v, 0) / losses.length) : 0;
    const pf = avgL > 0 ? (avgW * wins.length) / (avgL * losses.length) : wins.length ? Infinity : 0;

    const byDate: Record<string, number> = {};
    trades.forEach((t) => {
      byDate[t.date] = (byDate[t.date] || 0) + calcPnL(t);
    });
    let cum = 0;
    const eq: EquityPoint[] = Object.keys(byDate)
      .sort()
      .map((d) => {
        cum += byDate[d];
        return { d, cum };
      });

    const bySym: Record<string, SymStat> = {};
    trades.forEach((t) => {
      if (!bySym[t.contract]) bySym[t.contract] = { n: 0, pnl: 0, w: 0 };
      const p = calcPnL(t);
      bySym[t.contract].n++;
      bySym[t.contract].pnl += p;
      if (p > 0) bySym[t.contract].w++;
    });

    const bySess: Record<string, SessStat> = {};
    trades.forEach((t) => {
      const sess = t.session || "Unset";
      if (!bySess[sess]) bySess[sess] = { n: 0, pnl: 0, w: 0 };
      const p = calcPnL(t);
      bySess[sess].n++;
      bySess[sess].pnl += p;
      if (p > 0) bySess[sess].w++;
    });

    return {
      total,
      wr: (wins.length / pnls.length) * 100,
      avgW,
      avgL,
      pf,
      best: Math.max(...pnls),
      worst: Math.min(...pnls),
      n: pnls.length,
      w: wins.length,
      l: losses.length,
      be: bes,
      eq,
      bySym,
      bySess,
    };
  }, [trades]);

  const navItems: Array<[Page, string, string]> = [
    ["journal", "📋", "Journal"],
    ["stats", "📊", "Dashboard"],
    ["add", "✚", "New Trade"],
  ];

  return (
    <div style={S.root}>
      <style>{CSS}</style>
      <aside style={S.sidebar}>
        <div style={S.sideTop}>
          <span style={S.sideIcon}>◈</span>
          <span style={S.sideTitle}>Trade Journal</span>
        </div>
        <div style={{ fontSize: 11, color: "#555", padding: "0 10px", marginBottom: 14, marginTop: -16 }}>
          made by @roshantradesdaq
        </div>
        <nav style={S.sideNav}>
          {navItems.map(([k, ico, label]) => (
            <button
              key={k}
              onClick={() => {
                setPage(k);
                if (k === "add") setEditing(null);
              }}
              style={{ ...S.sideBtn, ...(page === k ? S.sideBtnA : {}) }}
            >
              <span style={{ width: 20, textAlign: "center" }}>{ico}</span> {label}
            </button>
          ))}
        </nav>
        {stats && (
          <div style={S.sideStats}>
            <div style={{ fontSize: 11, color: "#777", marginBottom: 5 }}>Quick Stats</div>
            <div style={{ color: stats.total >= 0 ? "#4ade80" : "#f87171", fontSize: 18, fontWeight: 600 }}>
              {fmtMoney(stats.total)}
            </div>
            <div style={{ fontSize: 12, color: "#777", marginTop: 4 }}>
              {stats.n} trades · {stats.wr.toFixed(0)}% WR
            </div>
          </div>
        )}
      </aside>

      <main style={S.main}>
        {page === "journal" && (
          <Journal
            trades={sorted}
            onView={(t) => {
              setViewing(t);
              setPage("detail");
            }}
            onNew={() => {
              setEditing(null);
              setPage("add");
            }}
          />
        )}
        {page === "stats" && <StatsPage stats={stats} />}
        {page === "add" && (
          <TradeForm
            trade={editing}
            onSave={save}
            onCancel={() => {
              setPage("journal");
              setEditing(null);
            }}
          />
        )}
        {page === "detail" && (
          <Detail
            trade={viewing}
            onEdit={(t) => {
              setEditing(t);
              setPage("add");
            }}
            onDelete={remove}
            onBack={() => setPage("journal")}
          />
        )}
      </main>
    </div>
  );
}

/* ─── JOURNAL ─── */
interface JournalProps {
  trades: SavedTrade[];
  onView: (t: SavedTrade) => void;
  onNew: () => void;
}

function Journal({ trades, onView, onNew }: JournalProps) {
  return (
    <div>
      <div style={S.pgHead}>
        <div>
          <h1 style={S.pgTitle}>Trade Journal</h1>
          <p style={S.pgSub}>Track and review your futures trades</p>
        </div>
        <button onClick={onNew} style={S.primaryBtn}>
          + New Trade
        </button>
      </div>
      {!trades.length ? (
        <div style={S.empty}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
          <p style={{ color: "#777" }}>No trades yet. Click &ldquo;New Trade&rdquo; to get started.</p>
        </div>
      ) : (
        <div style={S.tbl}>
          <div style={S.tH}>
            <span style={{ flex: 1.2 }}>Date</span>
            <span style={{ flex: 0.7 }}>Contract</span>
            <span style={{ flex: 0.6 }}>Side</span>
            <span style={{ flex: 0.4 }}>Qty</span>
            <span style={{ flex: 0.6 }}>Outcome</span>
            <span style={{ flex: 0.7 }}>Session</span>
            <span style={{ flex: 0.5 }}>R:R</span>
            <span style={{ flex: 0.7 }}>Setup</span>
            <span style={{ flex: 1, textAlign: "right" }}>P&L</span>
          </div>
          {trades.map((t) => {
            const p = calcPnL(t);
            return (
              <div key={t.id} className="trow" style={S.tR} onClick={() => onView(t)}>
                <span style={{ flex: 1.2, color: "#888" }}>{fmtDate(t.date)}</span>
                <span style={{ flex: 0.7 }}>
                  <span style={S.badge}>{t.contract}</span>
                </span>
                <span style={{ flex: 0.6 }}>
                  <span
                    style={{
                      ...S.pill,
                      background: t.side === "Long" ? "rgba(74,222,128,0.12)" : "rgba(248,113,113,0.12)",
                      color: t.side === "Long" ? "#4ade80" : "#f87171",
                    }}
                  >
                    {t.side === "Long" ? "↑" : "↓"} {t.side}
                  </span>
                </span>
                <span style={{ flex: 0.4, color: "#888" }}>{t.qty}</span>
                <span style={{ flex: 0.6 }}>
                  {t.outcome ? (
                    <span
                      style={{
                        ...S.pill,
                        fontSize: 11,
                        background:
                          t.outcome === "Win"
                            ? "rgba(74,222,128,0.12)"
                            : t.outcome === "Loss"
                            ? "rgba(248,113,113,0.12)"
                            : "rgba(250,204,21,0.12)",
                        color:
                          t.outcome === "Win" ? "#4ade80" : t.outcome === "Loss" ? "#f87171" : "#facc15",
                      }}
                    >
                      {t.outcome}
                    </span>
                  ) : (
                    <span style={{ color: "#555" }}>—</span>
                  )}
                </span>
                <span style={{ flex: 0.7, color: "#777", fontSize: 12 }}>{t.session || "—"}</span>
                <span style={{ flex: 0.5, color: "#aaa", fontSize: 12 }}>{t.rr || "—"}</span>
                <span style={{ flex: 0.7, color: "#777", fontSize: 12 }}>{t.setup || "—"}</span>
                <span
                  style={{
                    flex: 1,
                    textAlign: "right",
                    fontWeight: 600,
                    fontVariantNumeric: "tabular-nums",
                    color: p >= 0 ? "#4ade80" : "#f87171",
                  }}
                >
                  {fmtMoney(p)}
                </span>
              </div>
            );
          })}
          <div style={S.tF}>
            <span>
              {trades.length} trade{trades.length !== 1 ? "s" : ""}
            </span>
            <span
              style={{
                marginLeft: "auto",
                fontWeight: 600,
                color: trades.reduce((s, t) => s + calcPnL(t), 0) >= 0 ? "#4ade80" : "#f87171",
              }}
            >
              Total: {fmtMoney(trades.reduce((s, t) => s + calcPnL(t), 0))}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── STATS ─── */
interface StatsPageProps {
  stats: Stats | null;
}

function StatsPage({ stats }: StatsPageProps) {
  if (!stats)
    return (
      <div>
        <h1 style={S.pgTitle}>Dashboard</h1>
        <div style={S.empty}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📊</div>
          <p style={{ color: "#777" }}>Add trades to see analytics.</p>
        </div>
      </div>
    );

  const maxAbs = Math.max(...stats.eq.map((e) => Math.abs(e.cum)), 1);
  const W = Math.max(stats.eq.length * 56, 240);
  const H = 150;
  const pts = stats.eq.map((e, i) => ({
    x: (i / (stats.eq.length - 1 || 1)) * (W - 40) + 20,
    y: H / 2 - (e.cum / maxAbs) * (H / 2 - 14),
  }));
  const line = pts.map((p, i) => (i === 0 ? "M" : "L") + p.x.toFixed(1) + "," + p.y.toFixed(1)).join(" ");

  return (
    <div>
      <h1 style={S.pgTitle}>Dashboard</h1>
      <p style={S.pgSub}>Your performance at a glance</p>
      <div style={S.sGrid}>
        <SCard l="Net P&L" v={fmtMoney(stats.total)} c={stats.total >= 0 ? "#4ade80" : "#f87171"} big />
        <SCard l="Win Rate" v={stats.wr.toFixed(1) + "%"} c={stats.wr >= 50 ? "#4ade80" : "#f87171"} />
        <SCard
          l="Profit Factor"
          v={stats.pf === Infinity ? "∞" : stats.pf.toFixed(2)}
          c={stats.pf >= 1 ? "#4ade80" : "#f87171"}
        />
        <SCard l="Total Trades" v={String(stats.n)} />
        <SCard l="Avg Win" v={fmtMoney(stats.avgW)} c="#4ade80" />
        <SCard l="Avg Loss" v={fmtMoney(-stats.avgL)} c="#f87171" />
        <SCard l="Best Trade" v={fmtMoney(stats.best)} c="#4ade80" />
        <SCard l="Worst Trade" v={fmtMoney(stats.worst)} c="#f87171" />
        <SCard l="W / L / BE" v={`${stats.w} / ${stats.l} / ${stats.be}`} />
        <SCard l="Breakeven" v={String(stats.be)} c="#facc15" />
      </div>

      <div style={S.sec}>
        <h3 style={S.secT}>Equity Curve</h3>
        <div style={{ overflowX: "auto", padding: "8px 0" }}>
          <svg width={W} height={H + 28} style={{ display: "block" }}>
            <line x1="20" y1={H / 2} x2={W - 20} y2={H / 2} stroke="#2a2a2a" strokeWidth="1" />
            <defs>
              <linearGradient id="eq" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4ade80" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#4ade80" stopOpacity="0" />
              </linearGradient>
            </defs>
            {pts.length > 1 && (
              <path
                d={line + `L${pts[pts.length - 1].x},${H / 2}L${pts[0].x},${H / 2}Z`}
                fill="url(#eq)"
              />
            )}
            {pts.length > 1 && <path d={line} fill="none" stroke="#4ade80" strokeWidth="2.5" strokeLinejoin="round" />}
            {pts.map((p, i) => (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r="4"
                fill={stats.eq[i].cum >= 0 ? "#4ade80" : "#f87171"}
                stroke="#191919"
                strokeWidth="2"
              />
            ))}
            {stats.eq.map((e, i) => (
              <text
                key={i}
                x={pts[i].x}
                y={H + 18}
                fill="#666"
                fontSize="10"
                textAnchor="middle"
                fontFamily="'DM Sans'"
              >
                {e.d.slice(5)}
              </text>
            ))}
          </svg>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 16 }}>
        <div style={S.sec}>
          <h3 style={S.secT}>By Contract</h3>
          {Object.entries(stats.bySym).map(([s, d]) => (
            <div key={s} style={S.bRow}>
              <span style={S.badge}>{s}</span>
              <span style={{ color: "#777", fontSize: 12, flex: 1 }}>
                {d.n}t · {((d.w / d.n) * 100).toFixed(0)}%
              </span>
              <span style={{ fontWeight: 600, color: d.pnl >= 0 ? "#4ade80" : "#f87171" }}>
                {fmtMoney(d.pnl)}
              </span>
            </div>
          ))}
        </div>
        <div style={S.sec}>
          <h3 style={S.secT}>By Session</h3>
          {Object.entries(stats.bySess).map(([s, d]) => (
            <div key={s} style={S.bRow}>
              <span style={{ color: "#ccc", width: 100 }}>{s}</span>
              <span style={{ color: "#777", fontSize: 12, flex: 1 }}>
                {d.n}t · {((d.w / d.n) * 100).toFixed(0)}%
              </span>
              <span style={{ fontWeight: 600, color: d.pnl >= 0 ? "#4ade80" : "#f87171" }}>
                {fmtMoney(d.pnl)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface SCardProps {
  l: string;
  v: string;
  c?: string;
  big?: boolean;
}

function SCard({ l, v, c, big }: SCardProps) {
  return (
    <div style={{ ...S.sCard, ...(big ? { gridColumn: "span 2" } : {}) }}>
      <div style={{ fontSize: 11, color: "#777", marginBottom: 3 }}>{l}</div>
      <div
        style={{
          fontSize: big ? 24 : 18,
          fontWeight: 700,
          color: c || "#e0e0e0",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {v}
      </div>
    </div>
  );
}

/* ─── FORM ─── */
interface TradeFormProps {
  trade: SavedTrade | null;
  onSave: (t: SavedTrade) => void;
  onCancel: () => void;
}

function TradeForm({ trade, onSave, onCancel }: TradeFormProps) {
  const initialState: Trade = trade
    ? { ...trade }
    : {
        id: uid(),
        contract: "NQ",
        side: "Long",
        qty: 1,
        entryPrice: "",
        exitPrice: "",
        date: today(),
        entryTime: "",
        exitTime: "",
        setup: "",
        commission: 0,
        notes: "",
        rating: 3,
        strategy: "",
        htfBias: "",
        rr: "",
        session: "",
        outcome: "",
        images: [],
      };

  const [f, sf] = useState<Trade>(initialState);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  function s<K extends keyof Trade>(k: K, v: Trade[K]): void {
    sf((p) => ({ ...p, [k]: v }));
  }

  const pnl =
    f.entryPrice !== "" && f.exitPrice !== ""
      ? calcPnL({
          ...f,
          entryPrice: typeof f.entryPrice === "string" ? parseFloat(f.entryPrice) : f.entryPrice,
          exitPrice: typeof f.exitPrice === "string" ? parseFloat(f.exitPrice) : f.exitPrice,
        })
      : null;

  const handleImages = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const fileList = e.target.files;
    if (!fileList) return;
    const files = Array.from(fileList);
    const newImgs: string[] = [];
    const remaining = 5 - (f.images || []).length;
    for (const file of files.slice(0, remaining)) {
      try {
        const data = await compressImage(file);
        newImgs.push(data);
      } catch (err) {
        console.error("Image compression failed:", err);
      }
    }
    s("images", [...(f.images || []), ...newImgs]);
    // reset input so same file can be reselected
    if (fileRef.current) fileRef.current.value = "";
  };

  const removeImg = (i: number): void => {
    s(
      "images",
      (f.images || []).filter((_, idx) => idx !== i)
    );
  };

  const submit = (): void => {
    const entryNum = typeof f.entryPrice === "string" ? parseFloat(f.entryPrice) : f.entryPrice;
    const exitNum = typeof f.exitPrice === "string" ? parseFloat(f.exitPrice) : f.exitPrice;
    if (!f.entryPrice || !f.exitPrice || isNaN(entryNum) || isNaN(exitNum)) {
      setErr("Entry and exit prices are required.");
      return;
    }
    setErr("");
    const qtyNum = typeof f.qty === "string" ? parseInt(f.qty) : f.qty;
    const commNum = typeof f.commission === "string" ? parseFloat(f.commission) : f.commission;
    const saved: SavedTrade = {
      ...f,
      entryPrice: entryNum,
      exitPrice: exitNum,
      qty: isNaN(qtyNum) ? 1 : qtyNum || 1,
      commission: isNaN(commNum) ? 0 : commNum || 0,
    };
    onSave(saved);
  };

  return (
    <div style={{ maxWidth: 660 }}>
      <h1 style={S.pgTitle}>{trade ? "Edit Trade" : "New Trade"}</h1>
      <p style={S.pgSub}>{trade ? "Update this entry" : "Log a new futures trade"}</p>

      <div style={S.fSec}>
        <div style={S.fRow}>
          <FG l="Contract">
            <select value={f.contract} onChange={(e) => s("contract", e.target.value)} style={S.inp}>
              {CONTRACTS.map((c) => (
                <option key={c.sym} value={c.sym}>
                  {c.sym} — {c.name}
                </option>
              ))}
            </select>
          </FG>
          <FG l="Side">
            <div style={{ display: "flex", gap: 8 }}>
              {(["Long", "Short"] as const).map((sd) => (
                <button
                  key={sd}
                  onClick={() => s("side", sd)}
                  style={{
                    ...S.sideT,
                    ...(f.side === sd
                      ? sd === "Long"
                        ? {
                            background: "rgba(74,222,128,0.12)",
                            color: "#4ade80",
                            borderColor: "rgba(74,222,128,0.3)",
                          }
                        : {
                            background: "rgba(248,113,113,0.12)",
                            color: "#f87171",
                            borderColor: "rgba(248,113,113,0.3)",
                          }
                      : {}),
                  }}
                >
                  {sd === "Long" ? "↑" : "↓"} {sd}
                </button>
              ))}
            </div>
          </FG>
          <FG l="Qty">
            <input
              type="number"
              min="1"
              value={f.qty}
              onChange={(e) => s("qty", e.target.value === "" ? 1 : Number(e.target.value))}
              style={S.inp}
            />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="Entry Price">
            <input
              type="number"
              step="any"
              value={f.entryPrice}
              onChange={(e) => s("entryPrice", e.target.value)}
              style={S.inp}
              placeholder="0.00"
            />
          </FG>
          <FG l="Exit Price">
            <input
              type="number"
              step="any"
              value={f.exitPrice}
              onChange={(e) => s("exitPrice", e.target.value)}
              style={S.inp}
              placeholder="0.00"
            />
          </FG>
          <FG l="Commission">
            <input
              type="number"
              step="0.01"
              value={f.commission}
              onChange={(e) => s("commission", e.target.value)}
              style={S.inp}
              placeholder="0.00"
            />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="Date">
            <input type="date" value={f.date} onChange={(e) => s("date", e.target.value)} style={S.inp} />
          </FG>
          <FG l="Entry Time">
            <input type="time" value={f.entryTime} onChange={(e) => s("entryTime", e.target.value)} style={S.inp} />
          </FG>
          <FG l="Exit Time">
            <input type="time" value={f.exitTime} onChange={(e) => s("exitTime", e.target.value)} style={S.inp} />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="Session">
            <select value={f.session} onChange={(e) => s("session", e.target.value)} style={S.inp}>
              <option value="">— Select —</option>
              {SESSIONS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </FG>
          <FG l="Setup">
            <select value={f.setup} onChange={(e) => s("setup", e.target.value)} style={S.inp}>
              <option value="">— Select —</option>
              {SETUPS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </FG>
          <FG l="R:R">
            <input
              type="text"
              value={f.rr}
              onChange={(e) => s("rr", e.target.value)}
              style={S.inp}
              placeholder="e.g. 1:3"
            />
          </FG>
        </div>

        <div style={S.fRow}>
          <FG l="HTF Bias">
            <select
              value={f.htfBias}
              onChange={(e) => s("htfBias", e.target.value as HtfBias)}
              style={S.inp}
            >
              <option value="">— Select —</option>
              {HTF_OPTIONS.map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </select>
          </FG>
          <FG l="Outcome">
            <div style={{ display: "flex", gap: 6 }}>
              {(["Win", "Loss", "BE"] as const).map((o) => (
                <button
                  key={o}
                  onClick={() => s("outcome", o)}
                  style={{
                    ...S.sideT,
                    fontSize: 12,
                    padding: "7px 6px",
                    ...(f.outcome === o
                      ? o === "Win"
                        ? {
                            background: "rgba(74,222,128,0.12)",
                            color: "#4ade80",
                            borderColor: "rgba(74,222,128,0.3)",
                          }
                        : o === "Loss"
                        ? {
                            background: "rgba(248,113,113,0.12)",
                            color: "#f87171",
                            borderColor: "rgba(248,113,113,0.3)",
                          }
                        : {
                            background: "rgba(250,204,21,0.12)",
                            color: "#facc15",
                            borderColor: "rgba(250,204,21,0.3)",
                          }
                      : {}),
                  }}
                >
                  {o}
                </button>
              ))}
            </div>
          </FG>
          <FG l="Rating">
            <div style={{ display: "flex", gap: 4, marginTop: 2 }}>
              {[1, 2, 3, 4, 5].map((r) => (
                <button
                  key={r}
                  onClick={() => s("rating", r)}
                  style={{ ...S.rBtn, ...(f.rating >= r ? { background: "#e0e0e0", color: "#191919" } : {}) }}
                >
                  {r}
                </button>
              ))}
            </div>
          </FG>
        </div>

        <FG l="Strategy">
          <textarea
            value={f.strategy}
            onChange={(e) => s("strategy", e.target.value)}
            style={{ ...S.inp, height: 70, resize: "vertical" }}
            placeholder="Describe your strategy for this trade..."
          />
        </FG>

        <FG l="Notes">
          <textarea
            value={f.notes}
            onChange={(e) => s("notes", e.target.value)}
            style={{ ...S.inp, height: 70, resize: "vertical" }}
            placeholder="What was your thesis? How did you manage the trade?"
          />
        </FG>

        <FG l="Screenshots">
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 4 }}>
            {(f.images || []).map((img, i) => (
              <div key={i} style={S.imgThumb}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img}
                  alt="Screenshot"
                  style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }}
                />
                <button onClick={() => removeImg(i)} style={S.imgDel} aria-label="Remove image">
                  ✕
                </button>
              </div>
            ))}
            {(f.images || []).length < 5 && (
              <button onClick={() => fileRef.current?.click()} style={S.imgAdd} type="button">
                <span style={{ fontSize: 22, lineHeight: 1 }}>+</span>
                <span style={{ fontSize: 10, marginTop: 2 }}>Add image</span>
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleImages}
            style={{ display: "none" }}
          />
          <div style={{ fontSize: 11, color: "#555", marginTop: 6 }}>
            Up to 5 images. Charts, setups, results.
          </div>
        </FG>
      </div>

      {pnl !== null && !isNaN(pnl) && (
        <div style={S.pnlBox}>
          <span style={{ fontSize: 12, color: "#777" }}>Estimated P&L</span>
          <span style={{ fontSize: 22, fontWeight: 700, color: pnl >= 0 ? "#4ade80" : "#f87171" }}>
            {fmtMoney(pnl)}
          </span>
        </div>
      )}

      {err && (
        <div
          style={{
            color: "#f87171",
            fontSize: 13,
            marginTop: 12,
            padding: "8px 12px",
            background: "rgba(248,113,113,0.1)",
            borderRadius: 6,
          }}
        >
          {err}
        </div>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end" }}>
        <button onClick={onCancel} style={S.ghostBtn}>
          Cancel
        </button>
        <button onClick={submit} style={S.primaryBtn}>
          {trade ? "Update" : "Save Trade"}
        </button>
      </div>
    </div>
  );
}

interface FGProps {
  l: string;
  children: ReactNode;
}

function FG({ l, children }: FGProps) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <label style={S.fLabel}>{l}</label>
      {children}
    </div>
  );
}

/* ─── DETAIL ─── */
interface DetailProps {
  trade: SavedTrade | null;
  onEdit: (t: SavedTrade) => void;
  onDelete: (id: string) => void;
  onBack: () => void;
}

function Detail({ trade, onEdit, onDelete, onBack }: DetailProps) {
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);

  if (!trade)
    return (
      <div style={S.empty}>
        <p>Trade not found.</p>
      </div>
    );

  const p = calcPnL(trade);
  const c = CONTRACTS.find((x) => x.sym === trade.contract);

  return (
    <div style={{ maxWidth: 660 }}>
      <button onClick={onBack} style={S.backLink}>
        ← Back to journal
      </button>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 24, flexWrap: "wrap" }}>
        <span style={{ ...S.badge, fontSize: 15, padding: "5px 14px" }}>{trade.contract}</span>
        <span
          style={{
            ...S.pill,
            fontSize: 13,
            padding: "3px 10px",
            background: trade.side === "Long" ? "rgba(74,222,128,0.12)" : "rgba(248,113,113,0.12)",
            color: trade.side === "Long" ? "#4ade80" : "#f87171",
          }}
        >
          {trade.side === "Long" ? "↑" : "↓"} {trade.side}
        </span>
        <span style={{ color: "#777" }}>×{trade.qty}</span>
        <span style={{ marginLeft: "auto", fontSize: 24, fontWeight: 700, color: p >= 0 ? "#4ade80" : "#f87171" }}>
          {fmtMoney(p)}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10 }}>
        <DF l="Date" v={fmtDate(trade.date)} />
        <DF l="Entry" v={String(trade.entryPrice)} />
        <DF l="Exit" v={String(trade.exitPrice)} />
        <DF l="Entry Time" v={trade.entryTime || "—"} />
        <DF l="Exit Time" v={trade.exitTime || "—"} />
        <DF l="Commission" v={trade.commission ? "$" + trade.commission.toFixed(2) : "—"} />
        <DF l="Session" v={trade.session || "—"} />
        <DF l="Setup" v={trade.setup || "—"} />
        <DF l="R:R" v={trade.rr || "—"} />
        <DF l="HTF Bias" v={trade.htfBias || "—"} />
        <DF l="Outcome" v={trade.outcome || "—"} />
        <DF l="Rating" v={trade.rating ? "★".repeat(trade.rating) + "☆".repeat(5 - trade.rating) : "—"} />
        {c && <DF l="Tick Value" v={"$" + c.tick} />}
      </div>

      {trade.strategy && (
        <div style={{ ...S.sec, marginTop: 16 }}>
          <h3 style={S.secT}>Strategy</h3>
          <p style={{ color: "#bbb", lineHeight: 1.7, whiteSpace: "pre-wrap", marginTop: 6 }}>{trade.strategy}</p>
        </div>
      )}

      {trade.notes && (
        <div style={{ ...S.sec, marginTop: 12 }}>
          <h3 style={S.secT}>Notes</h3>
          <p style={{ color: "#bbb", lineHeight: 1.7, whiteSpace: "pre-wrap", marginTop: 6 }}>{trade.notes}</p>
        </div>
      )}

      {(trade.images || []).length > 0 && (
        <div style={{ ...S.sec, marginTop: 12 }}>
          <h3 style={S.secT}>Screenshots</h3>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
            {trade.images.map((img, i) => (
              <div
                key={i}
                style={{ ...S.imgThumb, width: 140, height: 100, cursor: "pointer" }}
                onClick={() => setLightbox(img)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img}
                  alt={`Screenshot ${i + 1}`}
                  style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: 6 }}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {lightbox && (
        <div style={S.lightbox} onClick={() => setLightbox(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox} alt="Expanded screenshot" style={{ maxWidth: "90%", maxHeight: "90%", borderRadius: 8 }} />
          <button onClick={() => setLightbox(null)} style={S.lbClose} aria-label="Close lightbox">
            ✕
          </button>
        </div>
      )}

      <div style={{ display: "flex", gap: 10, marginTop: 24, alignItems: "center" }}>
        <button onClick={() => onEdit(trade)} style={S.primaryBtn}>
          Edit
        </button>
        {!confirmDel ? (
          <button onClick={() => setConfirmDel(true)} style={{ ...S.ghostBtn, color: "#f87171" }}>
            Delete
          </button>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 13, color: "#f87171" }}>Delete this trade?</span>
            <button
              onClick={() => onDelete(trade.id)}
              style={{
                ...S.ghostBtn,
                color: "#f87171",
                borderColor: "rgba(248,113,113,0.4)",
                padding: "6px 14px",
                fontSize: 13,
              }}
            >
              Yes, delete
            </button>
            <button onClick={() => setConfirmDel(false)} style={{ ...S.ghostBtn, padding: "6px 14px", fontSize: 13 }}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

interface DFProps {
  l: string;
  v: string;
}

function DF({ l, v }: DFProps) {
  return (
    <div style={S.dField}>
      <div style={{ fontSize: 11, color: "#666", marginBottom: 2 }}>{l}</div>
      <div style={{ fontSize: 14, color: "#e0e0e0", fontVariantNumeric: "tabular-nums" }}>{v}</div>
    </div>
  );
}

/* ─── CSS + STYLES ─── */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;0,9..40,700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
.trow:hover{background:#1e1e1e !important}
::selection{background:#2a4a5a}
::-webkit-scrollbar{width:5px;height:5px} ::-webkit-scrollbar-thumb{background:#333;border-radius:10px}
input[type="date"]::-webkit-calendar-picker-indicator,input[type="time"]::-webkit-calendar-picker-indicator{filter:invert(1)}
option{background:#1a1a1a;color:#e0e0e0}
`;

const S: Record<string, CSSProperties> = {
  root: {
    fontFamily: "'DM Sans',sans-serif",
    display: "flex",
    minHeight: "100vh",
    background: "#141414",
    color: "#e0e0e0",
    fontSize: 14,
  },

  sidebar: {
    width: 230,
    background: "#191919",
    borderRight: "1px solid #252525",
    padding: "20px 12px",
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
  },
  sideTop: { display: "flex", alignItems: "center", gap: 8, padding: "0 8px", marginBottom: 24 },
  sideIcon: { fontSize: 18, color: "#4ade80" },
  sideTitle: { fontSize: 14, fontWeight: 600 },
  sideNav: { display: "flex", flexDirection: "column", gap: 2 },
  sideBtn: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "7px 10px",
    background: "none",
    border: "none",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 14,
    color: "#888",
    fontFamily: "'DM Sans',sans-serif",
    textAlign: "left",
    transition: "background .15s",
  },
  sideBtnA: { background: "#252525", color: "#e0e0e0", fontWeight: 500 },
  sideStats: { marginTop: "auto", padding: "14px 10px", borderTop: "1px solid #252525" },

  main: { flex: 1, padding: "32px 36px", maxWidth: 880, overflowX: "auto" },
  pgHead: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 24,
    flexWrap: "wrap",
    gap: 12,
  },
  pgTitle: { fontSize: 26, fontWeight: 700, color: "#f0f0f0", letterSpacing: -0.5 },
  pgSub: { fontSize: 13, color: "#777", marginTop: 3 },

  tbl: { border: "1px solid #252525", borderRadius: 8, overflow: "hidden" },
  tH: {
    display: "flex",
    gap: 4,
    padding: "10px 14px",
    background: "#191919",
    fontSize: 11,
    color: "#666",
    fontWeight: 500,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    borderBottom: "1px solid #252525",
    minWidth: 680,
  },
  tR: {
    display: "flex",
    gap: 4,
    padding: "11px 14px",
    borderBottom: "1px solid #1e1e1e",
    cursor: "pointer",
    transition: "background .1s",
    alignItems: "center",
    minWidth: 680,
  },
  tF: { display: "flex", padding: "10px 14px", fontSize: 13, color: "#777", background: "#191919" },

  badge: {
    background: "#252525",
    padding: "3px 10px",
    borderRadius: 4,
    fontSize: 12,
    fontWeight: 600,
    color: "#e0e0e0",
  },
  pill: { padding: "2px 8px", borderRadius: 4, fontSize: 12, fontWeight: 500 },

  sGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill,minmax(145px,1fr))",
    gap: 10,
    marginTop: 18,
    marginBottom: 18,
  },
  sCard: { background: "#191919", border: "1px solid #252525", borderRadius: 8, padding: "14px 16px" },
  sec: {
    background: "#191919",
    border: "1px solid #252525",
    borderRadius: 8,
    padding: "14px 18px",
    marginTop: 14,
  },
  secT: { fontSize: 14, fontWeight: 600, color: "#e0e0e0", marginBottom: 6 },
  bRow: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "6px 0",
    borderBottom: "1px solid #222",
    fontSize: 13,
  },

  fSec: { display: "flex", flexDirection: "column", gap: 16, marginTop: 20 },
  fRow: { display: "flex", gap: 12 },
  fLabel: { display: "block", fontSize: 12, color: "#777", marginBottom: 5, fontWeight: 500 },
  inp: {
    width: "100%",
    padding: "8px 12px",
    border: "1px solid #2a2a2a",
    borderRadius: 6,
    fontSize: 14,
    fontFamily: "'DM Sans',sans-serif",
    color: "#e0e0e0",
    background: "#1e1e1e",
    outline: "none",
  },
  sideT: {
    flex: 1,
    padding: "8px",
    background: "#1e1e1e",
    border: "1px solid #2a2a2a",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 13,
    fontFamily: "'DM Sans',sans-serif",
    color: "#777",
    transition: "all .15s",
    fontWeight: 500,
  },
  rBtn: {
    width: 30,
    height: 30,
    background: "#1e1e1e",
    border: "1px solid #2a2a2a",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 13,
    fontFamily: "'DM Sans',sans-serif",
    color: "#777",
    transition: "all .15s",
  },
  pnlBox: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    background: "#191919",
    border: "1px solid #252525",
    borderRadius: 8,
    padding: "14px 18px",
    marginTop: 18,
  },

  imgThumb: {
    width: 100,
    height: 75,
    borderRadius: 6,
    overflow: "hidden",
    position: "relative",
    border: "1px solid #2a2a2a",
  },
  imgDel: {
    position: "absolute",
    top: 3,
    right: 3,
    width: 20,
    height: 20,
    borderRadius: "50%",
    background: "rgba(0,0,0,0.7)",
    color: "#fff",
    border: "none",
    cursor: "pointer",
    fontSize: 11,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  imgAdd: {
    width: 100,
    height: 75,
    borderRadius: 6,
    border: "1px dashed #333",
    background: "none",
    color: "#666",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    fontFamily: "'DM Sans',sans-serif",
    transition: "border-color .15s",
  },

  primaryBtn: {
    background: "#e0e0e0",
    color: "#141414",
    border: "none",
    padding: "9px 20px",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 14,
    fontFamily: "'DM Sans',sans-serif",
    fontWeight: 600,
  },
  ghostBtn: {
    background: "none",
    color: "#888",
    border: "1px solid #2a2a2a",
    padding: "9px 20px",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: 14,
    fontFamily: "'DM Sans',sans-serif",
  },
  backLink: {
    background: "none",
    border: "none",
    color: "#777",
    cursor: "pointer",
    fontSize: 13,
    fontFamily: "'DM Sans',sans-serif",
    padding: 0,
    marginBottom: 20,
  },

  dField: { background: "#191919", border: "1px solid #252525", borderRadius: 8, padding: "10px 14px" },
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "80px 20px",
  },

  lightbox: {
    position: "fixed",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    background: "rgba(0,0,0,0.85)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 999,
    cursor: "pointer",
  },
  lbClose: {
    position: "absolute",
    top: 20,
    right: 20,
    background: "none",
    border: "none",
    color: "#fff",
    fontSize: 24,
    cursor: "pointer",
  },
};