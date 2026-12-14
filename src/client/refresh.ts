// Taiwan's hour boundaries also fall on whole UTC hours. Recheck on resume
// because background tabs and installed mobile apps can suspend timers.
export function watchForecast(refresh: () => void) {
  let last = 0;
  function check() {
    const now = Date.now();
    if (!document.hidden && last && (now - last >= 1800000 ||
        Math.floor(last / 3600000) !== Math.floor(now / 3600000))) {
      refresh();
    }
  }
  document.addEventListener("visibilitychange", check);
  window.addEventListener("pageshow", check);
  setInterval(check, 15000);
  return () => { last = Date.now(); };
}
