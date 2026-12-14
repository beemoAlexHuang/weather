// ================= CONFIG =================
const DEFAULT_TZ = "Asia/Taipei";
const DEFAULT_TIMES = ["07:00", "12:00", "18:00"];
const CACHE_TTL_SECONDS = 1800; // 30 min
const DEFAULT_POP_RAIN_THRESHOLD = 30; // %

const TZ_OFFSET = "+08:00";
const WIND_STRONG_MS = 6;


// 改演算法/版面就改這個：一鍵切新 cache
const CACHE_VERSION = "current-v6";

// 想更保守（早晚偏冷）可調 0.5~1.5
const MORNING_BIAS_C = 0.0;
const EVENING_BIAS_C = 0.0;

type FetcherLike = { fetch: (request: Request) => Promise<Response> };
interface Env {
  CWA_ENDPOINT?: string;
  CWA_GQL_QUERY?: string;
  CWA_AUTH?: string;
  TIMES?: string;
  TZ?: string;
  POP_RAIN_THRESHOLD?: string | number;
  ASSETS?: FetcherLike;
}

// ================= ROUTER =================
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);

    // CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    // API
    if (url.pathname === "/api/outfit") return handleApi(request, env, ctx);

    // Static assets (frontend)
    if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
      if (url.pathname === "/" || url.pathname === "/ui") {
        const indexUrl = new URL(request.url);
        indexUrl.pathname = "/index.html";
        return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
      }
      if (url.pathname === "/mini") {
        const miniUrl = new URL(request.url);
        miniUrl.pathname = "/mini.html";
        return env.ASSETS.fetch(new Request(miniUrl.toString(), request));
      }
      const assetResponse = await env.ASSETS.fetch(request);
      if (assetResponse.status !== 404) return assetResponse;
    }

    // help
    return new Response(
      [
        "OK",
        "",
        `UI: ${url.origin}/`,
        `Mini: ${url.origin}/mini`,
        `API: ${url.origin}/api/outfit?lat=25.0330&lon=121.5654`,
        `Manifest: ${url.origin}/manifest.webmanifest`,
      ].join("\n"),
      { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  },
};

// ================= Frontend assets =================
// HTML/CSS/JS/manifest/sw/icon.svg are served from /public via Workers Assets.

