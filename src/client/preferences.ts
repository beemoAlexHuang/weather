export const MORNING_KEY = "outfit:morningBias";
export const EVENING_KEY = "outfit:eveningBias";

export function currentBias() {
  const m = Number(localStorage.getItem(MORNING_KEY));
  const e = Number(localStorage.getItem(EVENING_KEY));
  return {
    morning: Number.isFinite(m) ? m : 0,
    evening: Number.isFinite(e) ? e : 0
  };
}
