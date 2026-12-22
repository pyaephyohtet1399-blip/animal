/** Township centres as (lat, lng), resolved from the township names. */
export const TOWNSHIP_COORDS: Record<string, [number, number]> = {
  "မိတ္ထီလာ": [20.8814, 95.8619],
  "မလှိုင်": [21.0987, 95.647],
  "သာစည်": [20.8506, 96.0592],
  "ဝမ်းတွင်း": [21.0969, 96.03],
};

export const DISTRICT_FALLBACK: [number, number] = [20.8814, 95.8619];

/** Great-circle distance in kilometres between two (lat, lng) points. */
export const distanceKm = (
  a: [number, number],
  b: [number, number],
): number => {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) *
      Math.cos((b[0] * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};