// ================= API =================
async function handleApi(request: Request, env: Env, ctx: ExecutionContext) {
  const url = new URL(request.url);
  const debug = url.searchParams.get("debug") === "1";

  if (request.method !== "GET") {
    return json({ ok: false, error: "請使用 GET" }, 405, { ...corsHeaders(), Allow: "GET, OPTIONS" });
  }
  const lat = numeric(url.searchParams.get("lat"));
  const lon = numeric(url.searchParams.get("lon"));
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) {
    return json({ ok: false, error: "請提供有效的經緯度" }, 400, corsHeaders());
  }

  const tz = url.searchParams.get("tz") || env.TZ || DEFAULT_TZ;
  if (tz !== DEFAULT_TZ) {
    return json({ ok: false, error: "僅支援台灣時間 Asia/Taipei" }, 400, corsHeaders());
  }
  const now = Date.now();
  const taipei = new Date(now + 8 * 3600000).toISOString();
  const today = taipei.slice(0, 10);
  const date = url.searchParams.get("date") ?? today;
  const currentHour = date === today ? taipei.slice(11, 13) + ":00" : null;
  const midnight = Date.parse(date + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(midnight) ||
      new Date(midnight).toISOString().slice(0, 10) !== date) {
    return json({ ok: false, error: "請提供有效日期 YYYY-MM-DD" }, 400, corsHeaders());
  }
  const scheduled = (env.TIMES ? String(env.TIMES).split(",") : DEFAULT_TIMES).map(s => s.trim()).filter(Boolean);
  const times = currentHour
    ? [currentHour, ...scheduled.filter(time => time > currentHour).sort()]
    : scheduled;
  const popTh = env.POP_RAIN_THRESHOLD != null ? Number(env.POP_RAIN_THRESHOLD) : DEFAULT_POP_RAIN_THRESHOLD;
  const morningBias = numeric(url.searchParams.get("morningBias") ?? url.searchParams.get("mb") ?? MORNING_BIAS_C);
  const eveningBias = numeric(url.searchParams.get("eveningBias") ?? url.searchParams.get("eb") ?? EVENING_BIAS_C);
  if (!(Math.abs(morningBias) <= 3 && Math.abs(eveningBias) <= 3)) {
    return json({ ok: false, error: "早晚偏移須介於 -3 和 3°C" }, 400, corsHeaders());
  }
  const bias = { morning: morningBias, evening: eveningBias };

  if (!env.CWA_ENDPOINT || !env.CWA_GQL_QUERY || !env.CWA_AUTH) {
    return json({ ok: false, error: "Missing env: CWA_ENDPOINT, CWA_GQL_QUERY, CWA_AUTH(secret)" }, 500, corsHeaders());
  }

  const useCache = !debug;

  // Cache key is Request(URL). Cache API keys must be fully-qualified valid URLs.
  const cacheUrl = new URL(request.url);
  cacheUrl.pathname = "/__cache__/api-outfit";
  cacheUrl.search = "";
  cacheUrl.searchParams.set("lat", String(lat));
  cacheUrl.searchParams.set("lon", String(lon));
  cacheUrl.searchParams.set("date", date);
  cacheUrl.searchParams.set("tz", tz);
  if (currentHour) cacheUrl.searchParams.set("current", currentHour);
  cacheUrl.searchParams.set("times", times.join(","));
  cacheUrl.searchParams.set("popTh", String(popTh));
  cacheUrl.searchParams.set("v", CACHE_VERSION);
  cacheUrl.searchParams.set("mb", String(bias.morning));
  cacheUrl.searchParams.set("eb", String(bias.evening));

  const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });
  const cache = (caches as CacheStorage & { default: Cache }).default;
  if (useCache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  // CWA GraphQL: Authorization in URL, query in body (avoid header newline issues).
  const endpoint = new URL(env.CWA_ENDPOINT);
  endpoint.searchParams.set("Authorization", env.CWA_AUTH);

  const gql = String(env.CWA_GQL_QUERY);
  let payload: { errors?: unknown[]; data?: { town?: unknown } };
  try {
    const resp = await fetch(endpoint.toString(), {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ query: gql, variables: { Longitude: lon, Latitude: lat } }),
    });
    if (!resp.ok) throw new Error("CWA HTTP error");
    payload = await resp.json();
    if (payload?.errors?.length) throw new Error("CWA GraphQL error");
  } catch {
    return json({ ok: false, error: "暫時無法取得氣象署預報，請稍後再試" }, 502, corsHeaders());
  }

  let town = payload?.data?.town as any;
  if (Array.isArray(town)) town = town[0];
  const f72 = town?.forecast72hr;
  if (!f72) return json({ ok: false, error: "此位置暫無預報，請確認查詢地點" }, 502, corsHeaders());

  const tempPoints = flattenPointSeries_(f72?.Temperature?.Time, "DataTime", "Temperature");
  const windPoints = flattenPointSeries_(f72?.WindSpeed?.Time, "DataTime", "WindSpeed");
  const ciPoints = flattenComfortSeries_(f72?.ComfortIndex?.Time);

  const popIntervals = flattenIntervalSeries_(f72?.ProbabilityOfPrecipitation?.Time, "StartTime", "EndTime", "ProbabilityOfPrecipitation");
  const wxDescIntervals = flattenIntervalDesc_(f72?.WeatherDescription?.Time, "StartTime", "EndTime", "WeatherDescription");

  function periodAt(hhmm: string) {
    const hh = String(hhmm).trim();
    const targetMs = parseCwaTimeToMs(`${date}T${hh}:00`);

    const tempC = pointAt(tempPoints, targetMs)?.v ?? NaN;
    const wind = pointAt(windPoints, targetMs)?.v;
    const windMs = wind != null && wind >= 0 ? wind : NaN;
    const comfortDesc = pointAt(ciPoints, targetMs)?.d ?? null;

    const popPct = intervalAt(popIntervals, targetMs)?.v ?? NaN;
    const wxDesc = intervalAt(wxDescIntervals, targetMs)?.d ?? null;

    const advice = outfitAdvice({ tempC, windMs, popPct, wxDesc, popTh, hhmm: hh, bias });

    const item: any = {
      label: hh === currentHour ? "現在" : labelOfTime(hh),
      time: hh,
      wear: advice.wear,
      temperature_c: Number.isFinite(tempC) ? tempC : null,
      relative_humidity_pct: advice.humidity,
      apparent_temperature_c: advice.apparent,
      wind_ms: Number.isFinite(windMs) ? windMs : null,
      rain_probability_pct: Number.isFinite(popPct) ? popPct : null,
      rain: advice.rain,
      extras: advice.extras,
      feels_like_c: advice.feels_like_c,
    };
    if (debug) item._debug = { tempC, windMs, comfortDesc, popPct, wxDesc };
    return item;
  }

  const periods = times.map(periodAt);
  // Some CWA runs start after the current hour. Show the first available
  // same-day forecast explicitly, never as a current observation.
  if (currentHour && periods[0].temperature_c == null) {
    const tomorrow = parseCwaTimeToMs(date + "T00:00:00") + 86400000;
    const next = tempPoints.find(p => p.ms > now && p.ms < tomorrow && Number.isFinite(p.v));
    if (next) {
      const time = new Date(next.ms + 8 * 3600000).toISOString().slice(11, 16);
      if (!times.includes(time)) {
        periods.push(periodAt(time));
        periods.sort((a, b) => a.time.localeCompare(b.time));
      }
    }
  }

  const overall = overallOutfit({ periods, popTh, currentHour });

  const out = json(
    {
      ok: true,
      date,
      timezone: tz,
      location: { lat, lon },
      place: { ctyName: town?.ctyName ?? null, townName: town?.townName ?? null, villageName: town?.villageName ?? null },
      periods,
      overall,
    },
    200,
    corsHeaders()
  );

  // Do not let a browser reuse tomorrow's all-day plan after midnight.
  const ttl = Math.min(CACHE_TTL_SECONDS, Math.floor((3600000 - now % 3600000) / 1000));
  out.headers.set("Cache-Control", useCache ? `public, max-age=${ttl}` : "no-store");
  if (useCache) ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

