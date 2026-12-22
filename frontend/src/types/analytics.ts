/** Shapes returned by the backend analytics + assistant endpoints. */

export type RiskLevel = "critical" | "high" | "medium" | "low";

export interface RiskVillage {
  wvCode: string;
  tspCode: string;
  surveys: number;
  total: number;
  weightedLoad: number;
  riskScore: number;
  riskLevel: RiskLevel;
  factors: { density: number; poultryShare: number };
}

export interface RiskMapResponse {
  villages: RiskVillage[];
  summary: { total: number; critical: number; high: number; medium: number; low: number };
}

export interface AnomalyVillage {
  wvCode: string;
  tspCode: string;
  surveys: number;
  total: number;
  zScore: number;
  anomalyScore: number;
  reasons: string[];
}

export interface AnomalyResponse {
  flagged: AnomalyVillage[];
  checked: number;
  stats: {
    mean: number;
    std: number;
    median: number;
    q1: number;
    q3: number;
    zThreshold: number;
  };
}

export type TrendGranularity = "day" | "month" | "year";

export interface TrendPoint {
  period: string;
  surveys: number;
  big: number;
  small: number;
  poultry: number;
  breeding: number;
  total: number;
}

export interface TrendResponse {
  granularity: TrendGranularity;
  series: TrendPoint[];
}

export interface ForecastPoint {
  period: string;
  predicted: number;
  lower: number;
  upper: number;
}

export type ForecastMetric = "total" | "big" | "small" | "poultry" | "breeding";

export interface ForecastResponse {
  method: string;
  granularity: TrendGranularity;
  metric: ForecastMetric;
  growthRatePerPeriod: number;
  r2: number;
  history: { period: string; value: number }[];
  forecast: ForecastPoint[];
}

export interface CompareMetricDelta {
  value: number;
  percent: number | null;
}

export interface CompareChange {
  from: string;
  to: string;
  delta: Record<string, CompareMetricDelta>;
}

export interface ComparePeriod {
  period: string;
  surveys: number;
  villages: number;
  big: number;
  small: number;
  poultry: number;
  breeding: number;
  total: number;
}

export interface CompareResponse {
  granularity: TrendGranularity;
  series: ComparePeriod[];
  changes: CompareChange[];
  hasComparisonData: boolean;
  note: string | null;
}

export interface AssistantLocation {
  level: string;
  code: string;
  name: string;
}

export interface AssistantToolCall {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
}

export interface AssistantChatReply {
  reply: string;
  toolCalls: AssistantToolCall[];
}

export interface AssistantChatTurn {
  role: "user" | "assistant";
  text: string;
}

export interface AssistantAnswer {
  intent: "count" | "risk" | "anomaly";
  entities: {
    animalType: string | null;
    location: AssistantLocation | null;
  };
  answer: string;
  data: unknown;
}
