import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Platform, TextInput } from "react-native";
import * as SecureStore from "expo-secure-store";
import { exportLocalArchive, importLocalArchive, listLocalArchive, parseArchiveImport } from "./src/infrastructure/history/local-archive.js";
import type { HistoricalTeamMatch } from "./src/domain/analysis/historical-profile.js";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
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
  const [archiveRows, setArchiveRows] = useState<HistoricalTeamMatch[]>([]);
  const [archiveQuery, setArchiveQuery] = useState("");
  const [archiveCompetition, setArchiveCompetition] = useState("");
  const [archiveImportText, setArchiveImportText] = useState("");
  const [archiveExportText, setArchiveExportText] = useState("");
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveMessage, setArchiveMessage] = useState<string | null>(null);
  const [archiveError, setArchiveError] = useState<string | null>(null);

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

  const refreshLocalArchive = useCallback(async () => {
    setArchiveBusy(true); setArchiveError(null);
    try { setArchiveRows(await listLocalArchive({ query: archiveQuery, competition: archiveCompetition })); }
    catch (cause) { setArchiveError(cause instanceof Error ? cause.message : "Yerel arşiv okunamadı."); }
    finally { setArchiveBusy(false); }
  }, [archiveQuery, archiveCompetition]);

  useEffect(() => { if (activeTab === "archive") void refreshLocalArchive(); }, [activeTab, refreshLocalArchive]);

  const handleArchiveImport = useCallback(async () => {
    setArchiveBusy(true); setArchiveError(null); setArchiveMessage(null);
    try {
      const records = parseArchiveImport(archiveImportText);
      const result = await importLocalArchive(records);
      setArchiveImportText(""); setArchiveExportText("");
      setArchiveMessage(result.imported + " yeni maç eklendi, " + result.skipped + " kayıt atlandı. Toplam: " + result.total);
      setArchiveRows(await listLocalArchive({ query: archiveQuery, competition: archiveCompetition }));
    } catch (cause) { setArchiveError(cause instanceof Error ? cause.message : "İçe aktarma başarısız."); }
    finally { setArchiveBusy(false); }
  }, [archiveImportText, archiveQuery, archiveCompetition]);

  const handleArchiveExport = useCallback(async () => {
    setArchiveBusy(true); setArchiveError(null);
    try { setArchiveExportText(JSON.stringify(await exportLocalArchive(), null, 2)); setArchiveMessage("Arşiv JSON olarak hazır. Metni seçip kopyalayabilirsin."); }
    catch (cause) { setArchiveError(cause instanceof Error ? cause.message : "Dışa aktarma başarısız."); }
    finally { setArchiveBusy(false); }
  }, []);

  const selectedKickoff = useMemo(
    () => selected ? localKickoff(selected.kickoff) : "",
    [selected],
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
          <View style={styles.sectionHeader}>
            <View><Text style={styles.sectionEyebrow}>TELEFONDA KALICI · ÇEVRİMDIŞI</Text><Text style={styles.sectionTitle}>Veri Havuzu</Text></View>
            <Pressable onPress={() => void refreshLocalArchive()} disabled={archiveBusy} style={styles.refresh}><Text style={styles.refreshText}>YENİLE</Text></Pressable>
          </View>
          <Text style={styles.helper}>{archiveRows.length} eşleşen yerel kayıt · ücretsiz cihaz depolaması</Text>
          <TextInput value={archiveQuery} onChangeText={setArchiveQuery} placeholder="Takım, lig veya maç ID ara" placeholderTextColor="#61796b" style={styles.pairInput} autoCapitalize="none" />
          <TextInput value={archiveCompetition} onChangeText={setArchiveCompetition} placeholder="Lig adı filtresi (isteğe bağlı)" placeholderTextColor="#61796b" style={[styles.pairInput, { marginTop: 0 }]} />
          <Pressable onPress={() => void refreshLocalArchive()} style={[styles.refresh, { alignSelf: "flex-start", marginBottom: 12 }]}><Text style={styles.refreshText}>ARA / FİLTRELE</Text></Pressable>
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>GEÇMİŞ MAÇLARI İÇE AKTAR</Text>
            <Text style={styles.muted}>JSON maç dizisi veya CSV metnini aşağıya yapıştır. Zorunlu alanlar: matchId, competition, kickoff, homeTeam, awayTeam, homeGoals, awayGoals. Yalnızca tamamlanmış, tarih ve skor doğrulaması geçen maçlar eklenir.</Text>
            <TextInput value={archiveImportText} onChangeText={setArchiveImportText} multiline textAlignVertical="top" placeholder="JSON veya CSV içeriğini buraya yapıştır…" placeholderTextColor="#61796b" style={[styles.pairInput, { minHeight: 110, maxHeight: 180, marginTop: 12 }]} />
            <Pressable onPress={() => void handleArchiveImport()} disabled={archiveBusy || !archiveImportText.trim()} style={styles.pairButton}><Text style={styles.refreshText}>{archiveBusy ? "İŞLENİYOR…" : "DOĞRULA VE TELEFONA KAYDET"}</Text></Pressable>
            <Pressable onPress={() => void handleArchiveExport()} disabled={archiveBusy || archiveRows.length === 0} style={[styles.refresh, { alignSelf: "flex-start", marginTop: 10 }]}><Text style={styles.refreshText}>TÜM ARŞİVİ JSON DIŞA AKTAR</Text></Pressable>
            {archiveMessage ? <Text style={styles.good}>{archiveMessage}</Text> : null}
            {archiveError ? <Text style={styles.error}>{archiveError}</Text> : null}
            {archiveExportText ? <TextInput value={archiveExportText} editable={false} multiline selectTextOnFocus textAlignVertical="top" style={[styles.pairInput, { minHeight: 100, maxHeight: 160 }]} /> : null}
          </View>
          <View style={{ flex: 1, marginTop: 14 }}>
            {archiveBusy && archiveRows.length === 0 ? <View style={styles.center}><ActivityIndicator color="#8de0ae" /></View> :
              archiveRows.length ? archiveRows.map(item => <View key={item.matchId} style={[styles.matchCard, { marginBottom: 10 }]}>
                <View style={styles.matchMeta}><Text style={styles.league}>{item.competition}</Text><Text style={styles.time}>{localKickoff(item.kickoff)}</Text></View>
                <View style={styles.statusRow}><Text style={styles.team}>{item.homeTeam}</Text><Text style={styles.value}>{item.homeGoals}</Text></View>
                <View style={styles.statusRow}><Text style={styles.team}>{item.awayTeam}</Text><Text style={styles.value}>{item.awayGoals}</Text></View>
                <View style={styles.divider} />
                <Text style={styles.small}>İlk yarı: {item.homeFirstHalfGoals === undefined || item.awayFirstHalfGoals === undefined ? "Kayıt yok" : item.homeFirstHalfGoals + " - " + item.awayFirstHalfGoals}</Text>
                <Text style={styles.small}>xG: {item.homeXg === undefined || item.awayXg === undefined ? "Kayıt yok" : item.homeXg.toFixed(2) + " - " + item.awayXg.toFixed(2)}</Text>
                <Text style={styles.small}>ID: {item.matchId}</Text>
              </View>) :
              <View style={styles.empty}><Text style={styles.emptyTitle}>Henüz yerel maç kaydı yok</Text><Text style={styles.muted}>Geçmiş maçlarını yukarıdan JSON veya CSV olarak aktar. Kayıtlar bu cihazda saklanır.</Text></View>}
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
  safe: { flex: 1, backgroundColor: "#07130f" },
  header: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 20, borderBottomWidth: 1, borderBottomColor: "#1b3028", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  brand: { color: "#f2f7f3", fontSize: 23, fontWeight: "900", letterSpacing: 3 },
  subtitle: { color: "#789386", fontSize: 9, fontWeight: "700", letterSpacing: 2, marginTop: 4 },
  livePill: { flexDirection: "row", alignItems: "center", gap: 7, borderColor: "#315a44", borderWidth: 1, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 7 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#8de0ae" },
  liveText: { color: "#a7d9b9", fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  content: { flex: 1, paddingHorizontal: 18, paddingTop: 22 },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  sectionEyebrow: { color: "#82bd98", fontSize: 10, fontWeight: "800", letterSpacing: 1.8, marginBottom: 7 },
  sectionTitle: { color: "#f1f6f2", fontSize: 25, fontWeight: "800" },
  helper: { color: "#71877c", fontSize: 12, marginTop: 8, marginBottom: 16 },
  refresh: { borderColor: "#315a44", borderWidth: 1, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 8 },
  refreshText: { color: "#a7d9b9", fontWeight: "800", fontSize: 10, letterSpacing: 1 },
  pairInput: { color: "#f0f5f1", backgroundColor: "#07130f", borderColor: "#315a44", borderWidth: 1, borderRadius: 8, padding: 14, marginTop: 18, marginBottom: 12 },
  pairButton: { alignItems: "center", backgroundColor: "#173b29", borderColor: "#477b59", borderWidth: 1, borderRadius: 8, padding: 14 },
  list: { paddingBottom: 20, gap: 11 },
  emptyList: { flexGrow: 1, justifyContent: "center" },
  empty: { backgroundColor: "#0d2018", borderColor: "#1b3829", borderWidth: 1, borderRadius: 14, padding: 22, alignItems: "center" },
  emptyTitle: { color: "#eaf4ed", fontWeight: "800", fontSize: 17, marginBottom: 9 },
  matchCard: { backgroundColor: "#0d2018", borderColor: "#1b3829", borderWidth: 1, borderRadius: 13, padding: 15 },
  pressed: { opacity: 0.7, backgroundColor: "#142d21" },
  matchMeta: { flexDirection: "row", justifyContent: "space-between", marginBottom: 13 },
  league: { color: "#8ec5a1", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, flex: 1 },
  time: { color: "#9daf9f", fontSize: 11, fontVariant: ["tabular-nums"] },
  teams: { gap: 7 },
  team: { color: "#f0f5f1", fontSize: 17, fontWeight: "700" },
  vsSmall: { color: "#557665", fontSize: 11, fontWeight: "800" },
  openMatch: { color: "#83c69a", fontSize: 9, fontWeight: "900", letterSpacing: 1.2, marginTop: 13 },
  tabBar: { flexDirection: "row", borderTopWidth: 1, borderTopColor: "#1b3829", backgroundColor: "#091a12", paddingVertical: 8 },
  tabButton: { flex: 1, alignItems: "center", paddingVertical: 10, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabButtonActive: { borderBottomColor: "#8de0ae" },
  tabLabel: { color: "#627b6d", fontSize: 8, fontWeight: "900", letterSpacing: 0.5 },
  tabLabelActive: { color: "#a7d9b9" },
  footer: { paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1, borderTopColor: "#1b3028", flexDirection: "row", justifyContent: "space-between" },
  footerText: { color: "#536c60", fontSize: 8, fontWeight: "800", letterSpacing: 0.8 },
  detail: { flex: 1, padding: 18 },
  back: { alignSelf: "flex-start", paddingVertical: 8, marginBottom: 18 },
  backText: { color: "#8ec5a1", fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  detailTeams: { color: "#f2f7f3", fontSize: 25, fontWeight: "900", textAlign: "center" },
  vs: { color: "#60816e", fontSize: 11, fontWeight: "900", textAlign: "center", marginVertical: 8 },
  kickoff: { color: "#a4b9ab", textAlign: "center", fontSize: 12, marginTop: 10, marginBottom: 20 },
  panel: { backgroundColor: "#0d2018", borderColor: "#1b3829", borderWidth: 1, borderRadius: 13, padding: 16 },
  panelTitle: { color: "#e9f4ec", fontSize: 12, fontWeight: "900", letterSpacing: 1.1, marginBottom: 16 },
  panelSubTitle: { color: "#8ec5a1", fontSize: 10, fontWeight: "900", letterSpacing: 1.2, marginBottom: 10 },
  statusRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 7, gap: 8 },
  muted: { color: "#91a89a", fontSize: 12, flexShrink: 1 },
  value: { color: "#e4eee7", fontSize: 12, fontWeight: "800" },
  good: { color: "#8de0ae", fontSize: 10, fontWeight: "900" },
  unavailable: { color: "#c58e76", fontSize: 10, fontWeight: "900" },
  divider: { height: 1, backgroundColor: "#244333", marginVertical: 12 },
  center: { alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  small: { color: "#6f8879", fontSize: 10, marginTop: 5 },
  error: { color: "#ff9e8f", backgroundColor: "#351b18", padding: 12, borderRadius: 8, fontSize: 12, marginTop: 12 },
});
