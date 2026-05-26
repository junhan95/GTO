"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { getSessionToken } from "@/lib/session";
import { fetchUserStats, fetchUserResults, UserStatsData } from "@/lib/supabase/db";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  LineChart,
  Line,
  AreaChart,
  Area,
} from "recharts";

// 1. 데모용 모의 데이터 (Mock Data) 정의
const MOCK_STATS: UserStatsData = {
  session_token: "demo_token",
  total_hands: 48,
  optimal_count: 36,
  total_ev_loss: 8.4,
  streak_current: 3,
  streak_best: 11,
  position_stats: {
    UTG: { total: 8, optimal: 5 },
    HJ: { total: 6, optimal: 4 },
    CO: { total: 10, optimal: 8 },
    BTN: { total: 12, optimal: 10 },
    SB: { total: 8, optimal: 6 },
    BB: { total: 4, optimal: 3 },
  },
};

const MOCK_RESULTS = [
  { created_at: "1", ev_loss: 0.8, is_optimal: true },
  { created_at: "2", ev_loss: 0.0, is_optimal: true },
  { created_at: "3", ev_loss: 1.5, is_optimal: false },
  { created_at: "4", ev_loss: 0.0, is_optimal: true },
  { created_at: "5", ev_loss: 0.0, is_optimal: true },
  { created_at: "6", ev_loss: 2.1, is_optimal: false },
  { created_at: "7", ev_loss: 0.4, is_optimal: true },
  { created_at: "8", ev_loss: 0.0, is_optimal: true },
  { created_at: "9", ev_loss: 0.0, is_optimal: true },
  { created_at: "10", ev_loss: 0.0, is_optimal: true },
  { created_at: "11", ev_loss: 1.1, is_optimal: false },
  { created_at: "12", ev_loss: 0.0, is_optimal: true },
  { created_at: "13", ev_loss: 0.0, is_optimal: true },
  { created_at: "14", ev_loss: 0.0, is_optimal: true },
  { created_at: "15", ev_loss: 0.5, is_optimal: true },
  { created_at: "16", ev_loss: 0.0, is_optimal: true },
  { created_at: "17", ev_loss: 2.0, is_optimal: false },
  { created_at: "18", ev_loss: 0.0, is_optimal: true },
];

