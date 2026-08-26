import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const templateRoot = new URL("../", import.meta.url);
const firmwareTargets = [
  "arduino-esp32",
  "arduino-mega-w5500",
  "stm32duino-w5500",
  "stm32cube-lwip",
  "esp-idf",
  "generic-hal",
];

const legacyLwipHtml = `<!doctype html>
<html lang="tr"><head>
<meta http-equiv="refresh" content="1; url=/index.shtml">
<title>NUCLEO-F756ZG | BARE-METAL LWIP</title>
</head><body>
<strong><!--#count--></strong>
<span>LD1 PB0 <!--#green--></span>
<span>LD2 PB7 <!--#blue--></span>
<span>LD3 PB14 <!--#red--></span>
<span>B1 PC13</span>
<a href="/led.cgi?cmd=green_on">green on</a>
<a href="/led.cgi?cmd=green_off">green off</a>
<a href="/led.cgi?cmd=blue_on">blue on</a>
<a href="/led.cgi?cmd=blue_off">blue off</a>
<a href="/led.cgi?cmd=red_on">red on</a>
<a href="/led.cgi?cmd=red_off">red off</a>
<a href="/led.cgi?cmd=all_on">all on</a>
<a href="/led.cgi?cmd=all_off">all off</a>
</body></html>`;

function legacyLwipFixtureFiles() {
  const fixtures = [
    ["http/httpd_structs.h", "/* target SDK copy: excluded */"],
    ["http/httpd.c", "/* target SDK copy: excluded */"],
    ["http/generate_fsdata.ps1", "# old one-file generator: excluded"],
    ["http/fsdata.h", "/* deprecated header: excluded */"],
    ["http/fsdata.c", "/* stale generated data: excluded */"],
    ["http/fs.c", "/* target SDK copy: excluded */"],
    ["http/fs/index.shtml", legacyLwipHtml],
  ];
  return fixtures.map(([relativePath, content], index) => {
    const bytes = new TextEncoder().encode(content);
    return {
      relativePath,
      name: relativePath.split("/").at(-1),
      type: "",
      size: bytes.length,
      lastModified: index,
      bytes,
    };
  });
}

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

test("server-renders the automatic WebFS Studio workflow", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html lang="tr">/i);
  assert.match(html, /<title>WebFS Studio\b/i);
  assert.match(html, /YEREL DÖNÜŞTÜRME/);
  assert.match(html, /Web dosyalarınız/);
  assert.match(html, /Dosyalar cihazınızdan çıkmaz/);
  assert.match(html, /Gelişmiş ayarlar/);
  assert.match(html, /Donanım &amp; API/);
  assert.match(html, /HEDEF SEÇİMİ/);
  assert.match(html, /Otomatik/);
  assert.match(html, /Kendim seçeyim/);
  assert.match(html, /SİSTEMİN SEÇTİĞİ HEDEF/);
  assert.match(html, /Generic C\/HAL/);
  assert.match(html, /Kart bilgisi bulunamadı; güvenli ve taşınabilir C\/HAL profili seçildi/);
  assert.match(html, /Portable HAL/);
  assert.match(html, /Paketi oluştur/);
  assert.match(html, /Paket hazır/);
  assert.match(html, /Paketi indir/);
  assert.doesNotMatch(html, /Kart ve altyapı/);
  assert.doesNotMatch(html, /Önizleme|SİMÜLASYON/);
  assert.doesNotMatch(html, /Hedefe özel kaynak paketi/);
  assert.doesNotMatch(html, /Üretilen dosyaları incele/);
  assert.doesNotMatch(html, /Hedef toolchain ile derle/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Building your site/i);
});

