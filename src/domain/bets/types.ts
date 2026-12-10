export type Bookmaker = "nesine" | "iddaa" | "bilyoner" | "oley" | "misli";
export type VerificationStatus = "unverified" | "verified" | "conflicted";
export type MarketFamily =
  | "match_result" | "double_chance" | "half_time_full_time" | "half_result_and_btts"
  | "both_teams_to_score" | "goals" | "half_goals" | "other_score"
  | "corners" | "cards" | "offsides" | "shots" | "throw_ins"
  | "fouls" | "passes" | "possession" | "player_stats" | "var" | "goal_method" | "goal_time" | "odd_even" | "team_stats" | "team_goals" | "first_last_goal" | "match_events" | "live_match";
export interface RuleEvidence {
  bookmaker: Bookmaker; sourceUrl: string; checkedAt: string; sourceVersion?: string; notes?: string;
}
export interface CanonicalSelection {
  id: string; labelTr: string; verification: VerificationStatus; evidence: RuleEvidence[];
}
export interface CanonicalMarket {
  id: string; family: MarketFamily; labelTr: string; selections: CanonicalSelection[]; verification: VerificationStatus; evidence?: RuleEvidence[];
  /** Dynamic European half-goal/corner/card/stat lines are passed separately from the selection identity. */
  linePolicy?: "european_half" | "european_handicap";
  /** Explicit operator settlement semantics; never inferred from a market label. */
  settlementPolicy?: "iddaa_card_count" | "nesine_card_count" | "source_card_count";
  /** Reusable semantic outcomes for dynamic thresholds or player-name selections; numeric thresholds arrive separately only for threshold models. */
  selectionTemplates?: CanonicalSelection[];
  /** Dynamic operator choices: reusable over/under line outcomes, numeric threshold models, or player-name selections. */
  selectionModel?: "team_or_total_threshold" | "team_threshold" | "match_threshold" | "percentage_threshold" | "player_threshold" | "player_selection" | "over_under_line" | "handicap_result" | "both_halves_over_under";
  thresholdPolicy?: "integer_at_least" | "percentage_point";
  /** Official settlement clock; the provider may expose a different period only with separate evidence. */
  timeScope?: "regulation_90_plus_stoppage" | "first_half_plus_stoppage" | "second_half_plus_stoppage" | "first_half_added_time_only" | "second_half_added_time_only" | "half_time_interval_only" | "remaining_match_only" | "pre_match_only" | "regulation_plus_extra_time" | "extra_time_only" | "regulation_plus_extra_time_and_shootout";
}
export interface SourceMarketLabel {
  bookmaker: Bookmaker; rawMarketName: string; rawSelectionName: string;
  marketId: string; selectionId: string; verification: VerificationStatus; evidence: RuleEvidence[];
  /** Optional exact European half line for line-based markets. */
  line?: number;
  /** Dynamic numeric threshold for threshold-model markets; never treated as an Asian/European line. */
  threshold?: number;
  /** Independent European half-goal lines for the first and second halves. */
  firstHalfLine?: number;
  secondHalfLine?: number;
}
export interface MarketMappingResult {
  status: "matched" | "unknown" | "conflicted"; marketId?: string; selectionId?: string; line?: number; threshold?: number; firstHalfLine?: number; secondHalfLine?: number; subjectName?: string; subjectType?: "player" | "team" | "match"; period?: "full_match" | "first_half"; reason?: string;
}
