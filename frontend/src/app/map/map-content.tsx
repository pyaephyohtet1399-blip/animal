"use client";

import { useMemo, useState } from "react";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DISTRICT_FALLBACK, TOWNSHIP_COORDS } from "@/lib/location-coordinates";
import {
  useGetRiskMapQuery,
  useGetTownshipsQuery,
} from "@/services/api/censusApi";
import type { RiskLevel } from "@/types/analytics";

const levelOf = (score: number): RiskLevel =>
  score >= 75 ? "critical" : score >= 50 ? "high" : score >= 25 ? "medium" : "low";

const badgeVariant = (level: RiskLevel) =>
  level === "critical"
    ? "destructive"
    : level === "high"
      ? "warning"
      : level === "medium"
        ? "info"
        : "success";

/** Classic Google Maps embed (no API key needed), like the reference page. */
const embedUrl = (
  lat: number,
  lng: number,
  zoom: number,
  satellite: boolean,
): string =>
  `https://www.google.com/maps?q=${lat},${lng}&z=${zoom}&hl=my&output=embed${satellite ? "&t=k" : ""}`;

export function MapContent() {
  const { data: risk } = useGetRiskMapQuery();
  const { data: townships } = useGetTownshipsQuery();
  const [selectedTsp, setSelectedTsp] = useState<string | null>(null);
  const [satellite, setSatellite] = useState(false);
  const [zoom, setZoom] = useState(11);

  const rows = useMemo(() => {
    return (townships ?? []).map((township) => {
      const villages =
        risk?.villages.filter((village) => village.tspCode === township.tspCode) ??
        [];
      const maxScore = villages.length
        ? Math.max(...villages.map((village) => village.riskScore))
        : 0;
      return {
        township,
        villages,
        maxScore,
        level: levelOf(maxScore),
        animals: villages.reduce((sum, village) => sum + village.total, 0),
      };
    });
  }, [townships, risk]);

  const selected =
    rows.find((row) => row.township.tspCode === selectedTsp) ?? rows[0];

  const [lat, lng] = selected
    ? (TOWNSHIP_COORDS[selected.township.tspName] ?? DISTRICT_FALLBACK)
    : DISTRICT_FALLBACK;

  const topVillages = risk?.villages.slice(0, 10) ?? [];

  const focusTownship = (tspCode: string, nextZoom = 11) => {
    setSelectedTsp(tspCode);
    setZoom(nextZoom);
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Risk Map"
        subtitle="အန္တရာယ် မြေပုံ"
        description="Google Maps ပေါ်တွင် မြို့နယ်အလိုက် ရောဂါဖြစ်ပွားနိုင်ခြေ အန္တရာယ်အဆင့်ကို ပြသသည်။"
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={satellite ? "outline" : "primary"}
                onClick={() => setSatellite(false)}
              >
                မြေပုံ
              </Button>
              <Button
                size="sm"
                variant={satellite ? "primary" : "outline"}
                onClick={() => setSatellite(true)}
              >
                ဂြိုဟ်တုမြင်ကွင်း
              </Button>
            </div>
            {selected ? (
              <p className="text-sm text-muted-foreground">
                {selected.township.tspName} · zoom {zoom}
              </p>
            ) : null}
          </div>
          <iframe
            key={`${lat},${lng},${zoom},${satellite}`}
            title="Risk map"
            src={embedUrl(lat, lng, zoom, satellite)}
            className="h-[560px] w-full border-0"
            loading="lazy"
            allowFullScreen
            referrerPolicy="no-referrer-when-downgrade"
          />
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>မြို့နယ်အလိုက် အန္တရာယ်</CardTitle>
            <CardDescription>
              နှိပ်လိုက်ရင် မြေပုံက ထိုနေရာသို့ ရွေ့သွားမည်
            </CardDescription>
          </CardHeader>
          <CardContent className="flex max-h-[560px] flex-col gap-1 overflow-y-auto">
            {rows.length ? (
              rows.map((row) => (
                <button
                  key={row.township.tspCode}
                  type="button"
                  onClick={() => focusTownship(row.township.tspCode)}
                  className={`flex items-center justify-between gap-3 rounded-md border-b border-border px-1 py-2 text-left text-sm transition-colors last:border-0 hover:bg-muted ${
                    selected?.township.tspCode === row.township.tspCode
                      ? "bg-muted"
                      : ""
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-medium">{row.township.tspName}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.township.tspCode} · ကျေးရွာ {row.villages.length} · တိရစ္ဆာန်{" "}
                      {row.animals}
                    </p>
                  </div>
                  <Badge variant={badgeVariant(row.level)}>{row.maxScore}%</Badge>
                </button>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">ဒေတာ မရှိသေးပါ။</p>
            )}

            <div className="mt-3 border-t border-border pt-3">
              <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                အန္တရာယ် အမြင့်ဆုံး ကျေးရွာများ
              </p>
              {topVillages.length ? (
                topVillages.map((village) => (
                  <button
                    key={village.wvCode}
                    type="button"
                    onClick={() => focusTownship(village.tspCode, 13)}
                    className="flex w-full items-center justify-between gap-3 rounded-md px-1 py-1.5 text-left text-sm transition-colors hover:bg-muted"
                  >
                    <span className="min-w-0 truncate">
                      {village.wvCode}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {village.tspCode}
                      </span>
                    </span>
                    <Badge variant={badgeVariant(village.riskLevel)}>
                      {village.riskScore}%
                    </Badge>
                  </button>
                ))
              ) : (
                <p className="text-sm text-muted-foreground">ဒေတာ မရှိသေးပါ။</p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
