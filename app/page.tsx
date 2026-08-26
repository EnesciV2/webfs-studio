"use client";

import { ChangeEvent, DragEvent, useMemo, useRef, useState } from "react";
import {
  configuredRoutes,
  DEFAULT_FIRMWARE_CONFIG,
  discoverApiEndpoints,
  generateFirmwareFiles,
  type CustomChannel,
  type CustomChannelKind,
  type DiscoveredEndpoint,
  type FirmwareConfig,
  type HardwareFeature,
  type SensorType,
} from "./firmware";
import {
  getPlatformProfile,
  PLATFORM_PROFILES,
  type FirmwareTarget,
} from "./platforms";
import { generateLwipProjectFiles } from "./lwip-fsdata";
import {
  findEntryPath,
  hasBlockingImportDiagnostic,
  importEmbeddedProject,
  inspectWebAssets,
  mergeWebAssets,
  projectImportSummary,
  reconcileImportedProject,
  type ImportedProject,
  type ImportSourceFile,
  type WebAsset,
} from "./project-import";
import {
  recommendFirmwareTarget,
  type TargetRecommendation,
} from "./target-recommendation";

type GeneratorOptions = {
  target: FirmwareTarget;
  prefix: string;
  bytesPerLine: number;
  nullTerminate: boolean;
  entryPath?: string;
};

type GeneratedFile = {
  name: string;
  content: string;
};

type PinKey = keyof FirmwareConfig["pins"];
type TargetSelectionMode = "automatic" | "manual";

const FEATURE_DEFINITIONS: Array<{
  id: HardwareFeature;
  label: string;
  description: string;
  pins: Array<{ key: PinKey; label: string; output: boolean; pwm?: boolean }>;
}> = [
  {
    id: "led",
    label: "LED / dijital çıkış",
    description: "Aç-kapat API'si ve durum alanı",
    pins: [{ key: "led", label: "GPIO", output: true }],
  },
  {
    id: "button",
    label: "Buton sayacı",
    description: "Debounce, sayaç ve sıfırlama API'si",
    pins: [{ key: "button", label: "GPIO", output: false }],
  },
  {
    id: "motor",
    label: "DC motor",
    description: "PWM, yön ve güvenli başlangıç",
    pins: [
      { key: "motorPwm", label: "PWM", output: true, pwm: true },
      { key: "motorIn1", label: "IN1", output: true },
      { key: "motorIn2", label: "IN2", output: true },
    ],
  },
  {
    id: "temperature",
    label: "Sıcaklık sensörü",
    description: "Önbellekli ölçüm ve hata durumu",
    pins: [{ key: "temperature", label: "DATA / ADC", output: false }],
  },
  {
    id: "relay",
    label: "Röle",
    description: "Kontrollü dijital çıkış API'si",
    pins: [{ key: "relay", label: "GPIO", output: true }],
  },
  {
    id: "servo",
    label: "Servo",
    description: "0–180° açı denetimi",
    pins: [{ key: "servo", label: "PWM", output: true }],
  },
];

const TARGET_DEFAULT_PINS: Record<FirmwareTarget, FirmwareConfig["pins"]> = {
  "arduino-esp32": { ...DEFAULT_FIRMWARE_CONFIG.pins },
  "arduino-mega-w5500": {
    led: 2,
    button: 3,
    motorPwm: 5,
    motorIn1: 6,
    motorIn2: 7,
    temperature: 54,
    relay: 8,
    servo: 9,
  },
  "stm32duino-w5500": {
    led: 2,
    button: 3,
    motorPwm: 5,
    motorIn1: 6,
    motorIn2: 7,
    temperature: 14,
    relay: 8,
    servo: 9,
  },
  "stm32cube-lwip": { ...DEFAULT_FIRMWARE_CONFIG.pins },
  "esp-idf": { ...DEFAULT_FIRMWARE_CONFIG.pins },
  "generic-hal": { ...DEFAULT_FIRMWARE_CONFIG.pins },
};

const SUPPORT_LABELS = {
  "source-generator": "Kaynak üretimi",
  "experimental-source": "Deneysel kaynak",
  "integration-scaffold": "Entegrasyon iskeleti",
  "portable-scaffold": "Portable HAL",
} as const;

const NETWORK_LABELS = {
  wifi: "Dahili Wi‑Fi",
  "w5500-ethernet": "Harici W5500 · SPI",
  lwip: "Kart Ethernet PHY + lwIP",
  "esp-netif": "Wi‑Fi/Ethernet · esp-netif",
  "hal-provided": "Kullanıcı ağ HAL'i",
} as const;

function createDefaultFirmwareConfig(target: FirmwareTarget): FirmwareConfig {
  return {
    features: { ...DEFAULT_FIRMWARE_CONFIG.features },
    pins: { ...TARGET_DEFAULT_PINS[target] },
    sensorType: DEFAULT_FIRMWARE_CONFIG.sensorType,
    customChannels: [],
  };
}

function validateFirmwareConfig(
  config: FirmwareConfig,
  target: FirmwareTarget,
  assetBytes: number,
) {
  const profile = getPlatformProfile(target);
  const errors: string[] = [];
  const claims = new Map<number, string[]>();
  const outputPins = new Set<number>();
  const pwmPins = new Set<number>();

  for (const feature of FEATURE_DEFINITIONS) {
    if (!config.features[feature.id]) continue;
    for (const field of feature.pins) {
      const pin = config.pins[field.key];
      claims.set(pin, [...(claims.get(pin) ?? []), `${feature.label} · ${field.label}`]);
      if (field.output) outputPins.add(pin);
      if (field.pwm) pwmPins.add(pin);
    }
  }

  for (const channel of config.customChannels) {
    if (channel.kind === "custom-hook") continue;
    claims.set(channel.pin, [...(claims.get(channel.pin) ?? []), channel.name || "Özel kanal"]);
    if (channel.kind === "digital-output" || channel.kind === "pwm-output") {
      outputPins.add(channel.pin);
    }
    if (channel.kind === "pwm-output") pwmPins.add(channel.pin);
  }

  if (profile.maxPin !== null) {
    for (const [pin, labels] of claims) {
      if (!Number.isInteger(pin) || pin < 0 || pin > profile.maxPin) {
        errors.push(`${labels.join(" / ")}: pin 0–${profile.maxPin} arasında olmalı.`);
      } else if (profile.reservedPins.includes(pin)) {
        errors.push(`Pin ${pin}, ${profile.network} veya kart sistemi için ayrılmıştır.`);
      } else if (labels.length > 1) {
        errors.push(`Pin ${pin} çakışıyor: ${labels.join(" / ")}.`);
      }
    }

    for (const pin of outputPins) {
      if (profile.outputForbiddenPins.includes(pin)) {
        errors.push(`Pin ${pin} yalnız giriş içindir; çıkış olarak kullanılamaz.`);
      }
    }

    if (profile.pwmPins.length) {
      for (const pin of pwmPins) {
        if (!profile.pwmPins.includes(pin)) {
          errors.push(`Pin ${pin}, ${profile.label} profilinde doğrulanmış bir PWM pini değildir.`);
        }
      }
    }
  }

  if (profile.flashBudgetBytes !== null && assetBytes > profile.flashBudgetBytes) {
    errors.push(
      `Web paketi ${formatBytes(assetBytes)}; ${profile.label} için güvenli ${formatBytes(profile.flashBudgetBytes)} tahminini aşıyor.`,
    );
  }

  const routeKeys = configuredRoutes(config).map((route) => `${route.method}:${route.path}`);
  for (const key of new Set(routeKeys)) {
    if (routeKeys.filter((candidate) => candidate === key).length > 1) {
      errors.push(`${key.replace(":", " ")} birden fazla donanıma bağlanmış.`);
    }
  }

  const names = config.customChannels.map((channel) =>
    channel.name.trim().toLocaleLowerCase("tr-TR").replace(/[^a-z0-9çğıöşü]+/g, "_"),
  );
  for (const name of new Set(names)) {
    if (name && names.filter((candidate) => candidate === name).length > 1) {
      errors.push(`Özel kanal adı yineleniyor: ${name}.`);
    }
  }

  return errors;
}

