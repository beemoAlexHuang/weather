import { watchForecast } from "./refresh";
import { initTheme } from "./theme";
import { currentBias } from "./preferences";

initTheme();
const KEY = "outfit:lastCoords";
const apiBase = "/api/outfit";

type ApiResponse = {
  ok: boolean;
  error?: string;
  date: string;
  place?: { ctyName?: string; townName?: string };
  overall?: { summary?: string };
  periods?: { label?: string; time?: string; wear: string; rain: boolean | null; rain_probability_pct?: number | null }[];
};

function getParams() {
  const q = new URLSearchParams(location.search);
  return { lat: q.get("lat"), lon: q.get("lon") };
}
function loadCoords(): { lat: number; lon: number } | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "null");
  } catch {
    return null;
  }
}
function set(id: string, t: string) {
  const el = document.getElementById(id);
  if (el) el.textContent = t;
}

let active: AbortController | undefined;
const markRequested = watchForecast(refresh);

async function run() {
  markRequested();
  active?.abort();
  const controller = new AbortController();
  active = controller;
  set("p", "");
  let { lat, lon } = getParams();
  if (!lat || !lon) {
    const last = loadCoords();
    if (last && last.lat && last.lon) { lat = String(last.lat); lon = String(last.lon); }
  }
  if (!lat || !lon) {
    set("s", "請先到主頁設定座標");
    set("m", "→ " + location.origin + "/");
    return;
  }
  const { morning, evening } = currentBias();
  const url = `${apiBase}?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}&mb=${morning}&eb=${evening}`;
  const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
  const data = await res.json() as ApiResponse;
  if (controller.signal.aborted) return;
  if (!data.ok) {
    set("s", "查詢失敗");
    set("m", data.error || "");
    return;
  }
  set("s", data.overall?.summary || "（無 summary）");
  set("m", `${data.place?.ctyName || ""}${data.place?.townName || ""}  ${data.date}`);
  const lines = (data.periods || []).map(x => {
    const rain = x.rain_probability_pct != null ? `降雨 ${x.rain_probability_pct}%` : x.rain ? "可能有雨" : "";
    return `${x.label === "現在" ? x.label : x.time || x.label}：${x.wear === "未知" ? "暫無預報" : x.wear}${rain ? (" · " + rain) : ""}`;
  });
  set("p", lines.join("｜"));
}

function refresh() {
  run().catch(error => {
    if (error?.name === "AbortError") return;
    set("s", "查詢失敗");
    set("m", "請檢查網路並重試");
  });
}
refresh();

function enablePullToRefresh() {
  let startY = 0;
  let pulling = false;
  const threshold = 70;

  window.addEventListener("touchstart", (e) => {
    if (window.scrollY !== 0) return;
    startY = e.touches[0].clientY;
    pulling = true;
  }, { passive: true });

  window.addEventListener("touchmove", (e) => {
    if (!pulling) return;
    const currentY = e.touches[0].clientY;
    if (currentY - startY > threshold) {
      pulling = false;
      location.reload();
    }
  }, { passive: true });

  window.addEventListener("touchend", () => {
    pulling = false;
  }, { passive: true });
}

enablePullToRefresh();
