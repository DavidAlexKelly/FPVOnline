/** Live wind for a place (kept apart from the map code, so free flight doesn't load the map library). */
import type { WeatherOptions } from "@fpvdronejs/core/wind";

/** Current wind at a place from Open-Meteo (free for non-commercial use). */
export async function liveWind(lng: number, lat: number): Promise<WeatherOptions | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const c = (
      (await res.json()) as { current: { wind_speed_10m: number; wind_direction_10m: number; wind_gusts_10m: number } }
    ).current;
    return {
      speed: c.wind_speed_10m,
      from: c.wind_direction_10m,
      gust: Math.max(0, c.wind_gusts_10m - c.wind_speed_10m),
      turbulence: c.wind_speed_10m > 8 ? "moderate" : "light",
    };
  } catch {
    return null;
  }
}
