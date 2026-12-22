"use client";

import { useMemo, useState } from "react";
import { Activity, AlertTriangle, ShieldAlert, TrendingUp } from "lucide-react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { AssistantChat } from "@/components/analytics/assistant-chat";
import {
  CHART_AXIS_TICK,
  CHART_GRID_STROKE,
  CHART_SERIES_COLORS,
  CHART_TOOLTIP_PROPS,
} from "@/components/charts/chart-config";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { apiErrorMessage } from "@/services/api/api-error";
import {
  useGetAnomaliesQuery,
  useGetCompareQuery,
  useGetForecastQuery,
  useGetRiskMapQuery,
} from "@/services/api/censusApi";
import type {
  ForecastMetric,
  RiskLevel,
  TrendGranularity,
} from "@/types/analytics";

const RISK_BADGE: Record<
  RiskLevel,
  "destructive" | "warning" | "info" | "success"
> = {
  critical: "destructive",
  high: "warning",
  medium: "info",
  low: "success",
};

const GRANULARITIES: { value: TrendGranularity; label: string }[] = [
  { value: "day", label: "နေ့အလိုက်" },
  { value: "month", label: "လအလိုက်" },
  { value: "year", label: "နှစ်အလိုက်" },
];

const METRICS: { value: ForecastMetric; label: string }[] = [
  { value: "total", label: "စုစုပေါင်း" },
  { value: "big", label: "နွား/ကျွဲ/မြင်း" },
  { value: "small", label: "အသေးစား" },
  { value: "poultry", label: "ကြက်/ဘဲ" },
  { value: "breeding", label: "မျိုးပွား" },
];