test("keeps product metadata and wires the target-aware generators", async () => {
  const [page, recommendation, firmware, platforms, portable, layout, packageJson, gitignore] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/target-recommendation.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/firmware.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/platforms.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/portable-firmware.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../.gitignore", import.meta.url), "utf8"),
  ]);

  assert.match(page, /function generateWebFs/);
  assert.match(page, /createZip/);
  assert.match(page, /generateFirmwareFiles/);
  assert.match(page, /discoverApiEndpoints/);
  assert.match(page, /PLATFORM_PROFILES/);
  assert.match(page, /type FirmwareTarget/);
  assert.match(page, /type TargetSelectionMode = "automatic" \| "manual"/);
  assert.match(page, /useState<TargetSelectionMode>\("automatic"\)/);
  assert.match(page, /recommendFirmwareTarget/);
  assert.match(page, /const TARGET_DEFAULT_PINS: Record<FirmwareTarget/);
  assert.match(page, /Object\.values\(PLATFORM_PROFILES\)\.map/);
  assert.match(page, /onChange=\{\(\) => selectTarget\(profile\.id\)\}/);
  assert.match(page, /targetSelectionMode === "manual"/);
  assert.match(page, /aria-pressed=\{targetSelectionMode === "automatic"\}/);
  assert.match(page, /createZip\(generated\)/);
  assert.match(page, /"application\/zip"/);
  assert.match(
    page,
    /generateFirmwareFiles\(\s*firmwareConfig,\s*discoveredEndpoints,\s*prefix,\s*target,/,
  );
  assert.match(page, /Donanım &amp; API&apos;yi tanımla/);
  assert.match(page, /DC motor/);
  assert.match(page, /Özel I\/O ve sürücü hook/);
  assert.match(recommendation, /return recommendation\("generic-hal", "fallback"\)/);
  assert.match(recommendation, /project\?\.dialect === "lwip-httpd-ssi-cgi"/);

  assert.match(firmware, /import \{ generatePortableFirmwareFiles \} from "\.\/portable-firmware"/);
  assert.match(firmware, /target: FirmwareTarget = "arduino-esp32"/);
  assert.match(firmware, /target === "arduino-esp32"/);
  assert.match(firmware, /generatePortableFirmwareFiles\(target, config, discovered, webfsPrefix\)/);
  assert.match(firmware, /name: "firmware_arduino_esp32\.ino"/);
  assert.match(firmware, /name: "api_contract\.json"/);
  assert.match(firmware, /name: "FIRMWARE_README\.md"/);
  assert.match(firmware, /firmwareSupport: profile\.firmwareSupport/);

  assert.match(platforms, /Record<FirmwareTarget, PlatformProfile>/);
  assert.match(portable, /export function generatePortableFirmwareFiles/);
  assert.match(portable, /firmware_arduino_mega_w5500\.ino/);
  assert.match(portable, /firmware_stm32duino_w5500\.ino/);
  assert.match(portable, /device_portable_hal\.h/);
  assert.match(portable, /target_http_adapter\.c/);
  assert.match(layout, /openGraph/);
  assert.match(layout, /\/og-multiboard\.png/);
  assert.doesNotMatch(page, /SkeletonPreview|codex-preview/);
  assert.doesNotMatch(page, /selectedId|selectedAsset|setSelectedId|asset-select|apple-refresh/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.doesNotMatch(packageJson, /drizzle-(?:orm|kit)|db:generate/);
  assert.match(gitignore, /^\/http\/$/m);

  await assert.rejects(
    access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)),
  );
  await assert.rejects(access(new URL("../app/chatgpt-auth.ts", import.meta.url)));
  await assert.rejects(access(new URL("../public/og.png", import.meta.url)));
  await assert.rejects(access(new URL("../public/og-firmware.png", import.meta.url)));
  await access(new URL("../public/og-multiboard.png", import.meta.url));
  await access(new URL(".openai/hosting.json", templateRoot));
});

