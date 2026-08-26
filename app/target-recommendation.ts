import type { FirmwareTarget } from "./platforms";
import type { ImportedProject, ImportSourceFile, WebAsset } from "./project-import";

export type TargetRecommendationSource =
  | "project-contract"
  | "source-files"
  | "web-files"
  | "fallback";

export type TargetRecommendation = Readonly<{
  target: FirmwareTarget;
  reason: string;
  source: TargetRecommendationSource;
}>;

type RecommendationInput = Readonly<{
  assets: readonly WebAsset[];
  project?: ImportedProject | null;
  sourceFiles?: readonly ImportSourceFile[];
}>;

const decoder = new TextDecoder("utf-8", { fatal: false });
const MAX_EVIDENCE_BYTES = 512 * 1024;
const MAX_FILE_EVIDENCE_BYTES = 128 * 1024;

const TARGET_NAMES: readonly FirmwareTarget[] = [
  "arduino-esp32",
  "arduino-mega-w5500",
  "stm32duino-w5500",
  "stm32cube-lwip",
  "esp-idf",
  "generic-hal",
];

const TARGET_REASONS: Record<FirmwareTarget, string> = {
  "arduino-esp32": "Arduino ve ESP32 kaynak işaretleri birlikte algılandı.",
  "arduino-mega-w5500": "Arduino Mega 2560 ve W5500 ağ işaretleri birlikte algılandı.",
  "stm32duino-w5500": "STM32duino ve W5500 ağ işaretleri birlikte algılandı.",
  "stm32cube-lwip": "STM32Cube ve lwIP proje işaretleri algılandı.",
  "esp-idf": "ESP-IDF bileşen ve HTTP sunucusu işaretleri algılandı.",
  "generic-hal": "Kart bilgisi bulunamadı; güvenli ve taşınabilir C/HAL profili seçildi.",
};

function isTextEvidence(path: string, mime: string) {
  return (
    mime.startsWith("text/") ||
    mime.includes("javascript") ||
    mime.includes("json") ||
    /\.(?:html?|shtml?|ssi|css|m?js|json|xml|txt|md|c|cc|cpp|cxx|h|hh|hpp|ino|cmake)$/i.test(path) ||
    /(?:^|\/)cmakelists\.txt$/i.test(path)
  );
}

function evidenceCorpus(
  files: readonly { path: string; mime: string; bytes: Uint8Array }[],
) {
  const chunks: string[] = [];
  let remaining = MAX_EVIDENCE_BYTES;

  for (const file of files) {
    if (remaining <= 0) break;
    chunks.push(file.path);
    if (!isTextEvidence(file.path, file.mime)) continue;
    const length = Math.min(file.bytes.length, MAX_FILE_EVIDENCE_BYTES, remaining);
    if (length <= 0) continue;
    chunks.push(decoder.decode(file.bytes.subarray(0, length)));
    remaining -= length;
  }

  return chunks.join("\n");
}

function canonicalTarget(value: string | undefined): FirmwareTarget | null {
  const normalized = value?.toLocaleLowerCase("en-US");
  return TARGET_NAMES.find((target) => target === normalized) ?? null;
}

