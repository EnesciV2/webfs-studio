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

type Target = "generic" | "arduino" | "espidf";

type WebAsset = {
  id: string;
  path: string;
  mime: string;
  bytes: Uint8Array;
};

type GeneratorOptions = {
  target: Target;
  prefix: string;
  bytesPerLine: number;
  nullTerminate: boolean;
};

type GeneratedFile = {
  name: string;
  content: string;
};

type PinKey = keyof FirmwareConfig["pins"];

const FEATURE_DEFINITIONS: Array<{
  id: HardwareFeature;
  label: string;
  description: string;
  pins: Array<{ key: PinKey; label: string; output: boolean }>;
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
      { key: "motorPwm", label: "PWM", output: true },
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

function createDefaultFirmwareConfig(): FirmwareConfig {
  return {
    features: { ...DEFAULT_FIRMWARE_CONFIG.features },
    pins: { ...DEFAULT_FIRMWARE_CONFIG.pins },
    sensorType: DEFAULT_FIRMWARE_CONFIG.sensorType,
    customChannels: [],
  };
}

function validateFirmwareConfig(config: FirmwareConfig) {
  const errors: string[] = [];
  const claims = new Map<number, string[]>();
  const outputPins = new Set<number>();

  for (const feature of FEATURE_DEFINITIONS) {
    if (!config.features[feature.id]) continue;
    for (const field of feature.pins) {
      const pin = config.pins[field.key];
      claims.set(pin, [...(claims.get(pin) ?? []), `${feature.label} · ${field.label}`]);
      if (field.output) outputPins.add(pin);
    }
  }

  for (const channel of config.customChannels) {
    if (channel.kind === "custom-hook") continue;
    claims.set(channel.pin, [...(claims.get(channel.pin) ?? []), channel.name || "Özel kanal"]);
    if (channel.kind === "digital-output" || channel.kind === "pwm-output") {
      outputPins.add(channel.pin);
    }
  }

  for (const [pin, labels] of claims) {
    if (!Number.isInteger(pin) || pin < 0 || pin > 39) {
      errors.push(`${labels.join(" / ")}: GPIO 0–39 arasında olmalı.`);
    } else if (labels.length > 1) {
      errors.push(`GPIO ${pin} çakışıyor: ${labels.join(" / ")}.`);
    }
  }

  for (const pin of outputPins) {
    if (pin >= 34 && pin <= 39) errors.push(`GPIO ${pin} yalnız giriş içindir; çıkış olarak kullanılamaz.`);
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
const MAX_PROJECT_BYTES = 10 * 1024 * 1024;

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

function normalizePath(input: string) {
  const cleaned = input.replaceAll("\\", "/").replace(/^\.\//, "");
  const segments = cleaned.split("/").filter((segment) => segment && segment !== ".");
  const hasControlCharacter = (segment: string) => Array.from(segment).some((character) => {
    const code = character.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });
  if (segments.some((segment) => segment === ".." || hasControlCharacter(segment))) {
    throw new Error("Güvenli olmayan dosya yolu kullanılamaz.");
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function mimeFor(path: string) {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  const types: Record<string, string> = {
    html: "text/html; charset=utf-8",
    htm: "text/html; charset=utf-8",
    css: "text/css; charset=utf-8",
    js: "text/javascript; charset=utf-8",
    mjs: "text/javascript; charset=utf-8",
    json: "application/json; charset=utf-8",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    ico: "image/x-icon",
    woff: "font/woff",
    woff2: "font/woff2",
    txt: "text/plain; charset=utf-8",
    xml: "application/xml; charset=utf-8",
    wasm: "application/wasm",
  };
  return types[extension] ?? "application/octet-stream";
}

function safeMime(fileType: string, path: string) {
  return fileType && /^[\x20-\x7e]+$/.test(fileType) && !/["\\]/.test(fileType)
    ? fileType
    : mimeFor(path);
}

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
  const guard = `${prefix.toUpperCase()}_GENERATED_H`;
  const symbols = assets.map((asset, index) => ({
    ...asset,
    symbol: `${prefix}_a${index}_${shortHash(asset.path)}`,
  }));
  const targetComment = {
    generic: "Generic C11",
    arduino: "Arduino ESP32 (PROGMEM)",
    espidf: "ESP-IDF",
  }[options.target];
  const storageMacro = options.target === "arduino" ? " WEBFS_STORAGE" : "";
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
    options.target === "arduino"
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
                               ? "/index.html"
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

function uniquePath(path: string, existing: Set<string>) {
  if (!existing.has(path.toLowerCase())) return path;
  const dot = path.lastIndexOf(".");
  const base = dot > path.lastIndexOf("/") ? path.slice(0, dot) : path;
  const extension = dot > path.lastIndexOf("/") ? path.slice(dot) : "";
  let suffix = 2;
  while (existing.has(`${base}-${suffix}${extension}`.toLowerCase())) suffix += 1;
  return `${base}-${suffix}${extension}`;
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
  const initialOptions: GeneratorOptions = {
    target: "arduino",
    prefix: "webfs",
    bytesPerLine: 12,
    nullTerminate: false,
  };
  const [assets, setAssets] = useState<WebAsset[]>(createDemoAssets);
  const [selectedId, setSelectedId] = useState("demo-index");
  const [target, setTarget] = useState<Target>(initialOptions.target);
  const [prefix, setPrefix] = useState(initialOptions.prefix);
  const [bytesPerLine, setBytesPerLine] = useState(initialOptions.bytesPerLine);
  const [nullTerminate, setNullTerminate] = useState(initialOptions.nullTerminate);
  const [firmwareConfig, setFirmwareConfig] = useState<FirmwareConfig>(createDefaultFirmwareConfig);
  const [generated, setGenerated] = useState<GeneratedFile[]>(() => {
    const demo = createDemoAssets();
    return [
      ...generateWebFs(demo, initialOptions),
      ...generateFirmwareFiles(
        createDefaultFirmwareConfig(),
        discoverApiEndpoints(demo),
        initialOptions.prefix,
      ),
    ];
  });
  const [activeOutput, setActiveOutput] = useState("firmware_arduino_esp32.ino");
  const [ledOn, setLedOn] = useState(false);
  const [buttonCount, setButtonCount] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [usingStarterDemo, setUsingStarterDemo] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [notice, setNotice] = useState("LED + Buton tam firmware örneği hazır");
  const [copied, setCopied] = useState(false);
  const [pastedHtml, setPastedHtml] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const totalBytes = useMemo(() => assets.reduce((sum, asset) => sum + asset.bytes.length, 0), [assets]);
  const selectedAsset = assets.find((asset) => asset.id === selectedId) ?? assets[0];
  const activeFile = generated.find((file) => file.name === activeOutput) ?? generated[0];
  const hasIndex = assets.some((asset) => asset.path === "/index.html");
  const discoveredEndpoints = useMemo(() => discoverApiEndpoints(assets), [assets]);
  const firmwareRoutes = useMemo(() => configuredRoutes(firmwareConfig), [firmwareConfig]);
  const firmwareErrors = useMemo(() => validateFirmwareConfig(firmwareConfig), [firmwareConfig]);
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

  const updateAssets = (next: WebAsset[], message: string) => {
    setAssets(next);
    setUsingStarterDemo(false);
    setDirty(true);
    setNotice(message);
    if (!next.some((asset) => asset.id === selectedId)) setSelectedId(next[0]?.id ?? "");
  };

  const addFiles = async (incoming: File[]) => {
    if (!incoming.length) return;
    const baseAssets = usingStarterDemo ? [] : assets;
    if (baseAssets.length + incoming.length > MAX_PROJECT_FILES) {
      setNotice(`En fazla ${MAX_PROJECT_FILES} dosyalık proje yüklenebilir`);
      return;
    }
    const incomingBytes = incoming.reduce((sum, file) => sum + file.size, 0);
    const baseBytes = baseAssets.reduce((sum, asset) => sum + asset.bytes.length, 0);
    if (baseBytes + incomingBytes > MAX_PROJECT_BYTES) {
      setNotice(`Proje boyutu ${formatBytes(MAX_PROJECT_BYTES)} sınırını aşıyor`);
      return;
    }
    const rawPaths = incoming.map((file) => file.webkitRelativePath || file.name);
    const firstParts = rawPaths.map((path) => path.replaceAll("\\", "/").split("/")[0]);
    const commonRoot = firstParts.every((part) => part === firstParts[0]) && rawPaths.every((path) => path.includes("/"));
    const existing = new Set(baseAssets.map((asset) => asset.path.toLowerCase()));
    let renamed = 0;
    const nextAssets: WebAsset[] = [];
    for (let index = 0; index < incoming.length; index += 1) {
      const file = incoming[index];
      try {
        const raw = commonRoot ? rawPaths[index].split("/").slice(1).join("/") : rawPaths[index];
        const normalized = normalizePath(raw);
        const path = uniquePath(normalized, existing);
        if (path !== normalized) renamed += 1;
        existing.add(path.toLowerCase());
        nextAssets.push({
          id: `${path}-${file.size}-${file.lastModified}-${index}`,
          path,
          mime: safeMime(file.type, path),
          bytes: new Uint8Array(await file.arrayBuffer()),
        });
      } catch {
        setNotice(`${file.name} güvenli olmayan yolu nedeniyle atlandı`);
      }
    }
    if (!nextAssets.length) return;
    updateAssets([...baseAssets, ...nextAssets], `${nextAssets.length} dosya ${usingStarterDemo ? "örneğin yerine yüklendi" : "eklendi"}${renamed ? ` · ${renamed} çakışma yeniden adlandırıldı` : ""}`);
    setSelectedId(nextAssets[0].id);
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    void addFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    void addFiles(Array.from(event.dataTransfer.files));
  };

  const handleGenerate = () => {
    if (!assets.length || (target === "arduino" && firmwareErrors.length)) return;
    const webFiles = generateWebFs(assets, { target, prefix, bytesPerLine, nullTerminate });
    const firmwareFiles =
      target === "arduino"
        ? generateFirmwareFiles(firmwareConfig, discoveredEndpoints, prefix)
        : [];
    const next = [...webFiles, ...firmwareFiles];
    setGenerated(next);
    setDirty(false);
    setNotice(
      target === "arduino"
        ? `${assets.length} web varlığı + ${firmwareRoutes.length} API rotası üretildi`
        : `${assets.length} web varlığı paketlendi · bu hedefte donanım adaptörü ayrıca gerekir`,
    );
    setActiveOutput(target === "arduino" ? "firmware_arduino_esp32.ino" : "webfs_generated.c");
  };

  const loadDemo = () => {
    const demo = createDemoAssets();
    setAssets(demo);
    setSelectedId("demo-index");
    setUsingStarterDemo(true);
    setFirmwareConfig(createDefaultFirmwareConfig());
    setTarget("arduino");
    setLedOn(false);
    setButtonCount(0);
    setDirty(true);
    setNotice("LED + Buton tam firmware örneği yeniden yüklendi");
  };

  const copyOutput = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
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
      id: `pasted-index-${Date.now().toString(36)}`,
      path: "/index.html",
      mime: "text/html; charset=utf-8",
      bytes,
    };
    updateAssets([htmlAsset, ...baseAssets], "Yapıştırılan HTML /index.html olarak hazırlandı");
    setSelectedId(htmlAsset.id);
    setPastedHtml("");
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="WebFS Studio ana sayfa">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span>WEBFS <b>STUDIO</b></span>
        </a>
        <div className="topbar-meta">
          <span className="privacy-note"><i /> Dosyalar cihazınızdan çıkmaz</span>
          <a href="#firmware">Donanım &amp; API <span aria-hidden="true">↓</span></a>
        </div>
      </header>

      <section className="intro" id="top">
        <div>
          <p className="kicker"><span>FULL-STACK EMBEDDED</span> / WEBFS + DEVICE API</p>
          <h1>Web arayüzünü<br /><em>donanıma bağla.</em></h1>
        </div>
        <div className="intro-copy">
          <p>HTML, CSS ve JavaScript dosyalarını C byte dizilerine dönüştür; LED, motor, sensör ve özel cihaz API&apos;leri için ESP32 firmware paketini birlikte üret.</p>
          <div className="flow-line" aria-label="İşlem akışı">
            <span><b>01</b> Web&apos;i yükle</span><i>→</i><span><b>02</b> Donanımı seç</span><i>→</i><span><b>03</b> API&apos;yi eşle</span><i>→</i><span><b>04</b> Üret</span>
          </div>
        </div>
      </section>

      <section className="workspace" aria-label="WebFS üretim çalışma alanı">
        <aside className="asset-panel panel" aria-label="Web varlıkları">
          <div className="panel-heading">
            <div><span className="step-label">01</span><h2>Web varlıkları</h2></div>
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
              <button type="button" onClick={() => folderInputRef.current?.click()}>Klasör seç</button>
              <button type="button" className="quiet-button" onClick={() => fileInputRef.current?.click()}>Dosya ekle</button>
            </div>
            <input ref={fileInputRef} type="file" multiple hidden onChange={onFileChange} />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              hidden
              onChange={onFileChange}
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            />
          </div>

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
              <button type="button" onClick={importPastedHtml}>/index.html olarak kullan</button>
            </div>
          </details>

          <div className="asset-list-heading">
            <span>PAKET İÇERİĞİ</span>
            <button type="button" onClick={loadDemo}>Örneği yükle</button>
          </div>
          <div className="asset-list" role="list">
            {assets.map((asset) => (
              <div
                role="listitem"
                key={asset.id}
                className={`asset-row${selectedAsset?.id === asset.id ? " is-active" : ""}`}
              >
                <button
                  type="button"
                  className="asset-select"
                  aria-pressed={selectedAsset?.id === asset.id}
                  onClick={() => setSelectedId(asset.id)}
                >
                  <span className={`file-icon file-${asset.path.split(".").pop()?.toLowerCase()}`}>{asset.path.split(".").pop()?.slice(0, 3).toUpperCase() || "BIN"}</span>
                  <span className="asset-name"><strong>{asset.path.split("/").pop()}</strong><small>{asset.path}</small></span>
                  <span className="asset-size">{formatBytes(asset.bytes.length)}</span>
                </button>
                <button
                  type="button"
                  className="remove-asset"
                  aria-label={`${asset.path} dosyasını kaldır`}
                  onClick={() => updateAssets(assets.filter((item) => item.id !== asset.id), `${asset.path} kaldırıldı`)}
                >×</button>
              </div>
            ))}
            {!assets.length && <div className="empty-assets">Henüz dosya eklenmedi.</div>}
          </div>
          <div className="asset-total"><span>Toplam ham boyut</span><strong>{formatBytes(totalBytes)}</strong></div>
        </aside>

        <section className="preview-panel panel">
          <div className="panel-heading">
            <div><span className="step-label">02</span><h2>Cihaz önizlemesi</h2></div>
            <span className="live-badge"><i /> SİMÜLASYON</span>
          </div>

          <div className="device-stage">
            <div className="device-browser">
              <div className="browser-bar"><i /><i /><i /><span>192.168.4.1</span><b>↻</b></div>
              <div className="device-screen">
                <div className="device-screen-head">
                  <span>NODE 01 · ÇEVRİMİÇİ</span>
                  <i className="signal" aria-hidden="true"><b /><b /><b /></i>
                </div>
                <h3>Kontrol<br />Paneli</h3>
                <div className="device-status">
                  <div className={`preview-led${ledOn ? " is-on" : ""}`} aria-hidden="true"><i /></div>
                  <div><span>LED DURUMU</span><strong>{ledOn ? "Açık" : "Kapalı"}</strong></div>
                </div>
                <button className="device-primary" type="button" aria-pressed={ledOn} onClick={() => setLedOn((value) => !value)}>
                  <span className="power-symbol" aria-hidden="true">⏻</span>{ledOn ? "LED'i kapat" : "LED'i aç"}
                </button>
                <div className="device-counter">
                  <div><span>BUTON SAYACI</span><strong aria-live="polite">{buttonCount.toString().padStart(2, "0")}</strong></div>
                  <button type="button" onClick={() => setButtonCount((value) => value + 1)} aria-label="Buton sayacını bir artır">+1</button>
                </div>
                <button className="reset-link" type="button" onClick={() => setButtonCount(0)}>SAYACI SIFIRLA ↺</button>
              </div>
            </div>
            <p className="preview-hint"><span>İPUCU</span> Bu alan gerçek cihaz API&apos;si bağlanana kadar davranışı simüle eder.</p>
          </div>
        </section>

        <aside className="config-panel panel" aria-label="Üretim ayarları">
          <div className="panel-heading">
            <div><span className="step-label">03</span><h2>Üretim ayarları</h2></div>
          </div>

          <fieldset className="field-group target-options">
            <legend>HEDEF PLATFORM</legend>
            {([
              ["generic", "Generic C", "C11 uyumlu"],
              ["arduino", "Arduino ESP32", "Tam firmware · Core 3.x"],
              ["espidf", "ESP-IDF", "Şimdilik WebFS varlıkları"],
            ] as const).map(([value, label, detail]) => (
              <label key={value} htmlFor={`target-${value}`} aria-label={`${label}: ${detail}`} className={target === value ? "is-selected" : ""}>
                <input
                  id={`target-${value}`}
                  type="radio"
                  name="target"
                  value={value}
                  checked={target === value}
                  onChange={() => { setTarget(value); markDirty(); }}
                />
                <i aria-hidden="true" />
                <span><strong>{label}</strong><small>{detail}</small></span>
              </label>
            ))}
          </fieldset>

          <div className="field-group">
            <label className="text-label" htmlFor="prefix">SEMBOL ÖNEKİ</label>
            <div className="code-input"><span>const</span><input id="prefix" value={prefix} maxLength={12} spellCheck={false} onChange={(event) => { setPrefix(event.target.value); markDirty(); }} /><b>_*</b></div>
          </div>

          <div className="settings-row">
            <label><span>SATIR BAŞINA BYTE</span><select value={bytesPerLine} onChange={(event) => { setBytesPerLine(Number(event.target.value)); markDirty(); }}><option value={8}>8</option><option value={12}>12</option><option value={16}>16</option><option value={20}>20</option></select></label>
            <div className="switch-setting"><span>NULL SONLANDIR</span><button type="button" role="switch" aria-label="C dizilerini null byte ile sonlandır" aria-checked={nullTerminate} className={nullTerminate ? "is-on" : ""} onClick={() => { setNullTerminate((value) => !value); markDirty(); }}><i /></button></div>
          </div>

          <div className={`validation-box${hasIndex ? " is-valid" : " is-warning"}`}>
            <i aria-hidden="true">{hasIndex ? "✓" : "!"}</i>
            <div><strong>{hasIndex ? "Paket doğrulandı" : "index.html bulunamadı"}</strong><span>{hasIndex ? `${assets.length} rota · çakışma yok` : "Kök rota otomatik çalışmayacak"}</span></div>
          </div>

          <p className="hex-explainer"><strong>HEX nedir?</strong> Çıktı C içindeki hexadecimal byte dizisidir; doğrudan Intel HEX firmware dosyası değildir.</p>

          <div className="build-summary">
            <div><span>Dosyalar</span><strong>{assets.length}</strong></div>
            <div><span>Flash tahmini</span><strong>{formatBytes(totalBytes + assets.length * 48)}</strong></div>
          </div>

          <button className="generate-button" type="button" disabled={!assets.length || (target === "arduino" && firmwareErrors.length > 0)} onClick={handleGenerate}>
            <span aria-hidden="true">⌁</span>{target === "arduino" ? "WebFS + firmware üret" : "WebFS dosyalarını üret"}<i aria-hidden="true">→</i>
          </button>
          <p className={`build-notice${dirty ? " is-dirty" : ""}`} aria-live="polite"><i /> {notice}</p>
        </aside>
      </section>

      <section className="firmware-builder" id="firmware" aria-labelledby="firmware-title">
        <div className="firmware-heading">
          <div>
            <p className="kicker"><span>HARDWARE LAYER</span> / DECLARATIVE FIRMWARE</p>
            <h2 id="firmware-title">Donanım &amp; API&apos;yi tanımla</h2>
            <p>Hazır donanımları seçin, GPIO pinlerini belirleyin. Yüklediğiniz sayfadaki sabit <code>fetch(&apos;/api/...&apos;)</code> çağrıları otomatik bulunur ve seçtiğiniz işlemlerle karşılaştırılır.</p>
          </div>
          <span className="runtime-badge"><i /> ARDUINO ESP32 CORE 3.x</span>
        </div>

        <div className="firmware-layout">
          <div className="capability-pane">
            <div className="subsection-heading">
              <div><span>04</span><h3>Hazır donanım şablonları</h3></div>
              <small>{Object.values(firmwareConfig.features).filter(Boolean).length} etkin</small>
            </div>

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
                            <input
                              type="number"
                              min={0}
                              max={39}
                              inputMode="numeric"
                              aria-label={`${feature.label} ${field.label} pini`}
                              value={firmwareConfig.pins[field.key]}
                              onChange={(event) => updatePin(field.key, Number(event.target.value))}
                            />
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
                      <input className="mono-input" value={channel.endpoint} spellCheck={false} onChange={(event) => updateCustomChannel(channel.id, { endpoint: event.target.value })} />
                    </label>
                    <label className="custom-method">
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
                      <label className="custom-pin">
                        <span>GPIO</span>
                        <input type="number" min={0} max={39} value={channel.pin} onChange={(event) => updateCustomChannel(channel.id, { pin: Number(event.target.value) })} />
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
          </div>

          <aside className="api-pane" aria-label="API eşleşmeleri ve firmware tanıları">
            <div className="subsection-heading">
              <div><span>05</span><h3>API sözleşmesi</h3></div>
              <small>{discoveredEndpoints.length} çağrı bulundu</small>
            </div>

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

            <div className={`diagnostic-card${firmwareErrors.length ? " has-errors" : ""}`}>
              <span className="diagnostic-icon" aria-hidden="true">{firmwareErrors.length ? "!" : "✓"}</span>
              <div>
                <strong>{firmwareErrors.length ? "Yapılandırmayı düzeltin" : "Pin ve rota kontrolü geçti"}</strong>
                {firmwareErrors.length ? (
                  <ul>{firmwareErrors.map((error) => <li key={error}>{error}</li>)}</ul>
                ) : (
                  <p>Etkin pinlerde çakışma ve API yolu tekrarı bulunamadı.</p>
                )}
              </div>
            </div>

            {target !== "arduino" && (
              <div className="target-limitation"><b>Bu hedef WebFS-only</b><p>Tam donanım firmware üretimi şu anda Arduino ESP32 Core 3.x hedefinde etkin. Diğer hedeflerde C byte dizileri üretilir ve platform adaptörü ayrıca gerekir.</p></div>
            )}

            <div className="honesty-card">
              <span aria-hidden="true">↳</span>
              <p><strong>Sistem neyi bilemez?</strong> HTML dosyası sensör modelini, motor sürücüsünü veya kablolamayı güvenli biçimde söylemez. Hazır şablonu seçin; bilinmeyen aygıtta özel hook oluşturup aygıta özgü sürücüyü bağlayın.</p>
            </div>
          </aside>
        </div>
      </section>

      <section className="output-section" id="integration">
        <div className="output-heading">
          <div>
            <p className="kicker"><span>GENERATED OUTPUT</span> / WEB + API + FIRMWARE</p>
            <h2>Tam firmware paketi</h2>
          </div>
          <button type="button" className="download-package" onClick={() => downloadBlob("webfs-firmware-package.zip", createZip(generated), "application/zip")} disabled={dirty}>
            <span aria-hidden="true">↓</span> Paketi indir <small>.ZIP</small>
          </button>
        </div>
        <div className="code-window">
          <div className="code-tabs">
            <div aria-label="Üretilen dosyalar">
              {generated.map((file) => (
                <button key={file.name} type="button" aria-pressed={activeFile?.name === file.name} className={activeFile?.name === file.name ? "is-active" : ""} onClick={() => setActiveOutput(file.name)}>{file.name}</button>
              ))}
            </div>
            <div className="code-actions">
              <span>{activeFile ? activeFile.content.split("\n").length : 0} satır</span>
              <button type="button" disabled={dirty} onClick={copyOutput}>{copied ? "Kopyalandı ✓" : "Kopyala"}</button>
              <button type="button" disabled={dirty} onClick={() => activeFile && downloadBlob(activeFile.name, activeFile.content, "text/plain;charset=utf-8")}>İndir ↓</button>
            </div>
          </div>
          <pre aria-label={`${activeFile?.name ?? "Üretilen dosya"} kod önizlemesi`}><code>{activeFile?.content}</code></pre>
        </div>
        <div className="integration-strip">
          <div><span className="strip-number">01</span><p><strong>Paketi Arduino&apos;da aç</strong><small>firmware_arduino_esp32.ino</small></p></div>
          <i>→</i>
          <div><span className="strip-number">02</span><p><strong>Wi-Fi ve pinleri doğrula</strong><small>API sözleşmesini kontrol et</small></p></div>
          <i>→</i>
          <div><span className="strip-number">03</span><p><strong>Firmware&apos;i derle ve yükle</strong><small>WebFS + cihaz API&apos;si birlikte</small></p></div>
        </div>
      </section>

      <footer>
        <span>WEBFS STUDIO · WEB-TO-FIRMWARE GENERATOR</span>
        <span>UTF-8 & BINARY SAFE <i /> TARAYICI İÇİNDE ÇALIŞIR</span>
      </footer>
    </main>
  );
}