const encoder = new TextEncoder();
const MAX_PROJECT_FILES = 200;
const MAX_PROJECT_BYTES = 2 * 1024 * 1024;
const MAX_SOURCE_FILES = 2000;
const MAX_SOURCE_BYTES = 50 * 1024 * 1024;

const demoHtml = `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>LED & Buton Paneli</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <main class="device-panel">
    <p class="eyebrow">GÖMÜLÜ CİHAZ · CANLI</p>
    <h1>Kontrol Paneli</h1>
    <section class="status">
      <div id="led" class="led" aria-label="LED durumu"></div>
      <div><span>LED</span><strong id="ledText">Kapalı</strong></div>
    </section>
    <button id="toggleLed">LED'i aç</button>
    <section class="counter">
      <span>Buton sayacı</span><strong id="count">0</strong>
    </section>
    <button id="resetCount" class="secondary">Sayacı sıfırla</button>
  </main>
  <script src="/app.js"></script>
</body>
</html>`;

const demoCss = `:root{font-family:system-ui,sans-serif;color:#18201c;background:#eef1ec}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}.device-panel{width:min(420px,100%);background:#fff;border:1px solid #ccd2cb;border-radius:24px;padding:32px;box-shadow:0 24px 60px #1c2a2118}.eyebrow{font:700 11px/1.4 ui-monospace,monospace;letter-spacing:.12em;color:#56705f}h1{margin:8px 0 28px;font-size:32px}.status,.counter{display:flex;align-items:center;gap:16px;padding:18px 0;border-top:1px solid #e1e5df}.status strong,.status span,.counter span{display:block}.status span,.counter span{font-size:13px;color:#69736c}.led{width:42px;height:42px;border-radius:50%;background:#d7dbd6;box-shadow:inset 0 0 0 7px #c4cac3}.led.on{background:#74f2a3;box-shadow:0 0 28px #44df7c,inset 0 0 0 7px #b7ffd0}.counter{justify-content:space-between;margin-top:14px}.counter strong{font:700 42px/1 ui-monospace,monospace}button{width:100%;border:0;border-radius:12px;padding:14px 18px;background:#1a261f;color:white;font-weight:700;cursor:pointer}button.secondary{background:#e9ede8;color:#26322b}`;

const demoJs = `const led=document.querySelector('#led');const ledText=document.querySelector('#ledText');const count=document.querySelector('#count');const toggle=document.querySelector('#toggleLed');let state={ledOn:false,buttonCount:0};function render(){led.classList.toggle('on',state.ledOn);ledText.textContent=state.ledOn?'Açık':'Kapalı';toggle.textContent=state.ledOn?"LED'i kapat":"LED'i aç";count.textContent=state.buttonCount}async function refresh(){const response=await fetch('/api/status');state=await response.json();render()}toggle.addEventListener('click',async()=>{await fetch('/api/led',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({on:!state.ledOn})});refresh()});document.querySelector('#resetCount').addEventListener('click',async()=>{await fetch('/api/button/reset',{method:'POST'});refresh()});refresh();setInterval(refresh,1000);`;

function createDemoAssets(): WebAsset[] {
  return [
    { id: "demo-index", path: "/index.html", mime: "text/html; charset=utf-8", bytes: encoder.encode(demoHtml) },
    { id: "demo-style", path: "/styles.css", mime: "text/css; charset=utf-8", bytes: encoder.encode(demoCss) },
    { id: "demo-script", path: "/app.js", mime: "text/javascript; charset=utf-8", bytes: encoder.encode(demoJs) },
  ];
}

const STARTER_TARGET_RECOMMENDATION = recommendFirmwareTarget({ assets: createDemoAssets() });
const INITIAL_GENERATOR_OPTIONS: GeneratorOptions = {
  target: STARTER_TARGET_RECOMMENDATION.target,
  prefix: "webfs",
  bytesPerLine: 12,
  nullTerminate: false,
};

function sanitizeIdentifier(value: string) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  return /^[a-zA-Z]/.test(normalized) ? normalized : `x_${normalized || "asset"}`;
}