function explicitTargetMarker(corpus: string): FirmwareTarget | null {
  const direct = /(?:webfs-target|webfs_target|data-webfs-target)\s*[=:]\s*["']?([a-z0-9-]+)/i.exec(corpus)?.[1];
  const directTarget = canonicalTarget(direct);
  if (directTarget) return directTarget;

  const jsonTarget = canonicalTarget(/["']webfsTarget["']\s*:\s*["']([a-z0-9-]+)["']/i.exec(corpus)?.[1]);
  if (jsonTarget) return jsonTarget;

  for (const tag of corpus.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /\bname\s*=\s*(?:(["'])(.*?)\1|([^\s>]+))/i.exec(tag)?.slice(2).find(Boolean);
    if (name?.toLocaleLowerCase("en-US") !== "webfs-target") continue;
    const content = /\bcontent\s*=\s*(?:(["'])(.*?)\1|([^\s>]+))/i.exec(tag)?.slice(2).find(Boolean);
    const metaTarget = canonicalTarget(content);
    if (metaTarget) return metaTarget;
  }

  return null;
}

type CorpusMatch = Readonly<{ target: FirmwareTarget; explicit: boolean }>;

function targetFromCorpus(corpus: string): CorpusMatch | null {
  if (!corpus) return null;

  const explicit = explicitTargetMarker(corpus);
  if (explicit) return { target: explicit, explicit: true };

  const hasW5500 = /\bw5500\b|ethernet\s+shield|#\s*include\s*[<"]Ethernet\.h[>"]/i.test(corpus);
  const hasMega = /arduino\s+mega(?:\s*2560)?|\batmega2560\b|\bARDUINO_AVR_MEGA2560\b/i.test(corpus);
  const hasStm32duino = /\bstm32duino\b|\bARDUINO_ARCH_STM32\b|STM32Core/i.test(corpus);

  if (hasMega && hasW5500) return { target: "arduino-mega-w5500", explicit: false };
  if (hasStm32duino && hasW5500) return { target: "stm32duino-w5500", explicit: false };

  if (
    /\bESP-IDF\b|\bIDF_COMPONENT_REGISTER\b|#\s*include\s*[<"]esp_http_server\.h[>"]|\besp_netif_/i.test(corpus)
  ) {
    return { target: "esp-idf", explicit: false };
  }

  if (
    /\bMX_LWIP_Init\b|#\s*include\s*[<"]lwip\/apps\/httpd\.h[>"]|\bSTM32Cube(?:MX)?\b|#\s*include\s*[<"]stm32[a-z0-9_]*xx_hal\.h[>"]/i.test(corpus)
  ) {
    return { target: "stm32cube-lwip", explicit: false };
  }

  const hasEsp32 = /\besp32\b|\bARDUINO_ARCH_ESP32\b|#\s*include\s*[<"](?:WiFi|WebServer)\.h[>"]|\bESPAsyncWebServer\b/i.test(corpus);
  const hasArduino = /\barduino\b|\bsetup\s*\(\s*\)|\bloop\s*\(\s*\)/i.test(corpus);
  if (hasEsp32 && hasArduino) return { target: "arduino-esp32", explicit: false };

  return null;
}

function recommendation(target: FirmwareTarget, source: TargetRecommendationSource): TargetRecommendation {
  return { target, source, reason: TARGET_REASONS[target] };
}

function corpusRecommendation(match: CorpusMatch, source: TargetRecommendationSource): TargetRecommendation {
  return match.explicit
    ? {
        target: match.target,
        source,
        reason: `Projede açık webfs-target=${match.target} hedefi bulundu.`,
      }
    : recommendation(match.target, source);
}

export function recommendFirmwareTarget({
  assets,
  project = null,
  sourceFiles = [],
}: RecommendationInput): TargetRecommendation {
  if (
    project?.dialect === "lwip-httpd-ssi-cgi" ||
    project?.detectedBoard === "nucleo-f756zg" ||
    (project?.ssiBindings.length ?? 0) > 0 ||
    (project?.cgiActions.length ?? 0) > 0
  ) {
    return {
      target: "stm32cube-lwip",
      source: "project-contract",
      reason: "lwIP SSI/CGI proje sözleşmesi algılandı.",
    };
  }

  const sourceTarget = targetFromCorpus(
    evidenceCorpus(sourceFiles.map((file) => ({
      path: file.relativePath || file.name,
      mime: file.type,
      bytes: file.bytes,
    }))),
  );
  if (sourceTarget) return corpusRecommendation(sourceTarget, "source-files");

  const webTarget = targetFromCorpus(
    evidenceCorpus(assets.map((asset) => ({
      path: asset.path,
      mime: asset.mime,
      bytes: asset.bytes,
    }))),
  );
  if (webTarget) return corpusRecommendation(webTarget, "web-files");

  return recommendation("generic-hal", "fallback");
}
