// Small, self-contained illustrations. Keep the outline and seams legible at 40px.
function garment(color: string, shapes: string) {
  return `<svg class="garment" viewBox="0 0 48 48" aria-hidden="true" focusable="false"
    fill="${color}" stroke="#243e43" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">
    ${shapes}
  </svg>`;
}

const sleeves = `<path d="M17 6 10 9Q7 10 6 15L2 36Q2 38 4 39L9 40Q11 40 11 38L14 24H34L37 38Q37 40 39 40L44 39Q46 38 46 36L42 15Q41 10 38 9L31 6Z"/>
  <path fill="none" d="m3 34 8 2m26 0 8-2"/> `;

function jacket(layered: boolean) {
  const inside = layered
    ? `<path fill="#de7054" d="M17 6H31L29 43H19Z"/>
       <path fill="#fff1d4" d="M18 6Q24 13 30 6V11Q24 18 18 11Z"/>
       <path fill="none" stroke="#ffe1b2" stroke-width="2.3" d="m20 22 2 2 2-2 2 2 2-2M20 28H28"/>`
    : `<path d="M24 14V43"/><path stroke="#fff0bd" d="M26 17V40"/>`;
  return garment("#f6b451", `${sleeves}
    <path d="M12 17V41Q12 43 14 43H34Q36 43 36 41V17" />
    <path fill="#995734" d="M17 6Q24 3 31 6L24 15Z"/>
    ${inside}
    <path fill="#ffda83" d="M17 5 13 11 18 16 24 13ZM31 5 35 11 30 16 24 13Z"/>
    <path fill="none" d="m17 29-3 5m17-5 3 5M13 39h5m12 0h5"/>`);
}

function puffer(scarf: boolean) {
  return garment("#84b5ee", `
    <path fill="#517fb4" d="M14 12C9-2 39-2 34 12Z"/>
    <path d="M14 9Q7 9 6 15L2 34Q1 40 9 40L13 34V40Q13 44 18 44H30Q35 44 35 40V34L39 40Q47 40 46 34L42 15Q41 9 34 9Z"/>
    <path fill="#6598d3" d="M15 6Q24 10 33 6L34 13Q24 17 14 13Z"/>
    <path fill="none" d="M13 17V35M35 17V35M24 9V44M5 20l8 2q11 3 22 0l8-2M4 28l9 2q11 3 22 0l9-2M13 38q11 3 22 0"/>
    <path stroke="#e3f5ff" d="M17 18h3m-3 8h3m-3 8h3"/>
    ${scarf ? '<path fill="#ff835f" d="M13 8Q24 13 35 8L36 15 31 17 34 29 27 31 24 18Q16 18 12 15Z"/>' : ''}`);
}

function coat() {
  return garment("#ca9466", `${sleeves}
    <path d="M13 16 11 43Q24 46 37 43L35 16"/>
    <path fill="#fff0d1" d="M17 6Q24 3 31 6L24 21Z"/>
    <path fill="#e6b586" d="M17 5 12 12 17 13 15 16 24 23ZM31 5 36 12 31 13 33 16 24 23Z"/>
    <path d="M24 23V44m-8-15-2 5m18-5 2 5"/>
    <path stroke-width="3" d="M20 27h0m8 0h0m-8 7h0m8 0h0"/>`);
}

function pullover(knit: boolean) {
  return garment(knit ? "#e7826b" : "#8ad1bc", `${sleeves}
    <path d="M13 17V41Q24 44 35 41V17"/>
    <path fill="#fff4dc" d="M17 6Q24 4 31 6C30 15 18 15 17 6Z"/>
    <path d="M13 37Q24 40 35 37"/>
    ${knit
      ? '<path stroke="#fff4dc" stroke-width="3" fill="none" d="m15 21 3 3 6-6 6 6 3-3M16 29H32"/>'
      : '<path fill="#57ad99" d="M26 17H32V23L29 25 26 23Z"/>'}`);
}

function tee(sleeveless: boolean) {
  return garment(sleeveless ? "#a8ddea" : "#f7e9cf", `
    <path d="${sleeveless
      ? 'M18 6 13 7Q16 17 10 21L11 41Q24 43 37 41L38 21Q32 17 35 7L30 6C30 20 18 20 18 6Z'
      : 'M17 6 10 9Q8 10 7 12L2 20 10 25 13 20V41Q24 43 35 41V20L38 25 46 20 41 12Q40 10 38 9L31 6Q24 15 17 6Z'}"/>
    <path fill="#70bcac" d="M26 18H32V24L29 26 26 24Z"/>
    <path d="M14 37Q24 39 34 37"/>`);
}

export function wearIcon(wear: string) {
  if (wear.includes("羽絨") || wear.includes("全副武裝")) return puffer(wear.includes("全副武裝"));
  if (wear.includes("厚外套")) return coat();
  const knit = wear.includes("毛衣");
  if (wear.includes("外套")) return jacket(knit);
  if (knit || wear.includes("長袖")) return pullover(knit);
  if (wear.includes("短袖") || wear.includes("背心")) return tee(wear.includes("背心"));
  return "";
}
