import { useState, useEffect, useRef, useCallback } from "react";

// ── Palette & theme ───────────────────────────────────────────────────────────
const C = {
  bg: "#080c10",
  panel: "#0d1318",
  border: "#1a2535",
  accent: "#f0a500",
  accentDim: "#7a5200",
  green: "#00e5a0",
  red: "#ff4560",
  blue: "#3b82f6",
  muted: "#4a5a6a",
  text: "#c8d8e8",
  textDim: "#5a7080",
};

// ── Simulated market data ─────────────────────────────────────────────────────
const INITIAL_PRICES = { oil: 82.4, usd: 104.2, gold: 2318, sp500: 5240 };

// Coefficients for Oil = β0 + β1*USD + β2*Gold + β3*SP500
const COEFFICIENTS = { intercept: 120, usd: -0.72, gold: 0.012, sp500: 0.004 };

// Historical correlation matrix (symmetric)
const CORR_MATRIX = [
  [1.0, -0.68, 0.41, 0.53],
  [-0.68, 1.0, -0.32, 0.28],
  [0.41, -0.32, 1.0, 0.62],
  [0.53, 0.28, 0.62, 1.0],
];
const CORR_LABELS = ["Oil", "USD", "Gold", "S&P 500"];

// ── Colour scale for heatmap ──────────────────────────────────────────────────
function corrColor(v) {
  if (v >= 0.8) return "#00e5a0";
  if (v >= 0.5) return "#4ade80";
  if (v >= 0.2) return "#a3e635";
  if (v >= 0) return "#fbbf24";
  if (v >= -0.3) return "#fb923c";
  if (v >= -0.6) return "#f87171";
  return "#ff4560";
}

// ── Fake news generation ──────────────────────────────────────────────────────
const NEWS_POOL = [
  { headline: "OPEC+ signals potential output cut of 500k bpd ahead of summer demand", sentiment: "bullish", delta: "+0.8%" },
  { headline: "Fed minutes reveal hawkish tilt; dollar index climbs toward 105", sentiment: "bearish", delta: "-1.2%" },
  { headline: "EIA crude inventories draw 4.2M barrels, beating -1.8M consensus", sentiment: "bullish", delta: "+1.4%" },
  { headline: "China PMI contracts for second consecutive month, demand fears mount", sentiment: "bearish", delta: "-0.9%" },
  { headline: "IEA revises 2024 demand growth higher by 0.3M bpd on air travel surge", sentiment: "bullish", delta: "+0.5%" },
  { headline: "Geopolitical premium fades as Red Sea transit normalizes", sentiment: "neutral", delta: "0.0%" },
  { headline: "Goldman Sachs raises Brent target to $90 on tight summer supply", sentiment: "bullish", delta: "+0.3%" },
  { headline: "US CPI beats expectations; risk-off mood weighs on commodities", sentiment: "bearish", delta: "-0.7%" },
  { headline: "Libya export disruption threatens 300k bpd supply loss", sentiment: "bullish", delta: "+1.1%" },
  { headline: "Dollar weakens as jobs report misses; oil finds broad support", sentiment: "bullish", delta: "+0.6%" },
];

// ── Sparkline data generator ──────────────────────────────────────────────────
function genSparkline(base, vol, n = 30) {
  const arr = [base];
  for (let i = 1; i < n; i++) {
    arr.push(arr[i - 1] * (1 + (Math.random() - 0.5) * vol));
  }
  return arr;
}

function sparkPath(data, w, h) {
  const mn = Math.min(...data), mx = Math.max(...data);
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - mn) / (mx - mn || 1)) * h;
    return `${x},${y}`;
  });
  return "M" + pts.join("L");
}

// ── Predicted oil price from regression ──────────────────────────────────────
function predictOil(usd, gold, sp500) {
  return (
    COEFFICIENTS.intercept +
    COEFFICIENTS.usd * usd +
    COEFFICIENTS.gold * gold +
    COEFFICIENTS.sp500 * sp500
  ).toFixed(2);
}

// ══════════════════════════════════════════════════════════════════════════════
// Sub-components
// ══════════════════════════════════════════════════════════════════════════════

