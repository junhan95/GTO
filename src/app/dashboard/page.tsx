"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { getSessionToken } from "@/lib/session";
import { fetchUserStats, fetchUserResults, UserStatsData, ResultRecord } from "@/lib/supabase/db";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
} from "recharts";

// ─── 데모 데이터 ────────────────────────────────────────────────────────────────

const MOCK_STATS: UserStatsData = {
  session_token: "demo_token",
  total_hands: 48,
  optimal_count: 36,
  total_ev_loss: 8.4,
  streak_current: 3,
  streak_best: 11,
  position_stats: {
    UTG: { total: 8, optimal: 5 },
    HJ:  { total: 6, optimal: 4 },
    CO:  { total: 10, optimal: 8 },
    BTN: { total: 12, optimal: 10 },
    SB:  { total: 8, optimal: 6 },
    BB:  { total: 4, optimal: 3 },
  },
};

const MOCK_RESULTS: ResultRecord[] = [
  { id: "1",  session_token: "demo", scenario_id: "s1",  scenario_type: "rfi",   position: "UTG", hand: "A9o", chosen_action: "raise",    gto_frequency: 0.0, ev_loss: 1.2, is_optimal: false, grade: "mistake",   created_at: "2024-01-01T10:00:00Z" },
  { id: "2",  session_token: "demo", scenario_id: "s2",  scenario_type: "rfi",   position: "BTN", hand: "AJs", chosen_action: "raise",    gto_frequency: 1.0, ev_loss: 0.0, is_optimal: true,  grade: "excellent", created_at: "2024-01-01T10:01:00Z" },
  { id: "3",  session_token: "demo", scenario_id: "s3",  scenario_type: "3bet",  position: "CO",  hand: "QQ",  chosen_action: "call",     gto_frequency: 0.1, ev_loss: 2.1, is_optimal: false, grade: "mistake",   created_at: "2024-01-01T10:02:00Z" },
  { id: "4",  session_token: "demo", scenario_id: "s4",  scenario_type: "rfi",   position: "SB",  hand: "KTs", chosen_action: "raise",    gto_frequency: 0.8, ev_loss: 0.0, is_optimal: true,  grade: "excellent", created_at: "2024-01-01T10:03:00Z" },
  { id: "5",  session_token: "demo", scenario_id: "s5",  scenario_type: "flop",  position: "BTN", hand: "AhKh",chosen_action: "check",    gto_frequency: 0.2, ev_loss: 1.5, is_optimal: false, grade: "mistake",   created_at: "2024-01-01T10:04:00Z" },
  { id: "6",  session_token: "demo", scenario_id: "s6",  scenario_type: "rfi",   position: "HJ",  hand: "77",  chosen_action: "raise",    gto_frequency: 0.9, ev_loss: 0.0, is_optimal: true,  grade: "excellent", created_at: "2024-01-01T10:05:00Z" },
  { id: "7",  session_token: "demo", scenario_id: "s7",  scenario_type: "3bet",  position: "SB",  hand: "A5s", chosen_action: "fold",     gto_frequency: 0.0, ev_loss: 1.8, is_optimal: false, grade: "mistake",   created_at: "2024-01-01T10:06:00Z" },
  { id: "8",  session_token: "demo", scenario_id: "s8",  scenario_type: "rfi",   position: "UTG", hand: "JTs", chosen_action: "fold",     gto_frequency: 0.0, ev_loss: 0.9, is_optimal: false, grade: "ok",        created_at: "2024-01-01T10:07:00Z" },
  { id: "9",  session_token: "demo", scenario_id: "s9",  scenario_type: "turn",  position: "BB",  hand: "KdQd",chosen_action: "fold",     gto_frequency: 0.3, ev_loss: 1.1, is_optimal: false, grade: "mistake",   created_at: "2024-01-01T10:08:00Z" },
  { id: "10", session_token: "demo", scenario_id: "s10", scenario_type: "rfi",   position: "BTN", hand: "T9s", chosen_action: "raise",    gto_frequency: 1.0, ev_loss: 0.0, is_optimal: true,  grade: "excellent", created_at: "2024-01-01T10:09:00Z" },
  { id: "11", session_token: "demo", scenario_id: "s11", scenario_type: "flop",  position: "CO",  hand: "JcTc",chosen_action: "check",    gto_frequency: 0.2, ev_loss: 1.3, is_optimal: false, grade: "mistake",   created_at: "2024-01-01T10:10:00Z" },
  { id: "12", session_token: "demo", scenario_id: "s12", scenario_type: "rfi",   position: "CO",  hand: "AQo", chosen_action: "raise",    gto_frequency: 1.0, ev_loss: 0.0, is_optimal: true,  grade: "excellent", created_at: "2024-01-01T10:11:00Z" },
];

