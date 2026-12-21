"use client";

import { useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap, Marker as MapLibreMarker } from "maplibre-gl";
import { MapPinned } from "lucide-react";

import "maplibre-gl/dist/maplibre-gl.css";

import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  useGetRiskMapQuery,
  useGetTownshipsQuery,
} from "@/services/api/censusApi";
import type { RiskLevel } from "@/types/analytics";

const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY ?? "";
const DISTRICT_CENTER: [number, number] = [95.86, 20.88];

const RISK_COLOR: Record<RiskLevel, string> = {
  critical: "#dc2626",
  high: "#ea580c",
  medium: "#d97706",
  low: "#16a34a",
};

/** Approximate township centres, used until geocoding is wired in. */
const TOWNSHIP_FALLBACK: Record<string, [number, number]> = {
  "မိတ္ထီလာ": [95.86, 20.88],
  "မလှိုင်": [95.6, 21.08],
  "သာစည်": [96.1, 20.79],
  "ဝမ်းတွင်း": [96.05, 21.1],
};

const levelOf = (score: number): RiskLevel =>
  score >= 75 ? "critical" : score >= 50 ? "high" : score >= 25 ? "medium" : "low";

export function MapContent() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<MapLibreMarker[]>([]);
  const geocodeCacheRef = useRef<Record<string, [number, number]>>({});
  const [mapReady, setMapReady] = useState(false);
  const { data: risk } = useGetRiskMapQuery();
  const { data: townships } = useGetTownshipsQuery();

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (!containerRef.current || mapRef.current || !MAPTILER_KEY) return;
      const maplibregl = await import("maplibre-gl");
      if (cancelled || !containerRef.current) return;
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`,
        center: DISTRICT_CENTER,
        zoom: 8,
      });
      map.addControl(new maplibregl.NavigationControl(), "top-right");
      map.addControl(new maplibregl.ScaleControl(), "bottom-left");
      map.on("load", () => setMapReady(true));
      mapRef.current = map;
    };
    void init();
    return () => {
      cancelled = true;
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !risk || !townships || !mapRef.current) return;
    let cancelled = false;
    const draw = async () => {
      const maplibregl = await import("maplibre-gl");
      if (cancelled || !mapRef.current) return;
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];

      const geocodeTownship = async (
        name: string,
      ): Promise<[number, number] | null> => {
        const cached = geocodeCacheRef.current[name];
        if (cached) return cached;
        try {
          const response = await fetch(
            `https://api.maptiler.com/geocoding/${encodeURIComponent(name)}.json?key=${MAPTILER_KEY}&limit=1`,
          );
          if (!response.ok) return null;
          const body = (await response.json()) as {
            features?: { center?: [number, number] }[];
          };
          const center = body.features?.[0]?.center;
          if (center && center.length === 2) {
            geocodeCacheRef.current[name] = center;
            return center;
          }
        } catch {
          /* fall back to the hardcoded centre */
        }
        return null;
      };

      for (const township of townships) {
        if (cancelled || !mapRef.current) return;
        const villages = risk.villages.filter(
          (village) => village.tspCode === township.tspCode,
        );
        const maxScore = villages.length
          ? Math.max(...villages.map((village) => village.riskScore))
          : 0;
        const level = levelOf(maxScore);
        const center =
          (await geocodeTownship(township.tspName)) ??
          TOWNSHIP_FALLBACK[township.tspName] ??
          DISTRICT_CENTER;
        if (cancelled || !mapRef.current) return;

        const element = document.createElement("div");
        element.className =
          "flex size-10 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white shadow-lg";
        element.style.backgroundColor = RISK_COLOR[level];
        element.textContent = String(maxScore);

        const popup = new maplibregl.Popup({ offset: 14 }).setHTML(
          `<strong>${township.tspName}</strong><br/>${township.tspCode}<br/>ကျေးရွာ: ${villages.length}<br/>Max risk: ${maxScore}%`,
        );

        const marker = new maplibregl.Marker({ element })
          .setLngLat(center)
          .setPopup(popup)
          .addTo(mapRef.current as MapLibreMap);
        markersRef.current.push(marker);
      }
    };
    void draw();
    return () => {
      cancelled = true;
    };
  }, [mapReady, risk, townships]);

  const topVillages = risk?.villages.slice(0, 10) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Risk Map"
        subtitle="အန္တရာယ် မြေပုံ"
        description="MapTiler မြေပုံပေါ်တွင် မြို့နယ်အလိုက် ရောဂါဖြစ်ပွားနိုင်ခြေ အန္တရာယ်အဆင့်ကို ပြသသည်။"
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden">
          {MAPTILER_KEY ? (
            <div ref={containerRef} className="h-[560px] w-full" />
          ) : (
            <div className="flex h-[560px] flex-col items-center justify-center gap-3 p-8 text-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                <MapPinned className="size-6" />
              </span>
              <p className="text-sm font-medium">MapTiler API key လိုအပ်ပါသည်</p>
              <p className="max-w-md text-sm text-muted-foreground">
                maptiler.com မှာ key တစ်ခု ရယူပြီး{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                  frontend/.env.local
                </code>{" "}
                ထဲမှာ{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-xs">
                  NEXT_PUBLIC_MAPTILER_KEY=သင့်_key
                </code>{" "}
                ထည့်ပြီး app ကို ပြန် restart လုပ်ပါ။
              </p>
            </div>
          )}
        </Card>

        <Card className="flex flex-col">
          <CardHeader>
            <CardTitle>အန္တရာယ် အမြင့်ဆုံး ကျေးရွာများ</CardTitle>
            <CardDescription>
              အနီရောင် = critical၊ လိမ္မော် = high၊ ဝါ = medium၊ အစိမ်း = low
            </CardDescription>
          </CardHeader>
          <CardContent className="flex max-h-[560px] flex-col gap-1 overflow-y-auto">
            {topVillages.length ? (
              topVillages.map((village) => (
                <div
                  key={village.wvCode}
                  className="flex items-center justify-between gap-3 border-b border-border py-2 text-sm last:border-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{village.wvCode}</p>
                    <p className="text-xs text-muted-foreground">
                      {village.tspCode} · ကောင်ရေ {village.total}
                    </p>
                  </div>
                  <Badge
                    variant={
                      village.riskLevel === "critical"
                        ? "destructive"
                        : village.riskLevel === "high"
                          ? "warning"
                          : village.riskLevel === "medium"
                            ? "info"
                            : "success"
                    }
                  >
                    {village.riskScore}%
                  </Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">ဒေတာ မရှိသေးပါ။</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
