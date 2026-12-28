import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, TextInput } from "react-native";
import * as SecureStore from "expo-secure-store";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CouponsScreen } from "./src/app/CouponsScreen";
import {
  MAX_COUPON_LEGS, classifyCouponMarket, couponSelectionLabel, evaluateCoupon, isValidMatchResult, parseStoredCoupons, parseStoredResults,
  type CouponLeg, type MatchResult, type MatchResults, type MatchStats, type SavedCoupon,
} from "./src/domain/coupons/coupon-tracker";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";

type Fixture = {
  nesineMatchId: string;
  homeTeam: string;
  awayTeam: string;
  competition: string;
  kickoff: string;
  bothHalvesYesOdds?: number;
};

type FixturesResponse = { fixtures: Fixture[] };
type MainTab = "status" | "predictions" | "coupons" | "archive" | "scan" | "scanCorner";
type BotPick = { market: string; label: string; probability: number; risk?: "guvenli" | "riskli"; note?: string };
type Scenario = { ht: string; ft: string; probability: number; ms: "1" | "0" | "2"; htft: string; total: number; tga: string; tgaId: string; kg: boolean; bothHalvesKg: boolean };
type TeamCounts = { home: number; away: number; total: number };
type PickTable = { ms: string | null; msKg: string | null; htft: string | null; score: string | null; htftScore: string | null; corners: string | null; firstHalfCorners: string | null; cards: string | null; shots: TeamCounts | null; shotsOnTarget: TeamCounts | null; offsides: TeamCounts | null; tga?: string | null; bothHalvesKg?: string | null; odds?: Record<string, { decimalOdds: number; marketId: string; selectionId: string; line?: number; label: string }> };
type BotPicks = {
  table?: PickTable;
  riskTable?: PickTable;
  historyCounts?: { home: number; away: number };
  cornerDiagnostics?: string;
  basis?: "model" | "blend" | "odds" | "prior"; cornersBasis?: "teams" | "prior";
  corners: { safe: BotPick; risky: BotPick; expectedTotal: number } | null; cornersReason?: string;
  cards?: { safe: BotPick; risky: BotPick; expectedTotal: number } | null; shots?: { safe: BotPick; risky: BotPick; expectedTotal: number } | null;
  scenarios: Scenario[];
  topScores?: Array<{ score: string; probability: number }>;
  chances?: { bothHalvesYes: { probability: number; odds: number | null } | null; firstHalfCorner7: { probability: number; odds: number | null } | null };
  confidence: { ms: number; htft: number; tga: number; kg: number; bothHalvesKg: number };
  expectedGoals: { home: number; away: number };
};
type AnalysisResponse = {
  botPicks?: BotPicks;
  statistics: {
    status: string;
    reason?: string;
    matchId?: string;
    diagnostics?: {
      requestedDate: string;
      feedRows: number;
      parsedRows: number;
      sameHomeTeamRows: number;
      sameAwayTeamRows: number;
      sameTeamsEitherOrderRows: number;
      exactHomeAwayRows: number;
      nesineCompetition?: string;
      mackolikCompetition?: string;
      nesineKickoff?: string;
      mackolikKickoff?: string;
      verificationReason?: string;
      kickoffDifferenceMinutes?: number;
    };
    statistics?: Array<{ key: string; value: number; period: string }>;
  };
  expertBots: {
    status: "ready" | "partial" | "blocked";
    goalsAndResult: { status: string; reason: string };
    matchStatistics: { status: string; reason: string };
    teamPerformance: { status: string; reason: string };
    goalProbabilities: { status: string; reason: string; expectedGoals: { home: number; away: number; total: number }; fullTime: { homeWin: number; draw: number; awayWin: number; bttsYes: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number>; goalRanges?: Record<string, number> }; halfTimeFullTime?: Record<string, number> | null; bothHalvesBtts?: Record<string, number> | null };
    marketPredictions: { predictions: Array<{ marketId: string; selectionId: string; line?: number; decimalOdds: number; modelProbability: number; edge: number }> };
    eligibleMarketOutcomes: Array<unknown>;
  };
  context: {
    status: string;
    reason: string;
    evidence: {
      fullTimeGoals: boolean;
      firstHalfGoals: boolean;
      secondHalfGoals: boolean;
      expectedGoals: boolean;
      mackolikMatchStatistics: boolean;
    };
    homeHistory: { status: string; reason: string };
    awayHistory: { status: string; reason: string };
  };
};

const COUPONS_KEY = "tahminsel_coupons_v1";
const RESULTS_KEY = "tahminsel_results_v1";
const MANUAL_PICKS: Array<[string, string]> = [
  ["both-halves-btts", "yes-yes"], ["total-goals-range", "6-plus"],
  ...(["1-1", "1-X", "1-2", "X-1", "X-X", "X-2", "2-1", "2-X", "2-2"] as const).map(id => ["half-time-full-time", id] as [string, string]),
];

const DEFAULT_API_BASE =(process.env.EXPO_PUBLIC_TAHMINSEL_API_URL ?? "https://tahminsel2-api.onrender.com").replace(/\/$/, "");
async function readLocalSecret(key: string): Promise<string | null> {
  if (Platform.OS === "web") return window.localStorage.getItem(key);
  return SecureStore.getItemAsync(key);
}
async function writeLocalSecret(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") { window.localStorage.setItem(key, value); return; }
  await SecureStore.setItemAsync(key, value);
}
async function removeLocalSecret(key: string): Promise<void> {
  if (Platform.OS === "web") { window.localStorage.removeItem(key); return; }
  await SecureStore.deleteItemAsync(key);
}


function localKickoff(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Saat bilgisi geçersiz";
  return new Intl.DateTimeFormat("tr-TR", {
    weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(date);
}

function isUpcomingWithin48Hours(fixture: Fixture, now: number): boolean {
  const kickoff = Date.parse(fixture.kickoff);
  return Number.isFinite(kickoff) && kickoff >= now && kickoff <= now + 48 * 60 * 60 * 1000;
}

/**
 * Render's free plan sleeps when idle; while it wakes, requests get a non-JSON page or a network error.
 * Retry for about a minute so the first tap after a pause still works.
 */
async function fetchApi(input: string, init?: RequestInit, onWaking?: () => void): Promise<Response> {
  const attempts = 14;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      const response = await fetch(input, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if ((response.headers.get("content-type") ?? "").toLowerCase().includes("json")) return response;
    } catch (error) {
      clearTimeout(timer);
      if (controller.signal.aborted) throw new Error("Sunucu 90 saniyede yanıt vermedi. Biraz bekleyip tekrar dene; ilk istek sunucu uyanırken uzun sürebilir.");
      // Network error while the service is waking up: retry.
      void error;
    }
    if (attempt === attempts - 1) break;
    onWaking?.();
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  throw new Error("Sunucu şu an yanıt vermiyor. Ücretsiz sunucu uykudan uyanıyor olabilir; bir dakika sonra yenile.");
}

async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: string; message?: string };
    return body.message ?? body.error ?? "Sunucu isteği başarısız.";
  } catch {
    return "Sunucudan okunabilir yanıt alınamadı.";
  }
}