// ================= Outfit logic =================
function labelOfTime(hhmm: string) {
  const s = String(hhmm || "").trim();
  const h = parseInt(s.split(":")[0], 10);
  if (!Number.isFinite(h)) return "";
  if (h < 10) return "早";
  if (h < 15) return "中";
  return "晚";
}

function timeBiasC(hhmm: string, bias?: { morning: number; evening: number }) {
  const s = String(hhmm || "").trim();
  const h = parseInt(s.split(":")[0], 10);
  if (!Number.isFinite(h)) return 0;
  if (h <= 8) return -(bias?.morning ?? MORNING_BIAS_C);
  if (h >= 17) return -(bias?.evening ?? EVENING_BIAS_C);
  return 0;
}

function wearFromFeelsC(f: number) {
  if (!Number.isFinite(f)) return "未知";
  if (f >= 34) return "超薄短袖/背心";
  if (f >= 30) return "短袖（排汗）";
  if (f >= 26) return "短袖";
  if (f >= 22) return "薄長袖";
  if (f >= 18) return "薄外套";
  if (f >= 14) return "毛衣+薄外套";
  if (f >= 10) return "厚外套";
  if (f >= 5) return "羽絨";
  return "全副武裝";
}

function parseCwaTimeToMs(s: string) {
  if (!s) return NaN;
  let t = String(s).trim();
  if (t.includes(" ") && !t.includes("T")) t = t.replace(" ", "T");
  const hasTz = /Z$|[+-]\d{2}:\d{2}$/.test(t);
  if (!hasTz) t = t + TZ_OFFSET;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? ms : NaN;
}

function parseSkyFromDesc(desc: string | null | undefined) {
  const s = String(desc || "").split(/[。；]|降雨機率/)[0];
  const sunny = s.includes("晴");
  const rainy = /雨|雷/.test(s);
  return { sunny, rainy };
}

// CWA descriptions contain either a single RH or the range for the period.
// Reject unknown formats instead of treating missing humidity as zero.
function humidityFromDescription(desc: string | null | undefined): number | null {
  const match = desc?.match(/相對濕度\s*(\d{1,3})(?:\s*[%％]?\s*(?:至|到|[-~～])\s*(\d{1,3}))?\s*[%％](?!\s*(?:至|到|[-~～]))/);
  if (!match) return null;
  const low = Number(match[1]);
  const high = Number(match[2] ?? match[1]);
  return low <= high && high <= 100 ? (low + high) / 2 : null;
}

