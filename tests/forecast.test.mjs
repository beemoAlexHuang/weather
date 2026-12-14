import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.ts";

const env = { CWA_ENDPOINT: "https://example.org", CWA_AUTH: "mock", CWA_GQL_QUERY: "mock" };
const base = "https://example.org/api/outfit?";
const query = "lat=25&lon=121&date=2026-03-01";
const at = hour => "2026-03-01T" + hour + ":00:00+08:00";
const period = { StartTime: at("06"), EndTime: at("12") };
const forecast = {
  Temperature: { Time: ["06", "12", "18"].map(DataTime => ({ DataTime: at(DataTime), Temperature: "23" })) },
  WindSpeed: { Time: [{ DataTime: at("06"), WindSpeed: "7" }] },
  WeatherDescription: { Time: [{ ...period, WeatherDescription: "晴。降雨機率 0%。" }] },
  ProbabilityOfPrecipitation: { Time: [{ ...period, ProbabilityOfPrecipitation: "0" }] }
};

function setup(t, data = forecast) {
  const cache = new Map();
  globalThis.caches = { default: {
    match: key => cache.get(key.url)?.clone(),
    put: (key, response) => cache.set(key.url, response)
  }};
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: { town: [{ forecast72hr: data }] } }));
}
function request(search = query, method = "GET") {
  return worker.fetch(new Request(base + search, { method }), env, { waitUntil() {} });
}
async function get(extra = "") {
  const res = await request(query + extra);
  assert.equal(res.status, 200);
  return res.json();
}

test("reject invalid inputs before calling CWA", async t => {
  setup(t);
  for (const input of ["", "lat=&lon=121", "lat=91&lon=121", "lat=25&lon=181",
    "lat=25&lon=121&date=2026-02-29", query+"&tz=unknown", query+"&mb=4"]) {
    assert.equal((await request(input)).status, 400);
  }
  assert.equal((await request(query, "POST")).status, 405);
  assert.equal(fetch.mock.callCount(), 0);
});

test("cache isolates both preferences and reuses equivalent aliases", async t => {
  setup(t);
  for (const [params, expected] of [["", [23,23,23]], ["&mb=2", [21,23,23]],
    ["&morningBias=2", [21,23,23]], ["&eb=-1", [23,23,24]]]) {
    assert.deepEqual((await get(params)).periods.map(p => p.feels_like_c), expected);
  }
  assert.equal(fetch.mock.callCount(), 3);
});

test("wind advice is identical in normal and debug responses", async t => {
  setup(t);
  const result = await get();
  assert.match(result.overall.shell, /防風/);
  assert.equal(result.periods[0]._debug, undefined);
  assert.deepEqual(result.overall, (await get("&debug=1")).overall);
  assert.equal((await request(query+"&debug=1")).headers.get("cache-control"), "no-store");
});

test("rain intervals exclude their end and preserve zero probability", async t => {
  setup(t);
  const { periods } = await get();
  assert.deepEqual(periods.map(p => p.rain_probability_pct), [0,null,null]);
  assert.deepEqual(periods.map(p => p.rain), [false,null,null]);
});

test("missing temperatures and gaps never become zero or copy another period", async t => {
  setup(t, { Temperature: { Time: [
    { DataTime: at("05"), Temperature: 12 },
    { DataTime: at("06"), Temperature: null },
    { DataTime: at("12"), Temperature: "25" },
    { DataTime: at("18"), Temperature: "" }
  ] } });
  const { periods, overall } = await get();
  assert.deepEqual(periods.map(p => p.feels_like_c), [null,25,null]);
  assert.equal(overall.range.min_feels_like_c, 25);
  assert.equal(overall.mid, null);
});

test("no forecast gives no fabricated recommendation", async t => {
  setup(t, {});
  const { overall } = await get();
  assert.equal(overall.base, null);
  assert.match(overall.summary, /暫無/);
});

test("rain threshold is inclusive", async t => {
  setup(t, { ...forecast, ProbabilityOfPrecipitation: { Time: [{ ...period, ProbabilityOfPrecipitation: 30 }] } });
  assert.equal((await get()).periods[0].rain, true);
});

test("upstream errors return a controlled response", async t => {
  setup(t);
  for (const reply of [() => Response.json({ errors: ["mock"] }), () => new Response("mock"), () => { throw Error("mock"); }]) {
    fetch.mock.mockImplementation(reply);
    const result = await request();
    assert.equal(result.status, 502);
    assert.doesNotMatch(await result.text(), /mock/);
  }
});

test("layering never recommends the same light jacket twice", async t => {
  const data = structuredClone(forecast);
  setup(t, data);
  for (const [temps, expected] of [[[null,19.5,18], null], [[17,19,18], "冷時加穿毛衣"], [[19,26,22], "帶件薄外套"]]) {
    data.Temperature.Time.forEach((point, i) => { point.Temperature = temps[i]; });
    const { overall } = await get("&debug=1");
    assert.equal(overall.mid, expected);
    assert.equal(overall.summary.match(/薄外套/g)?.length, 1);
  }
});

function humidForecast(temp, wind, description) {
  const data = structuredClone(forecast);
  data.Temperature.Time[0].Temperature = temp;
  data.WindSpeed.Time[0].WindSpeed = wind;
  data.WeatherDescription.Time[0].WeatherDescription = description;
  return data;
}

test("hot humid weather raises apparent temperature without stacking sky adjustments", async t => {
  const data = humidForecast(30, 2, "晴。相對濕度60%。");
  setup(t, data);
  assert.equal((await get()).periods[0].apparent_temperature_c, 33);
  for (const sky of ["晴", "多雲", "陰有雨"]) {
    data.WeatherDescription.Time[0].WeatherDescription = sky + "。相對濕度85%。";
    const morning = (await get("&debug=1")).periods[0];
    assert.equal(morning.apparent_temperature_c, 36.5);
    assert.equal(morning.wear, "超薄短袖/背心");
    assert.ok(morning.extras.some(note => note.includes("排汗")));
  }
});