function Ticker({ label, value, unit, change, sparkData }) {
  const isPos = change >= 0;
  const path = sparkPath(sparkData, 80, 28);
  return (
    <div style={{
      background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6,
      padding: "12px 16px", display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 140
    }}>
      <span style={{ fontSize: 10, color: C.textDim, letterSpacing: "0.12em", textTransform: "uppercase" }}>{label}</span>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
        <span style={{ fontSize: 22, fontFamily: "'DM Mono', monospace", color: C.text, fontWeight: 600 }}>
          {unit}{Number(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </span>
        <svg width={80} height={28} style={{ opacity: 0.7 }}>
          <path d={path} fill="none" stroke={isPos ? C.green : C.red} strokeWidth={1.5} />
        </svg>
      </div>
      <span style={{ fontSize: 11, color: isPos ? C.green : C.red, fontFamily: "'DM Mono', monospace" }}>
        {isPos ? "▲" : "▼"} {Math.abs(change).toFixed(2)}%
      </span>
    </div>
  );
}

function Heatmap() {
  const [hovered, setHovered] = useState(null);
  const n = CORR_LABELS.length;
  const sz = 52;
  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, padding: "18px 20px" }}>
      <SectionTitle>Correlation Matrix</SectionTitle>
      <p style={{ fontSize: 11, color: C.textDim, marginBottom: 16, marginTop: 4 }}>
        30-day rolling Pearson — Oil vs macro factors
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", fontSize: 11, fontFamily: "'DM Mono', monospace" }}>
          <thead>
            <tr>
              <th style={{ width: 70, color: C.textDim }}></th>
              {CORR_LABELS.map(l => (
                <th key={l} style={{ width: sz, textAlign: "center", color: C.textDim, fontWeight: 500, paddingBottom: 6 }}>{l}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CORR_MATRIX.map((row, i) => (
              <tr key={i}>
                <td style={{ color: C.textDim, paddingRight: 10, textAlign: "right", whiteSpace: "nowrap" }}>{CORR_LABELS[i]}</td>
                {row.map((v, j) => {
                  const key = `${i}-${j}`;
                  const isHov = hovered === key;
                  return (
                    <td key={j} onMouseEnter={() => setHovered(key)} onMouseLeave={() => setHovered(null)}
                      style={{
                        width: sz, height: sz, textAlign: "center", cursor: "default",
                        background: isHov ? `${corrColor(v)}33` : `${corrColor(v)}22`,
                        border: isHov ? `1px solid ${corrColor(v)}` : `1px solid transparent`,
                        transition: "all 0.15s", borderRadius: 3,
                        color: corrColor(v), fontWeight: i === j ? 700 : 400,
                      }}>
                      {v.toFixed(2)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", gap: 6, marginTop: 12, alignItems: "center" }}>
          <span style={{ fontSize: 10, color: C.textDim }}>−1.0</span>
          {[-1, -0.7, -0.4, -0.1, 0.2, 0.5, 0.8].map(v => (
            <div key={v} style={{ width: 18, height: 10, borderRadius: 2, background: corrColor(v) }} />
          ))}
          <span style={{ fontSize: 10, color: C.textDim }}>+1.0</span>
        </div>
      </div>
    </div>
  );
}

function ScenarioPanel({ base }) {
  const [deltas, setDeltas] = useState({ usd: 0, gold: 0, sp500: 0 });
  const newUSD = base.usd * (1 + deltas.usd / 100);
  const newGold = base.gold * (1 + deltas.gold / 100);
  const newSP = base.sp500 * (1 + deltas.sp500 / 100);
  const predicted = parseFloat(predictOil(newUSD, newGold, newSP));
  const diff = predicted - base.oil;
  const pct = ((diff / base.oil) * 100).toFixed(2);

  const sliders = [
    { key: "usd", label: "USD Index", range: [-10, 10], color: C.blue },
    { key: "gold", label: "Gold (XAU/USD)", range: [-15, 15], color: C.accent },
    { key: "sp500", label: "S&P 500", range: [-20, 20], color: C.green },
  ];

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, padding: "18px 20px" }}>
      <SectionTitle>Scenario Stress-Test</SectionTitle>
      <p style={{ fontSize: 11, color: C.textDim, marginBottom: 18, marginTop: 4 }}>
        Adjust macro factors to model oil price impact
      </p>

      {sliders.map(({ key, label, range, color }) => (
        <div key={key} style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={{ fontSize: 12, color: C.text }}>{label}</span>
            <span style={{
              fontSize: 12, fontFamily: "'DM Mono', monospace",
              color: deltas[key] === 0 ? C.textDim : deltas[key] > 0 ? C.green : C.red
            }}>
              {deltas[key] > 0 ? "+" : ""}{deltas[key]}%
            </span>
          </div>
          <div style={{ position: "relative", height: 6, background: C.border, borderRadius: 3 }}>
            <div style={{
              position: "absolute",
              left: `${((deltas[key] - range[0]) / (range[1] - range[0])) * 100}%`,
              top: "50%", transform: "translate(-50%, -50%)",
              width: 14, height: 14, borderRadius: "50%",
              background: color, border: `2px solid ${C.bg}`,
              cursor: "pointer", zIndex: 2,
            }} />
            <div style={{
              position: "absolute", height: "100%", borderRadius: 3,
              background: `${color}55`,
              left: "50%",
              width: `${Math.abs(deltas[key]) / (range[1] - range[0]) * 100}%`,
              transform: deltas[key] < 0 ? `translateX(-100%)` : "none",
            }} />
          </div>
          <input type="range" min={range[0]} max={range[1]} step={0.5} value={deltas[key]}
            onChange={e => setDeltas(d => ({ ...d, [key]: parseFloat(e.target.value) }))}
            style={{
              position: "absolute", opacity: 0, width: "calc(100% - 40px)",
              marginTop: -20, cursor: "pointer", zIndex: 3,
              height: 20,
            }} />
          <style>{`input[type=range]{width:100%;margin-top:-14px;cursor:pointer;}`}</style>
        </div>
      ))}

      {/* Result box */}
      <div style={{
        background: diff === 0 ? C.border : diff > 0 ? `${C.green}18` : `${C.red}18`,
        border: `1px solid ${diff === 0 ? C.border : diff > 0 ? C.green : C.red}`,
        borderRadius: 6, padding: "14px 16px", marginTop: 8,
        display: "flex", justifyContent: "space-between", alignItems: "center",
      }}>
        <div>
          <p style={{ fontSize: 10, color: C.textDim, letterSpacing: "0.1em", marginBottom: 4 }}>PREDICTED WTI</p>
          <p style={{ fontSize: 28, fontFamily: "'DM Mono', monospace", color: C.text, fontWeight: 700 }}>
            ${predicted.toFixed(2)}
          </p>
        </div>
        <div style={{ textAlign: "right" }}>
          <p style={{ fontSize: 10, color: C.textDim, marginBottom: 4 }}>vs. SPOT</p>
          <p style={{ fontSize: 18, fontFamily: "'DM Mono', monospace", color: diff >= 0 ? C.green : C.red }}>
            {diff >= 0 ? "▲" : "▼"} {Math.abs(pct)}%
          </p>
          <p style={{ fontSize: 11, color: diff >= 0 ? C.green : C.red }}>
            {diff >= 0 ? "+" : ""}{diff.toFixed(2)} USD
          </p>
        </div>
      </div>
    </div>
  );
}

function NewsPulse() {
  const [news, setNews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sentiment, setSentiment] = useState({ bullish: 0, bearish: 0, neutral: 0 });

  useEffect(() => {
    // Simulate API latency + Claude analysis
    setLoading(true);
    const timeout = setTimeout(async () => {
      // Use Claude API to generate sentiment-analyzed headlines
      try {
        const res = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "claude-sonnet-4-20250514",
            max_tokens: 1000,
            messages: [{
              role: "user",
              content: `Generate 6 realistic oil market news headlines for today (May 2026). 
              For each, provide:
              - A realistic, specific financial news headline about crude oil / energy markets
              - sentiment: one of "bullish", "bearish", "neutral"
              - delta: price impact like "+1.2%" or "-0.8%" or "0.0%"
              - source: abbreviated news source (e.g. "Reuters", "Bloomberg", "WSJ", "FT", "EIA")
              - time: time ago like "4m ago", "12m ago", "1h ago"
              
              Return ONLY a JSON array. No preamble, no markdown fences.
              Format: [{"headline":"...","sentiment":"bullish","delta":"+0.9%","source":"Reuters","time":"8m ago"}, ...]`
            }]
          })
        });
        const data = await res.json();
        const text = data.content?.find(b => b.type === "text")?.text || "";
        const parsed = JSON.parse(text);
        setNews(parsed);
        const counts = { bullish: 0, bearish: 0, neutral: 0 };
        parsed.forEach(n => counts[n.sentiment]++);
        setSentiment(counts);
      } catch {
        // Fallback to static pool
        const selected = [...NEWS_POOL].sort(() => Math.random() - 0.5).slice(0, 6);
        const enriched = selected.map((n, i) => ({
          ...n,
          source: ["Reuters", "Bloomberg", "WSJ", "FT", "EIA", "OPEC"][i % 6],
          time: `${Math.floor(Math.random() * 55) + 2}m ago`,
        }));
        setNews(enriched);
        const counts = { bullish: 0, bearish: 0, neutral: 0 };
        enriched.forEach(n => counts[n.sentiment]++);
        setSentiment(counts);
      }
      setLoading(false);
    }, 1200);
    return () => clearTimeout(timeout);
  }, []);

  const total = Object.values(sentiment).reduce((a, b) => a + b, 0) || 1;
  const bullPct = ((sentiment.bullish / total) * 100).toFixed(0);
  const bearPct = ((sentiment.bearish / total) * 100).toFixed(0);

  return (
    <div style={{ background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6, padding: "18px 20px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 14 }}>
        <div>
          <SectionTitle>News Pulse</SectionTitle>
          <p style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>AI-analyzed sentiment · Live feed</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Pill color={C.green} label={`▲ ${bullPct}% Bull`} />
          <Pill color={C.red} label={`▼ ${bearPct}% Bear`} />
        </div>
      </div>

      {/* Sentiment bar */}
      <div style={{ height: 4, borderRadius: 2, background: C.border, marginBottom: 16, overflow: "hidden", display: "flex" }}>
        <div style={{ width: `${bullPct}%`, background: C.green, transition: "width 1s ease" }} />
        <div style={{ width: `${bearPct}%`, background: C.red, transition: "width 1s ease" }} />
        <div style={{ flex: 1, background: C.muted }} />
      </div>

      {loading ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {[1, 2, 3, 4].map(i => (
            <div key={i} style={{ height: 52, background: `${C.border}88`, borderRadius: 4, animation: "pulse 1.4s infinite" }}
              className="skeleton" />
          ))}
          <style>{`@keyframes pulse{0%,100%{opacity:0.4}50%{opacity:0.9}}`}</style>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {news.map((item, i) => (
            <NewsItem key={i} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}

function NewsItem({ item }) {
  const color = item.sentiment === "bullish" ? C.green : item.sentiment === "bearish" ? C.red : C.muted;
  return (
    <div style={{
      display: "flex", gap: 10, padding: "10px 12px",
      background: `${color}0d`, borderLeft: `3px solid ${color}`,
      borderRadius: "0 4px 4px 0",
    }}>
      <div style={{ flex: 1 }}>
        <p style={{ fontSize: 12, color: C.text, lineHeight: 1.45, marginBottom: 4 }}>{item.headline}</p>
        <div style={{ display: "flex", gap: 8 }}>
          <span style={{ fontSize: 10, color: C.textDim }}>{item.source}</span>
          <span style={{ fontSize: 10, color: C.textDim }}>·</span>
          <span style={{ fontSize: 10, color: C.textDim }}>{item.time}</span>
        </div>
      </div>
      <span style={{ fontSize: 11, fontFamily: "'DM Mono', monospace", color, whiteSpace: "nowrap", paddingTop: 2 }}>
        {item.delta}
      </span>
    </div>
  );
}

function Pill({ color, label }) {
  return (
    <span style={{
      fontSize: 10, background: `${color}22`, color, border: `1px solid ${color}55`,
      borderRadius: 20, padding: "2px 8px", fontFamily: "'DM Mono', monospace"
    }}>{label}</span>
  );
}

function SectionTitle({ children }) {
  return <h3 style={{ margin: 0, fontSize: 13, color: C.text, fontWeight: 600, letterSpacing: "0.04em", fontFamily: "'Syne', sans-serif" }}>{children}</h3>;
}

function OilGauge({ value, base }) {
  const diff = value - base;
  const pct = (diff / base) * 100;
  const angle = Math.min(Math.max(((value - 60) / (120 - 60)) * 180, 0), 180);
  const rad = (angle - 90) * (Math.PI / 180);
  const cx = 80, cy = 80, r = 55;
  const nx = cx + r * Math.cos(rad);
  const ny = cy + r * Math.sin(rad);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <svg width={160} height={100} viewBox="0 0 160 100">
        {/* Arcs */}
        {[
          { s: 180, e: 240, c: C.red },
          { s: 240, e: 290, c: "#fb923c" },
          { s: 290, e: 330, c: C.accent },
          { s: 330, e: 360, c: C.green },
        ].map(({ s, e, c }, i) => {
          const a1 = (s - 90) * (Math.PI / 180);
          const a2 = (e - 90) * (Math.PI / 180);
          const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
          const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
          return <path key={i} d={`M${x1},${y1} A${r},${r} 0 0,1 ${x2},${y2}`}
            stroke={c} strokeWidth={8} fill="none" strokeLinecap="round" opacity={0.7} />;
        })}
        {/* Needle */}
        <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={C.accent} strokeWidth={2} strokeLinecap="round" />
        <circle cx={cx} cy={cy} r={4} fill={C.accent} />
        <text x={cx} y={cy + 18} textAnchor="middle" fill={C.text} fontSize={20}
          fontFamily="'DM Mono', monospace" fontWeight={700}>${value.toFixed(1)}</text>
        <text x={cx} y={cy + 32} textAnchor="middle" fill={diff >= 0 ? C.green : C.red} fontSize={11}
          fontFamily="'DM Mono', monospace">
          {diff >= 0 ? "+" : ""}{pct.toFixed(1)}%
        </text>
        <text x={18} y={92} fill={C.textDim} fontSize={9}>$60</text>
        <text x={132} y={92} fill={C.textDim} fontSize={9}>$120</text>
      </svg>
      <span style={{ fontSize: 10, color: C.textDim, letterSpacing: "0.1em", marginTop: -4 }}>WTI CRUDE (USD/bbl)</span>
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// Main App
// ══════════════════════════════════════════════════════════════════════════════
export default function CommoditiesDashboard() {
  const [prices, setPrices] = useState(INITIAL_PRICES);
  const [changes, setChanges] = useState({ oil: 0.84, usd: -0.21, gold: 0.63, sp500: 0.41 });
  const [sparklines] = useState({
    oil: genSparkline(INITIAL_PRICES.oil, 0.018),
    usd: genSparkline(INITIAL_PRICES.usd, 0.004),
    gold: genSparkline(INITIAL_PRICES.gold, 0.01),
    sp500: genSparkline(INITIAL_PRICES.sp500, 0.008),
  });
  const [clock, setClock] = useState(new Date());

  // Simulate live price ticks
  useEffect(() => {
    const t = setInterval(() => {
      setPrices(p => ({
        oil: +(p.oil * (1 + (Math.random() - 0.499) * 0.0008)).toFixed(2),
        usd: +(p.usd * (1 + (Math.random() - 0.499) * 0.0003)).toFixed(2),
        gold: +(p.gold * (1 + (Math.random() - 0.499) * 0.0006)).toFixed(2),
        sp500: +(p.sp500 * (1 + (Math.random() - 0.499) * 0.0005)).toFixed(2),
      }));
      setChanges(c => ({
        oil: +(c.oil + (Math.random() - 0.5) * 0.04).toFixed(3),
        usd: +(c.usd + (Math.random() - 0.5) * 0.02).toFixed(3),
        gold: +(c.gold + (Math.random() - 0.5) * 0.03).toFixed(3),
        sp500: +(c.sp500 + (Math.random() - 0.5) * 0.03).toFixed(3),
      }));
      setClock(new Date());
    }, 1800);
    return () => clearInterval(t);
  }, []);

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Syne:wght@500;600;700&family=DM+Mono:wght@400;500&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: ${C.bg}; color: ${C.text}; font-family: 'Syne', sans-serif; }
        ::-webkit-scrollbar { width: 4px; height: 4px; }
        ::-webkit-scrollbar-track { background: ${C.panel}; }
        ::-webkit-scrollbar-thumb { background: ${C.border}; border-radius: 2px; }
        input[type=range] { -webkit-appearance: none; width: 100%; height: 20px; background: transparent; cursor: pointer; }
        input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: ${C.accent}; border: 2px solid ${C.bg}; margin-top: -5px; }
        input[type=range]::-webkit-slider-runnable-track { height: 4px; background: ${C.border}; border-radius: 2px; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .fade-in { animation: fadeIn 0.5s ease forwards; }
      `}</style>

      <div style={{ maxWidth: 1200, margin: "0 auto", padding: "0 16px 32px" }}>
        {/* Header */}
        <div style={{
          display: "flex", justifyContent: "space-between", alignItems: "center",
          padding: "20px 0 18px", borderBottom: `1px solid ${C.border}`, marginBottom: 20,
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <div style={{
              width: 36, height: 36, borderRadius: 8,
              background: `linear-gradient(135deg, ${C.accent}, #c07000)`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 18,
            }}>🛢️</div>
            <div>
              <h1 style={{ fontSize: 18, fontWeight: 700, color: C.text, letterSpacing: "-0.02em" }}>
                Commodities Analytics
              </h1>
              <p style={{ fontSize: 11, color: C.textDim, marginTop: 1 }}>
                WTI Crude · Macro Correlations · Scenario Engine
              </p>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end", marginBottom: 3 }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: C.green, animation: "pulse 2s infinite" }} />
              <span style={{ fontSize: 11, color: C.green, fontFamily: "'DM Mono', monospace" }}>LIVE</span>
            </div>
            <span style={{ fontSize: 11, color: C.textDim, fontFamily: "'DM Mono', monospace" }}>
              {clock.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} UTC
            </span>
          </div>
        </div>

        {/* Tickers row */}
        <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap" }}>
          <Ticker label="WTI Crude" value={prices.oil} unit="$" change={changes.oil} sparkData={sparklines.oil} />
          <Ticker label="USD Index" value={prices.usd} unit="" change={changes.usd} sparkData={sparklines.usd} />
          <Ticker label="Gold XAU/USD" value={prices.gold} unit="$" change={changes.gold} sparkData={sparklines.gold} />
          <Ticker label="S&P 500" value={prices.sp500} unit="" change={changes.sp500} sparkData={sparklines.sp500} />
        </div>

        {/* Main grid */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
          <Heatmap />
          <ScenarioPanel base={prices} />
        </div>

        {/* Bottom: gauge + news */}
        <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 16 }}>
          <div style={{
            background: C.panel, border: `1px solid ${C.border}`, borderRadius: 6,
            padding: "18px 20px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center"
          }}>
            <SectionTitle>Oil Gauge</SectionTitle>
            <p style={{ fontSize: 11, color: C.textDim, marginBottom: 14, marginTop: 4, textAlign: "center" }}>
              Live vs. 30-day avg
            </p>
            <OilGauge value={prices.oil} base={INITIAL_PRICES.oil} />
          </div>
          <NewsPulse />
        </div>

        {/* Footer */}
        <div style={{ marginTop: 20, borderTop: `1px solid ${C.border}`, paddingTop: 12, display: "flex", justifyContent: "space-between" }}>
          <span style={{ fontSize: 10, color: C.textDim }}>
            Correlations based on synthetic 30-day rolling window · Regression model: OLS (R² = 0.71)
          </span>
          <span style={{ fontSize: 10, color: C.textDim }}>
            For illustrative purposes only · Not investment advice
          </span>
        </div>
      </div>
    </>
  );
}
