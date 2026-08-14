import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the finished WebFS Studio application", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html lang="tr">/i);
  assert.match(html, /<title>WebFS Studio · Web Arayüzünden ESP32 Firmware Paketine<\/title>/i);
  assert.match(html, /Web arayüzünü/);
  assert.match(html, /Donanım &amp; API/);
  assert.match(html, /DC motor/);
  assert.match(html, /Özel I\/O/);
  assert.match(html, /WebFS \+ firmware üret/);
  assert.match(html, /Tam firmware paketi/);
  assert.match(html, /LED \+ Buton tam firmware örneği hazır/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Building your site/i);
});

test("keeps product metadata and wires the full firmware generator", async () => {
  const [page, firmware, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/firmware.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /function generateWebFs/);
  assert.match(page, /createZip/);
  assert.match(page, /generateFirmwareFiles/);
  assert.match(page, /discoverApiEndpoints/);
  assert.match(page, /Donanım &amp; API&apos;yi tanımla/);
  assert.match(page, /DC motor/);
  assert.match(page, /Özel I\/O ve sürücü hook/);
  assert.match(page, /Tam firmware paketi/);

  assert.match(firmware, /name: "firmware_arduino_esp32\.ino"/);
  assert.match(firmware, /name: "api_contract\.json"/);
  assert.match(firmware, /name: "FIRMWARE_README\.md"/);
  assert.match(firmware, /server\.on\("\/api\/status", HTTP_GET, sendStatus\)/);
  assert.match(layout, /openGraph/);
  assert.match(layout, /\/og-firmware\.png/);
  assert.doesNotMatch(page, /SkeletonPreview|codex-preview/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);

  await assert.rejects(
    access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)),
  );
  await access(new URL("../public/og.png", import.meta.url));
  await access(new URL("../public/og-firmware.png", import.meta.url));
  await access(new URL(".openai/hosting.json", templateRoot));
});

test("firmware source preserves motor, temperature, and unresolved-route safety", async () => {
  const firmware = await readFile(new URL("../app/firmware.ts", import.meta.url), "utf8");

  // Motor output starts at zero, input is bounded, and direction reversal first
  // removes PWM and both direction signals for the configured dead-time.
  assert.match(firmware, /const int nextSpeed = constrain\(speedValue, 0, 255\)/);
  assert.match(firmware, /constexpr uint16_t MOTOR_DIRECTION_DEAD_TIME_MS = 10/);
  assert.match(
    firmware,
    /if \(nextDirection != motorDirection\) \{[\s\S]*?ledcWrite\(MOTOR_PWM_PIN, 0\);[\s\S]*?digitalWrite\(MOTOR_IN1_PIN, LOW\);[\s\S]*?digitalWrite\(MOTOR_IN2_PIN, LOW\);[\s\S]*?delay\(MOTOR_DIRECTION_DEAD_TIME_MS\);[\s\S]*?\}/,
  );
  assert.match(
    firmware,
    /ledcAttach\(MOTOR_PWM_PIN, MOTOR_PWM_FREQUENCY, MOTOR_PWM_RESOLUTION\);[\s\S]*?ledcWrite\(MOTOR_PWM_PIN, 0\);/,
  );

  // Invalid sensor readings never become JSON NaN: status emits null/valid=false
  // and the dedicated endpoint reports service unavailable.
  assert.match(firmware, /float cachedTemperatureC = NAN/);
  assert.match(firmware, /cachedTemperatureC = temperatureValid \? value : NAN/);
  assert.match(firmware, /temperatureValid \? String\(cachedTemperatureC, 2\) : "null"/);
  assert.match(
    firmware,
    /server\.send\(503,[\s\S]{0,120}?celsius[\s\S]{0,40}?null[\s\S]{0,40}?valid[\s\S]{0,40}?false/,
  );
  assert.match(
    firmware,
    /server\.send\(200,[\s\S]{0,180}?String\(cachedTemperatureC, 2\)[\s\S]{0,80}?valid[\s\S]{0,40}?true/,
  );

  // A fetch discovered in uploaded UI code cannot silently fall through to a
  // static asset; an unmapped route is registered explicitly with HTTP 501.
  assert.match(
    firmware,
    /if \(configured\.has\(`\$\{route\.method\}:\$\{route\.path\}`\)\) continue/,
  );
  assert.match(firmware, /server\.on\("\$\{route\.path\}", \$\{webServerMethod\(route\.method\)\}/);
  assert.match(firmware, /server\.send\(501, "application\/json"/);
  assert.match(firmware, /Endpoint was discovered in the web UI but has no hardware mapping/);
  assert.match(
    firmware,
    /server\.on\("\/api\/status", HTTP_GET, sendStatus\);[\s\S]*?server\.onNotFound\(serveWebAsset\);/,
  );
});

test("first user upload replaces the starter demo instead of renaming its index", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

  assert.match(page, /const \[usingStarterDemo, setUsingStarterDemo\] = useState\(true\)/);
  assert.match(page, /const baseAssets = usingStarterDemo \? \[\] : assets/);
  assert.match(page, /const existing = new Set\(baseAssets\.map/);
  assert.match(page, /updateAssets\(\[\.\.\.baseAssets, \.\.\.nextAssets\]/);
  assert.match(page, /setUsingStarterDemo\(false\)/);
  assert.match(page, /setUsingStarterDemo\(true\)/);
  assert.match(page, /usingStarterDemo \? "örneğin yerine yüklendi" : "eklendi"/);
  assert.doesNotMatch(page, /updateAssets\(\[\.\.\.assets, \.\.\.nextAssets\]/);
});
