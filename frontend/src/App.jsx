import React, { useEffect, useRef, useState } from 'react';
import {
  Zap, Sun, Building2, BatteryCharging, AlertTriangle, Play, Pause,
  ShieldCheck, ShieldAlert, CloudRain, Sunset, PlusCircle,
  ArrowUpCircle, Clock, Plug, Cpu, TrendingUp
} from 'lucide-react';

const WS_URL = 'ws://localhost:8000/ws/telemetry';
const API_URL = 'http://localhost:8000/api/control';

function TelemetryCanvas({ telemetry, forecast }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !telemetry || telemetry.length === 0) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const W = rect.width;
    const H = rect.height;
    const pad = { top: 20, right: 20, bottom: 28, left: 44 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    ctx.clearRect(0, 0, W, H);

    const forecastPts = forecast?.points || [];
    const totalPoints = telemetry.length + forecastPts.length;
    const allVals = [
      ...telemetry.flatMap((d) => [d.total_demand_kw, d.transformer_limit_kw, d.solar_kw, d.ev_load_kw]),
      ...forecastPts.flatMap((f) => [f.pred_solar_kw, f.pred_building_kw]),
      240,
    ];
    const maxY = Math.max(250, Math.ceil(Math.max(...allVals) / 50) * 50);

    const xAt = (idx) => pad.left + (idx / Math.max(1, totalPoints - 1)) * plotW;
    const yAt = (val) => pad.top + plotH - (val / maxY) * plotH;

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '11px monospace';
    for (let i = 0; i <= 4; i++) {
      const val = (maxY / 4) * i;
      const y = yAt(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(W - pad.right, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(val)}kW`, 4, y + 4);
    }

    const nowX = xAt(telemetry.length - 1);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(nowX, pad.top);
    ctx.lineTo(nowX, H - pad.bottom);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('NOW -> ML +60m', Math.min(nowX + 6, W - 105), pad.top + 12);

    const drawSeries = (getter, color, width = 2, dashed = false) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (dashed) ctx.setLineDash([6, 4]);
      ctx.beginPath();
      telemetry.forEach((pt, idx) => {
        const x = xAt(idx);
        const y = yAt(getter(pt));
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    };

    drawSeries((d) => d.transformer_limit_kw, '#ef4444', 2, true);
    drawSeries((d) => d.total_demand_kw, '#f8fafc', 2.5, false);
    drawSeries((d) => d.solar_kw, '#f59e0b', 2, false);
    drawSeries((d) => d.ev_load_kw, '#10b981', 2, false);

    if (forecastPts.length > 0 && telemetry.length > 0) {
      const last = telemetry[telemetry.length - 1];
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xAt(telemetry.length - 1), yAt(last.solar_kw));
      forecastPts.forEach((fp, i) => {
        ctx.lineTo(xAt(telemetry.length + i), yAt(fp.pred_solar_kw));
      });
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(xAt(telemetry.length - 1), yAt(last.building_kw));
      forecastPts.forEach((fp, i) => {
        ctx.lineTo(xAt(telemetry.length + i), yAt(fp.pred_building_kw));
      });
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#64748b';
    const step = Math.max(1, Math.floor(telemetry.length / 5));
    telemetry.forEach((pt, idx) => {
      if (idx % step === 0) {
        ctx.fillText(pt.time, xAt(idx) - 14, H - 8);
      }
    });
  }, [telemetry, forecast]);

  return <canvas ref={canvasRef} className="w-full h-60 block" />;
}

function PowerTopology({ kpis }) {
  const { solar_kw, grid_import_kw, building_kw, ev_fleet_kw, is_overload } = kpis;
  const strokeWidth = (kw) => Math.min(8, Math.max(2, kw / 22));
  const flowSpeed = (kw) => (kw <= 0.5 ? '0s' : `${Math.max(0.35, 2.2 - kw / 90).toFixed(2)}s`);

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
          Live Microgrid Power Bus Topology
        </span>
        <span className="text-xs font-mono text-emerald-400">BUS: 415V 3-PHASE AC / DC FAST</span>
      </div>
      <svg viewBox="0 0 620 190" className="w-full h-44">
        <line x1="125" y1="45" x2="290" y2="95" stroke="#1e293b" strokeWidth="6" />
        <line
          x1="125" y1="45" x2="290" y2="95"
          stroke={is_overload ? '#ef4444' : '#38bdf8'}
          strokeWidth={strokeWidth(grid_import_kw)}
          className={grid_import_kw > 0 ? 'animate-power-flow' : ''}
          style={{ '--flow-duration': flowSpeed(grid_import_kw) }}
        />
        <line x1="125" y1="145" x2="290" y2="95" stroke="#1e293b" strokeWidth="6" />
        <line
          x1="125" y1="145" x2="290" y2="95"
          stroke="#f59e0b"
          strokeWidth={strokeWidth(solar_kw)}
          className={solar_kw > 0 ? 'animate-power-flow' : ''}
          style={{ '--flow-duration': flowSpeed(solar_kw) }}
        />
        <line x1="330" y1="95" x2="495" y2="45" stroke="#1e293b" strokeWidth="6" />
        <line
          x1="330" y1="95" x2="495" y2="45"
          stroke="#a855f7"
          strokeWidth={strokeWidth(building_kw)}
          className="animate-power-flow"
          style={{ '--flow-duration': flowSpeed(building_kw) }}
        />
        <line x1="330" y1="95" x2="495" y2="145" stroke="#1e293b" strokeWidth="6" />
        <line
          x1="330" y1="95" x2="495" y2="145"
          stroke="#10b981"
          strokeWidth={strokeWidth(ev_fleet_kw)}
          className={ev_fleet_kw > 0 ? 'animate-power-flow' : ''}
          style={{ '--flow-duration': flowSpeed(ev_fleet_kw) }}
        />

        <rect x="10" y="20" width="120" height="48" rx="8" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
        <text x="70" y="40" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">UTILITY GRID</text>
        <text x="70" y="57" textAnchor="middle" fill="#38bdf8" fontSize="13" fontWeight="bold" fontFamily="monospace">{grid_import_kw} kW</text>

        <rect x="10" y="120" width="120" height="48" rx="8" fill="#0f172a" stroke="#f59e0b" strokeWidth="1.5" />
        <text x="70" y="140" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">SOLAR PV ARRAY</text>
        <text x="70" y="157" textAnchor="middle" fill="#fbbf24" fontSize="13" fontWeight="bold" fontFamily="monospace">{solar_kw} kW</text>

        <circle
          cx="310" cy="95" r="34"
          fill={is_overload ? '#450a0a' : '#0f172a'}
          stroke={is_overload ? '#ef4444' : '#e2e8f0'}
          strokeWidth="2.5"
        />
        <text x="310" y="91" textAnchor="middle" fill="#cbd5e1" fontSize="9" fontFamily="monospace">XFMR</text>
        <text
          x="310" y="107" textAnchor="middle"
          fill={is_overload ? '#fca5a5' : '#ffffff'}
          fontSize="12" fontWeight="bold" fontFamily="monospace"
        >{kpis.transformer_pct}%</text>

        <rect x="490" y="20" width="120" height="48" rx="8" fill="#0f172a" stroke="#a855f7" strokeWidth="1.5" />
        <text x="550" y="40" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">BUILDING BASE</text>
        <text x="550" y="57" textAnchor="middle" fill="#c084fc" fontSize="13" fontWeight="bold" fontFamily="monospace">{building_kw} kW</text>

        <rect x="490" y="120" width="120" height="48" rx="8" fill="#0f172a" stroke="#10b981" strokeWidth="1.5" />
        <text x="550" y="140" textAnchor="middle" fill="#94a3b8" fontSize="10" fontFamily="monospace">EV CHARGING HUB</text>
        <text x="550" y="157" textAnchor="middle" fill="#34d399" fontSize="13" fontWeight="bold" fontFamily="monospace">{ev_fleet_kw} kW</text>
      </svg>
    </div>
  );
}

export default function App() {
  const [state, setState] = useState(null);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef(null);

  useEffect(() => {
    let retryTimer;
    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;
      ws.onopen = () => setConnected(true);
      ws.onmessage = (evt) => setState(JSON.parse(evt.data));
      ws.onclose = () => {
        setConnected(false);
        retryTimer = setTimeout(connect, 1500);
      };
    };
    connect();
    return () => {
      clearTimeout(retryTimer);
      wsRef.current?.close();
    };
  }, []);

  const sendAction = async (payload) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    } else {
      await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    }
  };

  if (!state) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-slate-300 font-mono">
        <Zap className="w-10 h-10 text-emerald-400 animate-pulse mb-3" />
        <p className="text-sm">Connecting to VOLTGUARD Dispatch Kernel ({WS_URL})...</p>
      </div>
    );
  }

  const { kpis, bays, telemetry, forecast, logs } = state;

  const badgeStyle = (status) => {
    switch (status) {
      case 'FAST CHARGING': return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'TRICKLE / ECO': return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
      case 'DEFERRED PEAK': return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      case 'TARGET MET': return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
      default: return 'bg-slate-800 text-slate-400 border-slate-700';
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 lg:p-6 space-y-5">
      <header className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30">
            <Zap className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight">VOLTGUARD</h1>
              <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                connected ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-red-500/10 text-red-400 border-red-500/30'
              }`}>
                {connected ? 'LIVE WS' : 'RECONNECTING'}
              </span>
            </div>
            <p className="text-xs text-slate-400">Deterministic Microgrid Safety Kernel + Ridge ML Forecaster</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono text-sm flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky-400" />
            <span className="font-bold text-white">{state.clock}</span>
            <span className="text-slate-600">|</span>
            <Sun className="w-4 h-4 text-amber-400" />
            <span className="text-xs text-slate-300">{state.weather_label} ({state.cloud_factor}%)</span>
          </div>

          <button
            onClick={() => sendAction({ action: 'TOGGLE_RUN' })}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono flex items-center gap-1.5"
          >
            {state.running ? <Pause className="w-3.5 h-3.5 text-amber-400" /> : <Play className="w-3.5 h-3.5 text-emerald-400" />}
            {state.running ? 'PAUSE' : 'RESUME'}
          </button>

          <div className="flex rounded-lg overflow-hidden border border-slate-700 font-mono text-xs">
            {[1, 5, 15].map((spd) => (
              <button
                key={spd}
                onClick={() => sendAction({ action: 'SET_SPEED', value: spd })}
                className={`px-2.5 py-1.5 ${
                  state.speed === spd ? 'bg-sky-600 text-white font-bold' : 'bg-slate-900 text-slate-400 hover:bg-slate-800'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          <button
            onClick={() => sendAction({ action: 'TOGGLE_MODE' })}
            className={`px-3.5 py-1.5 rounded-lg font-mono text-xs font-bold flex items-center gap-1.5 border transition ${
              state.smart_mode
                ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500/50 hover:bg-emerald-600/30'
                : 'bg-red-600/25 text-red-300 border-red-500/60 animate-pulse'
            }`}
          >
            {state.smart_mode ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
            {state.smart_mode ? 'SMART AI BALANCER' : 'UNCONTROLLED MODE'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full pt-2 border-t border-slate-800/80">
          <span className="text-[11px] font-mono text-slate-400 uppercase mr-1">Scenarios:</span>
          <button
            onClick={() => sendAction({ action: 'SCENARIO', scenario: 'EVENING_RUSH' })}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1.5 border border-slate-700"
          >
            <Sunset className="w-3.5 h-3.5 text-orange-400" /> Evening Rush (18:00)
          </button>
          <button
            onClick={() => sendAction({ action: 'SCENARIO', scenario: 'CLOUD_DROP' })}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1.5 border border-slate-700"
          >
            <CloudRain className="w-3.5 h-3.5 text-sky-400" /> Cloud Cover Drop
          </button>
          <button
            onClick={() => sendAction({ action: 'SCENARIO', scenario: 'SOLAR_NOON' })}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs flex items-center gap-1.5 border border-slate-700"
          >
            <Sun className="w-3.5 h-3.5 text-amber-400" /> Solar Noon Peak (12:15)
          </button>
          <button
            onClick={() => sendAction({ action: 'SCENARIO', scenario: 'ADD_URGENT_EV' })}
            className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-xs flex items-center gap-1.5 border border-emerald-500/40 ml-auto"
          >
            <PlusCircle className="w-3.5 h-3.5" /> + Plug In Urgent EV
          </button>
        </div>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>SOLAR PV GENERATION</span>
            <Sun className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-amber-400">{kpis.solar_kw} kW</div>
          <div className="text-xs text-slate-500 mt-1">+60m ML Pred: {forecast?.points?.[3]?.pred_solar_kw ?? 0} kW</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>BUILDING BASE LOAD</span>
            <Building2 className="w-4 h-4 text-purple-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-purple-300">{kpis.building_kw} kW</div>
          <div className="text-xs text-slate-500 mt-1">EV Budget Headroom: {kpis.available_ev_budget_kw} kW</div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>EV FLEET CHARGING</span>
            <BatteryCharging className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400">{kpis.ev_fleet_kw} kW</div>
          <div className="text-xs text-emerald-500/90 mt-1 font-mono">Peak Shaved: -{kpis.peak_shaved_kw} kW</div>
        </div>

        <div className={`rounded-xl p-4 border transition ${
          kpis.is_overload ? 'bg-red-950/60 border-red-500 animate-pulse' : 'bg-slate-900 border-slate-800'
        }`}>
          <div className="flex items-center justify-between text-xs text-slate-300 mb-1">
            <span>TRANSFORMER LOAD</span>
            {kpis.is_overload ? <AlertTriangle className="w-4 h-4 text-red-400" /> : <Cpu className="w-4 h-4 text-sky-400" />}
          </div>
          <div className="flex items-baseline justify-between">
            <span className={`text-2xl font-bold font-mono ${kpis.is_overload ? 'text-red-400' : 'text-white'}`}>
              {kpis.transformer_pct}%
            </span>
            <span className="text-xs font-mono text-slate-400">
              {kpis.net_transformer_kw} / {kpis.transformer_limit_kw} kW
            </span>
          </div>
          <input
            type="range" min="120" max="360" step="10"
            value={kpis.transformer_limit_kw}
            onChange={(e) => sendAction({ action: 'SET_LIMIT', value: Number(e.target.value) })}
            className="w-full mt-2 accent-emerald-500 cursor-pointer"
          />
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>TOU TARIFF & SAVINGS</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono text-white">₹{kpis.tariff_rate.toFixed(2)}</span>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">{kpis.tariff_tier}</span>
          </div>
          <div className="text-xs font-mono text-emerald-400 mt-1">Saved: ₹{kpis.cumulative_cost_saved.toFixed(2)}</div>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 flex flex-col gap-4">
          <PowerTopology kpis={kpis} />
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex-1">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-mono uppercase text-sky-400 font-semibold">
                AI / ML Lookahead Planner ({forecast?.model_type})
              </span>
            </div>
            <p className="text-xs text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-2.5 mb-3">
              {forecast?.advisory}
            </p>
            <div className="grid grid-cols-4 gap-2 text-center font-mono text-xs">
              {forecast?.points?.map((pt) => (
                <div key={pt.horizon_min} className="bg-slate-950 border border-slate-800/80 rounded p-2">
                  <div className="text-slate-400 text-[10px]">+{pt.horizon_min}m ({pt.time_label})</div>
                  <div className="text-amber-400 font-bold mt-0.5">{pt.pred_solar_kw}kW PV</div>
                  <div className="text-sky-400 text-[11px]">{pt.pred_building_kw}kW LD</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-mono uppercase tracking-wider text-slate-400">
              Real-Time Dispatch Telemetry & +60m ML Projection
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
              <span className="flex items-center gap-1 text-slate-200"><span className="w-2.5 h-0.5 bg-white inline-block" /> Total Demand</span>
              <span className="flex items-center gap-1 text-red-400"><span className="w-2.5 h-0.5 bg-red-500 inline-block" /> XFMR Limit</span>
              <span className="flex items-center gap-1 text-amber-400"><span className="w-2.5 h-0.5 bg-amber-400 inline-block" /> Solar PV</span>
              <span className="flex items-center gap-1 text-emerald-400"><span className="w-2.5 h-0.5 bg-emerald-400 inline-block" /> EV Fleet</span>
            </div>
          </div>
          <TelemetryCanvas telemetry={telemetry} forecast={forecast} />
        </div>
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-300">
              EV Charging Bays (Live Priority Urgency Ranking)
            </h2>
            <span className="text-[11px] font-mono text-slate-500">Formula: (kWh Needed / Hrs Left) x Priority</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {bays.map((bay, idx) => (
              <div
                key={bay.bay_id}
                className={`rounded-lg p-3 border transition ${
                  bay.occupied ? 'bg-slate-950 border-slate-800' : 'bg-slate-950/40 border-slate-800/50 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                      #{idx + 1} · BAY {bay.bay_id}
                    </span>
                    <span className="text-sm font-semibold truncate max-w-[155px]">{bay.vehicle_model}</span>
                  </div>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${badgeStyle(bay.status)}`}>
                    {bay.status}
                  </span>
                </div>

                {bay.occupied ? (
                  <>
                    <div className="flex justify-between text-xs font-mono text-slate-400 mb-1">
                      <span>SoC: <strong className="text-white">{bay.soc}%</strong> -&gt; {bay.target_soc}%</span>
                      <span>Dep: <strong className="text-slate-200">{bay.hours_remaining}h</strong> · Urg: <strong className="text-sky-400">{bay.urgency_score}</strong></span>
                    </div>
                    <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden mb-2.5">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-500"
                        style={{ width: `${Math.min(100, (bay.soc / bay.target_soc) * 100)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
                      <span className="text-xs font-mono font-bold text-emerald-400">
                        {bay.allocated_kw.toFixed(1)} kW
                        {bay.priority_multiplier > 1.2 && <span className="ml-1.5 text-[10px] text-amber-400">[VIP 1.8x]</span>}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => sendAction({ action: 'BOOST_PRIORITY', bay_id: bay.bay_id })}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-amber-300 flex items-center gap-1"
                        >
                          <ArrowUpCircle className="w-3 h-3" /> Boost
                        </button>
                        <button
                          onClick={() => sendAction({ action: 'REDUCE_DEPARTURE', bay_id: bay.bay_id })}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-sky-300"
                        >
                          -1h
                        </button>
                        <button
                          onClick={() => sendAction({ action: 'TOGGLE_PLUG', bay_id: bay.bay_id })}
                          className="px-2 py-0.5 rounded bg-slate-800 hover:bg-red-900/50 text-[11px] font-mono text-slate-300"
                        >
                          Unplug
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="py-4 flex items-center justify-between">
                    <span className="text-xs font-mono text-slate-500">Available 22kW Type-2 / CCS2 Port</span>
                    <button
                      onClick={() => sendAction({ action: 'TOGGLE_PLUG', bay_id: bay.bay_id })}
                      className="px-2.5 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-xs font-mono text-emerald-300 flex items-center gap-1"
                    >
                      <Plug className="w-3 h-3" /> Plug In EV
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="xl:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-mono uppercase tracking-wider text-slate-300">
              Live Kernel & AI Dispatch Log
            </h2>
            <span className="text-[10px] font-mono text-slate-500">SQLite Persisted</span>
          </div>
          <div className="bg-slate-950 border border-slate-800 rounded-lg p-3 flex-1 overflow-y-auto max-h-[430px] space-y-2 font-mono text-xs">
            {logs.map((entry) => (
              <div key={entry.id} className="border-b border-slate-900 pb-1.5 leading-relaxed">
                <span className="text-slate-500">[{entry.time}]</span>{' '}
                <span className={
                  entry.level === 'OVERLOAD' ? 'text-red-400 font-bold' :
                  entry.level === 'AI_WARN' ? 'text-amber-400' :
                  entry.level === 'COMPLETE' ? 'text-emerald-400' : 'text-sky-400'
                }>
                  [{entry.level}]
                </span>{' '}
                <span className="text-slate-300">{entry.message}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