test("Taipei humidity ranges use their midpoint and bias changes only clothing", async t => {
  setup(t, humidForecast(18, 2, "陰。降雨機率10%。相對濕度74至75%。"));
  const morning = (await get("&mb=-1")).periods[0];
  assert.equal(morning.relative_humidity_pct, 74.5);
  assert.equal(morning.apparent_temperature_c, 17.7);
  assert.equal(morning.feels_like_c, 18.7);
  assert.equal(morning.wear, "薄外套");
});

test("wind affects warm forecasts and a rounded threshold matches the outfit", async t => {
  const data = humidForecast(26, 2, "相對濕度85％。");
  setup(t, data);
  const morning = (await get()).periods[0];
  assert.equal(morning.apparent_temperature_c, 30);
  assert.equal(morning.wear, "短袖（排汗）");
  data.WindSpeed.Time[0].WindSpeed = 6;
  assert.equal((await get("&debug=1")).periods[0].apparent_temperature_c, 27.2);
});

test("fallback to air temperature for invalid humidity or missing wind", async t => {
  const data = humidForecast(25, 1, "");
  setup(t, data);
  for (const [description, wind] of [["陰", 1], ["相對濕度101%", 1], ["相對濕度80至70%", 1],
    ["相對濕度70%", null], ["相對濕度70%", -1]]) {
    data.WeatherDescription.Time[0].WeatherDescription = description;
    data.WindSpeed.Time[0].WindSpeed = wind;
    const morning = (await get("&debug=1")).periods[0];
    assert.equal(morning.apparent_temperature_c, null);
    assert.equal(morning.feels_like_c, 25);
  }
});

function setTaipeiClock(t, local) {
  const now = t.mock.method(Date, "now", () => Date.parse(local + "+08:00"));
  return next => now.mock.mockImplementation(() => Date.parse(next + "+08:00"));
}

function hourlyForecast() {
  const day = structuredClone(forecast);
  day.Temperature.Time = [["00", 15], ["07", 16], ["12", 31], ["15", 21], ["18", 19], ["21", 13]]
    .map(([h, Temperature]) => ({ DataTime: at(h), Temperature }));
  day.ProbabilityOfPrecipitation.Time = [
    { StartTime: at("12"), EndTime: at("15"), ProbabilityOfPrecipitation: 90 },
    { StartTime: at("15"), EndTime: at("21"), ProbabilityOfPrecipitation: 10 }
  ];
  return day;
}

test("current outfit takes priority over a warmer noon and is not duplicated at 07:00", async t => {
  setup(t, hourlyForecast());
  setTaipeiClock(t, "2026-03-01T07:35");
  const { periods, overall } = await get();
  assert.deepEqual(periods.map(p => p.time), ["07:00","12:00","18:00"]);
  assert.equal(periods[0].label, "現在");
  assert.equal(overall.base, "毛衣+薄外套");
  assert.equal(overall.mid, null);
  assert.match(overall.shell, /防水/);
});

test("Taipei afternoon excludes expired rain and morning slots", async t => {
  setup(t, hourlyForecast());
  setTaipeiClock(t, "2026-03-01T15:49");
  const { periods, overall } = await get();
  assert.deepEqual(periods.map(p => p.time), ["15:00","18:00"]);
  assert.equal(overall.for_time, "15:00");
  assert.equal(overall.shell, null);
  assert.equal(overall.base, "薄外套");
});

test("late night uses the latest covered forecast and evening preference", async t => {
  setup(t, hourlyForecast());
  setTaipeiClock(t, "2026-03-01T23:40");
  const { periods, overall } = await get("&eb=1");
  assert.equal(periods.length, 1);
  assert.equal(periods[0].feels_like_c, 12);
  assert.equal(overall.base, "厚外套");
});

test("a missing current point falls forward explicitly without borrowing tomorrow", async t => {
  const day = hourlyForecast();
  day.Temperature.Time = [{ DataTime: at("16"), Temperature: 26 },
    { DataTime: "2026-03-02T00:00:00+08:00", Temperature: 30 }];
  setup(t, day);
  const advance = setTaipeiClock(t, "2026-03-01T15:49");
  const { periods, overall } = await get();
  assert.equal(periods[0].temperature_c, null);
  assert.equal(overall.for_time, "16:00");
  assert.match(overall.summary, /16:00/);
  advance("2026-03-01T23:30");
  assert.equal((await get()).overall.base, null);
});

test("cache turns over at Taipei midnight and the next hour", async t => {
  setup(t, hourlyForecast());
  const advance = setTaipeiClock(t, "2026-02-28T23:59:50");
  const tomorrow = await request();
  assert.equal(tomorrow.headers.get("cache-control"), "public, max-age=10");
  assert.equal((await tomorrow.json()).periods[0].label, "早");
  advance("2026-03-01T00:00:00");
  assert.equal((await get()).overall.for_time, "00:00");
  advance("2026-03-01T01:00:00");
  assert.equal((await get()).overall.for_time, "01:00");
  assert.equal(fetch.mock.callCount(), 3);
});

test("undated mini requests use Taiwan time even before UTC midnight", async t => {
  setup(t, hourlyForecast());
  setTaipeiClock(t, "2026-03-01T06:00");
  const result = await (await request("lat=25&lon=121")).json();
  assert.equal(result.date, "2026-03-01");
  assert.equal(result.periods[0].time, "06:00");
  assert.equal(result.overall.for_time, "07:00");
});
