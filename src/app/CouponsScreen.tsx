import React, { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import {
  MAX_COMBINATIONS, MAX_COUPON_LEGS, botPerformance, combinationCount, buildCoupon, combinations, evaluateCoupon, isValidMatchResult, parseStoredCoupons, parseStoredResults, summarizeCoupons,
  type CouponEvaluation, type CouponLeg, type LegOutcome, type MatchResult, type MatchResults, type SavedCoupon,
} from "../domain/coupons/coupon-tracker";

type Section = "create" | "pending" | "won" | "lost";

export interface CouponsScreenProps {
  cart: CouponLeg[];
  coupons: SavedCoupon[];
  results: MatchResults;
  storageReady: boolean;
  storageError: boolean;
  onRemoveFromCart: (fixtureId: string) => void;
  onSave: (coupon: SavedCoupon) => void;
  onSetResult: (fixtureId: string, result: MatchResult | null) => void;
  onDeleteCoupon: (id: string) => void;
  onRestore: (coupons: SavedCoupon[], results: MatchResults) => void;
  /** Fetches finished scores from the server; undefined when there is no session. */
  onRefreshResults?: () => Promise<string>;
}

const ERRORS: Record<string, string> = {
  coupon_needs_a_selection: "Kuponda en az bir seçim olmalı.",
  too_many_combinations: "Çok fazla kombinasyon (en fazla " + MAX_COMBINATIONS + "). Sistem boyutunu değiştir.",
  too_many_selections: "Bir kuponda en fazla " + MAX_COUPON_LEGS + " seçim olabilir.",
  invalid_system_size: "Sistem büyüklüğü seçim sayısından fazla olamaz.",
  invalid_stake: "Geçerli bir kupon tutarı gir.",
  one_selection_per_match: "Bir maçtan yalnızca tek seçim alınır.",
  unsupported_market: "Bu market kuponda desteklenmiyor.",
  invalid_odds: "Oran 1.00'dan büyük olmalı.",
  match_already_started: "Başlamış bir maç kupona eklenemez. Sepetten çıkar.",
};

const moneyFormat = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY", maximumFractionDigits: 2 });
const money = (value: number): string => moneyFormat.format(value);
const signedMoney = (value: number): string => (value > 0 ? "+" : "") + money(value);
const kickoffFormat = new Intl.DateTimeFormat("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const kickoffText = (iso: string): string => {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? kickoffFormat.format(date) : "—";
};
const parseNumber = (text: string): number => Number(text.trim().replace(",", "."));

const OUTCOME_LABEL: Record<LegOutcome, string> = { pending: "BEKLİYOR", won: "KAZANDI", lost: "KAYBETTİ", void: "İPTAL" };

function outcomeStyle(outcome: LegOutcome) {
  return outcome === "won" ? s.chipWon : outcome === "lost" ? s.chipLost : outcome === "void" ? s.chipVoid : s.chipPending;
}

function describeResult(result: MatchResult | undefined): string | null {
  if (!result) return null;
  if (result.kind === "void") return "Maç iptal / ertelendi (oran 1.00 sayılır)";
  return "İY " + result.homeFirstHalf + "-" + result.awayFirstHalf + " · MS " + result.homeFullTime + "-" + result.awayFullTime;
}

function ScoreEntry({ leg, result, onSetResult, onClose }: {
  leg: CouponLeg; result: MatchResult | undefined; onSetResult: CouponsScreenProps["onSetResult"]; onClose: () => void;
}) {
  const initial = result && result.kind === "played" ? result : null;
  const [ht1, setHt1] = useState(initial ? String(initial.homeFirstHalf) : "");
  const [ht2, setHt2] = useState(initial ? String(initial.awayFirstHalf) : "");
  const [ft1, setFt1] = useState(initial ? String(initial.homeFullTime) : "");
  const [ft2, setFt2] = useState(initial ? String(initial.awayFullTime) : "");
  const [error, setError] = useState<string | null>(null);
  const field = (value: string, set: (next: string) => void, label: string) => (
    <View style={s.scoreField}>
      <Text style={s.scoreLabel}>{label}</Text>
      <TextInput value={value} onChangeText={set} keyboardType="number-pad" maxLength={2} style={s.scoreInput} placeholder="0" placeholderTextColor="#61796b" />
    </View>
  );
  const save = () => {
    const entry: MatchResult = {
      kind: "played", source: "manual", enteredAt: new Date().toISOString(),
      homeFirstHalf: parseNumber(ht1), awayFirstHalf: parseNumber(ht2),
      homeFullTime: parseNumber(ft1), awayFullTime: parseNumber(ft2),
    };
    if ([ht1, ht2, ft1, ft2].some(value => value.trim() === "") || !isValidMatchResult(entry)) {
      setError("Dört skoru da tam sayı gir. Maç sonu skoru, ilk yarı skorundan küçük olamaz.");
      return;
    }
    setError(null);
    onSetResult(leg.fixtureId, entry);
    onClose();
  };
  return (
    <View style={s.scoreBox}>
      <Text style={s.small}>{leg.homeTeam} – {leg.awayTeam}</Text>
      <View style={s.scoreRow}>
        {field(ht1, setHt1, "İY ev")}{field(ht2, setHt2, "İY dep")}
        {field(ft1, setFt1, "MS ev")}{field(ft2, setFt2, "MS dep")}
      </View>
      {error ? <Text style={s.error}>{error}</Text> : null}
      <View style={s.buttonRow}>
        <Pressable onPress={save} style={[s.primaryButton, s.flex1]}><Text style={s.primaryButtonText}>SKORU KAYDET</Text></Pressable>
        <Pressable
          onPress={() => { onSetResult(leg.fixtureId, { kind: "void", source: "manual", enteredAt: new Date().toISOString() }); onClose(); }}
          style={[s.secondaryButton, s.flex1]}
        ><Text style={s.secondaryButtonText}>MAÇ İPTAL / ERTELENDİ</Text></Pressable>
      </View>
      {result ? (
        <Pressable onPress={() => { onSetResult(leg.fixtureId, null); onClose(); }} style={s.linkButton}>
          <Text style={s.linkText}>Girilen sonucu sil (maç tekrar bekliyor olur)</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function CouponCard({ coupon, evaluation, results, onSetResult, onDelete }: {
  coupon: SavedCoupon; evaluation: CouponEvaluation; results: MatchResults;
  onSetResult: CouponsScreenProps["onSetResult"]; onDelete: (id: string) => void;
}) {
  const [openFixture, setOpenFixture] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const decided = evaluation.status !== "pending";
  const net = evaluation.profit;
  return (
    <View style={s.card}>
      <View style={s.cardHead}>
        <View style={s.flex1}>
          <Text style={s.cardTitle}>{coupon.combinationSize}/{coupon.legs.length} sistem · {money(coupon.stake)}</Text>
          <Text style={s.small}>
            {evaluation.comboCount} kombinasyon × {money(evaluation.stakePerCombo)} · {kickoffText(coupon.createdAt)} tarihinde kaydedildi
          </Text>
        </View>
        <Text style={decided ? (evaluation.status === "won" ? s.chipWon : s.chipLost) : s.chipPending}>
          {evaluation.status === "pending" ? "BEKLİYOR" : evaluation.status === "won" ? "KAZANDI" : "KAYBETTİ"}
        </Text>
      </View>
      {coupon.legs.map((leg, index) => {
        const outcome = evaluation.legOutcomes[index]!;
        const result = results[leg.fixtureId];
        const started = Date.now() >= Date.parse(leg.kickoff);
        const open = openFixture === leg.fixtureId;
        const resultText = describeResult(result);
        return (
          <View key={leg.fixtureId} style={s.legBlock}>
            <View style={s.legRow}>
              <View style={s.flex1}>
                <Text style={s.legMatch}>{leg.homeTeam} – {leg.awayTeam}</Text>
                <Text style={s.small}>{leg.selectionLabel} · {leg.decimalOdds.toFixed(2)} · {kickoffText(leg.kickoff)}</Text>
                {resultText ? <Text style={s.resultText}>{resultText}</Text> : null}
                {result?.kind === "played" && result.stats?.matchedAs ? <Text style={s.small}>İstatistik: {result.stats.matchedAs}</Text> : null}
              </View>
              <Text style={outcomeStyle(outcome)}>{OUTCOME_LABEL[outcome]}</Text>
            </View>
            {started ? (
              <Pressable onPress={() => setOpenFixture(open ? null : leg.fixtureId)} style={s.linkButton}>
                <Text style={s.linkText}>{open ? "Skor girişini kapat" : result ? "Skoru düzenle" : "Skor gir"}</Text>
              </Pressable>
            ) : <Text style={s.small}>Maç henüz başlamadı.</Text>}
            {open ? <ScoreEntry leg={leg} result={result} onSetResult={onSetResult} onClose={() => setOpenFixture(null)} /> : null}
          </View>
        );
      })}
      <View style={s.cardFoot}>
        {decided ? (
          <>
            <Text style={s.muted}>Ödeme: <Text style={s.value}>{money(evaluation.payout ?? 0)}</Text></Text>
            <Text style={net !== null && net >= 0 ? s.netGood : s.netBad}>Net: {signedMoney(net ?? 0)}</Text>
          </>
        ) : (
          <Text style={s.muted}>Bekleyen kombinasyon: {evaluation.pendingCombos} · olası en yüksek ödeme: <Text style={s.value}>{money(evaluation.maxPayout)}</Text></Text>
        )}
      </View>
      <Pressable
        onPress={() => { if (confirmDelete) onDelete(coupon.id); else setConfirmDelete(true); }}
        style={s.linkButton}
      >
        <Text style={confirmDelete ? s.dangerText : s.linkText}>{confirmDelete ? "Silmek için tekrar dokun" : "Kuponu sil"}</Text>
      </Pressable>
    </View>
  );
}

export function CouponsScreen(props: CouponsScreenProps) {
  const { cart, coupons, results } = props;
  const [section, setSection] = useState<Section>(cart.length > 0 ? "create" : "pending");
  const [sizeChoices, setSizeChoices] = useState<number[]>([]);
  const [stakeText, setStakeText] = useState("1");
  const [kind, setKind] = useState<"single" | "multi" | "system">("multi");
  const [misliText, setMisliText] = useState("1");
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const refreshResults = async () => {
    if (!props.onRefreshResults || refreshing) return;
    setRefreshing(true); setRefreshNote(null);
    try { setRefreshNote(await props.onRefreshResults()); } catch { setRefreshNote("Sonuçlar alınamadı. Daha sonra tekrar dene veya skoru elle gir."); }
    setRefreshing(false);
  };

  const evaluations = useMemo(() => new Map(coupons.map(coupon => [coupon.id, evaluateCoupon(coupon, results)])), [coupons, results]);
  const summary = useMemo(() => summarizeCoupons(coupons, results), [coupons, results]);
  const [backupText, setBackupText] = useState("");
  const [backupNote, setBackupNote] = useState<string | null>(null);
  const performance = useMemo(() => botPerformance(coupons, results), [coupons, results]);
  const classNames: Record<string, string> = {
    match_result: "MS", match_result_btts: "MS+KG", half_time_full_time: "İY/MS", correct_score: "Skor", half_time_full_time_score: "İY/MS skor",
    goal_range: "TGA", six_plus_goals: "6+ gol", both_teams_to_score: "KG", both_halves_btts_yes: "1Y/2Y KG", both_halves_btts_pair: "1Y/2Y KG",
    corners_total: "Korner", card_points_total: "Kart puanı", team_shots: "Şut", team_shots_on_target: "İsabetli şut", team_offsides: "Ofsayt",
  };
  const modeNames: Record<string, string> = { safe: "Güvenli", risk: "Riskli", manual: "Elle" };
  const newestFirst = useMemo(() => [...coupons].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [coupons]);
  const bucket = (status: CouponEvaluation["status"]) => newestFirst.filter(coupon => evaluations.get(coupon.id)?.status === status);
  const lists = { pending: bucket("pending"), won: bucket("won"), lost: bucket("lost") };

  const n = cart.length;
  const sizes = (kind === "single" ? [1] : kind === "multi" ? [n] : sizeChoices.filter(value => value >= 1 && value <= n)).sort((x, y) => x - y);
  const unit = parseNumber(stakeText);
  const misli = Math.max(1, Math.floor(parseNumber(misliText)) || 1);
  const comboCount = sizes.reduce((total, value) => total + combinationCount(n, value), 0);
  const perCombo = unit > 0 ? unit * misli : 0;
  const stake = Number.isFinite(unit) && unit > 0 ? unit * comboCount * misli : NaN;
  const maxOdds = useMemo(() => sizes.reduce((total, value) => total + combinations(n, value).reduce((sum, combo) => sum + combo.reduce((product, index) => product * cart[index]!.decimalOdds, 1), 0), 0), [n, sizes.join(","), cart]);
  const bestCase = maxOdds * perCombo;

  const save = () => {
    try {
      if (sizes.length === 0) throw new Error("invalid_system_size");
      const base = Date.now();
      const built = sizes.map((value, index) => buildCoupon({
        id: "c-" + (base + index).toString(36) + "-" + Math.random().toString(36).slice(2, 7),
        now: new Date(), legs: cart, combinationSize: value, stake: unit * combinationCount(n, value) * misli,
      }));
      built.forEach(coupon => props.onSave(coupon));
      setError(null);
      setSizeChoices([]);
      setSection("pending");
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : "";
      setError(ERRORS[code] ?? "Kupon kaydedilemedi.");
    }
  };

  const tabs: Array<[Section, string]> = [
    ["create", "Kupon Oluştur" + (n ? " (" + n + ")" : "")],
    ["pending", "Bekleyen (" + lists.pending.length + ")"],
    ["won", "Kazanan (" + lists.won.length + ")"],
    ["lost", "Kaybeden (" + lists.lost.length + ")"],
  ];
  const listFor = section === "pending" ? lists.pending : section === "won" ? lists.won : lists.lost;
  const emptyText = section === "pending" ? "Sonuç bekleyen kupon yok."
    : section === "won" ? "Henüz ödeme alan kupon yok." : "Henüz kaybeden kupon yok.";

  return (
    <View>
      <View style={s.panel}>
        <Text style={s.panelTitle}>Kâr / Zarar Dengesi</Text>
        <Text style={summary.net >= 0 ? s.netBig : s.netBigBad}>{signedMoney(summary.net)}</Text>
        <Text style={s.small}>Yalnızca sonuçlanmış kuponlar sayılır.</Text>
        <View style={s.statRow}>
          <Text style={s.muted}>Yatırılan</Text><Text style={s.value}>{money(summary.settledStake)}</Text>
        </View>
        <View style={s.statRow}>
          <Text style={s.muted}>Ödenen</Text><Text style={s.value}>{money(summary.settledPayout)}</Text>
        </View>
        <View style={s.statRow}>
          <Text style={s.muted}>Bekleyen kupon tutarı</Text><Text style={s.value}>{money(summary.pendingStake)}</Text>
        </View>
        {props.storageError ? (
          <Text style={s.error}>Cihaz depolaması okunamadı ya da yazılamadı. Kayıtlı kuponların bozulmaması için eski veri üzerine yazılmıyor; bu oturumda eklediklerin cihaza kaydedilmeyebilir.</Text>
        ) : !props.storageReady ? <Text style={s.small}>Kayıtlı kuponlar yükleniyor…</Text> : null}
      </View>

      <View style={s.panel}>
        <Text style={s.panelTitle}>Yedek</Text>
        <Text style={s.small}>Kuponlar yalnızca bu cihazda tutulur. Yedek metnini kopyalayıp bir yere kaydet; telefon değişirse buraya yapıştırıp yükle.</Text>
        <TextInput value={backupText} onChangeText={setBackupText} multiline style={[s.input, { minHeight: 70 }]} placeholder="Yedek metni" placeholderTextColor="#61796b" />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable style={s.primaryButton} onPress={() => { const text = JSON.stringify({ v: 1, coupons: props.coupons, results: props.results }); setBackupText(text); try { (globalThis as { navigator?: { clipboard?: { writeText: (t: string) => Promise<void> } } }).navigator?.clipboard?.writeText(text).catch(() => undefined); } catch { /* copy is optional */ } setBackupNote("Yedek hazır. Metni kopyaladım; kopyalanmadıysa kutudaki metni elle kopyala."); }}><Text style={s.primaryButtonText}>YEDEK AL</Text></Pressable>
          <Pressable style={s.primaryButton} onPress={() => { try { const data = JSON.parse(backupText); const c = parseStoredCoupons(data.coupons ?? []); const r = parseStoredResults(data.results ?? {}); props.onRestore(c, r); setBackupNote(c.length + " kupon yüklendi."); } catch { setBackupNote("Yedek metni okunamadı."); } }}><Text style={s.primaryButtonText}>YEDEĞİ YÜKLE</Text></Pressable>
        </View>
        {backupNote ? <Text style={s.small}>{backupNote}</Text> : null}
      </View>

      <View style={s.panel}>
        <Text style={s.panelTitle}>Bot Başarısı</Text>
        <Text style={s.small}>Sonuçlanan her bot seçimi bir kez sayılır. Kâr: her seçime 1 birim yatırılmış gibi hesaplanır.</Text>
        {performance.length === 0 ? <Text style={s.muted}>Henüz sonuçlanmış bot seçimi yok. Kupona eklediğin seçimler biten maçlarda burada ölçülür.</Text> : performance.map(r => (
          <View key={r.mode + r.marketClass} style={s.statRow}>
            <Text style={s.muted}>{modeNames[r.mode]} · {classNames[r.marketClass] ?? r.marketClass}</Text>
            <Text style={r.profit >= 0 ? s.value : s.error}>{r.won}/{r.settled} (%{Math.round(r.hitRate * 100)}) · {r.profit >= 0 ? "+" : ""}{r.profit.toFixed(2)}</Text>
          </View>
        ))}
      </View>

      <View style={s.tabRow}>
        {tabs.map(([key, label]) => (
          <Pressable key={key} onPress={() => setSection(key)} style={[s.tab, section === key && s.tabActive]}>
            <Text style={section === key ? s.tabTextActive : s.tabText}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {section === "create" ? (
        <View style={s.panel}>
          <Text style={s.panelTitle}>Kupon Sepeti</Text>
          {n === 0 ? (
            <View style={s.empty}>
              <Text style={s.emptyTitle}>Sepet boş</Text>
              <Text style={s.muted}>Maçlar sekmesinden bir maçı analiz et, kuponda kullanılabilen seçimleri sepete ekle.</Text>
            </View>
          ) : (
            <>
              {cart.map(leg => (
                <View key={leg.fixtureId} style={s.legRow}>
                  <View style={s.flex1}>
                    <Text style={s.legMatch}>{leg.homeTeam} – {leg.awayTeam}</Text>
                    <Text style={s.small}>{leg.selectionLabel} · {kickoffText(leg.kickoff)}</Text>
                  </View>
                  <Text style={s.odds}>{leg.decimalOdds.toFixed(2)}</Text>
                  <Pressable onPress={() => props.onRemoveFromCart(leg.fixtureId)} style={s.removeButton}><Text style={s.removeText}>×</Text></Pressable>
                </View>
              ))}
              <View style={s.chipRow}>
                {([["single", "Tekli (" + n + ")"], ["multi", "Kombine (" + n + ")"], ["system", "Sistem"]] as const).map(([key, label]) => (
                  <Pressable key={key} onPress={() => setKind(key)} style={[s.sizeChip, kind === key && s.sizeChipActive]}>
                    <Text style={kind === key ? s.sizeChipTextActive : s.sizeChipText}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              {kind === "system" ? (
                <>
                  <Text style={s.fieldLabel}>Sistem Seçimi (birden fazla seçilebilir)</Text>
                  <View style={s.chipRow}>
                    {Array.from({ length: n }, (_, index) => index + 1).map(value => (
                      <Pressable key={value} onPress={() => setSizeChoices(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value])} style={[s.sizeChip, sizes.includes(value) && s.sizeChipActive]}>
                        <Text style={sizes.includes(value) ? s.sizeChipTextActive : s.sizeChipText}>{value}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}
              <Text style={s.small}>
                {kind === "single" ? "Her seçim ayrı tekli oynanır." : kind === "multi" ? "Tüm seçimler tutmalı (kombine)." : sizes.length ? sizes.map(value => value + "'li").join(", ") + " sistem: her kombinasyon ayrı oynanır." : "Sistem için bir veya birkaç sayı seç."}
              </Text>
              <Text style={s.fieldLabel}>Kupon Tutarı (₺, kombinasyon başı)</Text>
              <TextInput value={stakeText} onChangeText={setStakeText} keyboardType="decimal-pad" style={s.input} placeholder="1" placeholderTextColor="#61796b" />
              <Text style={s.fieldLabel}>Misli</Text>
              <TextInput value={misliText} onChangeText={setMisliText} keyboardType="number-pad" style={s.input} placeholder="1" placeholderTextColor="#61796b" />
              <View style={s.statRow}><Text style={s.muted}>Adet (kombinasyon)</Text><Text style={s.value}>{comboCount}</Text></View>
              <View style={s.statRow}><Text style={s.muted}>Toplam Tutar</Text><Text style={s.value}>{Number.isFinite(stake) ? money(stake) : "—"}</Text></View>
              <View style={s.statRow}><Text style={s.muted}>Maks. Oran</Text><Text style={s.value}>{maxOdds.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}</Text></View>
              <View style={s.statRow}><Text style={s.muted}>Maks. Kazanç</Text><Text style={s.value}>{money(bestCase)}</Text></View>
              {error ? <Text style={s.error}>{error}</Text> : null}
              <Pressable onPress={save} style={s.primaryButton}><Text style={s.primaryButtonText}>KUPONU KAYDET</Text></Pressable>
              <Text style={s.small}>Kupon yalnızca bu uygulamada kaydedilir; Nesine'de bahis oynamaz. Oranları kendi oynadığın kuponla karşılaştır.</Text>
            </>
          )}
        </View>
      ) : (
        <View>
          {section === "pending" ? (
            <View style={s.panel}>
              {props.onRefreshResults ? (
                <Pressable onPress={() => void refreshResults()} style={s.primaryButton}>
                  <Text style={s.primaryButtonText}>{refreshing ? "SONUÇLAR ALINIYOR…" : "SONUÇLARI GÜNCELLE"}</Text>
                </Pressable>
              ) : <Text style={s.small}>Sonuçları otomatik almak için Ayarlar'dan eşleşmeyi tamamla; elle skor girmek her zaman mümkün.</Text>}
              {refreshNote ? <Text style={s.small}>{refreshNote}</Text> : null}
            </View>
          ) : null}
          {listFor.length === 0 ? (
            <View style={s.panel}><View style={s.empty}><Text style={s.emptyTitle}>{emptyText}</Text></View></View>
          ) : listFor.map(coupon => (
            <CouponCard
              key={coupon.id} coupon={coupon} evaluation={evaluations.get(coupon.id)!} results={results}
              onSetResult={props.onSetResult} onDelete={props.onDeleteCoupon}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1, minWidth: 0 },
  panel: { backgroundColor: "#0a1b30", borderColor: "#263f5c", borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 12 },
  panelTitle: { color: "#f1f6fc", fontSize: 18, fontWeight: "800", marginBottom: 6 },
  muted: { color: "#b3c2d2", fontSize: 12, lineHeight: 18, flexShrink: 1 },
  small: { color: "#8fa6bd", fontSize: 10, lineHeight: 15, marginTop: 3 },
  value: { color: "#edf4fa", fontSize: 12, fontWeight: "800" },
  netBig: { color: "#28e89a", fontSize: 30, fontWeight: "900" },
  netBigBad: { color: "#ff8b7d", fontSize: 30, fontWeight: "900" },
  netGood: { color: "#28e89a", fontSize: 13, fontWeight: "900" },
  netBad: { color: "#ff8b7d", fontSize: 13, fontWeight: "900" },
  statRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: "#203a55", gap: 8 },
  tabRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginBottom: 12 },
  tab: { backgroundColor: "#10263e", borderColor: "#29435f", borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, paddingVertical: 10 },
  tabActive: { backgroundColor: "#20e58b", borderColor: "#20e58b" },
  tabText: { color: "#e2ebf4", fontSize: 11 },
  tabTextActive: { color: "#042117", fontSize: 11, fontWeight: "900" },
  card: { backgroundColor: "#0a1b30", borderColor: "#263f5c", borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 12 },
  cardHead: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginBottom: 6 },
  cardTitle: { color: "#f1f6fc", fontSize: 15, fontWeight: "800" },
  cardFoot: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, paddingTop: 10, marginTop: 6, borderTopWidth: 1, borderTopColor: "#203a55" },
  legBlock: { borderTopWidth: 1, borderTopColor: "#1e3853", paddingVertical: 9 },
  legRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  legMatch: { color: "#f0f5fb", fontSize: 13, fontWeight: "700" },
  resultText: { color: "#f0bd55", fontSize: 11, marginTop: 3, fontWeight: "700" },
  odds: { color: "#3aefa1", fontSize: 15, fontWeight: "900" },
  removeButton: { width: 32, height: 32, borderRadius: 8, backgroundColor: "#102942", borderColor: "#34516e", borderWidth: 1, alignItems: "center", justifyContent: "center" },
  removeText: { color: "#e7f0fa", fontSize: 20, lineHeight: 22 },
  chipPending: { overflow: "hidden", color: "#f0bd55", borderColor: "#7a5f22", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, fontSize: 9, fontWeight: "900" },
  chipWon: { overflow: "hidden", color: "#28e89a", borderColor: "#159b68", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, fontSize: 9, fontWeight: "900" },
  chipLost: { overflow: "hidden", color: "#ff8b7d", borderColor: "#8a3a33", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, fontSize: 9, fontWeight: "900" },
  chipVoid: { overflow: "hidden", color: "#b3c2d2", borderColor: "#46607a", borderWidth: 1, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 4, fontSize: 9, fontWeight: "900" },
  fieldLabel: { color: "#35e69b", fontSize: 10, fontWeight: "900", letterSpacing: 1, marginTop: 14, marginBottom: 6 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginBottom: 6 },
  sizeChip: { backgroundColor: "#10263e", borderColor: "#29435f", borderWidth: 1, borderRadius: 9, paddingHorizontal: 14, paddingVertical: 10 },
  sizeChipActive: { backgroundColor: "#087f59", borderColor: "#18d98a" },
  sizeChipText: { color: "#e2ebf4", fontSize: 12, fontWeight: "700" },
  sizeChipTextActive: { color: "#fff", fontSize: 12, fontWeight: "900" },
  input: { color: "#f0f5fb", backgroundColor: "#07172a", borderColor: "#34516e", borderWidth: 1, borderRadius: 8, padding: 12, marginBottom: 10 },
  scoreBox: { backgroundColor: "#0c2038", borderColor: "#29445f", borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 6 },
  scoreRow: { flexDirection: "row", gap: 8, marginVertical: 8 },
  scoreField: { flex: 1, alignItems: "center" },
  scoreLabel: { color: "#b3c2d2", fontSize: 10, marginBottom: 4 },
  scoreInput: { width: "100%", textAlign: "center", color: "#f0f5fb", backgroundColor: "#07172a", borderColor: "#34516e", borderWidth: 1, borderRadius: 8, paddingVertical: 10, fontSize: 16, fontWeight: "800" },
  buttonRow: { flexDirection: "row", gap: 8 },
  primaryButton: { alignItems: "center", backgroundColor: "#17d987", borderColor: "#37f0a0", borderWidth: 1, borderRadius: 9, padding: 14, marginTop: 10 },
  primaryButtonText: { color: "#052519", fontWeight: "900", fontSize: 11, letterSpacing: 0.6 },
  secondaryButton: { alignItems: "center", backgroundColor: "#102943", borderColor: "#34516e", borderWidth: 1, borderRadius: 9, padding: 14, marginTop: 10 },
  secondaryButtonText: { color: "#d8e5f1", fontWeight: "800", fontSize: 10, textAlign: "center" },
  linkButton: { paddingVertical: 8 },
  linkText: { color: "#3aefa1", fontSize: 11, fontWeight: "700" },
  dangerText: { color: "#ff8b7d", fontSize: 11, fontWeight: "800" },
  empty: { backgroundColor: "#0c2038", borderColor: "#29445f", borderWidth: 1, borderRadius: 12, padding: 20, alignItems: "center", gap: 7 },
  emptyTitle: { color: "#f0f5fb", fontWeight: "800", fontSize: 15, textAlign: "center" },
  error: { color: "#ffb0a5", backgroundColor: "#3a1d27", padding: 12, borderRadius: 8, fontSize: 12, marginTop: 10 },
});