// Australian Bureau of Meteorology, shaded apparent temperature (no radiation).
// https://www.bom.gov.au/info/thermal_stress/#atapproximation
function apparentTemperature(tempC: number, humidity: number | null, windMs: number) {
  if (!Number.isFinite(tempC) || humidity == null || !Number.isFinite(windMs)) return null;
  const pressureHpa = humidity / 100 * 6.105 * Math.exp(17.27 * tempC / (237.7 + tempC));
  return Math.round((tempC + 0.33 * pressureHpa - 0.70 * windMs - 4) * 10) / 10;
}

function outfitAdvice({ tempC, windMs, popPct, wxDesc, popTh, hhmm, bias }: {
  tempC: number;
  windMs: number;
  popPct: number;
  wxDesc: string | null | undefined;
  popTh: number;
  hhmm: string;
  bias?: { morning: number; evening: number };
}) {
  const { sunny, rainy } = parseSkyFromDesc(wxDesc);
  const humidity = humidityFromDescription(wxDesc);
  const apparent = apparentTemperature(tempC, humidity, windMs);
  // Preserve the API's personalized clothing temperature, separate from weather.
  const feels = Math.round(((apparent ?? tempC) + timeBiasC(hhmm, bias)) * 10) / 10;
  const wear = wearFromFeelsC(feels);

  let rain: boolean | null = null;
  if (Number.isFinite(popPct)) rain = popPct >= popTh;
  else if (typeof wxDesc === "string") rain = rainy;

  const extras: string[] = [];
  if (rain === true) extras.push("雨具/防水外層");
  if (sunny && hhmm >= "06:00" && hhmm < "18:00" && (apparent ?? tempC) >= 26) extras.push("帽子/防曬");
  if (humidity != null && humidity >= 75 && tempC >= 26) extras.push("悶熱，選透氣排汗衣物");
  if (Number.isFinite(windMs) && windMs >= WIND_STRONG_MS && Number.isFinite(feels) && feels <= 22) extras.push("防風外層");
  if (String(wxDesc || "").includes("雷")) extras.push("注意雷雨");

  return { wear, rain, extras, humidity, apparent, feels_like_c: Number.isFinite(feels) ? feels : null };
}

// ================= Series helpers =================
function numeric(value: unknown): number {
  if (typeof value === "number") return value;
  return typeof value === "string" && value.trim() ? Number(value) : NaN;
}

function flattenPointSeries_(arr: any[], timeKey: string, valueKey: string) {
  const out: { ms: number; v: number }[] = [];
  const a = Array.isArray(arr) ? arr : [];
  for (const x of a) {
    const ms = parseCwaTimeToMs(x?.[timeKey]);
    const v = numeric(x?.[valueKey]);
    if (Number.isFinite(ms)) out.push({ ms, v });
  }
  out.sort((p, q) => p.ms - q.ms);
  return out;
}

function flattenComfortSeries_(arr: any[]) {
  const out: { ms: number; d: string }[] = [];
  const a = Array.isArray(arr) ? arr : [];
  for (const x of a) {
    const ms = parseCwaTimeToMs(x?.DataTime);
    const d = x?.ComfortIndexDescription;
    if (Number.isFinite(ms) && typeof d === "string") out.push({ ms, d });
  }
  out.sort((p, q) => p.ms - q.ms);
  return out;
}

function flattenIntervalSeries_(arr: any[], startKey: string, endKey: string, valueKey: string) {
  const out: { s: number; e: number; v: number }[] = [];
  const a = Array.isArray(arr) ? arr : [];
  for (const x of a) {
    const s = parseCwaTimeToMs(x?.[startKey]);
    const e = parseCwaTimeToMs(x?.[endKey]);
    const v = numeric(x?.[valueKey]);
    if (Number.isFinite(s) && Number.isFinite(e)) out.push({ s, e, v: v >= 0 && v <= 100 ? v : NaN });
  }
  out.sort((p, q) => p.s - q.s);
  return out;
}

function flattenIntervalDesc_(arr: any[], startKey: string, endKey: string, descKey: string) {
  const out: { s: number; e: number; d: string }[] = [];
  const a = Array.isArray(arr) ? arr : [];
  for (const x of a) {
    const s = parseCwaTimeToMs(x?.[startKey]);
    const e = parseCwaTimeToMs(x?.[endKey]);
    const d = x?.[descKey];
    if (Number.isFinite(s) && Number.isFinite(e) && typeof d === "string") out.push({ s, e, d });
  }
  out.sort((p, q) => p.s - q.s);
  return out;
}