export function AnalyticsContent() {
  const [granularity, setGranularity] = useState<TrendGranularity>("month");
  const [metric, setMetric] = useState<ForecastMetric>("total");

  const { data: risk, error: riskError, isError: riskIsError } = useGetRiskMapQuery();
  const { data: anomalies, isError: anomalyIsError, error: anomalyError } = useGetAnomaliesQuery();
  const { data: forecast } = useGetForecastQuery({
    granularity,
    months: 6,
    metric,
  });
  const { data: compare } = useGetCompareQuery(granularity);

  const chartData = useMemo(() => {
    if (!forecast) return [];
    return [
      ...forecast.history.map((point) => ({
        period: point.period,
        actual: point.value as number | null,
        predicted: null as number | null,
      })),
      ...forecast.forecast.map((point) => ({
        period: point.period,
        actual: null as number | null,
        predicted: point.predicted,
      })),
    ];
  }, [forecast]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="AI Analytics"
        subtitle="AI ဆန်းစစ်ချက်"
        description="ကျေးရွာအလိုက် ရောဂါအန္တရာယ်၊ ဒေတာထူးဆန်းမှု၊ ကောင်ရေခန့်မှန်းချက်နှင့် မြန်မာဘာသာ AI အကူအညီ။"
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Villages analysed"
          labelMm="စစ်ဆေးခဲ့သော ကျေးရွာ"
          value={risk?.summary.total ?? "…"}
          icon={Activity}
        />
        <StatCard
          label="Critical risk"
          labelMm="အန္တရာယ် အမြင့်ဆုံး"
          value={risk?.summary.critical ?? "…"}
          icon={ShieldAlert}
        />
        <StatCard
          label="High risk"
          labelMm="အန္တရာယ် မြင့်"
          value={risk?.summary.high ?? "…"}
          icon={AlertTriangle}
        />
        <StatCard
          label="Forecast growth"
          labelMm="တိုးတက်မှု ခန့်မှန်း / အချိန်ကာလ"
          value={forecast ? `${forecast.growthRatePerPeriod}%` : "…"}
          icon={TrendingUp}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>ကျေးရွာ အန္တရာယ်အဆင့်</CardTitle>
            <CardDescription>
              သိပ်သည်းမှု၊ မျိုးစိတ်အလေးချိန် ပေါင်းစပ်တွက်ထားသော risk score (၁၀၀ = အမြင့်ဆုံး)
            </CardDescription>
          </CardHeader>
          <CardContent className="flex max-h-[420px] flex-col gap-1 overflow-y-auto">
            {riskIsError ? (
              <p className="text-sm text-destructive">{apiErrorMessage(riskError)}</p>
            ) : risk?.villages.length ? (
              risk.villages.slice(0, 20).map((village) => (
                <div
                  key={village.wvCode}
                  className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{village.wvCode}</p>
                    <p className="text-xs text-muted-foreground">
                      {village.tspCode} · စာရင်း {village.surveys} ခု · ကောင်ရေ {village.total}
                    </p>
                  </div>
                  <Badge variant={RISK_BADGE[village.riskLevel]}>
                    {village.riskLevel} · {village.riskScore}%
                  </Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">ဒေတာ မရှိသေးပါ။</p>
            )}
          </CardContent>
        </Card>

        <AssistantChat />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>ကာလချင်း နှိုင်းယှဉ်ချက်</CardTitle>
            <CardDescription>
              ယခင်ကာလနှင့် ယခုကာလ ကောင်ရေ တိုး/လျော့ (လက်ရှိ ခွဲခြမ်းစိတ်ဖြေးမှု: {granularity})
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {compare?.changes.length ? (
              compare.changes.map((change) => {
                const total = change.delta.total;
                const up = (total?.value ?? 0) >= 0;
                return (
                  <div key={`${change.from}-${change.to}`}>
                    <p className="text-sm font-medium">
                      {change.from} → {change.to}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-2 text-xs">
                      <Badge variant={up ? "success" : "destructive"}>
                        {up ? "▲ တိုး" : "▼ လျော့"} {total?.value ?? 0}
                        {total?.percent != null ? ` (${total.percent}%)` : ""}
                      </Badge>
                      <Badge variant="outline">
                        အိမ်ထောင်စု {(change.delta.surveys?.value ?? 0) >= 0 ? "+" : ""}
                        {change.delta.surveys?.value ?? 0}
                      </Badge>
                      <Badge variant="outline">
                        နွား/ကျွဲ {(change.delta.big?.value ?? 0) >= 0 ? "+" : ""}
                        {change.delta.big?.value ?? 0}
                      </Badge>
                      <Badge variant="outline">
                        ကြက်/ဘဲ {(change.delta.poultry?.value ?? 0) >= 0 ? "+" : ""}
                        {change.delta.poultry?.value ?? 0}
                      </Badge>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-muted-foreground">
                {compare?.note ??
                  "နှိုင်းယှဉ်ရန် ကာလ ၂ ခု မလုံလောက်သေးပါ။ ယခင်နှစ် စာရင်းများ ရှိမှ တိုး/လျော့ ပြမည်။"}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="gap-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>ကောင်ရေ ခန့်မှန်းချက် (Forecast)</CardTitle>
                <CardDescription>
                  လက်ရှိစာရင်းမှ နောင် ၆ ကာလကို linear regression ဖြင့် ခန့်မှန်း
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <Select
                  value={granularity}
                  onChange={(event) =>
                    setGranularity(event.target.value as TrendGranularity)
                  }
                  aria-label="Granularity"
                  className="h-8 w-28 py-0 text-xs"
                >
                  {GRANULARITIES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
                <Select
                  value={metric}
                  onChange={(event) =>
                    setMetric(event.target.value as ForecastMetric)
                  }
                  aria-label="Metric"
                  className="h-8 w-32 py-0 text-xs"
                >
                  {METRICS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {chartData.length ? (
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={chartData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid
                      stroke={CHART_GRID_STROKE}
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="period"
                      tick={CHART_AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tick={CHART_AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip {...CHART_TOOLTIP_PROPS} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Line
                      type="monotone"
                      dataKey="actual"
                      name="လက်ရှိ"
                      stroke={CHART_SERIES_COLORS[0]}
                      strokeWidth={2}
                      dot={false}
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      dataKey="predicted"
                      name="ခန့်မှန်း"
                      stroke={CHART_SERIES_COLORS[1]}
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      dot={false}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                ခန့်မှန်းရန် ဒေတာ မလုံလောက်သေးပါ။
              </p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              နည်းလမ်း: {forecast?.method ?? "…"} · R²: {forecast?.r2 ?? "…"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>ဒေတာ ထူးဆန်းမှုများ</CardTitle>
            <CardDescription>
              z-score နှင့် IQR fence ဖြင့် စစ်ဆေးထားသည် ({anomalies?.checked ?? 0} ကျေးရွာ)
            </CardDescription>
          </CardHeader>
          <CardContent className="flex max-h-[420px] flex-col gap-1 overflow-y-auto">
            {anomalyIsError ? (
              <p className="text-sm text-destructive">
                {apiErrorMessage(anomalyError)}
              </p>
            ) : anomalies?.flagged.length ? (
              anomalies.flagged.slice(0, 12).map((village) => (
                <div
                  key={village.wvCode}
                  className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{village.wvCode}</p>
                    <p className="text-xs text-muted-foreground">
                      {village.reasons.join(", ")} · z = {village.zScore}
                    </p>
                  </div>
                  <Badge variant="warning">score {village.anomalyScore}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">
                ထူးဆန်းမှု မတွေ့ပါ။
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