function shortHash(input: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function escapeCString(value: string) {
  return Array.from(encoder.encode(value), (byte) => {
    if (byte === 0x22) return '\\"';
    if (byte === 0x5c) return "\\\\";
    if (byte >= 0x20 && byte <= 0x7e) return String.fromCharCode(byte);
    return `\\${byte.toString(8).padStart(3, "0")}`;
  }).join("");
}

function bytesToC(bytes: Uint8Array, bytesPerLine: number, appendNull: boolean) {
  const values = Array.from(bytes, (byte) => `0x${byte.toString(16).padStart(2, "0")}`);
  if (appendNull || values.length === 0) values.push("0x00");
  const lines: string[] = [];
  for (let index = 0; index < values.length; index += bytesPerLine) {
    lines.push(`  ${values.slice(index, index + bytesPerLine).join(", ")}`);
  }
  return lines.join(",\n");
}

function generateWebFs(assets: WebAsset[], options: GeneratorOptions): GeneratedFile[] {
  const prefix = sanitizeIdentifier(options.prefix || "webfs").slice(0, 12);
  const rootEntryPath = options.entryPath ?? findEntryPath(assets) ?? "/index.html";
  const guard = `${prefix.toUpperCase()}_GENERATED_H`;
  const profile = getPlatformProfile(options.target);
  const symbols = assets.map((asset, index) => ({
    ...asset,
    symbol: `${prefix}_a${index}_${shortHash(asset.path)}`,
  }));
  const targetComment = `${profile.label} · ${profile.framework}`;
  const usesProgmem =
    profile.webfsStorage === "esp32-progmem" || profile.webfsStorage === "avr-progmem";
  const storageMacro = usesProgmem ? " WEBFS_STORAGE" : "";
  const declarations = symbols
    .map((asset) => `extern const uint8_t ${asset.symbol}[];\nextern const size_t ${asset.symbol}_len;`)
    .join("\n");
  const definitions = symbols
    .map(
      (asset) => `const uint8_t ${asset.symbol}[]${storageMacro} = {\n${bytesToC(asset.bytes, options.bytesPerLine, options.nullTerminate)}\n};\nconst size_t ${asset.symbol}_len = ${asset.bytes.length}u;`,
    )
    .join("\n\n");
  const entries = symbols
    .map(
      (asset) => `  { "${escapeCString(asset.path)}", "${escapeCString(asset.mime)}", ${asset.symbol}, ${asset.symbol}_len },`,
    )
    .join("\n");

  const header = `/*
 * Embedded Web File System
 * Target: ${targetComment}
 * Generated deterministically by WebFS Studio.
 */
#ifndef ${guard}
#define ${guard}

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
  const char *path;
  const char *mime_type;
  const uint8_t *data;
  size_t length;
} ${prefix}_file_t;

${declarations || "/* No assets were supplied. */"}

extern const ${prefix}_file_t ${prefix}_files[];
extern const size_t ${prefix}_file_count;

const ${prefix}_file_t *${prefix}_find(const char *path);

#ifdef __cplusplus
}
#endif

#endif /* ${guard} */
`;

  const arduinoPreamble =
    usesProgmem
      ? `#if defined(ARDUINO)\n#include <pgmspace.h>\n#define WEBFS_STORAGE PROGMEM\n#else\n#define WEBFS_STORAGE\n#endif\n`
      : "";
  const source = `/* Embedded Web File System · ${targetComment} */
#include "webfs_generated.h"
#include <string.h>

${arduinoPreamble}${definitions || "/* No binary definitions. */"}

const ${prefix}_file_t ${prefix}_files[] = {
${entries || "  { 0, 0, 0, 0 },"}
};

const size_t ${prefix}_file_count = ${symbols.length}u;

static int ${prefix}_path_equals(const char *request_path, const char *stored_path) {
  size_t index = 0;
  while (request_path[index] != '\\0' && request_path[index] != '?' &&
         request_path[index] != '#' && stored_path[index] != '\\0') {
    if (request_path[index] != stored_path[index]) return 0;
    index++;
  }
  return stored_path[index] == '\\0' &&
         (request_path[index] == '\\0' || request_path[index] == '?' || request_path[index] == '#');
}

const ${prefix}_file_t *${prefix}_find(const char *path) {
  size_t index;
  const char *normalized = (path == NULL || path[0] == '\\0' ||
                            (path[0] == '/' && (path[1] == '\\0' ||
                             path[1] == '?' || path[1] == '#')))
                               ? "${escapeCString(rootEntryPath)}"
                               : path;

  for (index = 0; index < ${prefix}_file_count; index++) {
    if (${prefix}_path_equals(normalized, ${prefix}_files[index].path)) {
      return &${prefix}_files[index];
    }
  }
  return NULL;
}
`;

  const integration = `# Embedded WebFS entegrasyon notu

Üretilen dosyalar: webfs_generated.h ve webfs_generated.c
Hedef: ${targetComment}
Varlık sayısı: ${assets.length}
Toplam veri: ${assets.reduce((sum, asset) => sum + asset.bytes.length, 0)} bayt

## Demo cihaz API sözleşmesi

GET  /api/status             -> { "ledOn": false, "buttonCount": 0 }
PUT  /api/led                <- { "on": true }
POST /api/button/reset

Fiziksel buton sayacı firmware içinde artırılır. Web arayüzü durumu
/api/status üzerinden okur. HTTP sunucunuz bir dosya istediğinde
${prefix}_find(request_path) çağrısıyla ilgili veri ve MIME tipine ulaşır.
`;

  return [
    { name: "webfs_generated.h", content: header },
    { name: "webfs_generated.c", content: source },
    { name: "ENTEGRASYON.md", content: integration },
  ];
}

function formatBytes(value: number) {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(value < 10240 ? 1 : 0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(files: GeneratedFile[]) {
  if (files.length > 0xffff) throw new Error("ZIP paketinde en fazla 65.535 dosya olabilir.");
  const entries = files.map((file) => {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    return { name, data, checksum: crc32(data), offset: 0 };
  });
  const localSize = entries.reduce((sum, entry) => sum + 30 + entry.name.length + entry.data.length, 0);
  const centralSize = entries.reduce((sum, entry) => sum + 46 + entry.name.length, 0);
  const archiveSize = localSize + centralSize + 22;
  if (archiveSize > 0xffffffff) throw new Error("ZIP32 boyut sınırı aşıldı.");

  const output = new Uint8Array(archiveSize);
  const view = new DataView(output.buffer);
  let cursor = 0;
  const write16 = (value: number) => { view.setUint16(cursor, value, true); cursor += 2; };
  const write32 = (value: number) => { view.setUint32(cursor, value, true); cursor += 4; };
  const writeBytes = (bytes: Uint8Array) => { output.set(bytes, cursor); cursor += bytes.length; };

  for (const entry of entries) {
    entry.offset = cursor;
    write32(0x04034b50);
    write16(20);
    write16(0x0800);
    write16(0);
    write16(0);
    write16(0);
    write32(entry.checksum);
    write32(entry.data.length);
    write32(entry.data.length);
    write16(entry.name.length);
    write16(0);
    writeBytes(entry.name);
    writeBytes(entry.data);
  }

  const centralOffset = cursor;
  for (const entry of entries) {
    write32(0x02014b50);
    write16(20);
    write16(20);
    write16(0x0800);
    write16(0);
    write16(0);
    write16(0);
    write32(entry.checksum);
    write32(entry.data.length);
    write32(entry.data.length);
    write16(entry.name.length);
    write16(0);
    write16(0);
    write16(0);
    write16(0);
    write32(0);
    write32(entry.offset);
    writeBytes(entry.name);
  }

  write32(0x06054b50);
  write16(0);
  write16(0);
  write16(entries.length);
  write16(entries.length);
  write32(centralSize);
  write32(centralOffset);
  write16(0);
  return output;
}

function downloadBlob(name: string, body: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function Home() {
  const [assets, setAssets] = useState<WebAsset[]>(createDemoAssets);
  const [target, setTarget] = useState<FirmwareTarget>(INITIAL_GENERATOR_OPTIONS.target);
  const [targetSelectionMode, setTargetSelectionMode] = useState<TargetSelectionMode>("automatic");
  const [targetRecommendation, setTargetRecommendation] = useState<TargetRecommendation>(STARTER_TARGET_RECOMMENDATION);
  const [prefix, setPrefix] = useState(INITIAL_GENERATOR_OPTIONS.prefix);
  const [bytesPerLine, setBytesPerLine] = useState(INITIAL_GENERATOR_OPTIONS.bytesPerLine);
  const [nullTerminate, setNullTerminate] = useState(INITIAL_GENERATOR_OPTIONS.nullTerminate);
  const [firmwareConfig, setFirmwareConfig] = useState<FirmwareConfig>(() => createDefaultFirmwareConfig(INITIAL_GENERATOR_OPTIONS.target));
  const [generated, setGenerated] = useState<GeneratedFile[]>(() => {
    const demo = createDemoAssets();
    return [
      ...generateWebFs(demo, INITIAL_GENERATOR_OPTIONS),
      ...generateFirmwareFiles(
        createDefaultFirmwareConfig(INITIAL_GENERATOR_OPTIONS.target),
        discoverApiEndpoints(demo),
        INITIAL_GENERATOR_OPTIONS.prefix,
        INITIAL_GENERATOR_OPTIONS.target,
      ),
    ];
  });
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [usingStarterDemo, setUsingStarterDemo] = useState(true);
  const [importedProject, setImportedProject] = useState<ImportedProject | null>(null);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("LED + Buton çoklu kart örneği hazır");
  const [pastedHtml, setPastedHtml] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const importInFlightRef = useRef(false);

  const totalBytes = useMemo(() => assets.reduce((sum, asset) => sum + asset.bytes.length, 0), [assets]);
  const entryPath = useMemo(() => findEntryPath(assets), [assets]);
  const hasEntry = entryPath !== null;
  const assetInspection = useMemo(() => inspectWebAssets(assets), [assets]);
  const isLwipProject =
    importedProject?.dialect === "lwip-httpd-ssi-cgi" ||
    assetInspection.ssiBindings.length > 0 ||
    assetInspection.cgiActions.length > 0;
  const targetProfile = getPlatformProfile(target);
  const discoveredEndpoints = useMemo(() => discoverApiEndpoints(assets), [assets]);
  const firmwareRoutes = useMemo(() => configuredRoutes(firmwareConfig), [firmwareConfig]);
  const firmwareErrors = useMemo(
    () => validateFirmwareConfig(firmwareConfig, target, totalBytes),
    [firmwareConfig, target, totalBytes],
  );
  const projectErrors = useMemo(() => {
    const errors: string[] = [];
    const importErrors = importedProject?.diagnostics.filter(
      (diagnostic) => diagnostic.severity === "error",
    ) ?? [];
    if (!entryPath && !importErrors.some((diagnostic) => diagnostic.code === "missing-entry")) {
      errors.push("Kök giriş dosyası bulunamadı (index.html veya index.shtml).");
    }
    if (hasBlockingImportDiagnostic(importedProject)) {
      errors.push(...importErrors.map((diagnostic) => diagnostic.message));
    }
    if (isLwipProject && target !== "stm32cube-lwip") {
      errors.push("SSI/CGI kullanan bu proje için STM32Cube + lwIP hedefini seçin.");
    }
    return [...new Set(errors)];
  }, [entryPath, importedProject, isLwipProject, target]);
  const buildErrors = useMemo(
    () => [...firmwareErrors, ...projectErrors],
    [firmwareErrors, projectErrors],
  );
  const configuredRouteKeys = useMemo(
    () => new Set(firmwareRoutes.map((route) => `${route.method}:${route.path}`)),
    [firmwareRoutes],
  );
  const unresolvedEndpoints = useMemo(
    () =>
      discoveredEndpoints.filter(
        (route) => !configuredRouteKeys.has(`${route.method}:${route.path}`),
      ),
    [configuredRouteKeys, discoveredEndpoints],
  );

  const applyTargetProfile = (nextTarget: FirmwareTarget) => {
    if (target === nextTarget) return;
    setTarget(nextTarget);
    setFirmwareConfig((current) => ({
      ...current,
      pins: { ...TARGET_DEFAULT_PINS[nextTarget] },
    }));
  };

  const applyTargetRecommendation = (nextRecommendation: TargetRecommendation) => {
    setTargetRecommendation(nextRecommendation);
    if (targetSelectionMode === "automatic") {
      applyTargetProfile(nextRecommendation.target);
    }
  };

  const updateAssets = (
    next: WebAsset[],
    message: string,
    nextProject?: ImportedProject | null,
    nextRecommendation?: TargetRecommendation,
  ) => {
    setAssets(next);
    const resolvedProject = nextProject !== undefined
      ? nextProject
      : importedProject
        ? reconcileImportedProject(importedProject, next)
        : null;
    setImportedProject(resolvedProject);
    setUsingStarterDemo(false);
    setDirty(true);
    setNotice(message);
    const detectedRecommendation = nextRecommendation ?? recommendFirmwareTarget({
      assets: next,
      project: resolvedProject,
    });
    const resolvedRecommendation = !nextRecommendation &&
      detectedRecommendation.source === "fallback" &&
      targetRecommendation.source === "source-files"
        ? targetRecommendation
        : detectedRecommendation;
    applyTargetRecommendation(resolvedRecommendation);
  };

  const addFiles = async (incoming: File[], mode: "files" | "folder") => {
    if (!incoming.length) return;
    if (importInFlightRef.current) {
      setNotice("Önce devam eden içe aktarma işleminin tamamlanmasını bekleyin");
      return;
    }
    importInFlightRef.current = true;
    setIsImporting(true);
    try {
      if (incoming.length > MAX_SOURCE_FILES) {
        setNotice(`Bir seçimde en fazla ${MAX_SOURCE_FILES} kaynak dosya incelenebilir`);
        return;
      }
      const incomingBytes = incoming.reduce((sum, file) => sum + file.size, 0);
      if (incomingBytes > MAX_SOURCE_BYTES) {
        setNotice(`Seçilen kaynaklar ${formatBytes(MAX_SOURCE_BYTES)} inceleme sınırını aşıyor`);
        return;
      }

      const sourceFiles: ImportSourceFile[] = [];
      for (const file of incoming) {
        sourceFiles.push({
          relativePath: file.webkitRelativePath || file.name,
          name: file.name,
          type: file.type,
          size: file.size,
          lastModified: file.lastModified,
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
      }
      const imported = importEmbeddedProject(sourceFiles, { requireEntry: mode === "folder" });
      if (!imported.assets.length) {
        setNotice(imported.diagnostics[0]?.message ?? "İçe aktarılabilecek web dosyası bulunamadı");
        return;
      }

      const replaceProject = mode === "folder" || usingStarterDemo;
      const { assets: combinedAssets, replaced } = mergeWebAssets(
        assets,
        imported.assets,
        replaceProject,
      );
      if (combinedAssets.length > MAX_PROJECT_FILES) {
        setNotice(`Web paketi en fazla ${MAX_PROJECT_FILES} dosya içerebilir`);
        return;
      }
      const combinedBytes = combinedAssets.reduce((sum, asset) => sum + asset.bytes.length, 0);
      if (combinedBytes > MAX_PROJECT_BYTES) {
        setNotice(`Web paketi ${formatBytes(MAX_PROJECT_BYTES)} sınırını aşıyor`);
        return;
      }

      const baseProject = importedProject && !replaceProject
        ? {
            ...importedProject,
            excludedPaths: [...new Set([...importedProject.excludedPaths, ...imported.excludedPaths])],
          }
        : imported;
      const combinedProject = mode === "folder"
        ? { ...imported, assets: combinedAssets }
        : reconcileImportedProject(baseProject, combinedAssets);
      const detectedRecommendation = recommendFirmwareTarget({
        assets: combinedAssets,
        project: combinedProject,
        sourceFiles,
      });
      const recommendation = !replaceProject && detectedRecommendation.source === "fallback"
        ? targetRecommendation
        : detectedRecommendation;

      updateAssets(
        combinedAssets,
        `${projectImportSummary(combinedProject)}${replaced ? ` · ${replaced} dosya güncellendi` : ""}`,
        combinedProject,
        recommendation,
      );
    } catch (error) {
      setNotice(`İçe aktarma tamamlanamadı: ${error instanceof Error ? error.message : "dosya okunamadı"}`);
    } finally {
      importInFlightRef.current = false;
      setIsImporting(false);
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const mode = event.currentTarget === folderInputRef.current ? "folder" : "files";
    void addFiles(Array.from(event.target.files ?? []), mode);
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void addFiles(Array.from(event.dataTransfer.files), "files");
  };

  const handleGenerate = () => {
    if (!assets.length || buildErrors.length || !entryPath) return;
    const webFiles = target === "stm32cube-lwip"
      ? generateLwipProjectFiles({
          assets,
          entryPath,
          ssiBindings: assetInspection.ssiBindings,
          cgiActions: assetInspection.cgiActions,
          boardPreset: assetInspection.detectedBoard,
        })
      : generateWebFs(assets, { target, prefix, bytesPerLine, nullTerminate, entryPath });
    const firmwareFiles = isLwipProject
      ? []
      : generateFirmwareFiles(
          firmwareConfig,
          discoveredEndpoints,
          prefix,
          target,
        );
    const next = [...webFiles, ...firmwareFiles];
    setGenerated(next);
    setDirty(false);
    setNotice(
      isLwipProject
        ? `${targetProfile.label}: ${assets.length} web varlığı · ${assetInspection.ssiBindings.length} SSI · ${assetInspection.cgiActions.length} CGI`
        : `${targetProfile.label}: ${assets.length} web varlığı + ${firmwareRoutes.length} API rotası · ${SUPPORT_LABELS[targetProfile.firmwareSupport]}`,
    );
  };

  const loadDemo = () => {
    const demo = createDemoAssets();
    const recommendation = recommendFirmwareTarget({ assets: demo });
    setAssets(demo);
    setImportedProject(null);
    setUsingStarterDemo(true);
    applyTargetRecommendation(recommendation);
    setDirty(true);
    setNotice("LED + Buton çoklu kart örneği yeniden yüklendi");
  };

  const markDirty = () => {
    setDirty(true);
    setNotice("Ayar değişikliği üretim bekliyor");
  };

  const updateFirmwareConfig = (updater: (current: FirmwareConfig) => FirmwareConfig) => {
    setFirmwareConfig(updater);
    setDirty(true);
    setNotice("Donanım veya API ayarı değişti · yeniden üretin");
  };

  const selectTarget = (nextTarget: FirmwareTarget) => {
    applyTargetProfile(nextTarget);
    setDirty(true);
    const profile = getPlatformProfile(nextTarget);
    setNotice(`${profile.label} seçildi · pinleri ve ağ gereksinimini doğrulayın`);
  };

  const selectTargetMode = (nextMode: TargetSelectionMode) => {
    if (nextMode === targetSelectionMode) return;
    setTargetSelectionMode(nextMode);
    if (nextMode === "automatic") {
      const targetChanged = target !== targetRecommendation.target;
      applyTargetProfile(targetRecommendation.target);
      setNotice(`${getPlatformProfile(targetRecommendation.target).label} otomatik seçildi`);
      if (targetChanged) setDirty(true);
    } else {
      setNotice("Hedef kartı kendiniz seçebilirsiniz");
    }
  };

  const applyTargetPinDefaults = () => {
    updateFirmwareConfig((current) => ({
      ...current,
      pins: { ...TARGET_DEFAULT_PINS[target] },
    }));
    setNotice(`${targetProfile.label} için önerilen başlangıç pinleri uygulandı`);
  };

  const toggleFeature = (feature: HardwareFeature) => {
    updateFirmwareConfig((current) => ({
      ...current,
      features: { ...current.features, [feature]: !current.features[feature] },
    }));
  };

  const updatePin = (key: PinKey, pin: number) => {
    updateFirmwareConfig((current) => ({
      ...current,
      pins: { ...current.pins, [key]: pin },
    }));
  };

  const updateCustomChannel = (id: string, patch: Partial<CustomChannel>) => {
    updateFirmwareConfig((current) => ({
      ...current,
      customChannels: current.customChannels.map((channel) =>
        channel.id === id ? { ...channel, ...patch } : channel,
      ),
    }));
  };

  const addCustomChannel = () => {
    const number = firmwareConfig.customChannels.length + 1;
    const channel: CustomChannel = {
      id: `custom-${Date.now().toString(36)}`,
      name: `Özel kanal ${number}`,
      endpoint: `/api/custom-${number}`,
      method: "PUT",
      pin: 19,
      kind: "custom-hook",
    };
    updateFirmwareConfig((current) => ({
      ...current,
      customChannels: [...current.customChannels, channel],
    }));
  };

  const mapDiscoveredEndpoint = (route: DiscoveredEndpoint) => {
    const name = route.path
      .split("/")
      .filter(Boolean)
      .slice(-2)
      .join(" ")
      .replace(/[-_]+/g, " ");
    const channel: CustomChannel = {
      id: `discovered-${route.method}-${route.path}-${firmwareConfig.customChannels.length}`,
      name: name || "Özel API",
      endpoint: route.path,
      method: route.method,
      pin: 19,
      kind: "custom-hook",
    };
    updateFirmwareConfig((current) => ({
      ...current,
      customChannels: [...current.customChannels, channel],
    }));
  };

  const importPastedHtml = () => {
    if (!pastedHtml.trim()) {
      setNotice("Önce dönüştürülecek HTML kodunu yapıştırın");
      return;
    }
    const bytes = encoder.encode(pastedHtml);
    if (bytes.length > MAX_PROJECT_BYTES) {
      setNotice(`HTML kodu ${formatBytes(MAX_PROJECT_BYTES)} sınırını aşıyor`);
      return;
    }
    const baseAssets = usingStarterDemo
      ? []
      : assets.filter((asset) => asset.path.toLowerCase() !== "/index.html");
    const htmlAsset: WebAsset = {
      id: "pasted-index",
      path: "/index.html",
      mime: "text/html; charset=utf-8",
      bytes,
    };
    const nextAssets = [htmlAsset, ...baseAssets];
    updateAssets(
      nextAssets,
      "Yapıştırılan HTML /index.html olarak hazırlandı",
      null,
      recommendFirmwareTarget({ assets: nextAssets }),
    );
    setPastedHtml("");
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="WebFS Studio ana sayfa">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>WebFS <b>Studio</b></span>
        </a>
        <div className="topbar-meta">
          <span className="privacy-note"><i /> Dosyalar cihazınızdan çıkmaz</span>
          <a href="#firmware">Gelişmiş ayarlar <span aria-hidden="true">↓</span></a>
        </div>
      </header>

      <section className="intro" id="top">
        <div>
          <p className="kicker"><span>YEREL DÖNÜŞTÜRME</span></p>
          <h1>Web dosyalarınız.<br /><em>Kartınıza hazır.</em></h1>
        </div>
        <div className="intro-copy">
          <p>HTML, CSS ve JavaScript dosyalarınızı seçin. WebFS Studio kartınıza uygun C kaynak paketini yerel olarak hazırlasın.</p>
          <div className="flow-line" aria-label="İşlem akışı">
            <span><b>1</b> Dosyaları seçin</span><i>→</i><span><b>2</b> Sistem hedefi bulsun</span><i>→</i><span><b>3</b> Paketi indirin</span>
          </div>
        </div>
      </section>

      <section className="workspace" aria-label="WebFS üretim çalışma alanı">
        <aside className="asset-panel panel" aria-label="Web varlıkları">
          <div className="panel-heading">
            <div><span className="step-label">1</span><h2>Dosyalar</h2></div>
            <span className="count-badge">{assets.length} dosya</span>
          </div>

          <div
            className={`dropzone${isDragging ? " is-dragging" : ""}`}
            onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
          >
            <span className="upload-glyph" aria-hidden="true">↑</span>
            <strong>Dosyaları buraya bırak</strong>
            <p>veya web projenizi doğrudan seçin</p>
            <div className="upload-actions">
              <button type="button" disabled={isImporting} onClick={() => folderInputRef.current?.click()}>{isImporting ? "İçe aktarılıyor…" : "Klasör seç"}</button>
              <button type="button" disabled={isImporting} className="quiet-button" onClick={() => fileInputRef.current?.click()}>Dosya ekle</button>
            </div>
            <input ref={fileInputRef} type="file" multiple hidden disabled={isImporting} onChange={onFileChange} />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              hidden
              disabled={isImporting}
              onChange={onFileChange}
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            />
          </div>

          {importedProject && (
            <div className={`import-report${hasBlockingImportDiagnostic(importedProject) ? " has-errors" : ""}`}>
              <div>
                <span>{importedProject.dialect === "lwip-httpd-ssi-cgi" ? "lwIP HTTPD" : "WEB PROJESİ"}</span>
                <strong>{projectImportSummary({
                  ...importedProject,
                  assets,
                  entryPath,
                  ssiBindings: assetInspection.ssiBindings,
                  cgiActions: assetInspection.cgiActions,
                })}</strong>
              </div>
              <p>
                Giriş: <code>{entryPath ?? "bulunamadı"}</code>
                {importedProject.webRoot ? <> · Kaynak kök: <code>{importedProject.webRoot}/</code></> : null}
                {assetInspection.detectedBoard === "nucleo-f756zg" ? " · NUCLEO-F756ZG kart portu hazır" : ""}
              </p>
              {importedProject.diagnostics.some((diagnostic) => diagnostic.severity !== "info") && (
                <ul>
                  {importedProject.diagnostics
                    .filter((diagnostic) => diagnostic.severity !== "info")
                    .map((diagnostic) => <li key={`${diagnostic.code}-${diagnostic.message}`}>{diagnostic.message}</li>)}
                </ul>
              )}
            </div>
          )}

          <details className="code-paste">
            <summary>HTML kodu yapıştır <span aria-hidden="true">+</span></summary>
            <div>
              <label htmlFor="pasted-html">HTML KAYNAĞI</label>
              <textarea
                id="pasted-html"
                value={pastedHtml}
                spellCheck={false}
                placeholder="<!doctype html>…"
                onChange={(event) => setPastedHtml(event.target.value)}
              />
              <button type="button" disabled={isImporting} onClick={importPastedHtml}>/index.html olarak kullan</button>
            </div>
          </details>

          <div className="asset-list-heading">
            <span>Eklenen dosyalar</span>
            <button type="button" disabled={isImporting} onClick={loadDemo}>Örneği yükle</button>
          </div>
          <div className="asset-list" role="list">
            {assets.map((asset) => (
              <div
                role="listitem"
                key={asset.id}
                className="asset-row"
              >
                <div className="asset-details">
                  <span className={`file-icon file-${asset.path.split(".").pop()?.toLowerCase()}`}>{asset.path.split(".").pop()?.slice(0, 3).toUpperCase() || "BIN"}</span>
                  <span className="asset-name"><strong>{asset.path.split("/").pop()}</strong><small>{asset.path}</small></span>
                  <span className="asset-size">{formatBytes(asset.bytes.length)}</span>
                </div>
                <button
                  type="button"
                  className="remove-asset"
                  disabled={isImporting}
                  aria-label={`${asset.path} dosyasını kaldır`}
                  onClick={() => updateAssets(assets.filter((item) => item.id !== asset.id), `${asset.path} kaldırıldı`)}
                >×</button>
              </div>
            ))}
            {!assets.length && <div className="empty-assets">Henüz dosya eklenmedi.</div>}
          </div>
          <div className="asset-total"><span>Toplam ham boyut</span><strong>{formatBytes(totalBytes)}</strong></div>
        </aside>

        <aside className="config-panel panel" aria-label="Üretim ayarları">
          <div className="panel-heading">
            <div><span className="step-label">2</span><h2>Paket</h2></div>
          </div>

          <div className="target-mode-setting">
            <span>HEDEF SEÇİMİ</span>
            <div className="target-mode-control" role="group" aria-label="Hedef kart seçimi yöntemi">
              <button
                type="button"
                disabled={isImporting}
                className={targetSelectionMode === "automatic" ? "is-selected" : ""}
                aria-pressed={targetSelectionMode === "automatic"}
                onClick={() => selectTargetMode("automatic")}
              >Otomatik</button>
              <button
                type="button"
                disabled={isImporting}
                className={targetSelectionMode === "manual" ? "is-selected" : ""}
                aria-pressed={targetSelectionMode === "manual"}
                onClick={() => selectTargetMode("manual")}
              >Kendim seçeyim</button>
            </div>
          </div>

          <div className={`target-profile-summary${targetSelectionMode === "automatic" ? " is-automatic" : ""}`} aria-live="polite">
            <div>
              <span>{targetSelectionMode === "automatic" ? "SİSTEMİN SEÇTİĞİ HEDEF" : "SEÇİLEN HEDEF"}</span>
              <strong>{targetProfile.label}</strong>
            </div>
            <p>{targetSelectionMode === "automatic" ? targetRecommendation.reason : targetProfile.notes[0]}</p>
            <small>{targetProfile.framework} · {NETWORK_LABELS[targetProfile.network]}</small>
            {targetSelectionMode === "manual" && targetProfile.reservedPins.length > 0 && <small>Ayrılmış pinler: {targetProfile.reservedPins.join(", ")}</small>}
            {targetSelectionMode === "manual" && (targetProfile.maxPin === null ? <small>Pin eşlemesi hedef HAL/BSP projesinde yapılır.</small> : <button type="button" onClick={applyTargetPinDefaults}>Önerilen pinleri uygula</button>)}
          </div>

          {targetSelectionMode === "manual" && (
            <fieldset className="field-group target-options">
              <legend>Kart ve altyapı</legend>
              <div className="target-grid">
              {Object.values(PLATFORM_PROFILES).map((profile) => (
                <label key={profile.id} htmlFor={`target-${profile.id}`} aria-label={`${profile.label}: ${profile.framework}, ${NETWORK_LABELS[profile.network]}, ${SUPPORT_LABELS[profile.firmwareSupport]}`} className={target === profile.id ? "is-selected" : ""}>
                  <input
                    id={`target-${profile.id}`}
                    type="radio"
                    name="target"
                    value={profile.id}
                    checked={target === profile.id}
                    onChange={() => selectTarget(profile.id)}
                    aria-describedby={`target-detail-${profile.id}`}
                  />
                  <i aria-hidden="true" />
                  <span className="target-card-copy">
                    <span><strong>{profile.label}</strong><b data-support={profile.firmwareSupport}>{SUPPORT_LABELS[profile.firmwareSupport]}</b></span>
                    <small id={`target-detail-${profile.id}`}>{profile.framework} · {NETWORK_LABELS[profile.network]}</small>
                  </span>
                </label>
              ))}
              </div>
            </fieldset>
          )}

          {target !== "stm32cube-lwip" ? (
            <details className="advanced-options">
              <summary><span>Gelişmiş C ayarları</span><small>İsteğe bağlı</small><i aria-hidden="true">+</i></summary>
              <div className="advanced-options-body">
                <div className="field-group">
                  <label className="text-label" htmlFor="prefix">SEMBOL ÖNEKİ</label>
                  <div className="code-input"><span>const</span><input id="prefix" value={prefix} maxLength={12} spellCheck={false} onChange={(event) => { setPrefix(event.target.value); markDirty(); }} /><b>_*</b></div>
                </div>

                <div className="settings-row">
                  <label><span>SATIR BAŞINA BYTE</span><select value={bytesPerLine} onChange={(event) => { setBytesPerLine(Number(event.target.value)); markDirty(); }}><option value={8}>8</option><option value={12}>12</option><option value={16}>16</option><option value={20}>20</option></select></label>
                  <div className="switch-setting"><span>NULL SONLANDIR</span><button type="button" role="switch" aria-label="C dizilerini null byte ile sonlandır" aria-checked={nullTerminate} className={nullTerminate ? "is-on" : ""} onClick={() => { setNullTerminate((value) => !value); markDirty(); }}><i /></button></div>
                </div>
              </div>
            </details>
          ) : <p className="hex-explainer"><strong>lwIP biçimi:</strong> Sembol adları, satır düzeni ve gerekli sonlandırmalar uyumlu <code>fsdata.c</code> için otomatik ve deterministik oluşturulur.</p>}

          <div className={`validation-box${hasEntry && !buildErrors.length ? "" : " is-warning"}`}>
            <i aria-hidden="true">{hasEntry && !buildErrors.length ? "✓" : "!"}</i>
            <div><strong>{!hasEntry ? "Giriş sayfası bulunamadı" : buildErrors.length ? `${buildErrors.length} ayar düzeltilmeli` : "Paket doğrulandı"}</strong><span>{!hasEntry ? "index.html veya index.shtml ekleyin" : buildErrors.length ? "Aşağıdaki tanıları kontrol edin" : `${assets.length} varlık · ${entryPath} · ${targetProfile.label}`}</span></div>
          </div>

          <p className="hex-explainer"><strong>HEX nedir?</strong> Çıktı C içindeki hexadecimal byte dizisidir; doğrudan Intel HEX firmware dosyası değildir.</p>

          <div className="build-summary">
            <div><span>Dosyalar</span><strong>{assets.length}</strong></div>
            <div><span>Flash tahmini</span><strong>{formatBytes(totalBytes + assets.length * 48)}</strong></div>
          </div>

          <button className="generate-button" type="button" disabled={!assets.length || buildErrors.length > 0} onClick={handleGenerate}>
            <span aria-hidden="true">⌁</span>Paketi oluştur<i aria-hidden="true">→</i>
          </button>
          {!dirty && generated.length > 0 && (
            <div className="package-result" role="status">
              <i aria-hidden="true">✓</i>
              <span><strong>Paket hazır</strong><small>{targetProfile.label} · {generated.length} dosya · ZIP</small></span>
              <button
                type="button"
                onClick={() => downloadBlob(`webfs-${target}-package.zip`, createZip(generated), "application/zip")}
              >Paketi indir <b aria-hidden="true">↓</b></button>
            </div>
          )}
          <p className={`build-notice${dirty ? " is-dirty" : ""}`} aria-live="polite"><i /> {notice}</p>
        </aside>
      </section>

      <section className="firmware-builder" id="firmware" aria-labelledby="firmware-title">
        <details className="firmware-disclosure">
          <summary className="firmware-summary">
            <span className="firmware-summary-copy">
              <span className="kicker"><span>GELİŞMİŞ AYARLAR</span></span>
              <span className="firmware-summary-title" id="firmware-title" role="heading" aria-level={2}>Donanım &amp; API&apos;yi tanımla</span>
              <span className="firmware-summary-description">Pinleri, donanım özelliklerini ve web bağlantılarını gerektiğinde ayrıntılı olarak düzenleyin.</span>
            </span>
            <span className="disclosure-action"><b>Ayarları göster</b><i aria-hidden="true">+</i></span>
          </summary>

          <div className="firmware-body">
            <div className="firmware-heading">
              <div>
                <h3>{isLwipProject ? "Algılanan donanım sözleşmesi" : "Donanım yapılandırması"}</h3>
                <p>{isLwipProject ? <>Yüklenen lwIP sayfasındaki SSI etiketleri ve CGI komutları ayrıştırıldı; kart, pin ve komut sözleşmesi tam eşleşirse hazır HAL portu, aksi durumda GPIO sürmeyen güvenli hook&apos;lar üretilir.</> : <>Hazır donanımları seçin, GPIO pinlerini belirleyin. Yüklediğiniz sayfadaki sabit <code>fetch(&apos;/api/...&apos;)</code> çağrıları otomatik bulunur ve seçtiğiniz işlemlerle karşılaştırılır.</>}</p>
              </div>
              <div className="runtime-badges">
                <span className="runtime-badge"><i /> {targetProfile.label} · {targetProfile.framework}</span>
                <span className="runtime-badge support-runtime">{SUPPORT_LABELS[targetProfile.firmwareSupport]}</span>
                <span className="runtime-badge network-runtime">{NETWORK_LABELS[targetProfile.network]}</span>
              </div>
            </div>

            <div className="firmware-layout">
          <div className="capability-pane">
            <div className="subsection-heading">
              <div><span>04</span><h3>{isLwipProject ? "Algılanan lwIP donanım portu" : "Hazır donanım şablonları"}</h3></div>
              <small>{isLwipProject ? (assetInspection.detectedBoard ? "kart eşleşti" : "güvenli hook") : `${Object.values(firmwareConfig.features).filter(Boolean).length} etkin`}</small>
            </div>

            {isLwipProject ? (
              <div className="legacy-binding-card">
                <span className="legacy-chip">SSI + CGI</span>
                <h4>{assetInspection.detectedBoard === "nucleo-f756zg" ? "NUCLEO-F756ZG · STM32F756xx" : "Genel STM32 HAL portu"}</h4>
                <p>{assetInspection.detectedBoard === "nucleo-f756zg" ? "Kaynak içindeki kart ve pin etiketleri doğrultusunda üç LED, fiziksel buton sayacı ve 30 ms debounce kodu üretilecek." : "Kart modeli kaynakta kesinleşmediği için çıktı hiçbir GPIO'yu kendiliğinden sürmez; webfs_board hook'ları hedef projede uygulanır."}</p>
                {assetInspection.detectedBoard === "nucleo-f756zg" && (
                  <div className="legacy-pin-grid">
                    <span><b>LD1</b> PB0 · yeşil</span>
                    <span><b>LD2</b> PB7 · mavi</span>
                    <span><b>LD3</b> PB14 · kırmızı</span>
                    <span><b>B1</b> PC13 · sayaç</span>
                  </div>
                )}
                <ul>
                  <li><code>webfs_lwip_start()</code> HTTPD ve dinamik handler&apos;ları başlatır.</li>
                  <li><code>webfs_lwip_poll()</code> bare-metal döngüde buton ve debounce işlemini yürütür.</li>
                  <li>Yanlış MCU tanımında kart portu GPIO sürmek yerine derlemeyi durdurur.</li>
                </ul>
              </div>
            ) : (
              <>
            <div className="feature-grid">
              {FEATURE_DEFINITIONS.map((feature) => {
                const enabled = firmwareConfig.features[feature.id];
                return (
                  <article key={feature.id} className={`feature-card${enabled ? " is-enabled" : ""}`}>
                    <button
                      type="button"
                      className="feature-toggle"
                      aria-pressed={enabled}
                      onClick={() => toggleFeature(feature.id)}
                    >
                      <span><strong>{feature.label}</strong><small>{feature.description}</small></span>
                      <i aria-hidden="true">{enabled ? "✓" : "+"}</i>
                    </button>

                    {enabled && (
                      <div className="feature-fields">
                        {feature.pins.map((field) => (
                          <label key={field.key}>
                            <span>{field.label}</span>
                            {targetProfile.maxPin === null ? (
                              <output className="hal-pin-output">HAL / kart projesi</output>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={targetProfile.maxPin}
                                inputMode="numeric"
                                aria-label={`${feature.label} ${field.label} pini`}
                                value={firmwareConfig.pins[field.key]}
                                onChange={(event) => updatePin(field.key, Number(event.target.value))}
                              />
                            )}
                          </label>
                        ))}
                        {feature.id === "temperature" && (
                          <label className="sensor-select">
                            <span>SENSÖR</span>
                            <select
                              value={firmwareConfig.sensorType}
                              onChange={(event) =>
                                updateFirmwareConfig((current) => ({
                                  ...current,
                                  sensorType: event.target.value as SensorType,
                                }))
                              }
                            >
                              <option value="lm35">LM35 · analog</option>
                              <option value="dht22">DHT22</option>
                              <option value="ds18b20">DS18B20</option>
                            </select>
                          </label>
                        )}
                        {feature.id === "motor" && (
                          <p className="feature-warning"><b>!</b> Motor GPIO&apos;ya doğrudan bağlanmaz. Uygun H-köprü/sürücü ve ayrı güç katı gerekir.</p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            <div className="custom-builder">
              <div className="subsection-heading">
                <div><span>+</span><h3>Özel I/O ve sürücü hook&apos;ları</h3></div>
                <button type="button" onClick={addCustomChannel}>Özel kanal ekle</button>
              </div>
              <p className="custom-intro">Hazır listede olmayan röle kartı, özel sensör, UART/I²C aygıtı veya ileride ekleyeceğiniz donanım için tip, API yolu ve bağlama noktası oluşturur.</p>
              <div className="custom-list">
                {firmwareConfig.customChannels.map((channel) => (
                  <div className="custom-row" key={channel.id}>
                    <label>
                      <span>AD</span>
                      <input value={channel.name} onChange={(event) => updateCustomChannel(channel.id, { name: event.target.value })} />
                    </label>
                    <label>
                      <span>API YOLU</span>
                      <input value={channel.endpoint} spellCheck={false} onChange={(event) => updateCustomChannel(channel.id, { endpoint: event.target.value })} />
                    </label>
                    <label>
                      <span>METOT</span>
                      <select value={channel.method} onChange={(event) => updateCustomChannel(channel.id, { method: event.target.value as DiscoveredEndpoint["method"] })}>
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                        <option value="PUT">PUT</option>
                        <option value="PATCH">PATCH</option>
                        <option value="DELETE">DELETE</option>
                      </select>
                    </label>
                    <label>
                      <span>TÜR</span>
                      <select value={channel.kind} onChange={(event) => updateCustomChannel(channel.id, { kind: event.target.value as CustomChannelKind })}>
                        <option value="digital-output">Dijital çıkış</option>
                        <option value="pwm-output">PWM çıkışı</option>
                        <option value="digital-input">Dijital giriş</option>
                        <option value="analog-input">Analog giriş</option>
                        <option value="custom-hook">Özel sürücü hook&apos;u</option>
                      </select>
                    </label>
                    {channel.kind !== "custom-hook" ? (
                      <label>
                        <span>GPIO</span>
                        {targetProfile.maxPin === null ? (
                          <output className="hal-pin-output">HAL</output>
                        ) : (
                          <input type="number" min={0} max={targetProfile.maxPin} value={channel.pin} onChange={(event) => updateCustomChannel(channel.id, { pin: Number(event.target.value) })} />
                        )}
                      </label>
                    ) : (
                      <div className="hook-label"><span>BAĞLANTI</span><strong>Kod hook&apos;u</strong></div>
                    )}
                    <button
                      type="button"
                      className="remove-custom"
                      aria-label={`${channel.name} özel kanalını kaldır`}
                      onClick={() =>
                        updateFirmwareConfig((current) => ({
                          ...current,
                          customChannels: current.customChannels.filter((item) => item.id !== channel.id),
                        }))
                      }
                    >×</button>
                  </div>
                ))}
                {!firmwareConfig.customChannels.length && (
                  <div className="custom-empty"><span>◇</span><p><strong>Özel kanal yok</strong>Hazır şablonlar dışındaki cihazlar için ekleyin.</p></div>
                )}
              </div>
            </div>
              </>
            )}
          </div>

          <aside className="api-pane" aria-label="API eşleşmeleri ve firmware tanıları">
            <div className="subsection-heading">
              <div><span>05</span><h3>{isLwipProject ? "SSI / CGI sözleşmesi" : "API sözleşmesi"}</h3></div>
              <small>{isLwipProject ? `${assetInspection.ssiBindings.length + assetInspection.cgiActions.length} bağlantı bulundu` : `${discoveredEndpoints.length} çağrı bulundu`}</small>
            </div>

            {isLwipProject ? (
              <>
                <div className="route-summary">
                  <div><strong>{assetInspection.ssiBindings.length}</strong><span>SSI ETİKETİ</span></div>
                  <div><strong>{assetInspection.cgiActions.length}</strong><span>CGI EYLEMİ</span></div>
                </div>
                <ul className="route-list">
                  {assetInspection.ssiBindings.map((binding) => (
                    <li key={`ssi-${binding.tag}`}><b>SSI</b><code>{binding.tag}</code><span>{binding.assetPath}</span><i aria-label="Algılandı">✓</i></li>
                  ))}
                  {assetInspection.cgiActions.map((action) => (
                    <li key={`cgi-${action.path}-${action.parameter}-${action.value}`}><b>CGI</b><code>{action.path}?{action.parameter}={action.value}</code><span>Komut handler&apos;ına bağlandı</span><i aria-label="Algılandı">✓</i></li>
                  ))}
                </ul>
              </>
            ) : (
              <>
            <div className="route-summary">
              <div><strong>{firmwareRoutes.length}</strong><span>ÜRETİLEN ROTA</span></div>
              <div className={unresolvedEndpoints.length ? "has-warning" : ""}><strong>{unresolvedEndpoints.length}</strong><span>EŞLEŞMEYEN</span></div>
            </div>

            <ul className="route-list">
              {firmwareRoutes.map((route, routeIndex) => {
                const usedByPage = discoveredEndpoints.some(
                  (candidate) => candidate.method === route.method && candidate.path === route.path,
                );
                return (
                  <li key={`${route.method}-${route.path}-${routeIndex}`}>
                    <b className={`method-${route.method.toLowerCase()}`}>{route.method}</b>
                    <code>{route.path}</code>
                    <span>{usedByPage ? "HTML ile eşleşti" : "Firmware hazır"}</span>
                    <i aria-label={usedByPage ? "Eşleşti" : "Hazır"}>{usedByPage ? "✓" : "○"}</i>
                  </li>
                );
              })}
              {unresolvedEndpoints.map((route) => (
                <li className="is-unresolved" key={`unresolved-${route.method}-${route.path}`}>
                  <b>{route.method}</b><code>{route.path}</code><span>Donanıma bağlanmadı</span>
                  <button type="button" className="map-route" onClick={() => mapDiscoveredEndpoint(route)}>Eşle +</button>
                </li>
              ))}
            </ul>
              </>
            )}

            <div className={`diagnostic-card${buildErrors.length ? " has-errors" : ""}`}>
              <span className="diagnostic-icon" aria-hidden="true">{buildErrors.length ? "!" : "✓"}</span>
              <div>
                <strong>{buildErrors.length ? "Yapılandırmayı düzeltin" : isLwipProject ? "Web kökü, SSI, CGI ve kart portu doğrulandı" : targetProfile.maxPin === null ? "API kontrolü geçti · pinler HAL'e bırakıldı" : "Pin ve rota kontrolü geçti"}</strong>
                {buildErrors.length ? (
                  <ul>{buildErrors.map((error) => <li key={error}>{error}</li>)}</ul>
                ) : (
                  <p>{isLwipProject ? `${entryPath} kök sayfası, ${assetInspection.ssiBindings.length} SSI etiketi ve ${assetInspection.cgiActions.length} CGI komutu üretime hazır.` : targetProfile.maxPin === null ? "Kart-özel port/pin eşlemesi hedef projedeki HAL uygulamasında tamamlanacak." : "Etkin pinlerde çakışma, ayrılmış ağ pini ve API yolu tekrarı bulunamadı."}</p>
                )}
              </div>
            </div>

            <div className="target-limitation"><b>{SUPPORT_LABELS[targetProfile.firmwareSupport]} · {targetProfile.label}</b><p>{targetProfile.notes[1] ?? targetProfile.notes[0]}</p></div>

            <div className="honesty-card">
              <span aria-hidden="true">↳</span>
              <p><strong>{isLwipProject ? "Güvenli üretim sınırı" : "Sistem neyi bilemez?"}</strong> {isLwipProject ? "Kart modeli ve pinler kaynakta açıkça bulunursa doğrulanmış preset kullanılır. Belirsiz donanımda sistem GPIO tahmini yapmaz ve güvenli HAL hook'u üretir." : "HTML dosyası sensör modelini, motor sürücüsünü veya kablolamayı güvenli biçimde söylemez. Hazır şablonu seçin; bilinmeyen aygıtta özel hook oluşturup aygıta özgü sürücüyü bağlayın."}</p>
            </div>
          </aside>
            </div>
          </div>
        </details>
      </section>

      <footer>
        <span>WebFS Studio</span>
        <span>UTF-8 ve binary güvenli <i /> Dosyalarınız yerel kalır</span>
      </footer>
    </main>
  );
}
