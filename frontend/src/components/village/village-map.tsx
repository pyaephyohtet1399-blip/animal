"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ChevronRight, MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DISTRICT_NAME_MM } from "@/config/app";
import {
  DISTRICT_FALLBACK,
  TOWNSHIP_COORDS,
  distanceKm,
} from "@/lib/location-coordinates";
import type { LocationNode } from "@/types/explorer";

export interface VillageMapProps {
  village: LocationNode;
  tract: LocationNode;
  township: LocationNode;
}

const MAPTILER_KEY = process.env.NEXT_PUBLIC_MAPTILER_KEY ?? "";

/** A village point is only trusted when it lands inside this radius of the township. */
const MAX_DISTANCE_FROM_TOWNSHIP_KM = 40;
const MIN_DISTANCE_TO_BE_MEANINGFUL_KM = 0.5;

const geocodeCache = new Map<string, [number, number] | null>();

/** Resolve a place name to (lat, lng); cached for the session. */
async function geocode(query: string): Promise<[number, number] | null> {
  if (!MAPTILER_KEY) return null;
  if (geocodeCache.has(query)) return geocodeCache.get(query) ?? null;
  try {
    const response = await fetch(
      `https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json?key=${MAPTILER_KEY}&limit=5`,
    );
    if (!response.ok) throw new Error("geocode failed");
    const body = (await response.json()) as {
      features?: { center?: [number, number] }[];
    };
    const center = body.features?.[0]?.center;
    const result: [number, number] | null =
      center && center.length === 2 ? [center[1], center[0]] : null;
    geocodeCache.set(query, result);
    return result;
  } catch {
    geocodeCache.set(query, null);
    return null;
  }
}

const embedUrl = (lat: number, lng: number, zoom: number, satellite: boolean): string =>
  `https://www.google.com/maps?q=${lat},${lng}&z=${zoom}&hl=my&output=embed${satellite ? "&t=k" : ""}`;

interface MapPoint {
  lat: number;
  lng: number;
  /** village = geocoded point validated inside the township; township = centre fallback */
  source: "village" | "township";
}

interface ResolvedPoint {
  key: string;
  point: MapPoint;
}

/**
 * Village location card. Ward/village coordinates are not stored in the
 * dataset, so a geocoded point is accepted only when it falls near the
 * verified township centre; otherwise the township area is shown.
 */
export function VillageMap({ village, tract, township }: VillageMapProps) {
  const [satellite, setSatellite] = useState(false);
  const [resolved, setResolved] = useState<ResolvedPoint | null>(null);

  const chainKey = `${village.name}|${township.name}`;
  const point = resolved?.key === chainKey ? resolved.point : null;

  useEffect(() => {
    let cancelled = false;
    const resolve = async () => {
      const townshipCenter = TOWNSHIP_COORDS[township.name] ?? DISTRICT_FALLBACK;
      const geocoded = await geocode(`${village.name}, ${township.name}, မြန်မာ`);
      if (cancelled) return;
      if (geocoded) {
        const distance = distanceKm(townshipCenter, geocoded);
        if (
          distance <= MAX_DISTANCE_FROM_TOWNSHIP_KM &&
          distance >= MIN_DISTANCE_TO_BE_MEANINGFUL_KM
        ) {
          setResolved({
            key: chainKey,
            point: { lat: geocoded[0], lng: geocoded[1], source: "village" },
          });
          return;
        }
      }
      setResolved({
        key: chainKey,
        point: {
          lat: townshipCenter[0],
          lng: townshipCenter[1],
          source: "township",
        },
      });
    };
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [chainKey, village.name, township.name]);

  const chain = [
    { label: DISTRICT_NAME_MM, code: "MMR0100" },
    { label: township.name, code: township.code },
    { label: tract.name, code: tract.code },
    { label: village.name, code: village.code },
  ];

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>ကျေးရွာ တည်နေရာ</CardTitle>
            <CardDescription>
              ခရိုင် → မြို့နယ် → ကျေးရွာအုပ်စု → ကျေးရွာ ကွင်းဆက် စစ်ဆေးပြီး ပြသသည်
            </CardDescription>
          </div>
          <div className="flex gap-2">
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
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {chain.map((node, index) => (
            <span key={node.code} className="flex items-center gap-1.5">
              {index > 0 ? (
                <ChevronRight className="size-3 text-muted-foreground" />
              ) : null}
              <span className="rounded-md bg-muted px-2 py-0.5 text-foreground">
                {node.label} <span className="text-muted-foreground">{node.code}</span>
              </span>
            </span>
          ))}
        </div>
      </CardHeader>

      <CardContent className="px-0 pb-0">
        {point ? (
          <>
            <iframe
              key={`${point.lat},${point.lng},${satellite}`}
              title={`Map of ${village.name}`}
              src={embedUrl(point.lat, point.lng, point.source === "village" ? 13 : 11, satellite)}
              className="h-[360px] w-full border-0"
              loading="lazy"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
            />
            <div className="flex items-start gap-2 border-t border-border px-4 py-3 text-xs">
              {point.source === "village" ? (
                <>
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
                  <p className="text-muted-foreground">
                    ကျေးရွာ coordinate ကို <strong>{township.name}</strong> မြို့နယ်အတွင်း
                    တွေ့ရှိသဖြင့် အတည်ပြု ပြသထားသည်။
                  </p>
                </>
              ) : (
                <>
                  <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <p className="text-muted-foreground">
                    ကျေးရွာ တိကျသော coordinate မရှိသေးသဖြင့်{" "}
                    <strong>{township.name}</strong> မြို့နယ် အတွင်းကို ပြသထားသည်။
                  </p>
                </>
              )}
            </div>
          </>
        ) : (
          <div className="h-[360px] animate-pulse bg-muted" />
        )}
      </CardContent>
    </Card>
  );
}
