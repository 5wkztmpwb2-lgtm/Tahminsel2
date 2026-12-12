import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, TextInput } from "react-native";
import * as SecureStore from "expo-secure-store";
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
};

type FixturesResponse = { fixtures: Fixture[] };
type MainTab = "status" | "predictions" | "coupons" | "archive";
type AnalysisResponse = {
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
    goalProbabilities: { status: string; reason: string; expectedGoals: { home: number; away: number; total: number }; fullTime: { homeWin: number; draw: number; awayWin: number; bttsYes: number; over: Record<"0.5" | "1.5" | "2.5" | "3.5", number> } };
    marketPredictions: { predictions: Array<{ marketId: string; selectionId: string; probability: number }> };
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

const DEFAULT_API_BASE = (process.env.EXPO_PUBLIC_TAHMINSEL_API_URL ?? "https://tahminsel2-api.onrender.com").replace(/\/$/, "");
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

async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json() as { error?: string; message?: string };
    return body.message ?? body.error ?? "Sunucu isteği başarısız.";
  } catch {
    return "Sunucudan okunabilir yanıt alınamadı.";
  }
}

export default function App() {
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
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Fixture | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [activeTab, setActiveTab] = useState<MainTab>("predictions");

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
      const response = await fetch(apiBase + "/api/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: pairingCode.trim() }) });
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
      const response = await fetch(apiBase + "/api/fixtures?windowHours=48", {
        credentials: "include",
        headers: apiHeaders,
      });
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
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Fikstürler yüklenemedi.");
      setFixtures([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [apiConfigured, apiBase, apiHeaders]);

  useEffect(() => { if (apiConfigured) void loadFixtures(); }, [loadFixtures, apiConfigured]);

  const selectFixture = useCallback(async (fixture: Fixture) => {
    if (!apiConfigured || analysing) return;
    setSelected(fixture);
    setAnalysis(null);
    setAnalysing(true);
    setError(null);
    try {
      const response = await fetch(apiBase + "/api/matches/analyze-selected", {
        method: "POST",
        credentials: "include",
        headers: { ...apiHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ fixture }),
      });
      if (!response.ok) throw new Error(await readError(response));
      setAnalysis(await response.json() as AnalysisResponse);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Maç analizi alınamadı.");
    } finally {
      setAnalysing(false);
    }
  }, [apiConfigured, analysing, apiBase, apiHeaders]);

  const selectedKickoff = useMemo(
    () => selected ? localKickoff(selected.kickoff) : "",
    [selected],
  );

  const { width } = useWindowDimensions();
  const wide = width >= 900;
  const medium = width >= 620 && width < 900;
  const groupedFixtures = useMemo(() => {
    const groups = new Map<string, Fixture[]>();
    fixtures.forEach(item => groups.set(item.competition, [...(groups.get(item.competition) ?? []), item]));
    return Array.from(groups.entries());
  }, [fixtures]);
  const stats = analysis?.statistics.statistics ?? [];
  const menu = ([["predictions", "Maçlar", "▦"], ["status", "Sistem", "⚙"], ["coupons", "Kuponlar", "▤"], ["archive", "Veri Havuzu", "▥"]] as const);
  const logo = <View style={styles.brandRow}><View style={styles.logoMark}><Text style={styles.logoBall}>⬡</Text><Text style={styles.logoDot}>●</Text></View><View><Text style={styles.brand}>TAHMİNSEL</Text><Text style={styles.subtitle}>Football Intelligence</Text></View></View>;
  const matchList = (
    <View style={styles.panel}>
      <View style={styles.panelHeadingRow}><View><Text style={styles.panelTitle}>Maçlar</Text><Text style={styles.muted}>Bahis seçeneği bulunan tüm maçlar.</Text></View><Pressable onPress={() => void loadFixtures(true)} style={styles.iconButton}><Text style={styles.iconButtonText}>↻</Text></Pressable></View>
      <View style={styles.filterRow}><Text style={styles.filterActive}>Tümü</Text><Text style={styles.filter}>Bugün</Text><Text style={styles.filter}>Yarın</Text><Text style={styles.filter}>48 Saat</Text><Text style={styles.filterIcon}>⌕</Text><Text style={styles.filterIcon}>▽</Text></View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <View style={styles.center}><ActivityIndicator color="#20e58b" size="large" /></View> : groupedFixtures.length ? groupedFixtures.map(([league, rows]) => (
        <View key={league} style={styles.leagueGroup}>
          <View style={styles.leagueHeader}><Text style={styles.leagueChevron}>⌄</Text><Text style={styles.league}>{league}</Text><Text style={styles.leagueCount}>({rows.length})</Text></View>
          {rows.map(item => <Pressable key={item.nesineMatchId} onPress={() => void selectFixture(item)} style={[styles.fixtureRow, selected?.nesineMatchId===item.nesineMatchId && styles.fixtureSelected]}>
            <Text style={styles.fixtureTime}>{new Intl.DateTimeFormat("tr-TR",{hour:"2-digit",minute:"2-digit"}).format(new Date(item.kickoff))}</Text>
            <View style={styles.fixtureTeams}><Text style={styles.fixtureTeam}>{item.homeTeam}</Text><Text style={styles.fixtureTeam}>{item.awayTeam}</Text></View>
            <Text style={styles.analyzeButton}>{selected?.nesineMatchId===item.nesineMatchId && analysing ? "Analiz…" : "Analiz Et  ›"}</Text>
          </Pressable>)}
        </View>
      )) : <View style={styles.empty}><Text style={styles.emptyTitle}>Fikstür bekleniyor</Text><Text style={styles.muted}>Doğrulanmış Nesine maçları burada, başlama saatine göre listelenir.</Text></View>}
    </View>
  );
  const analysisPanel = (
    <View style={styles.panel}>
      <View style={styles.panelHeadingRow}><View><Text style={styles.panelTitle}>Maç Analizi</Text><Text style={styles.muted}>{selected ? selected.competition+" · "+selectedKickoff : "Analiz etmek için bir maç seç."}</Text></View>{selected ? <Pressable onPress={() => {setSelected(null);setAnalysis(null);}} style={styles.iconButton}><Text style={styles.iconButtonText}>×</Text></Pressable> : null}</View>
      {selected ? <>
        <View style={styles.fixtureHero}><Text style={styles.heroTeam}>{selected.homeTeam}</Text><Text style={styles.heroVs}>VS</Text><Text style={styles.heroTeam}>{selected.awayTeam}</Text></View>
        {analysing ? <View style={styles.center}><ActivityIndicator color="#20e58b" size="large"/><Text style={styles.muted}>Maç kimliği doğrulanıyor, istatistikler aranıyor…</Text></View> : analysis ? <>
          <View style={styles.insight}><Text style={styles.insightTitle}>ⓘ  Tahminsel'in Maç Yorumu</Text><Text style={styles.muted}>{analysis.context.reason}</Text></View>
          <View style={styles.twoCards}>
            <View style={styles.innerCard}><Text style={styles.innerTitle}>Botun Tercihleri</Text>
              {[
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
          <Text style={styles.panelSubTitle}>KANIT DURUMU</Text>
          {Object.entries(analysis.context.evidence).map(([key,value])=><View key={key} style={styles.statusRow}><Text style={styles.muted}>{({fullTimeGoals:"Maç gol verisi",firstHalfGoals:"İlk yarı gol verisi",secondHalfGoals:"İkinci yarı gol verisi",expectedGoals:"xG verisi",mackolikMatchStatistics:"Maçkolik istatistikleri"} as Record<string,string>)[key] ?? key}</Text><Text style={Boolean(value)?styles.good:styles.unavailable}>{Boolean(value)?"MEVCUT":"YOK"}</Text></View>)}
        </> : <View style={styles.empty}><Text style={styles.emptyTitle}>Analiz hazır</Text><Text style={styles.muted}>Seçilen maçın analizini görmek için bekleyin.</Text></View>}
      </> : <View style={styles.empty}><Text style={styles.emptyTitle}>Henüz maç seçilmedi</Text><Text style={styles.muted}>Soldaki maç listesinden “Analiz Et” seçeneğine dokun.</Text></View>}
    </View>
  );
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>TAHMİNSEL</Text>
          <Text style={styles.subtitle}>FUTBOL ANALİZ TERMİNALİ</Text>
        </View>
        <View style={styles.livePill}>
          <View style={styles.dot} />
          <Text style={styles.liveText}>48 SAAT</Text>
        </View>
      </View>

      {!sessionToken ? (
        <View style={styles.content}>
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>SUNUCU BAĞLANTISI</Text>
            <Text style={styles.muted}>Render servisinin https:// ile başlayan adresini girip kaydet.</Text>
            <TextInput value={apiAddressDraft} onChangeText={value => { setApiAddressDraft(value); setApiAddressSaved(false); }} placeholder="https://tahminsel2-api.onrender.com" placeholderTextColor="#61796b" autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.pairInput} />
            <Pressable onPress={() => void checkApiHealth()} disabled={apiHealth === "checking" || !apiAddressDraft.trim()} style={[styles.pairButton, { marginTop: 10 }]}>
              <Text style={styles.refreshText}>{apiHealth === "checking" ? "SUNUCU KONTROL EDİLİYOR…" : "API BAĞLANTISINI TEST ET"}</Text>
            </Pressable>
            {apiHealth === "ok" ? <Text style={styles.good}>TAHMİNSEL2 API ÇALIŞIYOR</Text> : null}
            <Pressable onPress={() => void saveApiAddress()} style={styles.pairButton}>
              <Text style={styles.refreshText}>{apiAddressSaved ? "API ADRESİ KAYITLI · DEĞİŞTİR" : "API ADRESİNİ KAYDET"}</Text>
            </Pressable>
            <Text style={[styles.panelTitle, { marginTop: 22 }]}>CİHAZ GÜVENLİ EŞLEŞTİRME</Text>
            <Text style={styles.muted}>Render üzerinde tanımlanan eşleştirme kodunu gir. Kod saklanmaz; iPhone’da güvenli oturum anahtarı tutulur.</Text>
            <TextInput value={pairingCode} onChangeText={setPairingCode} placeholder="Eşleştirme kodu" placeholderTextColor="#61796b" autoCapitalize="none" secureTextEntry style={styles.pairInput} />
            <Pressable onPress={() => void pairDevice()} disabled={pairing || pairingCode.trim().length < 24 || !apiAddressSaved || !apiBase} style={styles.pairButton}>
              <Text style={styles.refreshText}>{pairing ? "EŞLEŞTİRİLİYOR…" : "CİHAZI EŞLEŞTİR"}</Text>
            </Pressable>
            {!apiAddressSaved ? <Text style={styles.error}>Önce geçerli API adresini kaydet.</Text> : null}
            {error ? <Text style={styles.error}>{error}</Text> : null}
          </View>
        </View>
      ) : activeTab === "status" ? (
        <View style={styles.content}>
          <Text style={styles.sectionEyebrow}>SİSTEM KONTROL MERKEZİ</Text>
          <Text style={styles.sectionTitle}>Sistem Durumu</Text>
          <View style={[styles.panel, { marginTop: 18 }]}>
            <Text style={styles.statusRow}>API bağlantısı: {apiHealth === "ok" ? "Kontrol başarılı" : "Cihaz oturumu aktif"}</Text>
            <Text style={styles.statusRow}>Nesine fikstürü: {fixtures.length} doğrulanmış maç</Text>
            <Text style={styles.statusRow}>Fikstür penceresi: 48 saat</Text>
            <Text style={styles.statusRow}>Maçkolik: Yalnızca seçilen maçta sorgulanır</Text>
            <Text style={styles.statusRow}>BSD kota kullanımı: Kapalı</Text>
            <Text style={styles.statusRow}>Otomatik Maçkolik taraması: Kapalı</Text>
          </View>
          <Pressable onPress={() => void loadFixtures(true)} style={[styles.refresh, { alignSelf: "flex-start", marginTop: 16 }]}><Text style={styles.refreshText}>FİKSTÜRÜ YENİLE</Text></Pressable>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      ) : activeTab === "coupons" ? (
        <View style={styles.content}>
          <Text style={styles.sectionEyebrow}>OTOMATİK SİSTEM KUPONLARI</Text>
          <Text style={styles.sectionTitle}>Hazır Kuponlar</Text>
          <View style={[styles.empty, { marginTop: 18 }]}>
            <Text style={styles.emptyTitle}>Henüz doğrulanmış kupon yok</Text>
            <Text style={styles.muted}>Kuponlar yalnızca doğrulanmış İki Yarı KG Var, İY/MS ve 6+ gol seçimlerinden üretilecek. Eksik market veya kanıt varsa kupon oluşturulmaz.</Text>
          </View>
          <Text style={styles.small}>Sistem yapısını sen belirlersin. Önceden tanımlı 2’li, 3’lü veya 4’lü dayatması yoktur. Kupon performansı gerçek ödeme / tutar üzerinden hesaplanır.</Text>
        </View>
      ) : activeTab === "archive" ? (
        <View style={styles.content}>
          <Text style={styles.sectionEyebrow}>TAMAMLANAN MAÇLAR</Text>
          <Text style={styles.sectionTitle}>Veri Havuzu</Text>
          <View style={[styles.empty, { marginTop: 18 }]}>
            <Text style={styles.emptyTitle}>Arşiv kaydı bekleniyor</Text>
            <Text style={styles.muted}>Bu ekranda yalnızca doğrulanmış tamamlanmış maçlar ve mevcut oran verileri gösterilecek. Henüz uygulamaya bağlı arşiv uç noktası bulunmadığı için sahte kayıt gösterilmiyor.</Text>
          </View>
        </View>
      ) : selected ? (
        <View style={styles.detail}>
          <Pressable onPress={() => { setSelected(null); setAnalysis(null); setError(null); }} style={styles.back}>
            <Text style={styles.backText}>‹  MAÇLARA DÖN</Text>
          </Pressable>
          <Text style={styles.sectionEyebrow}>{selected.competition}</Text>
          <Text style={styles.detailTeams}>{selected.homeTeam}</Text>
          <Text style={styles.vs}>VS</Text>
          <Text style={styles.detailTeams}>{selected.awayTeam}</Text>
          <Text style={styles.kickoff}>{selectedKickoff}</Text>
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>MAÇKOLİK VERİSİ VE ANALİZ</Text>
            {analysing ? (
              <View style={styles.center}>
                <ActivityIndicator color="#8de0ae" size="large" />
                <Text style={styles.muted}>Maç kimliği doğrulanıyor, herkese açık istatistik aranıyor…</Text>
              </View>
            ) : analysis ? (
              <>
                <View style={styles.statusRow}>
                  <Text style={styles.muted}>Maçkolik bağlantısı</Text>
                  <Text style={styles.value}>{analysis.statistics.status === "ready" ? "DOĞRULANDI" : analysis.statistics.status === "rejected" && analysis.statistics.reason === "statistics_not_public" ? "MAÇ KİMLİĞİ DOĞRULANDI · İSTATİSTİK YAYINDA DEĞİL" : analysis.statistics.status.toUpperCase()}</Text>
                </View>
                {analysis.statistics.reason ? <Text style={styles.small}>Kontrol sonucu: {analysis.statistics.reason}</Text> : null}
                {analysis.statistics.diagnostics ? (
                  <View style={{ marginTop: 10 }}>
                    <Text style={styles.panelSubTitle}>MAÇKOLİK EŞLEŞTİRME TEŞHİSİ</Text>
                    {[
                      ["İstenen tarih", analysis.statistics.diagnostics.requestedDate],
                      ["Akıştaki satır", analysis.statistics.diagnostics.feedRows],
                      ["Okunabilen maç", analysis.statistics.diagnostics.parsedRows],
                      ["Ev sahibi adı eşleşen", analysis.statistics.diagnostics.sameHomeTeamRows],
                      ["Deplasman adı eşleşen", analysis.statistics.diagnostics.sameAwayTeamRows],
                      ["İki takım (iki yönde)", analysis.statistics.diagnostics.sameTeamsEitherOrderRows],
                      ["Ev/deplasman sırası tam", analysis.statistics.diagnostics.exactHomeAwayRows],
                      ["Nesine ligi", analysis.statistics.diagnostics.nesineCompetition ?? "—"],
                      ["Maçkolik ligi", analysis.statistics.diagnostics.mackolikCompetition ?? "—"],
                      ["Nesine başlama", analysis.statistics.diagnostics.nesineKickoff ?? "—"],
                      ["Maçkolik başlama", analysis.statistics.diagnostics.mackolikKickoff ?? "—"],
                      ["Güvenlik kontrolü", analysis.statistics.diagnostics.verificationReason ?? "—"],
                      ["Saat farkı (dk)", analysis.statistics.diagnostics.kickoffDifferenceMinutes ?? "—"],
                    ].map(([label, value]) => (
                      <View key={String(label)} style={styles.statusRow}>
                        <Text style={styles.muted}>{String(label)}</Text>
                        <Text style={styles.value}>{String(value)}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {analysis.statistics.matchId ? (
                  <View style={styles.statusRow}>
                    <Text style={styles.muted}>Maçkolik maç ID</Text>
                    <Text style={styles.value}>{analysis.statistics.matchId}</Text>
                  </View>
                ) : null}
                <View style={styles.divider} />
                <Text style={styles.panelSubTitle}>KANIT DURUMU</Text>
                {[
                  ["Maç gol verisi", analysis.context.evidence.fullTimeGoals],
                  ["İlk yarı gol verisi", analysis.context.evidence.firstHalfGoals],
                  ["İkinci yarı gol verisi", analysis.context.evidence.secondHalfGoals],
                  ["xG verisi", analysis.context.evidence.expectedGoals],
                  ["Maçkolik istatistikleri", analysis.context.evidence.mackolikMatchStatistics],
                ].map(([label, ready]) => (
                  <View key={String(label)} style={styles.statusRow}>
                    <Text style={styles.muted}>{String(label)}</Text>
                    <Text style={ready ? styles.good : styles.unavailable}>{ready ? "MEVCUT" : "YOK"}</Text>
                  </View>
                ))}
                <View style={styles.divider} />
                <Text style={styles.panelSubTitle}>TAHMİN BOTLARI · UZMAN DURUMU</Text>
                {([
                  ["Gol ve maç sonucu", analysis.expertBots.goalsAndResult],
                  ["Maç istatistikleri", analysis.expertBots.matchStatistics],
                  ["Takım performansı", analysis.expertBots.teamPerformance],
                ] as const).map(([label, bot]) => (
                  <View key={String(label)} style={styles.statusRow}>
                    <Text style={styles.muted}>{String(label)}</Text>
                    <Text style={bot.status === "ready" ? styles.good : styles.unavailable}>{bot.status === "ready" ? "HAZIR" : bot.status === "partial" ? "KISMİ" : "VERİ BEKLİYOR"}</Text>
                  </View>
                ))}
                <Text style={styles.small}>Gol modeli: {analysis.expertBots.goalProbabilities.status === "ready" ? "Hesaplandı" : "Yeterli doğrulanmış geçmiş veri yok"} · Beklenen gol: {analysis.expertBots.goalProbabilities.expectedGoals.total.toFixed(2)}</Text>
                <Text style={styles.small}>Piyasaya uygun doğrulanmış seçim: {analysis.expertBots.eligibleMarketOutcomes.length} · Üretilen market tahmini: {analysis.expertBots.marketPredictions.predictions.length}</Text>
                <Text style={styles.small}>Market tahmini yalnızca oranı ve anlamı doğrulanmış seçimler için açılır.</Text>
                <View style={styles.divider} />
                <Text style={styles.muted}>Analiz girdisi: {analysis.context.status.toUpperCase()}</Text>
                <Text style={styles.small}>{analysis.context.reason}</Text>
                {analysis.statistics.statistics?.map(stat => (
                  <View key={stat.period + stat.key} style={styles.statusRow}>
                    <Text style={styles.muted}>{stat.key}</Text>
                    <Text style={styles.value}>{stat.value}</Text>
                  </View>
                ))}
              </>
            ) : (
              <Text style={styles.muted}>Bu maç için analiz henüz başlatılmadı.</Text>
            )}
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
      ) : (
        <View style={styles.content}>
          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.sectionEyebrow}>NESİNE FİKSTÜRÜ</Text>
              <Text style={styles.sectionTitle}>Yaklaşan Maçlar</Text>
            </View>
            <Pressable onPress={() => void loadFixtures(true)} style={styles.refresh}>
              <Text style={styles.refreshText}>YENİLE</Text>
            </Pressable>
          </View>
          <Text style={styles.helper}>Yalnızca önümüzdeki 48 saat · Başlama saatine göre sıralı</Text>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          {loading ? (
            <View style={styles.center}><ActivityIndicator color="#8de0ae" size="large" /></View>
          ) : (
            <FlatList
              data={fixtures}
              keyExtractor={item => item.nesineMatchId}
              refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadFixtures(true)} tintColor="#8de0ae" />}
              contentContainerStyle={fixtures.length ? styles.list : styles.emptyList}
              ListEmptyComponent={
                <View style={styles.empty}>
                  <Text style={styles.emptyTitle}>Fikstür bekleniyor</Text>
                  <Text style={styles.muted}>Sunucu gerçek Nesine fikstürlerini sağladığında maçlar burada görünecek. Örnek veya uydurma maç gösterilmiyor.</Text>
                </View>
              }
              renderItem={({ item }) => (
                <Pressable onPress={() => void selectFixture(item)} style={({ pressed }) => [styles.matchCard, pressed && styles.pressed]}>
                  <View style={styles.matchMeta}>
                    <Text style={styles.league}>{item.competition}</Text>
                    <Text style={styles.time}>{localKickoff(item.kickoff)}</Text>
                  </View>
                  <View style={styles.teams}>
                    <Text style={styles.team}>{item.homeTeam}</Text>
                    <Text style={styles.vsSmall}>—</Text>
                    <Text style={styles.team}>{item.awayTeam}</Text>
                  </View>
                  <Text style={styles.openMatch}>MAÇ ANALİZİNİ AÇ  ›</Text>
                </Pressable>
              )}
            />
          )}
        </View>
      )}
      {sessionToken ? (
        <View style={styles.tabBar}>
          {([["status", "SİSTEM"], ["predictions", "TAHMİN BOTU"], ["coupons", "KUPONLAR"], ["archive", "VERİ HAVUZU"]] as const).map(([tab, label]) => (
            <Pressable key={tab} onPress={() => { setActiveTab(tab); if (tab !== "predictions") { setSelected(null); setAnalysis(null); } }} style={[styles.tabButton, activeTab === tab && styles.tabButtonActive]}>
              <Text style={[styles.tabLabel, activeTab === tab && styles.tabLabelActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.footer}>
        <Text style={styles.footerText}>TAHMİNSEL  ·  KANITA DAYALI ANALİZ</Text>
        <Text style={styles.footerText}>{apiConfigured ? "SUNUCU ADRESİ TANIMLI" : "SUNUCU BAĞLANTISI BEKLENİYOR"}</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe:{flex:1,backgroundColor:"#061426"}, appShell:{flex:1,flexDirection:"row",backgroundColor:"#061426"}, shellWide:{},
  sidebar:{width:198,backgroundColor:"#06101f",borderRightWidth:1,borderRightColor:"#20354d",paddingHorizontal:10,paddingTop:20,paddingBottom:16},
  sidebarMedium:{width:170,paddingHorizontal:8}, sidebarCompact:{width:64,paddingHorizontal:6},
  brandRow:{flexDirection:"row",alignItems:"center",gap:9,marginBottom:30}, logoMark:{width:38,height:38,borderRadius:20,borderWidth:2,borderColor:"#20e58b",alignItems:"center",justifyContent:"center",position:"relative"},
  logoBall:{color:"#20e58b",fontSize:29,fontWeight:"900",lineHeight:32},logoDot:{position:"absolute",color:"#20e58b",fontSize:8,top:4,right:4},
  brand:{color:"#f3f7fc",fontSize:18,fontWeight:"900",letterSpacing:.4},subtitle:{color:"#b7c6d7",fontSize:9,marginTop:1},
  menuList:{gap:7},menuListCompact:{alignItems:"center"},menuItem:{height:46,borderRadius:11,flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:12},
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
  secondaryButtonText:{color:"#d8e5f1",fontWeight:"800",fontSize:10},error:{color:"#ffb0a5",backgroundColor:"#3a1d27",padding:12,borderRadius:8,fontSize:12,marginTop:10}
});