// CWA points are hourly or three-hourly. Never extrapolate across a full slot.
function pointAt<T extends { ms: number }>(points: T[], targetMs: number) {
  for (let i = points.length - 1; i >= 0; i--) {
    const age = targetMs - points[i].ms;
    if (age >= 0) return age < 3 * 3600000 ? points[i] : undefined;
  }
}

function intervalAt<T extends { s: number; e: number }>(intervals: T[], targetMs: number) {
  return intervals.find(it => it.s <= targetMs && targetMs < it.e);
}

function overallOutfit({ periods, popTh, currentHour }: {
  periods: any[]; popTh: number; currentHour: string | null;
}) {
  const first = currentHour ? periods.find(p => p.feels_like_c != null) : null;
  const feels = periods.map(p => p.feels_like_c).filter(Number.isFinite);
  const minFeels = feels.length ? Math.min(...feels) : NaN;
  const maxFeels = feels.length ? Math.max(...feels) : NaN;
  const swing = (Number.isFinite(minFeels) && Number.isFinite(maxFeels)) ? (maxFeels - minFeels) : NaN;

  const rainAny = periods.some(p => p.rain === true);
  const winds = periods.map(p => p.wind_ms).filter(Number.isFinite);
  const windMax = winds.length ? Math.max(...winds) : NaN;

  const plan = {
    for_time: first?.time ?? null,
    base: null as string | null,
    mid: null as string | null,
    shell: null as string | null,
    summary: null as string | null,
    tips: [] as string[],
    range: Number.isFinite(swing) ? { min_feels_like_c: minFeels, max_feels_like_c: maxFeels } : null
  };

  if (!Number.isFinite(swing)) {
    plan.summary = currentHour ? "今天剩餘時段暫無氣溫預報" : "這天的早、中、晚暫無氣溫預報";
    plan.tips.push("請切換日期或稍後再查詢");
  } else {
    plan.base = first?.wear ?? wearFromFeelsC(maxFeels);
    if (feels.length < periods.length) plan.tips.push("穿搭建議僅採用有氣溫預報的時段");
  }

  // Recommend only the extra layer needed at the coolest time.
  if (plan.base && wearFromFeelsC(minFeels) !== plan.base) {
    if (minFeels < 5) plan.mid = "加強保暖，備妥圍巾和手套";
    else if (minFeels < 10) plan.mid = "冷時換穿羽絨外套";
    else if (minFeels < 14) plan.mid = "冷時換穿厚外套";
    else if (minFeels < 18) plan.mid = plan.base === "薄外套" ? "冷時加穿毛衣" : "備妥毛衣和薄外套";
    else if (minFeels < 22) plan.mid = "帶件薄外套";
    else if (minFeels < 26) plan.mid = "帶件薄長袖";
  }

  if (rainAny) plan.shell = "輕薄防水外層（可收納）";
  else if (Number.isFinite(windMax) && windMax >= WIND_STRONG_MS) plan.shell = "外層選防風材質";

  const heading = first ? (first.time === currentHour ? "現在穿" : first.time + " 建議穿")
    : feels.length === periods.length ? "一套到底" : "建議穿搭";
  if (plan.base) plan.summary =
    `${heading}：${plan.base}` +
    (plan.mid ? ` + ${plan.mid}` : "") +
    (plan.shell ? ` +（備）${plan.shell}` : "");

  if (rainAny) plan.tips.push(periods.some(p => p.rain_probability_pct != null && p.rain_probability_pct >= popTh)
    ? `降雨機率達 ${popTh}% 以上，建議帶雨具`
    : "預報提及降雨，建議帶雨具");
  if (Number.isFinite(windMax) && windMax >= WIND_STRONG_MS) plan.tips.push("風偏大：外層選防風更舒服");
  if (swing > 4) {
    plan.tips.push("時段間溫差較大，建議分層穿搭");
  }
  return plan;
}

// ================= Utils =================
function json(obj: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extraHeaders },
  });
}

function corsHeaders() {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET,OPTIONS",
    "access-control-allow-headers": "Content-Type,Accept",
  };
}