test("automatic target recommendation uses explicit evidence and a safe fallback", async () => {
  const server = await createServer({
    root: fileURLToPath(templateRoot),
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  const webAsset = (content, path = "/index.html") => ({
    id: path,
    path,
    mime: "text/html; charset=utf-8",
    bytes: new TextEncoder().encode(content),
  });
  const sourceFile = (relativePath, content) => {
    const bytes = new TextEncoder().encode(content);
    return {
      relativePath,
      name: relativePath.split("/").at(-1),
      type: "text/plain",
      size: bytes.length,
      lastModified: 0,
      bytes,
    };
  };

  try {
    const { recommendFirmwareTarget } = await server.ssrLoadModule("/app/target-recommendation.ts");
    const ambiguousHtml = webAsset(`<!doctype html><button data-motor="start">Motor</button><output id="temperature"></output>`);

    assert.equal(recommendFirmwareTarget({ assets: [ambiguousHtml] }).target, "generic-hal");
    assert.equal(
      recommendFirmwareTarget({
        assets: [ambiguousHtml],
        project: {
          dialect: "lwip-httpd-ssi-cgi",
          detectedBoard: null,
          ssiBindings: [],
          cgiActions: [],
        },
      }).target,
      "stm32cube-lwip",
    );
    assert.equal(
      recommendFirmwareTarget({
        assets: [ambiguousHtml],
        sourceFiles: [sourceFile("main/main.c", `#include "esp_http_server.h"\nvoid app_main(void) {}`)],
      }).target,
      "esp-idf",
    );
    assert.equal(
      recommendFirmwareTarget({
        assets: [ambiguousHtml],
        sourceFiles: [sourceFile("panel.ino", `// Arduino ESP32\n#include <WiFi.h>\nvoid setup(){} void loop(){}`)],
      }).target,
      "arduino-esp32",
    );
    assert.equal(
      recommendFirmwareTarget({
        assets: [ambiguousHtml],
        sourceFiles: [sourceFile("mega.ino", `// Arduino Mega 2560 + W5500\n#include <Ethernet.h>`)],
      }).target,
      "arduino-mega-w5500",
    );
    assert.equal(
      recommendFirmwareTarget({
        assets: [ambiguousHtml],
        sourceFiles: [sourceFile("nucleo.ino", `// STM32duino + W5500\n#include <Ethernet.h>\n#define ARDUINO_ARCH_STM32 1`)],
      }).target,
      "stm32duino-w5500",
    );
    assert.equal(
      recommendFirmwareTarget({ assets: [webAsset(`<!-- webfs-target=esp-idf --><main></main>`)] }).target,
      "esp-idf",
    );
    assert.equal(
      recommendFirmwareTarget({ assets: [webAsset(`<meta name="webfs-target" content="arduino-esp32">`)] }).target,
      "arduino-esp32",
    );
  } finally {
    await server.close();
  }
});

test("platform catalog defines six explicit capability and memory profiles", async () => {
  const platforms = await readFile(new URL("../app/platforms.ts", import.meta.url), "utf8");

  for (const target of firmwareTargets) {
    assert.match(platforms, new RegExp(`"${target}"`));
  }
  assert.equal([...platforms.matchAll(/^\s+label: "/gm)].length, firmwareTargets.length);

  assert.match(
    platforms,
    /"arduino-esp32": \{[\s\S]*?firmwareSupport: "source-generator"[\s\S]*?outputForbiddenPins: \[34, 35, 36, 37, 38, 39\]/,
  );
  assert.match(
    platforms,
    /"arduino-mega-w5500": \{[\s\S]*?firmwareSupport: "experimental-source"[\s\S]*?reservedPins: \[4, 10, 50, 51, 52, 53\][\s\S]*?flashBudgetBytes: 49_152/,
  );
  assert.match(
    platforms,
    /"stm32duino-w5500": \{[\s\S]*?network: "w5500-ethernet"[\s\S]*?firmwareSupport: "experimental-source"/,
  );
  assert.match(
    platforms,
    /"stm32cube-lwip": \{[\s\S]*?firmwareSupport: "integration-scaffold"[\s\S]*?maxPin: null/,
  );
  assert.match(
    platforms,
    /"esp-idf": \{[\s\S]*?network: "esp-netif"[\s\S]*?firmwareSupport: "integration-scaffold"/,
  );
  assert.match(
    platforms,
    /"generic-hal": \{[\s\S]*?firmwareSupport: "portable-scaffold"[\s\S]*?flashBudgetBytes: null/,
  );
});

test("ESP32 source preserves motor, temperature, and unresolved-route safety", async () => {
  const firmware = await readFile(new URL("../app/firmware.ts", import.meta.url), "utf8");

  assert.match(firmware, /constexpr size_t MAX_API_BODY_BYTES = 512/);
  assert.match(firmware, /const int nextSpeed = constrain\(speedValue, 0, 255\)/);
  assert.match(firmware, /constexpr uint16_t MOTOR_DIRECTION_DEAD_TIME_MS = 10/);
  assert.match(firmware, /constexpr uint32_t MOTOR_WATCHDOG_MS = 5000/);
  assert.match(
    firmware,
    /if \(nextDirection != motorDirection\) \{[\s\S]*?ledcWrite\(MOTOR_PWM_PIN, 0\);[\s\S]*?digitalWrite\(MOTOR_IN1_PIN, LOW\);[\s\S]*?digitalWrite\(MOTOR_IN2_PIN, LOW\);[\s\S]*?delay\(MOTOR_DIRECTION_DEAD_TIME_MS\);[\s\S]*?\}/,
  );
  assert.match(
    firmware,
    /ledcAttach\(MOTOR_PWM_PIN, MOTOR_PWM_FREQUENCY, MOTOR_PWM_RESOLUTION\);[\s\S]*?ledcWrite\(MOTOR_PWM_PIN, 0\);/,
  );
  assert.match(firmware, /motorSpeed > 0 && millis\(\) - motorLastCommandMs > MOTOR_WATCHDOG_MS/);

  assert.match(firmware, /float cachedTemperatureC = NAN/);
  assert.match(firmware, /cachedTemperatureC = temperatureValid \? value : NAN/);
  assert.match(firmware, /temperatureValid \? String\(cachedTemperatureC, 2\) : "null"/);
  assert.match(
    firmware,
    /server\.send\(503,[\s\S]{0,120}?celsius[\s\S]{0,40}?null[\s\S]{0,40}?valid[\s\S]{0,40}?false/,
  );

  assert.match(firmware, /if \(configured\.has\(`\$\{route\.method\}:\$\{route\.path\}`\)\) continue/);
  assert.match(firmware, /server\.send\(501, "application\/json"/);
  assert.match(firmware, /Endpoint was discovered in the web UI but has no hardware mapping/);
  assert.match(
    firmware,
    /server\.on\("\/api\/status", HTTP_GET, sendStatus\);[\s\S]*?server\.onNotFound\(serveWebAsset\);/,
  );
});

test("W5500 and portable HAL emitters keep transport and hardware fail-safe boundaries", async () => {
  const portable = await readFile(
    new URL("../app/portable-firmware.ts", import.meta.url),
    "utf8",
  );

  assert.match(portable, /#include <Ethernet\.h>/);
  assert.match(portable, /EthernetServer server\(80\)/);
  assert.match(portable, /constexpr size_t MAX_API_BODY_BYTES = 512/);
  assert.match(portable, /constexpr size_t MAX_REQUEST_LINE_BYTES = 144/);
  assert.match(portable, /constexpr size_t MAX_HEADER_LINES = 16/);
  assert.match(portable, /constexpr size_t MAX_HEADER_BYTES = 1024/);
  assert.match(portable, /constexpr uint32_t MAX_HTTP_REQUEST_MS = 1500/);
  assert.match(portable, /parsedLength > static_cast<unsigned long>\(MAX_API_BODY_BYTES\)/);
  assert.match(portable, /millis\(\) - requestStartedAt < MAX_HTTP_REQUEST_MS/);
  assert.match(portable, /if \(received != contentLength\)/);
  assert.match(portable, /Transfer-Encoding is not supported/);
  assert.match(portable, /delay\(1\); client\.stop\(\)/);
  assert.match(portable, /Ethernet\.init\(ETHERNET_CS_PIN\)/);
  assert.match(portable, /client\.write\(pgm_read_byte\(file->data \+ index\)\)/);

  assert.match(portable, /constexpr uint16_t MOTOR_DIRECTION_DEAD_TIME_MS = 10/);
  assert.match(portable, /constexpr uint32_t MOTOR_WATCHDOG_MS = 5000/);
  assert.match(
    portable,
    /if \(nextDirection != motorDirection\) \{[\s\S]*?analogWrite\(MOTOR_PWM_PIN, 0\);[\s\S]*?digitalWrite\(MOTOR_IN1_PIN, LOW\);[\s\S]*?digitalWrite\(MOTOR_IN2_PIN, LOW\);[\s\S]*?delay\(MOTOR_DIRECTION_DEAD_TIME_MS\);/,
  );
  assert.match(portable, /motorSpeed > 0 && millis\(\) - motorLastCommandMs > MOTOR_WATCHDOG_MS/);
  assert.match(portable, /serviceSafety\(\);/);
  assert.match(portable, /jsonIntRequired\(body, "speed", 0, 255, requestedSpeed\)/);
  assert.match(portable, /setMotor\(requestedSpeed, requestedDirection\);[\s\S]*?motorLastCommandMs = millis\(\)/);
  assert.match(portable, /cachedTemperatureC = temperatureValid \? value : NAN/);
  assert.match(portable, /sendJson\(client, 503,[^\n]*celsius[^\n]*null[^\n]*valid[^\n]*false/);
  assert.match(portable, /__attribute__\(\(weak\)\).*EthernetClient &client/);
  assert.match(portable, /Discovered endpoint has no hardware mapping/);
  assert.match(portable, /sendJson\(client, 501/);

  assert.match(portable, /Unknown hardware is never[\s\S]*?driven automatically/);
  assert.match(portable, /#define DEVICE_WEAK __attribute__\(\(weak\)\)/);
  assert.match(portable, /DEVICE_WEAK int device_/);
  assert.match(portable, /void device_safe_stop\(void\)/);
  assert.match(portable, /return -1;/);
  assert.match(portable, /Register \/api routes before the static WebFS fallback/);
  assert.match(portable, /Bound request bodies to 512 bytes/);
  assert.match(portable, /Register handlers with esp_http_server/);
  assert.match(portable, /CubeMX must generate GPIO, timers, ADC and lwIP/);
});

test("generateFirmwareFiles smoke-tests every target through Vite SSR", async () => {
  const server = await createServer({
    root: fileURLToPath(templateRoot),
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  try {
    const firmwareModule = await server.ssrLoadModule("/app/firmware.ts");
    const platformsModule = await server.ssrLoadModule("/app/platforms.ts");
    const { generateFirmwareFiles } = firmwareModule;
    const { PLATFORM_PROFILES } = platformsModule;

    assert.equal(typeof generateFirmwareFiles, "function");
    assert.deepEqual(Object.keys(PLATFORM_PROFILES), firmwareTargets);

    const config = {
      features: {
        led: true,
        button: true,
        motor: true,
        temperature: true,
        relay: true,
        servo: true,
      },
      pins: {
        led: 2,
        button: 3,
        motorPwm: 5,
        motorIn1: 6,
        motorIn2: 7,
        temperature: 14,
        relay: 8,
        servo: 9,
      },
      sensorType: "lm35",
      customChannels: [
        {
          id: "fan-output",
          name: "Fan Output",
          endpoint: "/api/fan",
          method: "PUT",
          pin: 11,
          kind: "pwm-output",
        },
        {
          id: "external-driver",
          name: "External Driver",
          endpoint: "/api/driver",
          method: "POST",
          pin: 0,
          kind: "custom-hook",
        },
      ],
    };
    const discovered = [
      { method: "PUT", path: "/api/motor" },
      { method: "PATCH", path: "/api/unmapped" },
    ];
    const entryFiles = {
      "arduino-esp32": "firmware_arduino_esp32.ino",
      "arduino-mega-w5500": "firmware_arduino_mega_w5500.ino",
      "stm32duino-w5500": "firmware_stm32duino_w5500.ino",
      "stm32cube-lwip": "device_portable_hal.h",
      "esp-idf": "device_portable_hal.h",
      "generic-hal": "device_portable_hal.h",
    };

    for (const target of firmwareTargets) {
      const files = generateFirmwareFiles(config, discovered, "webui", target);
      const names = files.map((file) => file.name);
      assert.equal(new Set(names).size, names.length, `${target} emitted duplicate names`);
      assert.ok(names.includes(entryFiles[target]), `${target} did not emit its entry file`);
      assert.ok(names.includes("api_contract.json"));
      assert.ok(names.includes("FIRMWARE_README.md"));

      const contractFile = files.find((file) => file.name === "api_contract.json");
      const contract = JSON.parse(contractFile.content);
      assert.equal(contract.schemaVersion, 2);
      assert.equal(contract.target, target);
      assert.equal(contract.runtime, PLATFORM_PROFILES[target].framework);
      assert.equal(contract.network, PLATFORM_PROFILES[target].network);
      assert.equal(contract.firmwareSupport, PLATFORM_PROFILES[target].firmwareSupport);
      assert.equal(
        contract.routes.find(
          (route) => route.method === "PATCH" && route.path === "/api/unmapped",
        )?.mapped,
        false,
      );

      const readme = files.find((file) => file.name === "FIRMWARE_README.md");
      assert.match(readme.content, new RegExp(PLATFORM_PROFILES[target].label.replace(/[+]/g, "\\+")));
    }

    for (const target of ["arduino-mega-w5500", "stm32duino-w5500"]) {
      const source = generateFirmwareFiles(config, discovered, "webui", target)[0].content;
      assert.match(source, /EthernetServer server\(80\)/);
      assert.match(source, /analogWrite\(MOTOR_PWM_PIN, 0\)/);
      assert.match(source, /MAX_HTTP_REQUEST_MS = 1500/);
      assert.match(source, /void serviceSafety\(\)/);
      assert.match(source, /jsonIntRequired\(body, "speed", 0, 255, requestedSpeed\)/);
      assert.match(source, /if \(received != contentLength\)/);
      assert.doesNotMatch(source, /setMotor\(jsonInt\(/);
      assert.match(source, /Discovered endpoint has no hardware mapping/);
    }

    for (const target of ["stm32cube-lwip", "esp-idf", "generic-hal"]) {
      const files = generateFirmwareFiles(config, discovered, "webui", target);
      assert.ok(files.some((file) => file.name === "target_http_adapter.c"));
      assert.ok(files.some((file) => file.name === "target_api_contract.json"));
      assert.match(
        files.find((file) => file.name === "device_portable_hal.h").content,
        /#define DEVICE_WEAK __attribute__\(\(weak\)\)/,
      );
      assert.match(
        files.find((file) => file.name === "device_portable_hal.c").content,
        /DEVICE_WEAK int device_project_init/,
      );
    }
  } finally {
    await server.close();
  }
});

test("folder import replaces the project while added files update matching asset paths", async () => {
  const page = await readFile(new URL("../app/page.tsx", import.meta.url), "utf8");

  assert.match(page, /const \[usingStarterDemo, setUsingStarterDemo\] = useState\(true\)/);
  assert.match(page, /const replaceProject = mode === "folder" \|\| usingStarterDemo/);
  assert.match(page, /importEmbeddedProject\(sourceFiles, \{ requireEntry: mode === "folder" \}\)/);
  assert.match(page, /projectImportSummary\(combinedProject\)/);
  assert.match(page, /mergeWebAssets\(/);
  assert.match(page, /mode === "folder"\s*\? \{ \.\.\.imported, assets: combinedAssets \}/);
  assert.match(page, /updateAssets\(\s*combinedAssets,/);
  assert.match(page, /setUsingStarterDemo\(false\)/);
  assert.match(page, /setUsingStarterDemo\(true\)/);
  assert.match(page, /const detectedRecommendation = recommendFirmwareTarget\(\{\s*assets: combinedAssets,\s*project: combinedProject,\s*sourceFiles,/);
  assert.match(page, /!replaceProject && detectedRecommendation\.source === "fallback"\s*\? targetRecommendation/);
  assert.match(page, /targetSelectionMode === "automatic"/);
  assert.doesNotMatch(page, /setTarget\("stm32cube-lwip"\)/);
  assert.match(page, /importInFlightRef\.current/);
  assert.match(page, /boardPreset: assetInspection\.detectedBoard/);
  assert.match(page, /reconcileImportedProject\(importedProject, next\)/);
  assert.doesNotMatch(page, /detectedBoard:\s*[^\n]*\?\?\s*current\.detectedBoard/);
  assert.doesNotMatch(page, /createSandboxedLegacyPreview/);
  assert.doesNotMatch(page, /CODE_PREVIEW_LIMIT/);
  assert.doesNotMatch(page, /className="preview-panel/);
  assert.doesNotMatch(page, /className="output-section/);
  assert.doesNotMatch(page, /activeOutput|setActiveOutput|copyOutput/);
  assert.doesNotMatch(page, /uniquePath\(/);
});

test("legacy lwIP folder import isolates web assets and discovers SSI, CGI, and board data", async () => {
  const server = await createServer({
    root: fileURLToPath(templateRoot),
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  try {
    const { importEmbeddedProject, hasBlockingImportDiagnostic } = await server.ssrLoadModule(
      "/app/project-import.ts",
    );
    const project = importEmbeddedProject(legacyLwipFixtureFiles());
    assert.equal(project.dialect, "lwip-httpd-ssi-cgi");
    assert.equal(project.sourceRoot, "http");
    assert.equal(project.webRoot, "fs");
    assert.equal(project.entryPath, "/index.shtml");
    assert.equal(project.assets.length, 1);
    assert.equal(project.assets[0].path, "/index.shtml");
    assert.equal(project.assets[0].mime, "text/html; charset=utf-8");
    assert.equal(project.excludedPaths.length, 6);
    assert.ok(project.excludedPaths.includes("fsdata.c"));
    assert.deepEqual(project.ssiBindings.map((binding) => binding.tag), ["blue", "count", "green", "red"]);
    assert.equal(project.cgiActions.length, 8);
    assert.deepEqual(
      new Set(project.cgiActions.map((action) => action.path)),
      new Set(["/led.cgi"]),
    );
    assert.deepEqual(
      new Set(project.cgiActions.map((action) => action.value)),
      new Set([
        "green_on",
        "green_off",
        "blue_on",
        "blue_off",
        "red_on",
        "red_off",
        "all_on",
        "all_off",
      ]),
    );
    assert.ok(project.cgiActions.every((action) => action.parameter === "cmd"));
    assert.equal(project.detectedBoard, "nucleo-f756zg");
    assert.equal(hasBlockingImportDiagnostic(project), false);
    assert.ok(project.diagnostics.some((diagnostic) => diagnostic.code === "stale-fsdata-excluded"));
  } finally {
    await server.close();
  }
});

test("project importer supports additive assets, nested pages, exact-case bindings, and safe diagnostics", async () => {
  const server = await createServer({
    root: fileURLToPath(templateRoot),
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  const sourceFile = (relativePath, content, type = "") => {
    const bytes = content instanceof Uint8Array ? content : new TextEncoder().encode(content);
    return {
      relativePath,
      name: relativePath.split("/").at(-1),
      type,
      size: bytes.length,
      lastModified: 0,
      bytes,
    };
  };

  try {
    const importer = await server.ssrLoadModule("/app/project-import.ts");
    const nested = importer.importEmbeddedProject([
      sourceFile("site/index.html", "<link href='/src/app.js'>"),
      sourceFile("site/docs/index.html", "docs"),
      sourceFile("site/src/app.js", "console.log('ok')", "text/javascript"),
      sourceFile("site/assets/blob.bin", new Uint8Array([0x00, 0xff, 0x10])),
    ]);
    assert.equal(importer.hasBlockingImportDiagnostic(nested), false);
    assert.deepEqual(
      nested.assets.map((asset) => asset.path),
      ["/assets/blob.bin", "/docs/index.html", "/index.html", "/src/app.js"],
    );

    const additive = importer.importEmbeddedProject(
      [sourceFile("styles.css", "body{}", "text/css")],
      { requireEntry: false },
    );
    assert.deepEqual(additive.assets.map((asset) => asset.path), ["/styles.css"]);
    assert.equal(importer.hasBlockingImportDiagnostic(additive), false);

    const updatedStyle = importer.importEmbeddedProject(
      [sourceFile("styles.css", "body{color:red}", "text/css")],
      { requireEntry: false },
    );
    const merged = importer.mergeWebAssets(nested.assets, updatedStyle.assets, false);
    assert.equal(merged.replaced, 0);
    const mergedAgain = importer.mergeWebAssets(merged.assets, [
      { ...updatedStyle.assets[0], bytes: new TextEncoder().encode("body{color:blue}") },
    ], false);
    assert.equal(mergedAgain.replaced, 1);
    assert.equal(
      new TextDecoder().decode(mergedAgain.assets.find((asset) => asset.path === "/styles.css").bytes),
      "body{color:blue}",
    );
    const folderReplacement = importer.mergeWebAssets(mergedAgain.assets, additive.assets, true);
    assert.deepEqual(folderReplacement.assets.map((asset) => asset.path), ["/styles.css"]);

    const missingEntry = importer.importEmbeddedProject([
      sourceFile("styles.css", "body{}", "text/css"),
    ]);
    assert.equal(missingEntry.assets.length, 1);
    assert.ok(missingEntry.diagnostics.some((diagnostic) => diagnostic.code === "missing-entry"));
    const indexAddition = importer.importEmbeddedProject(
      [sourceFile("index.html", "fixed")],
      { requireEntry: false },
    );
    const fixedAssets = importer.mergeWebAssets(missingEntry.assets, indexAddition.assets, false).assets;
    const fixedProject = importer.reconcileImportedProject(missingEntry, fixedAssets);
    assert.equal(importer.hasBlockingImportDiagnostic(fixedProject), false);

    const ambiguous = importer.importEmbeddedProject([
      sourceFile("bundle/public/index.html", "public"),
      sourceFile("bundle/dist/index.html", "dist"),
    ]);
    assert.ok(ambiguous.diagnostics.some((diagnostic) => diagnostic.code === "ambiguous-web-root"));

    const ancestorRoot = importer.importEmbeddedProject([
      sourceFile("bundle/site/index.html", "site"),
      sourceFile("bundle/site/docs/index.html", "docs"),
      sourceFile("bundle/firmware/main.c", "/* excluded */"),
    ]);
    assert.equal(importer.hasBlockingImportDiagnostic(ancestorRoot), false);
    assert.equal(ancestorRoot.webRoot, "site");
    assert.deepEqual(ancestorRoot.assets.map((asset) => asset.path), ["/docs/index.html", "/index.html"]);

    const caseSensitiveFiles = importer.importEmbeddedProject([
      sourceFile("site/index.html", "index"),
      sourceFile("site/A.js", "A"),
      sourceFile("site/a.js", "a"),
      sourceFile("site/../unsafe.js", "bad"),
    ]);
    assert.ok(caseSensitiveFiles.assets.some((asset) => asset.path === "/A.js"));
    assert.ok(caseSensitiveFiles.assets.some((asset) => asset.path === "/a.js"));
    assert.ok(caseSensitiveFiles.diagnostics.some((diagnostic) => diagnostic.code === "unsafe-path"));

    const bindings = importer.inspectWebAssets([{
      id: "bindings",
      path: "/panel/page.shtml",
      mime: "text/html; charset=utf-8",
      bytes: new TextEncoder().encode(`
        <!--#temp--><!--#TEMP-->/*#jsTemp*/
        <a href=led.cgi?Mode=ON>on</a>
        <button formaction='Do.cgi?Mode=Go'>go</button>
        <script>
          fetch("LED.cgi?Mode=Off");
          const xhr = new XMLHttpRequest(); xhr.open("GET", "sensor.cgi?Read=Now");
        </script>
      `),
    }]);
    assert.deepEqual(
      new Set(bindings.ssiBindings.map((binding) => binding.tag)),
      new Set(["jsTemp", "temp", "TEMP"]),
    );
    assert.deepEqual(
      new Set(bindings.cgiActions.map((action) => action.path)),
      new Set(["/panel/led.cgi", "/panel/Do.cgi", "/panel/LED.cgi", "/panel/sensor.cgi"]),
    );
    assert.ok(bindings.cgiActions.some((action) => action.parameter === "Mode" && action.value === "ON"));

    const externalScriptBindings = importer.inspectWebAssets([
      {
        id: "document",
        path: "/index.shtml",
        mime: "text/html; charset=utf-8",
        bytes: new TextEncoder().encode('<script src="/js/app.js"></script>'),
      },
      {
        id: "script",
        path: "/js/app.js",
        mime: "application/javascript",
        bytes: new TextEncoder().encode('fetch("led.cgi?cmd=on");'),
      },
    ]);
    assert.deepEqual(externalScriptBindings.cgiActions.map((action) => action.path), ["/led.cgi"]);

    const documentationOnly = importer.inspectWebAssets([{
      id: "docs",
      path: "/notes.txt",
      mime: "text/plain",
      bytes: new TextEncoder().encode('Example string: "not-a-handler.cgi?x=y"'),
    }]);
    assert.equal(documentationOnly.cgiActions.length, 0);

    const incompleteBoardFiles = legacyLwipFixtureFiles().map((file) =>
      file.relativePath.endsWith("index.shtml")
        ? sourceFile(file.relativePath, legacyLwipHtml.replace("B1 PC13", "B1 PC12"))
        : file,
    );
    const incompleteBoard = importer.importEmbeddedProject(incompleteBoardFiles);
    assert.equal(incompleteBoard.detectedBoard, null);
    assert.ok(incompleteBoard.diagnostics.some((diagnostic) => diagnostic.code === "incomplete-board-contract"));

    const incompleteCommandFiles = legacyLwipFixtureFiles().map((file) =>
      file.relativePath.endsWith("index.shtml")
        ? sourceFile(file.relativePath, legacyLwipHtml.replace('<a href="/led.cgi?cmd=all_off">all off</a>', ""))
        : file,
    );
    const incompleteCommand = importer.importEmbeddedProject(incompleteCommandFiles);
    assert.equal(incompleteCommand.detectedBoard, null);

    const reconciledBoard = importer.reconcileImportedProject(incompleteBoard, [
      {
        ...incompleteBoard.assets[0],
        bytes: new TextEncoder().encode(legacyLwipHtml.replace("NUCLEO-F756ZG", "CUSTOM-F756")),
      },
    ]);
    assert.equal(reconciledBoard.detectedBoard, null);

    const postCgi = importer.importEmbeddedProject([
      sourceFile("http/fs/index.shtml", '<form method="post" action="/save.cgi"><button>save</button></form>'),
      sourceFile("http/httpd.c", "/* legacy marker */"),
    ]);
    assert.ok(postCgi.diagnostics.some((diagnostic) => diagnostic.code === "cgi-post-not-supported"));

    for (const html of [
      '<form method="post"><button formaction="/save.cgi">save</button></form>',
      '<button formmethod="post" formaction="/save.cgi">save</button>',
    ]) {
      const variant = importer.importEmbeddedProject([
        sourceFile("http/fs/index.shtml", html),
        sourceFile("http/httpd.c", "/* legacy marker */"),
      ]);
      assert.ok(variant.diagnostics.some((diagnostic) => diagnostic.code === "cgi-post-not-supported"));
    }
  } finally {
    await server.close();
  }
});

test("lwIP generator preserves fixture bytes and emits a complete SSI/CGI integration package", async () => {
  const server = await createServer({
    root: fileURLToPath(templateRoot),
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  try {
    const importer = await server.ssrLoadModule("/app/project-import.ts");
    const generator = await server.ssrLoadModule("/app/lwip-fsdata.ts");
    const htmlBytes = new TextEncoder().encode(legacyLwipHtml);
    const project = importer.importEmbeddedProject(legacyLwipFixtureFiles());
    const files = generator.generateLwipProjectFiles({
      assets: project.assets,
      entryPath: project.entryPath,
      ssiBindings: project.ssiBindings,
      cgiActions: project.cgiActions,
      boardPreset: project.detectedBoard,
    });
    const names = files.map((file) => file.name);
    assert.deepEqual(names, [
      "fsdata.c",
      "webfs_lwip.h",
      "webfs_lwip.c",
      "webfs_board.h",
      "webfs_board.c",
      "lwipopts_webfs.h",
      "webfs_lwip_manifest.json",
      "STM32_LWIP_README.md",
    ]);

    const fsdata = files.find((file) => file.name === "fsdata.c").content;
    assert.match(fsdata, /data__index_shtml\[\]/);
    assert.match(fsdata, /data__index_shtml \+ 16/);
    assert.match(fsdata, /FS_FILE_FLAGS_HEADER_INCLUDED \| FS_FILE_FLAGS_SSI/);
    assert.match(fsdata, /#if HTTPD_PRECALCULATED_CHECKSUM/);
    assert.match(fsdata, /#define FS_ROOT file__index_shtml/);
    assert.match(fsdata, /#define FS_NUMFILES 1/);
    assert.match(fsdata, /#if FSDATA_FILE_ALIGNMENT == 1\s+static const unsigned int dummy_align__index_shtml/);
    assert.match(fsdata, /#elif FSDATA_FILE_ALIGNMENT == 2\s+#include "fsdata_alignment\.h"/);

    const arrayMatch = fsdata.match(/data__index_shtml\[\][^=]*= \{([\s\S]*?)\n\};/);
    assert.ok(arrayMatch, "generated fsdata byte array was not found");
    const packed = Uint8Array.from(
      [...arrayMatch[1].matchAll(/0x([0-9a-f]{2})/gi)],
      (match) => Number.parseInt(match[1], 16),
    );
    const expectedPathArea = new Uint8Array(16);
    expectedPathArea.set(new TextEncoder().encode("/index.shtml"));
    assert.deepEqual(packed.slice(0, 16), expectedPathArea);
    const header = new TextEncoder().encode(
      "HTTP/1.0 200 OK\r\nContent-Type: text/html; charset=UTF-8\r\nPragma: no-cache\r\n\r\n",
    );
    assert.deepEqual(packed.slice(16, 16 + header.length), header);
    assert.deepEqual(packed.slice(16 + header.length), htmlBytes);

    const bridge = files.find((file) => file.name === "webfs_lwip.c").content;
    assert.match(bridge, /httpd_init\(\)/);
    assert.match(bridge, /http_set_ssi_handler\(/);
    assert.match(bridge, /http_set_cgi_handlers\(/);
    assert.match(bridge, /\{ "\/led\.cgi", webfs_cgi_handler \}/);
    assert.match(bridge, /return "\/index\.shtml"/);
    assert.match(bridge, /#if LWIP_HTTPD_SSI_RAW\s+const char \*ssi_tag_name,/);
    assert.match(bridge, /#if LWIP_HTTPD_SSI_MULTIPART\s+, u16_t current_tag_part, u16_t \*next_tag_part/);
    assert.match(bridge, /#if defined\(LWIP_HTTPD_FILE_STATE\) && LWIP_HTTPD_FILE_STATE\s+, void \*connection_state/);
    assert.match(bridge, /tag = ssi_tag_name/);
    assert.match(bridge, /\*next_tag_part = \(u16_t\)0xFFFFU/);
    assert.ok(bridge.indexOf("webfs_board_init();") < bridge.indexOf("http_set_ssi_handler("));
    assert.ok(bridge.indexOf("http_set_cgi_handlers(") < bridge.lastIndexOf("httpd_init();"));

    const board = files.find((file) => file.name === "webfs_board.c").content;
    assert.match(board, /STM32F756xx/);
    assert.match(board, /WEBFS_GREEN_PIN GPIO_PIN_0/);
    assert.match(board, /WEBFS_BLUE_PIN\s+GPIO_PIN_7/);
    assert.match(board, /WEBFS_RED_PIN\s+GPIO_PIN_14/);
    assert.match(board, /WEBFS_BUTTON_PIN GPIO_PIN_13/);
    assert.match(board, /WEBFS_DEBOUNCE_MS 30U/);
    for (const command of project.cgiActions.map((action) => action.value)) {
      assert.match(board, new RegExp(`"${command}"`));
    }
    const genericBoard = generator.generateLwipProjectFiles({
      assets: project.assets,
      entryPath: project.entryPath,
      ssiBindings: project.ssiBindings,
      cgiActions: project.cgiActions,
      boardPreset: null,
    }).find((file) => file.name === "webfs_board.c").content;
    assert.match(genericBoard, /WEBFS_WEAK void webfs_board_init/);
    assert.doesNotMatch(genericBoard, /HAL_GPIO_WritePin|GPIOB/);

    const options = files.find((file) => file.name === "lwipopts_webfs.h").content;
    assert.match(options, /#define LWIP_HTTPD_SSI 1/);
    assert.match(options, /#define LWIP_HTTPD_CGI 1/);
    assert.match(options, /#define HTTPD_FSDATA_FILE "fsdata\.c"/);
    assert.match(options, /LWIP_HTTPD_DYNAMIC_FILE_READ/);

    const manifest = JSON.parse(
      files.find((file) => file.name === "webfs_lwip_manifest.json").content,
    );
    assert.equal(manifest.entryPath, "/index.shtml");
    assert.equal(manifest.boardPreset, "nucleo-f756zg");
    assert.equal(manifest.assets[0].bytes, htmlBytes.length);
    assert.equal(manifest.cgiActions.length, 8);
  } finally {
    await server.close();
  }
});

test("lwIP fsdata generation is deterministic, binary-safe, and linked for multiple files", async () => {
  const server = await createServer({
    root: fileURLToPath(templateRoot),
    configFile: false,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  });

  try {
    const { generateLwipFsdataSource } = await server.ssrLoadModule("/app/lwip-fsdata.ts");
    const assets = [
      { id: "index", path: "/index.shtml", mime: "text/html; charset=utf-8", bytes: new TextEncoder().encode("<!--#count-->") },
      { id: "js", path: "/app.js", mime: "application/javascript", bytes: new TextEncoder().encode("/*#temp*/") },
      { id: "binary", path: "/blob.bin", mime: "application/octet-stream", bytes: new Uint8Array([0x00, 0xff, 0x10, 0x00]) },
    ];
    const forward = generateLwipFsdataSource(assets);
    const reverse = generateLwipFsdataSource([...assets].reverse());
    assert.equal(forward, reverse);
    assert.match(forward, /#define FS_NUMFILES 3/);
    assert.match(forward, /dummy_align__app_js = 0/);
    assert.match(forward, /dummy_align__blob_bin = 1/);
    assert.match(forward, /dummy_align__index_shtml = 2/);
    assert.match(forward, /const struct fsdata_file file__app_js\[\][\s\S]*?file__blob_bin/);
    assert.match(
      forward,
      /const struct fsdata_file file__app_js\[\][\s\S]*?FS_FILE_FLAGS_HEADER_INCLUDED \| FS_FILE_FLAGS_SSI/,
    );
    assert.match(forward, /const struct fsdata_file file__blob_bin\[\][\s\S]*?file__index_shtml/);
    assert.match(forward, /const struct fsdata_file file__index_shtml\[\][\s\S]*?file_NULL/);
    assert.match(forward, /#define FS_ROOT file__app_js/);
    const binaryMatch = forward.match(/data__blob_bin\[\][^=]*= \{([\s\S]*?)\n\};/);
    const binaryPacked = Uint8Array.from(
      [...binaryMatch[1].matchAll(/0x([0-9a-f]{2})/gi)],
      (match) => Number.parseInt(match[1], 16),
    );
    assert.deepEqual(binaryPacked.slice(-4), new Uint8Array([0x00, 0xff, 0x10, 0x00]));
  } finally {
    await server.close();
  }
});
