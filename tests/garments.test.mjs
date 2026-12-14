import test from "node:test";
import assert from "node:assert/strict";
import { wearIcon } from "../src/client/garments.ts";

test("layered outfits, coats and insulated jackets have distinct silhouettes", () => {
  const icons = ["薄外套", "毛衣+薄外套", "厚外套", "羽絨", "全副武裝"].map(wearIcon);
  assert.equal(new Set(icons).size, icons.length);
  for (const icon of icons) assert.match(icon, /<svg .*aria-hidden="true"/);
});

test("unavailable data has no clothing icon", () => {
  assert.equal(wearIcon("未知"), "");
});
