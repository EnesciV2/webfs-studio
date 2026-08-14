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

test("server-renders the six-target WebFS Studio application", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html lang="tr">/i);
  assert.match(html, /<title>WebFS Studio\b/i);
  assert.match(html, /FULL-STACK EMBEDDED/);
  assert.match(html, /ESP32, Arduino, STM32 ve diğer kartlar/);
  assert.match(html, /Donanım &amp; API/);
  assert.match(html, /KART · FRAMEWORK · AĞ/);
  assert.match(html, /Arduino ESP32/);
  assert.match(html, /Arduino Mega 2560 \+ W5500/);
  assert.match(html, /STM32duino Nucleo \+ W5500/);
  assert.match(html, /STM32Cube \+ lwIP/);
  assert.match(html, /ESP-IDF/);
  assert.match(html, /Generic C\/HAL/);
  assert.match(html, /Kaynak üretimi/);
  assert.match(html, /Deneysel kaynak/);
  assert.match(html, /Entegrasyon iskeleti/);
  assert.match(html, /Portable HAL/);
  assert.match(html, /Hedefe özel kaynak paketi/);
  assert.match(html, /Hedef toolchain ile derle/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|Building your site/i);
});

test("keeps product metadata and wires the target-aware generators", async () => {
  const [page, firmware, platforms, portable, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/firmware.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/platforms.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/portable-firmware.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /function generateWebFs/);
  assert.match(page, /createZip/);
  assert.match(page, /generateFirmwareFiles/);
  assert.match(page, /discoverApiEndpoints/);
  assert.match(page, /PLATFORM_PROFILES/);
  assert.match(page, /type FirmwareTarget/);
  assert.match(page, /const TARGET_DEFAULT_PINS: Record<FirmwareTarget/);
  assert.match(page, /Object\.values\(PLATFORM_PROFILES\)\.map/);
  assert.match(page, /onChange=\{\(\) => selectTarget\(profile\.id\)\}/);
  assert.match(
    page,
    /generateFirmwareFiles\(\s*firmwareConfig,\s*discoveredEndpoints,\s*prefix,\s*target,/,
  );
  assert.match(page, /Donanım &amp; API&apos;yi tanımla/);
  assert.match(page, /DC motor/);
  assert.match(page, /Özel I\/O ve sürücü hook/);
  assert.match(page, /targetProfile\.firmwareSupport\.includes\("scaffold"\)/);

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
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);

  await assert.rejects(
    access(new URL("../app/_sites-preview/SkeletonPreview.tsx", import.meta.url)),
  );
  await access(new URL("../public/og.png", import.meta.url));
  await access(new URL("../public/og-firmware.png", import.meta.url));
  await access(new URL("../public/og-multiboard.png", import.meta.url));
  await access(new URL(".openai/hosting.json", templateRoot));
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