export default function App() {
  const analysisRequestId = useRef(0);
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [apiBase, setApiBase] = useState(DEFAULT_API_BASE);
  const [apiAddressDraft, setApiAddressDraft] = useState(DEFAULT_API_BASE);
  const [apiAddressSaved, setApiAddressSaved] = useState(Boolean(DEFAULT_API_BASE));
  const [apiHealth, setApiHealth] = useState<"idle" | "checking" | "ok" | "error">("idle");
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState("");
  const [pairing, setPairing] = useState(false);
  const apiHeaders = useMemo(() => ({ Accept: "application/json", ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}) }), [sessionToken]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [stars, setStars] = useState<Fixture[]>([]);
  const [starsReady, setStarsReady] = useState(false);
  const [dayFilter, setDayFilter] = useState<"all" | "today" | "tomorrow" | "stars" | "bh">("all");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Fixture | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [riskMode, setRiskMode] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>("predictions");
  const [coupons, setCoupons] = useState<SavedCoupon[]>([]);
  const [results, setResults] = useState<MatchResults>({});
  const [cart, setCart] = useState<CouponLeg[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualPick, setManualPick] = useState(MANUAL_PICKS[0]!.join("|"));
  const [manualOdds, setManualOdds] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);

  // Saved coupons live only on this device. Saving is switched on only after a clean read,
  // so a failed or corrupt read can never be overwritten with an empty list.
  useEffect(() => {
    void Promise.all([AsyncStorage.getItem(COUPONS_KEY), AsyncStorage.getItem(RESULTS_KEY)])
      .then(([storedCoupons, storedResults]) => {
        setCoupons(parseStoredCoupons(storedCoupons ? JSON.parse(storedCoupons) : []));
        setResults(parseStoredResults(storedResults ? JSON.parse(storedResults) : {}));
        setStorageReady(true);
      })
      .catch(() => setStorageError(true));
  }, []);
  useEffect(() => {
    void AsyncStorage.getItem("tahminsel_stars_v1")
      .then(stored => { const parsed = stored ? JSON.parse(stored) : []; if (Array.isArray(parsed)) setStars(parsed.filter(item => item && typeof item.nesineMatchId === "string")); })
      .catch(() => undefined)
      .finally(() => setStarsReady(true));
  }, []);
  useEffect(() => {
    if (!starsReady) return;
    void AsyncStorage.setItem("tahminsel_stars_v1", JSON.stringify(stars)).catch(() => undefined);
  }, [starsReady, stars]);
  const toggleStar = useCallback((item: Fixture) => {
    setStars(current => current.some(star => star.nesineMatchId === item.nesineMatchId) ? current.filter(star => star.nesineMatchId !== item.nesineMatchId) : [...current, item]);
  }, []);
  useEffect(() => {
    if (!storageReady) return;
    void AsyncStorage.setItem(COUPONS_KEY, JSON.stringify(coupons)).catch(() => setStorageError(true));
    void AsyncStorage.setItem(RESULTS_KEY, JSON.stringify(results)).catch(() => setStorageError(true));
  }, [storageReady, coupons, results]);

  const addToCart = useCallback((leg: CouponLeg) => {
    setCart(current => {
      const others = current.filter(item => item.fixtureId !== leg.fixtureId);
      return others.length >= MAX_COUPON_LEGS ? current : [...others, leg];
    });
  }, []);
  const removeFromCart = useCallback((fixtureId: string) => setCart(current => current.filter(item => item.fixtureId !== fixtureId)), []);
  const saveCoupon = useCallback((coupon: SavedCoupon) => { setCoupons(current => [...current, coupon]); setCart([]); }, []);
  const deleteCoupon = useCallback((id: string) => setCoupons(current => current.filter(item => item.id !== id)), []);
  const setMatchResult = useCallback((fixtureId: string, result: MatchResult | null) => {
    setResults(current => {
      const next = { ...current };
      if (result) next[fixtureId] = result; else delete next[fixtureId];
      return next;
    });
  }, []);
  const refreshResults = useCallback(async (): Promise<string> => {
    const now = Date.now();
    const wanted = new Map<string, CouponLeg>();
    for (const coupon of coupons) {
      if (evaluateCoupon(coupon, results).status !== "pending") continue;
      for (const leg of coupon.legs) {
        const known = results[leg.fixtureId];
        const needsStats = known?.kind === "played" && (!known.stats || (leg.marketClass === "team_offsides" && known.stats.offsidesHome === undefined)) && ["corners_total", "card_points_total", "team_shots", "team_shots_on_target", "team_offsides"].includes(leg.marketClass);
        if ((!known || needsStats) && Date.parse(leg.kickoff) <= now) wanted.set(leg.fixtureId, leg);
      }
    }
    const legs = [...wanted.values()].slice(0, 20);
    if (legs.length === 0) return "Sonucu beklenen, başlamış maç yok.";
    const response = await fetchApi(apiBase + "/api/matches/results", {
      method: "POST",
      headers: { ...apiHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({ fixtures: legs.map(leg => ({
        nesineMatchId: leg.fixtureId, homeTeam: leg.homeTeam, awayTeam: leg.awayTeam,
        competition: leg.competition, kickoff: leg.kickoff,
        wantOffsides: [...coupons.flatMap(c => c.legs)].some(l => l.fixtureId === leg.fixtureId && l.marketClass === "team_offsides"),
      })) }),
    });
    if (!response.ok) throw new Error("results_http_" + response.status);
    const body = await response.json() as { results?: Array<{ nesineMatchId: string; status: string; score?: { homeFullTime: number; awayFullTime: number; homeFirstHalf: number; awayFirstHalf: number }; stats?: MatchStats }> };
    const additions: MatchResults = {};
    for (const item of body.results ?? []) {
      if (item.status !== "played" || !item.score) continue;
      const known = results[item.nesineMatchId];
      if (known && (known.kind !== "played" || !item.stats || (known.stats && !(known.stats.offsidesHome === undefined && item.stats.offsidesHome !== undefined)))) continue;
      const candidate: MatchResult = known?.kind === "played" ? { ...known, stats: known.stats ? { ...known.stats, ...item.stats } : item.stats } : { kind: "played", ...item.score, ...(item.stats ? { stats: item.stats } : {}), source: "mackolik", enteredAt: new Date().toISOString() };
      if (isValidMatchResult(candidate)) additions[item.nesineMatchId] = candidate;
    }
    const applied = Object.keys(additions).length;
    if (applied > 0) setResults(current => ({ ...additions, ...current }));
    return applied > 0 ? applied + " maçın skoru Maçkolik'ten alındı. Yanlışsa skoru elle düzeltebilirsin."
      : "Henüz biten ya da eşleşen maç yok. Skoru elle girebilirsin.";
  }, [coupons, results, apiBase, apiHeaders]);
  const legFor = useCallback((fixture: Fixture, marketId: string, rawSelectionId: string, decimalOdds: number, line?: number, mode?: "safe" | "risk"): CouponLeg | null => {
    const selectionId = line !== undefined && (marketId === "total-corners-over-under" || marketId === "card-points-over-under") ? rawSelectionId + "-" + line : rawSelectionId;
    const marketClass = classifyCouponMarket(marketId, selectionId);
    if (!marketClass || !Number.isFinite(decimalOdds) || decimalOdds <= 1) return null;
    return {
      fixtureId: fixture.nesineMatchId, homeTeam: fixture.homeTeam, awayTeam: fixture.awayTeam,
      competition: fixture.competition, kickoff: fixture.kickoff, marketId, selectionId,
      selectionLabel: couponSelectionLabel(marketId, selectionId), decimalOdds, marketClass, ...(mode ? { mode } : {}),
    };
  }, []);
  const addManualSelection = useCallback(() => {
    if (!selected) return;
    const [marketId, selectionId] = manualPick.split("|") as [string, string];
    const odds = Number(manualOdds.trim().replace(",", "."));
    const leg = legFor(selected, marketId, selectionId, odds);
    if (!leg) { setManualError("Oran 1.00'dan büyük bir sayı olmalı."); return; }
    setManualError(null);
    setManualOdds("");
    addToCart(leg);
  }, [selected, manualPick, manualOdds, legFor, addToCart]);
  const couponCandidates = useMemo(() => {
    if (!selected || !analysis) return [];
    return analysis.expertBots.marketPredictions.predictions.flatMap(prediction => {
      const leg = legFor(selected, prediction.marketId, prediction.selectionId, prediction.decimalOdds);
      return leg ? [{ prediction, leg }] : [];
    });
  }, [selected, analysis, legFor]);

  const apiConfigured = apiBase.length > 0 && Boolean(sessionToken);
  useEffect(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const manifest = document.createElement("link");
      manifest.rel = "manifest";
      manifest.href = "/manifest.json";
      document.head.appendChild(manifest);
      const appleIcon = document.createElement("link");
      appleIcon.rel = "apple-touch-icon";
      appleIcon.href = "/icons/icon.svg";
      document.head.appendChild(appleIcon);
      document.title = "Tahminsel2";
      void navigator.serviceWorker?.register("/sw.js").catch(() => undefined);
    }
    void Promise.all([
      readLocalSecret("tahminsel_session"),
      readLocalSecret("tahminsel_api_base"),
    ]).then(([token, savedBase]) => {
      if (savedBase) {
        const normalized = savedBase.replace(/\/$/, "");
        setApiBase(normalized);
        setApiAddressDraft(normalized);
        setApiAddressSaved(true);
      }
      setSessionToken(token);
    });
  }, []);
  useEffect(() => {
    // Keep the free Render service awake while the app is open.
    if (!apiBase) return;
    const ping = () => { void fetch(apiBase + "/health", { headers: { Accept: "application/json" } }).catch(() => undefined); };
    ping();
    const timer = setInterval(ping, 10 * 60 * 1000);
    return () => clearInterval(timer);
  }, [apiBase]);
  const saveApiAddress = useCallback(async () => {
    const candidate = apiAddressDraft.trim().replace(/\/$/, "");
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error("API adresi https:// ile başlamalı.");
      }
      await writeLocalSecret("tahminsel_api_base", candidate);
      await removeLocalSecret("tahminsel_session");
      setApiBase(candidate);
      setSessionToken(null);
      setApiAddressSaved(true);
      setError(null);
    } catch (cause) {
      setApiAddressSaved(false);
      setError(cause instanceof Error ? cause.message : "Geçerli bir HTTPS API adresi gir.");
    }
  }, [apiAddressDraft]);
  const checkApiHealth = useCallback(async () => {
    const candidate = apiAddressDraft.trim().replace(/\/$/, "");
    setApiHealth("checking");
    setError(null);
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
        throw new Error("API adresi geçerli bir HTTPS adresi olmalı.");
      }
      const response = await fetch(candidate + "/health", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("API sağlık kontrolü başarısız: HTTP " + response.status);
      const payload = await response.json() as { ok?: boolean; service?: string };
      if (payload.ok !== true || payload.service !== "tahminsel2-api") {
        throw new Error("Yanıt Tahminsel2 API sunucusuna ait değil.");
      }
      setApiHealth("ok");
    } catch (cause) {
      setApiHealth("error");
      setError(cause instanceof Error ? cause.message : "API sunucusuna ulaşılamadı.");
    }
  }, [apiAddressDraft]);
  const pairDevice = useCallback(async () => {
    if (!apiBase || pairingCode.trim().length < 24 || pairing) return;
    setPairing(true); setError(null);
    try {
      const response = await fetchApi(apiBase + "/api/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pairingCode.trim() }) });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json() as { token?: string };
      if (!result.token) throw new Error("Oturum anahtarı alınamadı.");
      await writeLocalSecret("tahminsel_session", result.token);
      setSessionToken(result.token); setPairingCode("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Eşleştirme başarısız."); }
    finally { setPairing(false); }
  }, [apiBase, pairingCode, pairing]);
  const loadFixtures = useCallback(async (pull = false) => {
    if (!apiConfigured) {
      setError("Önce Tahminsel2 API adresini kaydet ve cihazı eşleştir.");
      return;
    }
    pull ? setRefreshing(true) : setLoading(true);
    setError(null);
    try {
      const response = await fetchApi(apiBase + "/api/fixtures?windowHours=48", {
        credentials: "include",
        headers: apiHeaders,
      }, () => setError("Sunucu uyanıyor, birkaç saniye bekle…"));
      setError(null);
      if (!response.ok) throw new Error(await readError(response));
      const payload = await response.json() as FixturesResponse;
      if (!Array.isArray(payload.fixtures)) throw new Error("Fikstür servisi geçersiz yanıt döndürdü.");
      const now = Date.now();
      const valid = payload.fixtures.filter(item =>
        item && typeof item.nesineMatchId === "string" &&
        typeof item.homeTeam === "string" && typeof item.awayTeam === "string" &&
        typeof item.competition === "string" && typeof item.kickoff === "string" &&
        item.homeTeam.trim() !== "" && item.awayTeam.trim() !== "" &&
        item.homeTeam.trim() !== item.awayTeam.trim() &&
        isUpcomingWithin48Hours(item, now),
      );
      valid.sort((a, b) => Date.parse(a.kickoff) - Date.parse(b.kickoff));
      setFixtures(valid);
      setUpdatedAt(new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(new Date()));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Fikstürler yüklenemedi.");
      if (!pull) setFixtures([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [apiConfigured, apiBase, apiHeaders]);

  useEffect(() => { if (apiConfigured) void loadFixtures(); }, [loadFixtures, apiConfigured]);

  // Finished analyses and scan results are kept on the device, so leaving a screen never throws them away.
  const [analysisCache, setAnalysisCache] = useState<Record<string, { at: number; kickoff: string; body: AnalysisResponse }>>({});
  const [cacheReady, setCacheReady] = useState(false);
  useEffect(() => {
    void AsyncStorage.getItem("tahminsel_analyses_v1")
      .then(stored => { const parsed = stored ? JSON.parse(stored) : {}; if (parsed && typeof parsed === "object") setAnalysisCache(parsed); })
      .catch(() => undefined)
      .finally(() => setCacheReady(true));
  }, []);
  useEffect(() => {
    if (!cacheReady) return;
    const keep = Object.entries(analysisCache)
      .filter(([, entry]) => Date.now() - entry.at < 3 * 86_400_000 && Date.parse(entry.kickoff) > Date.now() - 6 * 3_600_000)
      .sort((a, b) => b[1].at - a[1].at).slice(0, 30);
    void AsyncStorage.setItem("tahminsel_analyses_v1", JSON.stringify(Object.fromEntries(keep))).catch(() => undefined);
  }, [cacheReady, analysisCache]);

  const selectFixture = useCallback(async (fixture: Fixture, force = false) => {
    if (!apiConfigured) return;
    // A newer tap always wins; answers of older taps are ignored when they arrive.
    const requestId = ++analysisRequestId.current;
    setSelected(fixture);
    setError(null);
    const cached = analysisCache[fixture.nesineMatchId];
    if (cached && !force) { setAnalysis(cached.body); setAnalysing(false); return; }
    setAnalysis(null);
    setAnalysing(true);
    try {
      const response = await fetchApi(apiBase + "/api/matches/analyze-selected", {
        method: "POST",
        credentials: "include",
        headers: { ...apiHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ fixture }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const body = await response.json() as AnalysisResponse;
      setAnalysisCache(current => ({ ...current, [fixture.nesineMatchId]: { at: Date.now(), kickoff: fixture.kickoff, body } }));
      if (requestId === analysisRequestId.current) setAnalysis(body);
    } catch (cause) {
      if (requestId === analysisRequestId.current) setError(cause instanceof Error ? cause.message : "Maç analizi alınamadı.");
    } finally {
      if (requestId === analysisRequestId.current) setAnalysing(false);
    }
  }, [apiConfigured, apiBase, apiHeaders, analysisCache]);

  type ScanHit = { fixture: Fixture; bothHalves: { p: number; odds: number | null } | null; corner7: { p: number; odds: number | null } | null; picked: string[] };
  const [scanScope, setScanScope] = useState<"today" | "tomorrow" | "all">("today");
  const [scanRun, setScanRun] = useState<{ running: boolean; done: number; total: number; failed: number }>({ running: false, done: 0, total: 0, failed: 0 });
  const [scanHits, setScanHits] = useState<ScanHit[]>([]);
  const scanStop = useRef(false);
  const [scanReady, setScanReady] = useState(false);
  useEffect(() => {
    void AsyncStorage.getItem("tahminsel_scan_v2")
      .then(stored => { const parsed = stored ? JSON.parse(stored) : []; if (Array.isArray(parsed)) setScanHits(parsed.filter((hit: ScanHit) => Date.parse(hit?.fixture?.kickoff) > Date.now() - 3 * 3_600_000)); })
      .catch(() => undefined)
      .finally(() => setScanReady(true));
  }, []);
  useEffect(() => {
    if (!scanReady) return;
    void AsyncStorage.setItem("tahminsel_scan_v2", JSON.stringify(scanHits)).catch(() => undefined);
  }, [scanReady, scanHits]);
  const startScan = useCallback(async () => {
    if (!apiConfigured || scanRun.running) return;
    const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
    const today = dayKey(new Date().toISOString());
    const tomorrow = dayKey(new Date(Date.now() + 86_400_000).toISOString());
    const queue = fixtures.filter(item => Date.parse(item.kickoff) > Date.now() && (scanScope === "all" || dayKey(item.kickoff) === (scanScope === "today" ? today : tomorrow)));
    scanStop.current = false;
    setScanHits([]);
    setScanRun({ running: true, done: 0, total: queue.length, failed: 0 });
    let index = 0, done = 0, failed = 0;
    const worker = async () => {
      while (!scanStop.current) {
        const fixture = queue[index++];
        if (!fixture) return;
        try {
          let body: AnalysisResponse | undefined = analysisCache[fixture.nesineMatchId]?.body;
          if (body && !body.botPicks?.chances) body = undefined;
          if (!body) {
            const response = await fetchApi(apiBase + "/api/matches/analyze-selected", {
              method: "POST", credentials: "include",
              headers: { ...apiHeaders, "Content-Type": "application/json" },
              body: JSON.stringify({ fixture }),
            });
            if (!response.ok) throw new Error("analysis_failed");
            body = await response.json() as AnalysisResponse;
            const saved = body;
            setAnalysisCache(current => ({ ...current, [fixture.nesineMatchId]: { at: Date.now(), kickoff: fixture.kickoff, body: saved } }));
          }
          const picks = body.botPicks;
          const chances = picks && picks.basis !== "prior" ? picks.chances : undefined;
          if (chances && (chances.bothHalvesYes || chances.firstHalfCorner7)) {
            const picked: string[] = [];
            if (picks!.table?.bothHalvesKg === "Evet/Evet" || picks!.riskTable?.bothHalvesKg === "Evet/Evet") picked.push("bothHalves");
            if (picks!.table?.firstHalfCorners === "7+" || picks!.riskTable?.firstHalfCorners === "7+") picked.push("corner7");
            const hit: ScanHit = {
              fixture, picked,
              bothHalves: chances.bothHalvesYes ? { p: chances.bothHalvesYes.probability, odds: chances.bothHalvesYes.odds } : null,
              corner7: chances.firstHalfCorner7 ? { p: chances.firstHalfCorner7.probability, odds: chances.firstHalfCorner7.odds } : null,
            };
            setScanHits(current => [...current.filter(item => item.fixture.nesineMatchId !== fixture.nesineMatchId), hit]);
          }
        } catch { failed++; }
        done++;
        setScanRun({ running: true, done, total: queue.length, failed });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setScanRun({ running: false, done, total: queue.length, failed });
  }, [apiConfigured, apiBase, apiHeaders, fixtures, scanScope, scanRun.running, analysisCache]);

  const selectedKickoff = useMemo(
    () => selected ? localKickoff(selected.kickoff) : "",
    [selected],
  );

  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const medium = width >= 620 && width < 900;
  const groupedFixtures = useMemo(() => {
    const groups = new Map<string, Fixture[]>();
    const fold = (t: string) => t.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const query = fold(search.trim());
    const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date(iso));
    const today = dayKey(new Date().toISOString());
    const tomorrow = dayKey(new Date(Date.now() + 86_400_000).toISOString());
    const nowMs = Date.now();
    const source = dayFilter === "stars"
      ? stars.map(star => fixtures.find(item => item.nesineMatchId === star.nesineMatchId) ?? star).filter(item => Date.parse(item.kickoff) > nowMs - 3 * 3_600_000)
      : dayFilter === "bh" ? fixtures.filter(item => typeof item.bothHalvesYesOdds === "number") : fixtures;
    source.filter(item =>
      (dayFilter === "all" || dayFilter === "stars" || dayFilter === "bh" || dayKey(item.kickoff) === (dayFilter === "today" ? today : tomorrow)) &&
      (!query || fold(item.homeTeam + " " + item.awayTeam + " " + item.competition).includes(query)),
    ).forEach(item => groups.set(item.competition, [...(groups.get(item.competition) ?? []), item]));
    return Array.from(groups.entries());
  }, [fixtures, search, dayFilter, stars]);
  const stats = analysis?.statistics.statistics ?? [];
  const menu = ([["predictions", "Maçlar", "▦"], ["status", "Sistem", "⚙"], ["scan", "Evet/Evet", "◎"], ["scanCorner", "İY Korner 7+", "◉"], ["coupons", "Kuponlar", "▤"], ["archive", "Veri Havuzu", "▥"]] as const);
  const logo = <View style={styles.brandRow}><View style={styles.logoMark}><Text style={styles.logoBall}>⬡</Text><Text style={styles.logoDot}>●</Text></View>{width >= 700 ? <View><Text style={styles.brand}>TAHMİNSEL</Text><Text style={styles.subtitle}>Football Intelligence</Text></View> : null}</View>;
  const analysisPanel = (
    <View style={styles.panel}>
      <View style={styles.panelHeadingRow}><View><Text style={styles.panelTitle}>Maç Analizi</Text><Text style={styles.muted}>{selected ? selected.competition+" · "+selectedKickoff : "Analiz etmek için bir maç seç."}</Text></View>{selected ? <Pressable onPress={() => {setSelected(null);setAnalysis(null);}} style={styles.iconButton}><Text style={styles.iconButtonText}>×</Text></Pressable> : null}</View>
      {selected ? <>
        <View style={styles.fixtureHero}><Text style={styles.heroTeam}>{selected.homeTeam}</Text><Text style={styles.heroVs}>VS</Text><Text style={styles.heroTeam}>{selected.awayTeam}</Text></View>
        {analysing ? <View style={styles.center}><ActivityIndicator color="#20e58b" size="large"/><Text style={styles.muted}>Maç kimliği doğrulanıyor, istatistikler aranıyor…</Text></View> : analysis ? <>
          {selected && analysisCache[selected.nesineMatchId] ? <Pressable onPress={() => void selectFixture(selected, true)}><Text style={styles.small}>Kayıtlı analiz: {new Date(analysisCache[selected.nesineMatchId]!.at).toLocaleString("tr-TR", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" })} · Yeniden analiz et ↻</Text></Pressable> : null}
          <View style={styles.insight}><Text style={styles.insightTitle}>ⓘ  Tahminsel'in Maç Yorumu</Text><Text style={styles.muted}>{analysis.context.reason}</Text></View>
          {(() => {
            const picks = analysis.botPicks;
            const t = riskMode && picks?.riskTable ? picks.riskTable : picks?.table;
            const home = selected?.homeTeam ?? "Ev", away = selected?.awayTeam ?? "Deplasman";
            const counts = (c: TeamCounts | null | undefined) => (c ? home + ": " + c.home + "   " + away + ": " + c.away + "   Toplam: " + c.total : null);
            const rows: Array<[string, string | null | undefined, string, string | null]> = t ? [
              ["Ms", t.ms, "", "ms"],
              ["Ms + Kg", t.msKg, "", "msKg"],
              ["İy/Ms", t.htft, "", "htft"],
              ["Skor", t.score, "", "score"],
              ["İy/Ms Skor", t.htftScore, "", "htftScore"],
              ["1.Y / 2.Y KG", t.bothHalvesKg, "", "bothHalvesKg"],
              ["TGA (gol aralığı)", t.tga, "", "tga"],
              ["Korner", t.corners, "Korner verisi alınamadı", "corners"],
              ["İlk yarı korner", t.firstHalfCorners, "Korner verisi alınamadı", "firstHalfCorners"],
              ["Kart puanı (sarı 1, kırmızı 2)", t.cards, "Kart verisi alınamadı", "cards"],
              ["Şut", counts(t.shots), "Şut verisi alınamadı", "shots*"],
              ["İsabetli şut", counts(t.shotsOnTarget), "İsabetli şut verisi alınamadı", "sot*"],
              ["Ofsayt", counts(t.offsides), "Ofsayt verisi bu kaynakta yok", "off*"],
            ] : [];
            const renderRow = ([market, value, missing, key]: [string, string | null | undefined, string, string | null]) => {
              const multi = key?.endsWith("*") ? key.slice(0, -1) : null;
              const multiPrices = multi ? (["Home", "Away", "Total"] as const).flatMap(k => { const p = t?.odds?.[multi + k]; return p ? [p] : []; }) : [];
              const price = key && !multi ? t?.odds?.[key] : undefined;
              const mode = riskMode ? "risk" : "safe";
              const leg = price && selected ? legFor(selected, price.marketId, price.selectionId, price.decimalOdds, price.line, mode) : null;
              return (
                <View key={market} style={styles.botPickRow}>
                  <Text style={styles.botPickMarket}>{market}</Text>
                  <Text style={value ? styles.botPickValue : styles.muted}>{value ?? missing}</Text>
                  {value && price ? <Text style={styles.small}>Nesine oranı: {price.decimalOdds.toFixed(2)}</Text> : null}
                  {value && multi ? (multiPrices.length
                    ? multiPrices.map(p => { const l = selected ? legFor(selected, p.marketId, p.selectionId, p.decimalOdds, p.line, mode) : null; return (<View key={p.label}><Text style={styles.small}>Nesine seçeneği: {p.label} → {p.decimalOdds.toFixed(2)}</Text>{l ? <Pressable onPress={() => addToCart(l)} style={styles.cartButton}><Text style={styles.cartButtonText}>KUPONA EKLE</Text></Pressable> : null}</View>); })
                    : <Text style={styles.small}>Bu maçta Nesine oranı yok</Text>) : null}
                  {value && !price && !multi ? <Text style={styles.small}>{key ? "Bu maçta Nesine oranı yok" : "Nesine'de bu market yok"}</Text> : null}
                  {leg ? <Pressable onPress={() => addToCart(leg)} style={styles.cartButton}><Text style={styles.cartButtonText}>KUPONA EKLE</Text></Pressable>
                    : value && price ? <Text style={styles.small}>Kupon sonucu için bu market henüz desteklenmiyor.</Text> : null}
                </View>
              );
            };
            const topScores = picks?.topScores ?? [];
            const scoreList = topScores.length ? (
              <View style={styles.botPickRow}>
                <Text style={styles.botPickMarket}>En olası skorlar</Text>
                <Text style={styles.botPickValue}>{topScores.map(item => item.score + " (%" + (item.probability * 100).toFixed(1).replace(".", ",") + ")").join("  ·  ")}</Text>
                <Text style={styles.small}>Model olasılığı; skorlar birbirine yakınsa tek skora güvenme.</Text>
              </View>
            ) : null;
            return (
              <View style={styles.botPicksCard}>
                <Text style={styles.botPicksTitle}>★ Botun Seçimleri</Text>
                <View style={{flexDirection:"row",gap:8}}>
                  <Pressable onPress={() => setRiskMode(false)} style={[styles.cartButton,{opacity:riskMode?0.5:1}]}><Text style={styles.cartButtonText}>GÜVENLİ</Text></Pressable>
                  <Pressable onPress={() => setRiskMode(true)} style={[styles.cartButton,{opacity:riskMode?1:0.5}]}><Text style={styles.cartButtonText}>RİSKLİ</Text></Pressable>
                </View>
                {riskMode ? <Text style={styles.small}>Riskli mod: her satırda olasılık × Nesine oranı en yüksek seçenek seçilir; çok düşük olasılıklı seçenekler elenir.</Text> : null}
                <Text style={styles.botPickMarket}>{home.toUpperCase()} - {away.toUpperCase()}</Text>
                <Text style={styles.small}>Botlar yalnızca takım istatistiklerine bakar; Nesine oranı sadece seçimin fiyatını göstermek için kullanılır.</Text>
                {picks?.historyCounts ? <Text style={styles.small}>Okunan geçmiş maç: {home} {picks.historyCounts.home} · {away} {picks.historyCounts.away}</Text> : null}
                {t && picks?.basis !== "prior" ? <>{rows.map(renderRow)}{scoreList}</> : null}
                {t && picks?.basis === "prior" ? <>
                  <Text style={styles.muted}>Gol marketleri için yeterli veri yok (takım geçmişi bulunamadı). Oranlardan skor türetmiyorum, uydurma skor üretmiyorum.</Text>
                  {rows.filter(r => ["Korner", "İlk yarı korner", "Kart puanı (sarı 1, kırmızı 2)", "Şut", "İsabetli şut", "Ofsayt"].includes(r[0])).map(renderRow)}
                </> : null}
                {!t ? <Text style={styles.muted}>Seçimler üretilemedi.</Text> : null}
                {picks && !t?.corners ? <Text style={styles.small}>{picks.cornersReason} [{picks.cornerDiagnostics}]</Text> : null}
                <Text style={styles.small}>Bunlar modelin tahminleridir, kazanç garantisi değildir. Gerçek başarıyı Kuponlar sekmesi ölçer.</Text>
              </View>
            );
          })()}
          <View style={styles.twoCards}>
            <View style={styles.innerCard}><Text style={styles.innerTitle}>Botun Tercihleri</Text>
              {([
                ["Gol ve maç sonucu",analysis.expertBots.goalsAndResult],
                ["Maç istatistikleri",analysis.expertBots.matchStatistics],
                ["Takım performansı",analysis.expertBots.teamPerformance],
              ] as const).map(([label,bot])=><View key={String(label)} style={styles.botRow}><Text style={styles.botName}>{String(label)}</Text><Text style={bot.status==="ready"?styles.good:styles.unavailable}>{bot.status==="ready"?"HAZIR":bot.status==="partial"?"KISMİ":"VERİ BEKLİYOR"}</Text><Text style={styles.small}>{bot.reason}</Text></View>)}
            </View>
            <View style={styles.innerCard}><Text style={styles.innerTitle}>Maç Verileri (Özet)</Text>
              <Text style={styles.muted}>Beklenen gol: {analysis.expertBots.goalProbabilities.expectedGoals.total.toFixed(2)}</Text>
              <Text style={styles.muted}>Doğrulanmış market: {analysis.expertBots.eligibleMarketOutcomes.length}</Text>
              <Text style={styles.muted}>Üretilen tahmin: {analysis.expertBots.marketPredictions.predictions.length}</Text>
              {stats.map(stat=><View key={stat.period+stat.key} style={styles.statusRow}><Text style={styles.muted}>{stat.key}</Text><Text style={styles.value}>{stat.value}</Text></View>)}
            </View>
          </View>
          <View style={styles.statusStrip}><Text style={styles.small}>Maçkolik: {analysis.statistics.status.toUpperCase()} · Maç ID: {analysis.statistics.matchId ?? "Doğrulanmadı"}</Text><Text style={styles.small}>Veri durumu: {analysis.context.status.toUpperCase()}</Text></View>
          <View style={styles.innerCard}>
            <Text style={styles.innerTitle}>Kupona Eklenebilir Seçimler</Text>
            {couponCandidates.length ? couponCandidates.map(({ prediction, leg }) => {
              const inCart = cart.some(item => item.fixtureId === leg.fixtureId && item.marketId === leg.marketId && item.selectionId === leg.selectionId);
              return (
                <View key={leg.marketId + leg.selectionId} style={styles.botRow}>
                  <Text style={styles.botName}>{leg.selectionLabel} · oran {leg.decimalOdds.toFixed(2)}</Text>
                  <Text style={styles.small}>Model olasılığı %{Math.round(prediction.modelProbability * 100)} · oranın ima ettiği %{Math.round(100 / leg.decimalOdds)}</Text>
                  <Pressable onPress={() => addToCart(leg)} style={styles.cartButton}><Text style={styles.cartButtonText}>{inCart ? "SEPETTE ✓" : "SEPETE EKLE"}</Text></Pressable>
                </View>
              );
            }) : <Text style={styles.muted}>Bu maç için analizi hazır, kuponda kullanılabilen seçim yok. Analiz geçmiş maç verisi ister; veri yoksa aşağıdan oranı kendin girebilirsin.</Text>}
            <Pressable onPress={() => setShowManual(v => !v)} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>{showManual ? "ORAN GİRİŞİNİ GİZLE" : "İSTERSEN ORAN GİREREK KUPONA EKLE"}</Text></Pressable>
            {showManual ? <>
            <View style={styles.manualChips}>
              {MANUAL_PICKS.map(([marketId, selectionId]) => {
                const key = marketId + "|" + selectionId;
                return (
                  <Pressable key={key} onPress={() => setManualPick(key)} style={[styles.manualChip, manualPick === key && styles.manualChipActive]}>
                    <Text style={manualPick === key ? styles.manualChipTextActive : styles.manualChipText}>{couponSelectionLabel(marketId, selectionId)}</Text>
                  </Pressable>
                );
              })}
            </View>
            {(() => {
              const [marketId, selectionId] = manualPick.split("|") as [string, string];
              const model = analysis.expertBots.goalProbabilities;
              const probability = model.status === "blocked" ? undefined :
                marketId === "both-halves-btts" ? model.bothHalvesBtts?.[selectionId] :
                marketId === "half-time-full-time" ? model.halfTimeFullTime?.[selectionId] :
                marketId === "total-goals-range" ? model.fullTime.goalRanges?.[selectionId] : undefined;
              if (typeof probability !== "number" || !(probability > 0)) {
                return <Text style={styles.muted}>Bu seçim için model tahmini yok (geçmiş maç verisi yetersiz).</Text>;
              }
              const fair = 1 / probability;
              const entered = Number(manualOdds.replace(",", "."));
              const edge = Number.isFinite(entered) && entered > 1 ? entered * probability - 1 : null;
              return (
                <View>
                  <Text style={styles.value}>Modelin tahmini: %{(probability * 100).toFixed(1)} · adil oran {fair.toFixed(2)}</Text>
                  {edge !== null ? (
                    <Text style={edge > 0 ? styles.good : styles.unavailable}>
                      {edge > 0 ? "Girdiğin oran modele göre değerli (+%" + (edge * 100).toFixed(0) + ")" : "Girdiğin oran modele göre değersiz (%" + (edge * 100).toFixed(0) + ")"}
                    </Text>
                  ) : <Text style={styles.muted}>Nesine'de gördüğün oranı yaz, modelle karşılaştırayım.</Text>}
                </View>
              );
            })()}
            <TextInput value={manualOdds} onChangeText={setManualOdds} keyboardType="decimal-pad" placeholder="Oran (örn. 2.40)" placeholderTextColor="#61796b" style={styles.pairInput} />
            {manualError ? <Text style={styles.error}>{manualError}</Text> : null}
            <Pressable onPress={addManualSelection} style={styles.cartButton}><Text style={styles.cartButtonText}>SEPETE EKLE</Text></Pressable>
            </> : null}
            {cart.length ? (
              <Pressable onPress={() => setActiveTab("coupons")} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>SEPETİ AÇ ({cart.length} SEÇİM)</Text>
              </Pressable>
            ) : null}
          </View>
          <Text style={styles.panelSubTitle}>KANIT DURUMU</Text>
          {Object.entries(analysis.context.evidence).map(([key,value])=><View key={key} style={styles.statusRow}><Text style={styles.muted}>{({fullTimeGoals:"Maç gol verisi",firstHalfGoals:"İlk yarı gol verisi",secondHalfGoals:"İkinci yarı gol verisi",expectedGoals:"xG verisi",mackolikMatchStatistics:"Maçkolik istatistikleri"} as Record<string,string>)[key] ?? key}</Text><Text style={Boolean(value)?styles.good:styles.unavailable}>{Boolean(value)?"MEVCUT":"YOK"}</Text></View>)}
        </> : <View style={styles.empty}><Text style={styles.emptyTitle}>Analiz hazır</Text><Text style={styles.muted}>Seçilen maçın analizini görmek için bekleyin.</Text></View>}
      </> : <View style={styles.empty}><Text style={styles.emptyTitle}>Henüz maç seçilmedi</Text><Text style={styles.muted}>Soldaki maç listesinden “Analiz Et” seçeneğine dokun.</Text></View>}
    </View>
  );
  const matchList = (
    <View style={styles.panel}>
      <View style={styles.panelHeadingRow}><View><Text style={styles.panelTitle}>Maçlar</Text><Text style={styles.muted}>Bahis seçeneği bulunan tüm maçlar.</Text></View><Pressable onPress={() => void loadFixtures(true)} disabled={refreshing} style={styles.iconButton}>{refreshing ? <ActivityIndicator color="#20e58b" /> : <Text style={styles.iconButtonText}>↻</Text>}</Pressable></View>
      {updatedAt ? <Text style={styles.small}>Son güncelleme: {updatedAt}{refreshing ? " · yenileniyor…" : ""}</Text> : null}
      <TextInput value={search} onChangeText={setSearch} placeholder="Takım veya lig ara…" placeholderTextColor="#61796b" style={styles.pairInput} />
      <View style={styles.filterRow}>{([["all", "Tümü (48 saat)"], ["today", "Bugün"], ["tomorrow", "Yarın"], ["stars", "★ Takip (" + stars.length + ")"], ["bh", "1Y/2Y KG (" + fixtures.filter(item => typeof item.bothHalvesYesOdds === "number").length + ")"]] as const).map(([key, label]) => <Pressable key={key} onPress={() => setDayFilter(key)}><Text style={dayFilter === key ? styles.filterActive : styles.filter}>{label}</Text></Pressable>)}</View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <View style={styles.center}><ActivityIndicator color="#20e58b" size="large" /></View> : groupedFixtures.length ? groupedFixtures.map(([league, rows]) => (
        <View key={league} style={styles.leagueGroup}>
          <View style={styles.leagueHeader}><Text style={styles.leagueChevron}>⌄</Text><Text style={styles.league}>{league}</Text><Text style={styles.leagueCount}>({rows.length})</Text></View>
          {rows.map(item => <React.Fragment key={item.nesineMatchId}><Pressable onPress={() => void selectFixture(item)} style={[styles.fixtureRow, selected?.nesineMatchId===item.nesineMatchId && styles.fixtureSelected]}>
            <Pressable onPress={() => toggleStar(item)} hitSlop={8}><Text style={{ fontSize: 22, color: stars.some(star => star.nesineMatchId === item.nesineMatchId) ? "#f5c542" : "#4b6a58" }}>{stars.some(star => star.nesineMatchId === item.nesineMatchId) ? "★" : "☆"}</Text></Pressable>
            <Text style={styles.fixtureTime}>{new Intl.DateTimeFormat("tr-TR",{hour:"2-digit",minute:"2-digit"}).format(new Date(item.kickoff))}</Text>
            <View style={styles.fixtureTeams}><Text style={styles.fixtureTeam}>{item.homeTeam}</Text><Text style={styles.fixtureTeam}>{item.awayTeam}</Text>{typeof item.bothHalvesYesOdds === "number" ? <Text style={styles.small}>1Y/2Y KG Evet/Evet: {item.bothHalvesYesOdds.toFixed(2)}</Text> : null}</View>
            <Text style={styles.analyzeButton}>{selected?.nesineMatchId===item.nesineMatchId && analysing ? "Analiz…" : "Analiz Et  ›"}</Text>
          </Pressable>{!wide && selected?.nesineMatchId === item.nesineMatchId ? analysisPanel : null}</React.Fragment>)}
        </View>
      )) : <View style={styles.empty}><Text style={styles.emptyTitle}>Fikstür bekleniyor</Text><Text style={styles.muted}>Doğrulanmış Nesine maçları burada, başlama saatine göre listelenir.</Text></View>}
    </View>
  );
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={[styles.appShell, wide ? styles.shellWide : null]}>
        <View style={[styles.sidebar, medium ? styles.sidebarMedium : null, !wide && !medium ? styles.sidebarCompact : null]}>
          {logo}
          <View style={[styles.menuList, !wide && !medium ? styles.menuListCompact : null]}>
            {menu.map(([tab, label, glyph]) => (
              <Pressable key={tab} onPress={() => { setActiveTab(tab);  }} style={[styles.menuItem, !wide && !medium ? styles.menuItemCompact : null, activeTab === tab && styles.menuItemActive]}>
                <Text style={styles.menuIcon}>{glyph}</Text>
                {wide || medium ? <Text style={[styles.menuText, activeTab === tab && styles.menuTextActive]}>{label}</Text> : <Text style={[styles.menuTextCompact, activeTab === tab && styles.menuTextActive]} numberOfLines={1}>{({ predictions: "Maçlar", status: "Sistem", scan: "Evet/Evet", scanCorner: "İY K7+", coupons: "Kupon", archive: "Havuz" } as Record<string, string>)[tab] ?? label}</Text>}
              </Pressable>
            ))}
          </View>
          <View style={styles.sidebarBottom}>
            <View style={styles.activeDot} />
            {wide || medium ? <Text style={styles.sidebarStatus}>Sistem hazır</Text> : null}
            <Text style={styles.version}>TAHMİNSEL · 1.0</Text>
          </View>
        </View>
        <ScrollView style={styles.mainScroll} contentContainerStyle={styles.mainContent}>
          <View style={styles.panelHeadingRow}>
            <View>
              <Text style={styles.pageTitle}>{activeTab === "predictions" ? "Futbol Analiz Terminali" : activeTab === "status" ? "Sistem Durumu" : activeTab === "coupons" ? "Kuponlarım" : activeTab === "scan" ? "Evet/Evet Önerileri" : activeTab === "scanCorner" ? "İlk Yarı Korner 7+ Önerileri" : "Veri Havuzu"}</Text>
              <Text style={styles.muted}>TAHMİNSEL  /  KANITA DAYALI FUTBOL ANALİZİ</Text>
            </View>
            <View style={styles.livePill}><View style={styles.dot} /><Text style={styles.liveText}>48 SAAT</Text></View>
          </View>
          {!sessionToken && activeTab !== "coupons" ? (
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>SUNUCU BAĞLANTISI</Text>
              <Text style={styles.muted}>Tahminsel2 API adresini kaydet ve cihazı eşleştir.</Text>
              <TextInput value={apiAddressDraft} onChangeText={value => { setApiAddressDraft(value); setApiAddressSaved(false); }} placeholder="https://tahminsel2-api.onrender.com" placeholderTextColor="#61796b" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.pairInput} />
              <Pressable onPress={() => void checkApiHealth()} disabled={apiHealth === "checking"} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{apiHealth === "checking" ? "KONTROL EDİLİYOR…" : "API BAĞLANTISINI TEST ET"}</Text></Pressable>
              {apiHealth === "ok" ? <Text style={styles.good}>API BAĞLANTISI BAŞARILI</Text> : null}
              <Pressable onPress={() => void saveApiAddress()} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>API ADRESİNİ KAYDET</Text></Pressable>
              <Text style={[styles.panelTitle, {marginTop:20}]}>CİHAZ GÜVENLİ EŞLEŞTİRME</Text>
              <TextInput value={pairingCode} onChangeText={setPairingCode} placeholder="Eşleştirme kodu" placeholderTextColor="#61796b" autoCapitalize="none" secureTextEntry style={styles.pairInput} />
              <Pressable onPress={() => void pairDevice()} disabled={pairing || pairingCode.trim().length < 24 || !apiAddressSaved} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{pairing ? "EŞLEŞTİRİLİYOR…" : "CİHAZI EŞLEŞTİR"}</Text></Pressable>
              {error ? <Text style={styles.error}>{error}</Text> : null}
            </View>
          ) : activeTab === "predictions" ? (
            <View style={[styles.dashboardGrid, wide ? styles.dashboardWide : null]}>
              <View style={styles.matchesColumn}>{matchList}</View>
              {wide ? <View style={styles.analysisColumn}>{analysisPanel}</View> : null}
            </View>
          ) : activeTab === "scan" || activeTab === "scanCorner" ? (() => {
            const key = activeTab === "scan" ? "bothHalves" : "corner7";
            const title = activeTab === "scan" ? "1.Y / 2.Y KG: Evet/Evet" : "İlk yarı korner: 7+";
            const ranked = scanHits
              .flatMap(hit => { const entry = hit[key]; return entry ? [{ hit, p: entry.p, odds: entry.odds }] : []; })
              .sort((x, y) => y.p - x.p).slice(0, 10);
            return (
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>{title.toUpperCase()}</Text>
              <Text style={styles.muted}>Taranan maçlar arasında modelin bu seçeneğe en yüksek ihtimal verdiği ilk 10 maç. “Değerli” = model ihtimali × Nesine oranı 1’in üzerinde. Bot kendi tercihi olarak seçtiyse “Bot önerdi” yazar.</Text>
              <View style={styles.filterRow}>{([["today", "Bugün"], ["tomorrow", "Yarın"], ["all", "Tümü (48 saat)"]] as const).map(([k, label]) => <Pressable key={k} onPress={() => setScanScope(k)}><Text style={scanScope === k ? styles.filterActive : styles.filter}>{label}</Text></Pressable>)}</View>
              {scanRun.running
                ? <Pressable onPress={() => { scanStop.current = true; }} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>DURDUR ({scanRun.done}/{scanRun.total})</Text></Pressable>
                : <Pressable onPress={() => void startScan()} style={styles.primaryButton}><Text style={styles.primaryButtonText}>TARAMAYI BAŞLAT</Text></Pressable>}
              {scanRun.total > 0 ? <Text style={styles.small}>{scanRun.done}/{scanRun.total} maç tarandı{scanRun.failed ? " · " + scanRun.failed + " maç analiz edilemedi" : ""}{scanRun.running ? "…" : " · bitti"}</Text> : null}
              {ranked.map(({ hit, p, odds }) => {
                const value = odds !== null ? p * odds : null;
                return (
                <Pressable key={key + hit.fixture.nesineMatchId} onPress={() => { setActiveTab("predictions"); void selectFixture(hit.fixture); }} style={styles.fixtureRow}>
                  <Text style={styles.fixtureTime}>{new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" }).format(new Date(hit.fixture.kickoff))}</Text>
                  <View style={styles.fixtureTeams}>
                    <Text style={styles.fixtureTeam}>{hit.fixture.homeTeam}</Text><Text style={styles.fixtureTeam}>{hit.fixture.awayTeam}</Text>
                    <Text style={styles.small}>{hit.fixture.competition}</Text>
                    <Text style={styles.small}>Model ihtimali %{(p * 100).toFixed(1).replace(".", ",")}{odds !== null ? " · Nesine oranı " + odds.toFixed(2) : " · Nesine'de oran yok"}{value !== null && value > 1 ? " · DEĞERLİ" : ""}{hit.picked.includes(key) ? " · Bot önerdi" : ""}</Text>
                  </View>
                  <Text style={styles.analyzeButton}>Aç  ›</Text>
                </Pressable>
                );
              })}
              {scanRun.total > 0 && !scanRun.running && ranked.length === 0 ? <Text style={styles.muted}>Bu seçenek için hesaplanabilen maç çıkmadı.</Text> : null}
              <Text style={styles.small}>Çok maç taranınca ücretsiz API kotası (günde 100) tükenebilir.</Text>
            </View>
            );
          })() : activeTab === "status" ? (
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>SİSTEM KONTROL MERKEZİ</Text>
              <View style={styles.statusRow}><Text style={styles.muted}>API bağlantısı</Text><Text style={styles.value}>{sessionToken ? "Cihaz oturumu aktif" : "Eşleştirme bekleniyor"}</Text></View>
              <View style={styles.statusRow}><Text style={styles.muted}>Nesine fikstürü</Text><Text style={styles.value}>{fixtures.length} doğrulanmış maç</Text></View>
              <View style={styles.statusRow}><Text style={styles.muted}>Fikstür penceresi</Text><Text style={styles.value}>48 saat</Text></View>
              <View style={styles.statusRow}><Text style={styles.muted}>Maçkolik sorgusu</Text><Text style={styles.value}>Yalnızca seçilen maç</Text></View>
              <View style={styles.statusRow}><Text style={styles.muted}>Otomatik tarama</Text><Text style={styles.value}>Kapalı</Text></View>
              <Pressable onPress={() => void loadFixtures(true)} style={styles.primaryButton}><Text style={styles.primaryButtonText}>FİKSTÜRÜ YENİLE</Text></Pressable>
              {error ? <Text style={styles.error}>{error}</Text> : null}
            </View>
          ) : activeTab === "coupons" ? (
            <CouponsScreen
              cart={cart} coupons={coupons} results={results}
              storageReady={storageReady} storageError={storageError}
              onRemoveFromCart={removeFromCart} onSave={saveCoupon}
              onSetResult={setMatchResult} onDeleteCoupon={deleteCoupon} onRestore={(c, r) => { setCoupons(c); setResults(r); }}
              onRefreshResults={sessionToken ? refreshResults : undefined}
            />
          ) : (
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>TAMAMLANAN MAÇLAR</Text>
              <View style={styles.empty}><Text style={styles.emptyTitle}>Arşiv bağlantısı bekleniyor</Text><Text style={styles.muted}>Tamamlanan maçlar ve mevcut oran kayıtları burada listelenecek.</Text></View>
            </View>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:"#061426"}, appShell:{flex:1,flexDirection:"row",backgroundColor:"#061426"}, shellWide:{},
  sidebar:{width:198,backgroundColor:"#06101f",borderRightWidth:1,borderRightColor:"#20354d",paddingHorizontal:10,paddingTop:20,paddingBottom:16},
  sidebarMedium:{width:170,paddingHorizontal:8}, sidebarCompact:{width:74,paddingHorizontal:4},
  brandRow:{flexDirection:"row",alignItems:"center",gap:9,marginBottom:30}, logoMark:{width:38,height:38,borderRadius:20,borderWidth:2,borderColor:"#20e58b",alignItems:"center",justifyContent:"center",position:"relative"},
  logoBall:{color:"#20e58b",fontSize:29,fontWeight:"900",lineHeight:32},logoDot:{position:"absolute",color:"#20e58b",fontSize:8,top:4,right:4},
  brand:{color:"#f3f7fc",fontSize:18,fontWeight:"900",letterSpacing:.4},subtitle:{color:"#b7c6d7",fontSize:9,marginTop:1},
  menuList:{gap:7},menuListCompact:{alignItems:"stretch"},menuItemCompact:{height:56,flexDirection:"column",justifyContent:"center",gap:2,paddingHorizontal:2},menuTextCompact:{color:"#dce6f1",fontSize:10,fontWeight:"700",textAlign:"center"},menuItem:{height:46,borderRadius:11,flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:12},
  menuItemActive:{backgroundColor:"#087f59",borderWidth:1,borderColor:"#18d98a"},menuIcon:{color:"#d7e4f1",fontSize:20,width:22,textAlign:"center"},
  menuText:{color:"#dce6f1",fontSize:14,fontWeight:"600"},menuTextActive:{color:"#fff"},
  sidebarBottom:{marginTop:"auto",paddingTop:15,borderTopWidth:1,borderTopColor:"#20354d",flexDirection:"row",alignItems:"center",gap:7,flexWrap:"wrap"},
  activeDot:{width:10,height:10,borderRadius:5,backgroundColor:"#20e58b"},sidebarStatus:{color:"#d5e1ed",fontSize:11},version:{width:"100%",color:"#8094aa",fontSize:10,paddingLeft:17},
  mainScroll:{flex:1},mainContent:{padding:14,paddingBottom:32},dashboardGrid:{gap:12},dashboardWide:{flexDirection:"row",alignItems:"flex-start"},
  matchesColumn:{flex:1.02,minWidth:0},analysisColumn:{flex:1.15,minWidth:0},
  panel:{backgroundColor:"#0a1b30",borderColor:"#263f5c",borderWidth:1,borderRadius:14,padding:14,marginBottom:12},
  panelHeadingRow:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",marginBottom:12},panelTitle:{color:"#f1f6fc",fontSize:18,fontWeight:"800",marginBottom:4},
  muted:{color:"#b3c2d2",fontSize:12,lineHeight:18,flexShrink:1},iconButton:{width:36,height:36,borderRadius:9,backgroundColor:"#102942",borderWidth:1,borderColor:"#34516e",alignItems:"center",justifyContent:"center"},
  iconButtonText:{color:"#e7f0fa",fontSize:22},filterRow:{flexDirection:"row",alignItems:"center",gap:6,flexWrap:"wrap",marginBottom:13},
  filterActive:{overflow:"hidden",color:"#042117",backgroundColor:"#20e58b",paddingHorizontal:13,paddingVertical:9,borderRadius:9,fontSize:11,fontWeight:"900"},
  filter:{overflow:"hidden",color:"#e2ebf4",backgroundColor:"#10263e",borderColor:"#29435f",borderWidth:1,paddingHorizontal:12,paddingVertical:9,borderRadius:9,fontSize:11},
  filterIcon:{color:"#d8e5f1",backgroundColor:"#10263e",borderWidth:1,borderColor:"#29435f",paddingHorizontal:11,paddingVertical:7,borderRadius:9,fontSize:16},
  leagueGroup:{borderWidth:1,borderColor:"#263f5c",borderRadius:11,overflow:"hidden",marginBottom:9,backgroundColor:"#0b2038"},
  leagueHeader:{flexDirection:"row",alignItems:"center",paddingHorizontal:12,paddingVertical:11,backgroundColor:"#112943"},leagueChevron:{color:"#d9e6f2",fontSize:18,marginRight:8},
  league:{color:"#f1f6fc",fontSize:13,fontWeight:"800"},leagueCount:{color:"#b3c2d2",fontSize:12,marginLeft:5},
  fixtureRow:{flexDirection:"row",alignItems:"center",gap:9,paddingHorizontal:10,paddingVertical:13,borderTopWidth:1,borderTopColor:"#1e3853"},
  fixtureSelected:{backgroundColor:"#0d3b36"},fixtureTime:{color:"#e4edf7",fontSize:12,width:42,fontVariant:["tabular-nums"]},
  fixtureTeams:{flex:1,gap:4},fixtureTeam:{color:"#f0f5fb",fontSize:13,fontWeight:"700"},
  analyzeButton:{color:"#3aefa1",fontSize:10,fontWeight:"800",borderWidth:1,borderColor:"#159b68",borderRadius:8,paddingHorizontal:8,paddingVertical:8},
  fixtureHero:{backgroundColor:"#102943",borderColor:"#294765",borderWidth:1,borderRadius:12,padding:18,flexDirection:"row",alignItems:"center",justifyContent:"space-between",marginBottom:12},
  heroTeam:{color:"#f4f7fc",fontSize:15,fontWeight:"800",flex:1,textAlign:"center"},heroVs:{color:"#a9bed3",fontSize:18,fontWeight:"900",paddingHorizontal:8},
  insight:{backgroundColor:"#073c3b",borderColor:"#19bd8a",borderWidth:1,borderRadius:11,padding:13,marginBottom:12,gap:7},
  insightTitle:{color:"#f0f8f7",fontSize:13,fontWeight:"900"},twoCards:{flexDirection:"row",gap:9},innerCard:{flex:1,minWidth:0,backgroundColor:"#0d223a",borderColor:"#29445f",borderWidth:1,borderRadius:11,padding:11,marginBottom:10},
  innerTitle:{color:"#f1f6fc",fontSize:14,fontWeight:"900",marginBottom:10},botRow:{paddingVertical:9,borderTopWidth:1,borderTopColor:"#29445f",gap:4},
  botName:{color:"#eef4fa",fontSize:12,fontWeight:"700"},good:{color:"#28e89a",fontSize:10,fontWeight:"900"},unavailable:{color:"#f0bd55",fontSize:10,fontWeight:"900"},
  small:{color:"#8fa6bd",fontSize:10,lineHeight:15,marginTop:3},statusStrip:{backgroundColor:"#0c2038",borderRadius:8,padding:10,marginBottom:12,gap:4},
  panelSubTitle:{color:"#35e69b",fontSize:10,fontWeight:"900",letterSpacing:1,marginTop:8,marginBottom:5},
  statusRow:{flexDirection:"row",justifyContent:"space-between",alignItems:"center",paddingVertical:7,gap:8,borderBottomWidth:1,borderBottomColor:"#203a55"},
  value:{color:"#edf4fa",fontSize:11,fontWeight:"800",textAlign:"right",flexShrink:1},empty:{backgroundColor:"#0c2038",borderColor:"#29445f",borderWidth:1,borderRadius:12,padding:20,alignItems:"center",gap:7},
  emptyTitle:{color:"#f0f5fb",fontWeight:"800",fontSize:15,textAlign:"center"},center:{alignItems:"center",justifyContent:"center",padding:26,gap:10},
  singlePage:{flex:1,padding:8,gap:12},pageTitle:{color:"#f1f6fc",fontSize:26,fontWeight:"900"},pageSubtitle:{color:"#b3c2d2",fontSize:13,marginBottom:8},
  pairScreen:{flexGrow:1,justifyContent:"center",padding:18,backgroundColor:"#061426"},pairBrand:{alignItems:"center",marginBottom:18},pairPanel:{width:"100%",maxWidth:520,alignSelf:"center"},
  pairInput:{color:"#f0f5fb",backgroundColor:"#07172a",borderColor:"#34516e",borderWidth:1,borderRadius:8,padding:14,marginTop:15,marginBottom:10},
  primaryButton:{alignItems:"center",backgroundColor:"#17d987",borderColor:"#37f0a0",borderWidth:1,borderRadius:9,padding:14,marginTop:10},
  primaryButtonText:{color:"#052519",fontWeight:"900",fontSize:11,letterSpacing:.6},secondaryButton:{alignItems:"center",backgroundColor:"#102943",borderColor:"#34516e",borderWidth:1,borderRadius:9,padding:14,marginTop:9},
  secondaryButtonText:{color:"#d8e5f1",fontWeight:"800",fontSize:10},error:{color:"#ffb0a5",backgroundColor:"#3a1d27",padding:12,borderRadius:8,fontSize:12,marginTop:10},
  cartButton:{alignItems:"center",backgroundColor:"#102943",borderColor:"#159b68",borderWidth:1,borderRadius:9,padding:11,marginTop:8},
  cartButtonText:{color:"#3aefa1",fontWeight:"900",fontSize:10,letterSpacing:.6},
  botPicksCard:{borderWidth:2,borderColor:"#ffd23f",borderRadius:14,padding:14,backgroundColor:"rgba(255,210,63,0.07)",marginBottom:12,gap:8},
  botPicksTitle:{color:"#ffd23f",fontSize:17,fontWeight:"900"},
  botPickRow:{borderTopWidth:1,borderTopColor:"rgba(255,210,63,0.25)",paddingTop:8,gap:2},
  botPickMarket:{color:"#ffd23f",fontSize:12,fontWeight:"800",letterSpacing:1},
  botPickValue:{color:"#f4fff8",fontSize:16,fontWeight:"800"},
  manualChips:{flexDirection:"row",flexWrap:"wrap",gap:6,marginBottom:4},
  manualChip:{backgroundColor:"#10263e",borderColor:"#29435f",borderWidth:1,borderRadius:8,paddingHorizontal:9,paddingVertical:7},
  manualChipActive:{backgroundColor:"#087f59",borderColor:"#18d98a"},
  manualChipText:{color:"#e2ebf4",fontSize:10},manualChipTextActive:{color:"#fff",fontSize:10,fontWeight:"900"},
  livePill:{flexDirection:"row",alignItems:"center",gap:7,backgroundColor:"#0c2038",borderColor:"#159b68",borderWidth:1,borderRadius:999,paddingHorizontal:12,paddingVertical:7},
  dot:{width:8,height:8,borderRadius:4,backgroundColor:"#20e58b"},
  liveText:{color:"#3aefa1",fontSize:10,fontWeight:"900",letterSpacing:.6}
});