// ─── 상수 ────────────────────────────────────────────────────────────────────────

const SCENARIO_LABELS: Record<string, string> = {
  rfi: "RFI (오픈 레이즈)",
  "3bet": "3-bet 대응",
  flop: "플랍 결정",
  turn: "턴 결정",
  river: "리버 결정",
};

const SCENARIO_SHORT: Record<string, string> = {
  rfi: "RFI", "3bet": "3-bet", flop: "플랍", turn: "턴", river: "리버",
};

const SCENARIO_TO_STREET: Record<string, string> = {
  rfi: "preflop", "3bet": "preflop", flop: "flop", turn: "turn", river: "river",
};

const ACTION_KO: Record<string, string> = {
  fold: "폴드", call: "콜", raise: "레이즈", threebet: "3-bet", check: "체크", bet: "베팅",
};

// ─── 메인 컴포넌트 ───────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [realStats, setRealStats] = useState<UserStatsData | null>(null);
  const [realResults, setRealResults] = useState<ResultRecord[]>([]);

  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!mounted) return;
    async function loadData() {
      try {
        const token = getSessionToken();
        if (token) {
          const [statsData, resultsData] = await Promise.all([
            fetchUserStats(token),
            fetchUserResults(token, 100),
          ]);
          setRealStats(statsData);
          setRealResults(resultsData);
        }
      } catch (err) {
        console.error("데이터 로딩 실패:", err);
      } finally {
        setLoading(false);
      }
    }
    loadData();
  }, [mounted]);

  const activeStats   = useMemo(() => isDemoMode ? MOCK_STATS   : realStats,   [isDemoMode, realStats]);
  const activeResults = useMemo(() => isDemoMode ? MOCK_RESULTS : realResults,  [isDemoMode, realResults]);

  // ── 기본 메트릭 ──────────────────────────────────────────────────────────────
  const accuracy = useMemo(() => {
    if (!activeStats || activeStats.total_hands === 0) return 0;
    return Math.round((activeStats.optimal_count / activeStats.total_hands) * 100);
  }, [activeStats]);

  // ── 포지션별 차트 데이터 ──────────────────────────────────────────────────────
  const positionChartData = useMemo(() => {
    if (!activeStats?.position_stats) return [];
    return ["UTG", "HJ", "CO", "BTN", "SB", "BB"].map((pos) => {
      const s = activeStats.position_stats[pos] || { total: 0, optimal: 0 };
      return {
        name: pos,
        "정확도 (%)": s.total > 0 ? Math.round((s.optimal / s.total) * 100) : 0,
        "총 플레이 수": s.total,
      };
    });
  }, [activeStats]);

  // ── EV 손실 차트 데이터 ────────────────────────────────────────────────────────
  const evChartData = useMemo(() => {
    let acc = 0;
    return activeResults.map((r, i) => {
      acc = Number((acc + (r.ev_loss || 0)).toFixed(2));
      return { hand: `${i + 1}번`, "EV 손실 (bb)": r.ev_loss || 0, "누적 (bb)": acc };
    });
  }, [activeResults]);

  // ── 포지션 강약점 분석 ─────────────────────────────────────────────────────────
  const feedbackAnalysis = useMemo(() => {
    if (!activeStats?.position_stats) return null;
    let bestPos = "", worstPos = "", maxRate = -1, minRate = 101;
    ["UTG", "HJ", "CO", "BTN", "SB", "BB"].forEach((pos) => {
      const s = activeStats.position_stats[pos];
      if (s && s.total >= 2) {
        const rate = (s.optimal / s.total) * 100;
        if (rate > maxRate) { maxRate = rate; bestPos = pos; }
        if (rate < minRate) { minRate = rate; worstPos = pos; }
      }
    });
    return {
      best:  bestPos  ? { position: bestPos,  rate: Math.round(maxRate) } : null,
      worst: worstPos ? { position: worstPos, rate: Math.round(minRate) } : null,
    };
  }, [activeStats]);

  // ── 시나리오 타입별 정확도 ─────────────────────────────────────────────────────
  const scenarioTypeStats = useMemo(() => {
    const map: Record<string, { total: number; optimal: number; evLoss: number }> = {};
    activeResults.forEach((r) => {
      const t = r.scenario_type || "rfi";
      if (!map[t]) map[t] = { total: 0, optimal: 0, evLoss: 0 };
      map[t].total++;
      if (r.is_optimal) map[t].optimal++;
      map[t].evLoss = Number((map[t].evLoss + (r.ev_loss || 0)).toFixed(2));
    });
    return Object.entries(map)
      .map(([type, s]) => ({
        type,
        label: SCENARIO_SHORT[type] ?? type,
        fullLabel: SCENARIO_LABELS[type] ?? type,
        total: s.total,
        optimal: s.optimal,
        accuracy: s.total > 0 ? Math.round((s.optimal / s.total) * 100) : 0,
        evLoss: s.evLoss,
      }))
      .sort((a, b) => a.accuracy - b.accuracy);
  }, [activeResults]);

  // ── 최근 실수 목록 ────────────────────────────────────────────────────────────
  const recentMistakes = useMemo(() => {
    return [...activeResults]
      .filter((r) => !r.is_optimal)
      .slice(-6)
      .reverse();
  }, [activeResults]);

  // ── 실수 액션 패턴 ────────────────────────────────────────────────────────────
  const actionErrorPattern = useMemo(() => {
    const map: Record<string, number> = {};
    activeResults.filter((r) => !r.is_optimal).forEach((r) => {
      map[r.chosen_action] = (map[r.chosen_action] || 0) + 1;
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [activeResults]);

  // ── 스마트 재학습 추천 ────────────────────────────────────────────────────────
  const smartRecommendations = useMemo(() => {
    const recs: { icon: string; title: string; body: string; url: string; colorBorder: string; colorBg: string; colorText: string }[] = [];

    // 1. 약점 포지션 집중
    const worstPos = feedbackAnalysis?.worst;
    if (worstPos) {
      recs.push({
        icon: "🎯",
        colorBorder: "border-rose-700/60",
        colorBg: "bg-rose-900/15",
        colorText: "text-rose-300",
        title: `${worstPos.position} 포지션 집중 훈련`,
        body: `${worstPos.position} 정확도 ${worstPos.rate}% — 가장 취약한 포지션입니다. 해당 포지션의 레인지를 집중 반복하세요.`,
        url: `/study?difficulty=intermediate&position=${worstPos.position}`,
      });
    }

    // 2. 약점 시나리오 타입 (최소 3회 이상 데이터)
    const worstScenario = scenarioTypeStats.find((s) => s.total >= 3 && s.accuracy < 85);
    if (worstScenario) {
      const streetMode = SCENARIO_TO_STREET[worstScenario.type] ?? "preflop";
      recs.push({
        icon: "📚",
        colorBorder: "border-amber-700/60",
        colorBg: "bg-amber-900/15",
        colorText: "text-amber-300",
        title: `${worstScenario.label} 시나리오 집중`,
        body: `${worstScenario.fullLabel} 정확도 ${worstScenario.accuracy}% · EV 누수 ${worstScenario.evLoss}bb — 시나리오별 최저 정확도입니다.`,
        url: `/study?difficulty=intermediate&focusType=${streetMode}`,
      });
    }

    // 3. 전체 균형 훈련 (항상 표시)
    recs.push({
      icon: "💪",
      colorBorder: "border-emerald-700/60",
      colorBg: "bg-emerald-900/15",
      colorText: "text-emerald-300",
      title: "전체 혼합 훈련",
      body: "모든 포지션·시나리오를 무작위로 훈련해 균형 잡힌 GTO 실력을 키우세요.",
      url: "/study?difficulty=intermediate",
    });

    return recs;
  }, [feedbackAnalysis, scenarioTypeStats]);

  // ── 로딩 / 빈 상태 ────────────────────────────────────────────────────────────
  if (!mounted || (loading && !isDemoMode)) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 justify-center items-center gap-4">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-emerald-500" />
        <p className="text-slate-400 text-sm">실시간 포커 데이터를 불러오는 중...</p>
      </div>
    );
  }

  const isEmpty = !realStats || realStats.total_hands === 0;

  return (
    <main className="min-h-screen flex flex-col bg-slate-950 text-slate-100 pb-16">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/" className="text-slate-400 hover:text-white transition-colors text-sm">← 홈</Link>
            <span className="text-slate-700">|</span>
            <span className="font-bold text-white text-lg">내 실시간 통계</span>
          </div>
          <div className="flex items-center gap-3 bg-slate-800/80 px-3 py-1.5 rounded-full border border-slate-700/80">
            <span className="text-xs text-slate-300 font-medium">데모 모드</span>
            <button
              onClick={() => { setIsDemoMode(!isDemoMode); if (isEmpty) setLoading(false); }}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${isDemoMode ? "bg-emerald-500" : "bg-slate-600"}`}
            >
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200 ${isDemoMode ? "translate-x-5" : "translate-x-0"}`} />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl w-full mx-auto px-6 mt-8 flex-1 flex flex-col gap-8">
        {isEmpty && !isDemoMode ? (
          /* 빈 상태 */
          <div className="flex-1 flex items-center justify-center py-20">
            <div className="text-center flex flex-col items-center gap-6 max-w-md p-8 bg-slate-900/40 rounded-3xl border border-slate-800">
              <span className="text-6xl animate-bounce">🃏</span>
              <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-black text-white">아직 플레이 기록이 없습니다</h1>
                <p className="text-slate-400 text-sm leading-relaxed">GTO 트레이너에서 첫 번째 핸드를 풀고 연습을 시작해 보세요. 실시간으로 정확도와 EV 손실 추이가 분석됩니다.</p>
              </div>
              <div className="flex flex-col gap-3 w-full">
                <Link href="/level" className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition-all shadow-lg active:scale-95">
                  지금 첫 학습 시작하기 →
                </Link>
                <button onClick={() => setIsDemoMode(true)} className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl border border-slate-700 transition-all active:scale-95">
                  대시보드 미리보기 (데모 데이터)
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {isDemoMode && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-center text-sm text-amber-400 font-medium">
                💡 현재 <strong>모의 데모 데이터</strong>가 활성화되어 있습니다. 우측 상단 토글로 실시간 데이터로 전환할 수 있습니다.
              </div>
            )}

            {/* ① 요약 KPI 카드 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: "총 훈련 핸드",     value: `${activeStats?.total_hands}개`,     color: "text-slate-100",      desc: "누적 피드백 횟수" },
                { label: "GTO 정확도",        value: `${accuracy}%`,                      color: accuracy >= 75 ? "text-emerald-400" : accuracy >= 50 ? "text-amber-400" : "text-red-400", desc: "전체 최적 선택 비율" },
                { label: "총 EV 기댓값 손실", value: `-${activeStats?.total_ev_loss}bb`,  color: "text-rose-400 font-mono", desc: "완벽 전략 대비 에쿼티 누수" },
                { label: "최고 연승",          value: `${activeStats?.streak_best}회`,    color: "text-yellow-400 font-mono", desc: "연속 최적 액션 기록" },
              ].map((card, i) => (
                <div key={i} className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 flex flex-col gap-2 shadow-md">
                  <span className="text-slate-400 text-xs font-semibold">{card.label}</span>
                  <span className={`text-2xl font-black ${card.color}`}>{card.value}</span>
                  <span className="text-[10px] text-slate-500">{card.desc}</span>
                </div>
              ))}
            </div>

            {/* ② 포지션 정확도 + EV 손실 차트 */}
            <div className="grid md:grid-cols-2 gap-6">
              <div className="bg-slate-900/50 rounded-2xl border border-slate-800/80 p-5 flex flex-col gap-4">
                <div>
                  <h3 className="font-bold text-white">포지션별 GTO 정확도</h3>
                  <p className="text-xs text-slate-400 mt-1">포지션별 최적 행동 비율</p>
                </div>
                <div className="h-64 md:h-72 w-full text-xs">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={positionChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="name" stroke="#64748b" />
                      <YAxis domain={[0, 100]} stroke="#64748b" unit="%" />
                      <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }} labelStyle={{ fontWeight: "bold", color: "#f8fafc" }} />
                      <Bar dataKey="정확도 (%)" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-slate-900/50 rounded-2xl border border-slate-800/80 p-5 flex flex-col gap-4">
                <div>
                  <h3 className="font-bold text-white">EV 손실 누적 추이</h3>
                  <p className="text-xs text-slate-400 mt-1">판단 실수로 누수된 에쿼티(bb) 누적 성장</p>
                </div>
                <div className="h-64 md:h-72 w-full text-xs">
                  {evChartData.length < 2 ? (
                    <div className="h-full flex items-center justify-center text-slate-500 text-xs">2회 이상 플레이 후 분석이 표시됩니다.</div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={evChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                        <defs>
                          <linearGradient id="colorEv" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%"  stopColor="#f43f5e" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="hand" stroke="#64748b" />
                        <YAxis stroke="#64748b" unit="bb" />
                        <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }} labelStyle={{ fontWeight: "bold", color: "#f8fafc" }} />
                        <Area type="monotone" dataKey="누적 (bb)" stroke="#f43f5e" fillOpacity={1} fill="url(#colorEv)" strokeWidth={2} />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>

            {/* ③ 실패 패턴 분석 */}
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="font-black text-white text-lg">실패 패턴 분석</h2>
                <p className="text-xs text-slate-400 mt-0.5">어떤 시나리오·액션에서 가장 많이 틀렸는지 파악합니다.</p>
              </div>
              <div className="grid md:grid-cols-2 gap-6">

                {/* 시나리오 타입별 정확도 */}
                <div className="bg-slate-900/50 rounded-2xl border border-slate-800/80 p-5 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-white text-sm">시나리오 타입별 정확도</h3>
                    <span className="text-[10px] text-slate-500">낮은 순</span>
                  </div>
                  {scenarioTypeStats.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">데이터가 쌓이면 분석이 표시됩니다.</p>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {scenarioTypeStats.map((s) => (
                        <div key={s.type} className="flex flex-col gap-1.5">
                          <div className="flex justify-between items-center text-xs">
                            <div className="flex items-center gap-2">
                              <span className="text-slate-200 font-medium">{s.fullLabel}</span>
                              <span className="text-slate-600 text-[10px]">{s.total}회</span>
                            </div>
                            <div className="flex items-center gap-2">
                              {s.evLoss > 0 && (
                                <span className="text-rose-500 font-mono text-[10px]">-{s.evLoss}bb</span>
                              )}
                              <span className={`font-mono font-black ${
                                s.accuracy >= 75 ? "text-emerald-400" :
                                s.accuracy >= 55 ? "text-amber-400" : "text-red-400"
                              }`}>{s.accuracy}%</span>
                            </div>
                          </div>
                          <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                s.accuracy >= 75 ? "bg-emerald-500" :
                                s.accuracy >= 55 ? "bg-amber-500" : "bg-red-500"
                              }`}
                              style={{ width: `${s.accuracy}%` }}
                            />
                          </div>
                        </div>
                      ))}

                      {/* 실수 액션 패턴 */}
                      {actionErrorPattern.length > 0 && (
                        <div className="mt-2 pt-3 border-t border-slate-800">
                          <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-2">주요 실수 액션</p>
                          <div className="flex flex-wrap gap-2">
                            {actionErrorPattern.map(([action, count]) => (
                              <span key={action} className="text-xs px-2.5 py-1 rounded-full bg-rose-900/30 border border-rose-800/50 text-rose-300 font-medium">
                                {ACTION_KO[action] ?? action} <span className="text-rose-500 font-mono">{count}회</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 최근 실수 목록 */}
                <div className="bg-slate-900/50 rounded-2xl border border-slate-800/80 p-5 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-white text-sm">최근 실수 목록</h3>
                    <span className="text-[10px] text-slate-500">최신 {recentMistakes.length}건</span>
                  </div>
                  {recentMistakes.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-2 py-8">
                      <span className="text-3xl">🎉</span>
                      <p className="text-xs text-slate-400 text-center">최근 실수 기록이 없습니다!<br/>훌륭한 GTO 판단력입니다.</p>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {recentMistakes.map((m, i) => (
                        <div key={m.id ?? i} className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-rose-950/20 border border-rose-900/30 gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-mono font-black text-white bg-slate-800 px-2 py-0.5 rounded shrink-0">{m.hand}</span>
                            <span className="text-xs text-slate-400 shrink-0">{m.position}</span>
                            <span className="text-[10px] font-bold text-slate-600 shrink-0">{SCENARIO_SHORT[m.scenario_type] ?? m.scenario_type}</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs text-rose-300 font-medium">{ACTION_KO[m.chosen_action] ?? m.chosen_action}</span>
                            {m.ev_loss > 0 && (
                              <span className="text-[10px] text-rose-500 font-mono bg-rose-950/40 px-1.5 py-0.5 rounded">-{m.ev_loss}bb</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ④ 포지션 강약점 + 약점 재학습 추천 */}
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="font-black text-white text-lg">약점 자동 재학습 추천</h2>
                <p className="text-xs text-slate-400 mt-0.5">데이터 분석 기반으로 맞춤형 집중 훈련 코스를 제안합니다.</p>
              </div>

              {/* 강약점 카드 */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="bg-emerald-950/20 border border-emerald-900/50 rounded-2xl p-5 flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">🏆</span>
                    <h4 className="font-bold text-emerald-400 text-sm">가장 강력한 포지션</h4>
                  </div>
                  {feedbackAnalysis?.best ? (
                    <div className="flex flex-col gap-1">
                      <p className="text-2xl font-black text-white font-mono">
                        {feedbackAnalysis.best.position}{" "}
                        <span className="text-emerald-400 text-lg">({feedbackAnalysis.best.rate}%)</span>
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        이 포지션에서 레인지를 안정적으로 제어하고 있습니다. 포스트플랍 심화 훈련으로 더욱 완성하세요.
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">포지션별 2회 이상 데이터가 쌓이면 진단이 제공됩니다.</p>
                  )}
                </div>

                <div className="bg-rose-950/20 border border-rose-900/50 rounded-2xl p-5 flex flex-col gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xl">⚠️</span>
                    <h4 className="font-bold text-rose-400 text-sm">집중 훈련이 필요한 포지션</h4>
                  </div>
                  {feedbackAnalysis?.worst ? (
                    <div className="flex flex-col gap-1">
                      <p className="text-2xl font-black text-white font-mono">
                        {feedbackAnalysis.worst.position}{" "}
                        <span className="text-rose-400 text-lg">({feedbackAnalysis.worst.rate}%)</span>
                      </p>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        이 포지션의 GTO 레인지 경계를 다시 점검하세요. 아래 &lsquo;집중 훈련 시작&rsquo;을 눌러 바로 연습할 수 있습니다.
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">포지션별 2회 이상 데이터가 쌓이면 취약점 진단이 제공됩니다.</p>
                  )}
                </div>
              </div>

              {/* 스마트 추천 딥링크 카드 */}
              <div className="grid md:grid-cols-3 gap-4">
                {smartRecommendations.map((rec, i) => (
                  <Link
                    key={i}
                    href={rec.url}
                    className={`flex flex-col gap-3 p-4 rounded-xl border-2 ${rec.colorBorder} ${rec.colorBg} hover:brightness-110 transition-all active:scale-95 group`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-2xl">{rec.icon}</span>
                      <span className={`text-sm font-black ${rec.colorText}`}>{rec.title}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed flex-1">{rec.body}</p>
                    <span className="text-xs font-bold text-emerald-400 group-hover:translate-x-1 transition-transform inline-block">
                      집중 훈련 시작 →
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
