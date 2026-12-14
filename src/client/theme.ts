const THEME_KEY = "outfit:theme";
const systemTheme = matchMedia("(prefers-color-scheme: dark)");
function syncTheme() {
  const active = localStorage.getItem(THEME_KEY) || (systemTheme.matches ? "dark" : "light");
  document.documentElement.dataset.theme = active;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", active === "dark" ? "#101d1e" : "#f5f6f1");
}
export function initTheme() {
  syncTheme();
  systemTheme.addEventListener("change", syncTheme);
}

export function toggleTheme() {
  const current = document.documentElement.dataset.theme;
  localStorage.setItem(THEME_KEY, current === "dark" ? "light" : "dark");
  syncTheme();
}