export default function DashboardPage() {
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [realStats, setRealStats] = useState<UserStatsData | null>(null);
  const [realResults, setRealResults] = useState<any[]>([]);

  // SSR Hydration 에러 방지를 위해 mounted 체크
  useEffect(() => {
    setMounted(true);
  }, []);

  // Supabase 실시간 데이터 로드
  useEffect(() => {
    if (!mounted) return;

    async function loadData() {
      try {
        const token = getSessionToken();
        if (token) {
          const [statsData, resultsData] = await Promise.all([
            fetchUserStats(token),
            fetchUserResults(token, 30),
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

  // 활성화된 데이터 소스 선택
  const activeStats = useMemo(() => {
    if (isDemoMode) return MOCK_STATS;
    return realStats;
  }, [isDemoMode, realStats]);

  const activeResults = useMemo(() => {
    if (isDemoMode) return MOCK_RESULTS;
    return realResults;
  }, [isDemoMode, realResults]);

  // 정확도 계산
  const accuracy = useMemo(() => {
    if (!activeStats || activeStats.total_hands === 0) return 0;
    return Math.round((activeStats.optimal_count / activeStats.total_hands) * 100);
  }, [activeStats]);

  // 포지션별 정확도 데이터 가공 (Recharts용)
  const positionChartData = useMemo(() => {
    if (!activeStats || !activeStats.position_stats) return [];
    const positions = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
    return positions.map((pos) => {
      const stat = activeStats.position_stats[pos] || { total: 0, optimal: 0 };
      const rate = stat.total > 0 ? Math.round((stat.optimal / stat.total) * 100) : 0;
      return {
        name: pos,
        "정확도 (%)": rate,
        "총 플레이 수": stat.total,
      };
    });
  }, [activeStats]);

  // EV 손실 누적 데이터 가공 (Recharts용)
  const evChartData = useMemo(() => {
    let accumulatedEv = 0;
    return activeResults.map((res, index) => {
      accumulatedEv = Number((accumulatedEv + (res.ev_loss || 0)).toFixed(2));
      return {
        hand: `${index + 1}번째`,
        "개별 EV 손실 (bb)": res.ev_loss || 0,
        "누적 EV 손실 (bb)": accumulatedEv,
      };
    });
  }, [activeResults]);

  // 강약점 분석 도출
  const feedbackAnalysis = useMemo(() => {
    if (!activeStats || !activeStats.position_stats) return null;
    const positions = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];
    let bestPos = "";
    let worstPos = "";
    let maxRate = -1;
    let minRate = 101;

    positions.forEach((pos) => {
      const stat = activeStats.position_stats[pos];
      if (stat && stat.total >= 2) {
        const rate = (stat.optimal / stat.total) * 100;
        if (rate > maxRate) {
          maxRate = rate;
          bestPos = pos;
        }
        if (rate < minRate) {
          minRate = rate;
          worstPos = pos;
        }
      }
    });

    return {
      best: bestPos ? { position: bestPos, rate: Math.round(maxRate) } : null,
      worst: worstPos ? { position: worstPos, rate: Math.round(minRate) } : null,
    };
  }, [activeStats]);

  // 로딩 뷰
  if (!mounted || (loading && !isDemoMode)) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 justify-center items-center gap-4">
        <div className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-emerald-500"></div>
        <p className="text-slate-400 text-sm">실시간 포커 데이터를 불러오는 중...</p>
      </div>
    );
  }

  // 실제 데이터도 없고 데모 모드도 아닐 때 -> Empty State 및 데모 모드 제안
  const isEmpty = !realStats || realStats.total_hands === 0;

  return (
    <main className="min-h-screen flex flex-col bg-slate-950 text-slate-100 pb-16">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/" className="text-slate-400 hover:text-white transition-colors text-sm">
              ← 홈
            </Link>
            <span className="text-slate-700">|</span>
            <span className="font-bold text-white text-lg">내 실시간 통계</span>
          </div>

          {/* 데모 모드 스위치 */}
          <div className="flex items-center gap-3 bg-slate-800/80 px-3 py-1.5 rounded-full border border-slate-700/80">
            <span className="text-xs text-slate-300 font-medium">데모 모드</span>
            <button
              onClick={() => {
                setIsDemoMode(!isDemoMode);
                if (isEmpty) {
                  // 데이터가 비었을 때 강제로 로딩 완료처리
                  setLoading(false);
                }
              }}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                isDemoMode ? "bg-emerald-500" : "bg-slate-600"
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  isDemoMode ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-6xl w-full mx-auto px-6 mt-8 flex-1 flex flex-col gap-8">
        {isEmpty && !isDemoMode ? (
          /* 데이터가 없을 때의 Empty State */
          <div className="flex-1 flex items-center justify-center py-20">
            <div className="text-center flex flex-col items-center gap-6 max-w-md p-8 bg-slate-900/40 rounded-3xl border border-slate-800 backdrop-blur-sm">
              <span className="text-6xl animate-bounce">🃏</span>
              <div className="flex flex-col gap-2">
                <h1 className="text-2xl font-black text-white">아직 플레이 기록이 없습니다</h1>
                <p className="text-slate-400 text-sm leading-relaxed">
                  GTO 트레이너에서 첫 번째 핸드를 풀고 연습을 시작해 보세요.
                  실시간으로 정확도와 EV 손실 추이가 분석됩니다.
                </p>
              </div>
              <div className="flex flex-col gap-3 w-full">
                <Link
                  href="/level"
                  className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition-all shadow-lg shadow-emerald-950/60 active:scale-95"
                >
                  지금 첫 학습 시작하기 →
                </Link>
                <button
                  onClick={() => setIsDemoMode(true)}
                  className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl border border-slate-700 transition-all active:scale-95"
                >
                  대시보드 미리보기 (데모 데이터)
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* 실제 통계 대시보드 뷰 */
          <>
            {isDemoMode && (
              <div className="p-3 bg-amber-500/10 border border-amber-500/30 rounded-xl text-center text-sm text-amber-400 font-medium">
                💡 현재 <strong>모의 데모 데이터</strong>가 활성화되어 있습니다. 우측 상단 토글로 실시간 데이터로 전환할 수 있습니다.
              </div>
            )}

            {/* 1. 요약 메트릭스 카드 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                {
                  label: "총 훈련 핸드",
                  value: `${activeStats?.total_hands}개`,
                  color: "text-slate-100",
                  desc: "성공적인 피드백 누적량",
                },
                {
                  label: "GTO 정확도",
                  value: `${accuracy}%`,
                  color: accuracy >= 75 ? "text-emerald-400" : accuracy >= 50 ? "text-amber-400" : "text-red-400",
                  desc: "전체 최적 선택 빈도",
                },
                {
                  label: "총 EV 기댓값 손실",
                  value: `-${activeStats?.total_ev_loss}bb`,
                  color: "text-rose-400 font-mono",
                  desc: "완벽한 전략 대비 에쿼티 누수",
                },
                {
                  label: "최고 연승 (Streak)",
                  value: `${activeStats?.streak_best}회`,
                  color: "text-yellow-400 font-mono",
                  desc: "연속 최적 액션 선택 기록",
                },
              ].map((card, i) => (
                <div
                  key={i}
                  className="p-5 rounded-2xl bg-slate-900/60 border border-slate-800/80 backdrop-blur-sm flex flex-col gap-2 shadow-md shadow-black/10"
                >
                  <span className="text-slate-400 text-xs font-semibold">{card.label}</span>
                  <span className={`text-2xl font-black ${card.color}`}>{card.value}</span>
                  <span className="text-[10px] text-slate-500 leading-tight">{card.desc}</span>
                </div>
              ))}
            </div>

            {/* 2. 메인 시각화 차트 그리드 */}
            <div className="grid md:grid-cols-2 gap-6">
              {/* 포지션별 정확도 차트 */}
              <div className="bg-slate-900/50 rounded-2xl border border-slate-800/80 p-5 shadow-lg flex flex-col gap-4">
                <div>
                  <h3 className="font-bold text-white">포지션별 GTO 정확도</h3>
                  <p className="text-xs text-slate-400 mt-1">포지션별 최적(Optimal) 행동 비율을 백분율로 비교합니다.</p>
                </div>
                <div className="h-64 md:h-72 w-full text-xs">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={positionChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="name" stroke="#64748b" />
                      <YAxis domain={[0, 100]} stroke="#64748b" unit="%" />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                        labelStyle={{ fontWeight: "bold", color: "#f8fafc" }}
                      />
                      <Bar dataKey="정확도 (%)" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={40} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* 누적 EV 손실 추이 차트 */}
              <div className="bg-slate-900/50 rounded-2xl border border-slate-800/80 p-5 shadow-lg flex flex-col gap-4">
                <div>
                  <h3 className="font-bold text-white">EV 손실 누적 추이</h3>
                  <p className="text-xs text-slate-400 mt-1">판단 실수로 누수된 에쿼티(bb)의 총 누적 성장 추이를 나타냅니다.</p>
                </div>
                <div className="h-64 md:h-72 w-full text-xs">
                  {evChartData.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-slate-500">
                      데이터 분석을 위해 2회 이상의 플레이가 필요합니다.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={evChartData} margin={{ top: 10, right: 10, left: -25, bottom: 0 }}>
                        <defs>
                          <linearGradient id="colorEv" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="hand" stroke="#64748b" />
                        <YAxis stroke="#64748b" unit="bb" />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                          labelStyle={{ fontWeight: "bold", color: "#f8fafc" }}
                        />
                        <Area
                          type="monotone"
                          dataKey="누적 EV 손실 (bb)"
                          stroke="#f43f5e"
                          fillOpacity={1}
                          fill="url(#colorEv)"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>

            {/* 3. 인공지능 강점 & 약점 피드백 */}
            <div className="grid md:grid-cols-3 gap-6">
              {/* 강점 포지션 분석 */}
              <div className="md:col-span-1 bg-emerald-950/20 border border-emerald-900/50 rounded-2xl p-5 flex flex-col gap-3 shadow-md shadow-emerald-950/10">
                <div className="flex items-center gap-2">
                  <span className="text-xl">🏆</span>
                  <h4 className="font-bold text-emerald-400 text-sm">가장 강력한 포지션</h4>
                </div>
                {feedbackAnalysis?.best ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-2xl font-black text-white font-mono">
                      {feedbackAnalysis.best.position}{" "}
                      <span className="text-emerald-400 text-lg font-bold">({feedbackAnalysis.best.rate}%)</span>
                    </p>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      해당 포지션에서 포커 테이블의 물리적 이점을 완벽히 제어하고 있습니다.
                      안정적이고 견고한 레인지 범위를 구사하며 에쿼티 누수를 최소화하고 있습니다.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">각 포지션별 2회 이상의 플레이 데이터가 쌓이면 정교한 강점 진단이 제공됩니다.</p>
                )}
              </div>

              {/* 약점 포지션 분석 및 솔루션 */}
              <div className="md:col-span-1 bg-rose-950/20 border border-rose-900/50 rounded-2xl p-5 flex flex-col gap-3 shadow-md shadow-rose-950/10">
                <div className="flex items-center gap-2">
                  <span className="text-xl">⚠️</span>
                  <h4 className="font-bold text-rose-400 text-sm">집중 훈련이 필요한 포지션</h4>
                </div>
                {feedbackAnalysis?.worst ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-2xl font-black text-white font-mono">
                      {feedbackAnalysis.worst.position}{" "}
                      <span className="text-rose-400 text-lg font-bold">({feedbackAnalysis.worst.rate}%)</span>
                    </p>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      얼리 포지션(Early Position)에 가깝거나 블라인드 방어 시, 다소 넓은 레인지의 투기성 핸드로 오픈/레이즈 하는 경향이 관찰됩니다.
                      타이트하게 리포지셔닝하여 리스크를 회피하세요.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">각 포지션별 2회 이상의 플레이 데이터가 쌓이면 정교한 취약점 자가진단이 제공됩니다.</p>
                )}
              </div>

              {/* 훈련 솔루션 추천 */}
              <div className="md:col-span-1 bg-slate-900/60 border border-slate-800/80 rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div className="flex flex-col gap-2">
                  <h4 className="font-bold text-slate-200 text-sm">💡 추천 GTO 학습 솔루션</h4>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    통계 분석에 의거하여 포지션 레인지의 타이트함을 조절할 필요가 있습니다.
                    RFI(Raise First In) 연습을 꾸준히 수행하여 오픈 레인지 감각을 극대화하십시오.
                  </p>
                </div>
                <Link
                  href="/level"
                  className="w-full text-center py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-emerald-950/60 active:scale-95"
                >
                  GTO 훈련 재개하기 →
                </Link>
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
