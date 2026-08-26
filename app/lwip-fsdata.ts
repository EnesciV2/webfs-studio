/* Generated C source intentionally contains preprocessor directives and C strings. */

import type { CgiAction, SsiBinding, WebAsset } from "./project-import";

export type LwipBoardPreset = "nucleo-f756zg" | null;

export type LwipGenerationInput = {
  assets: WebAsset[];
  entryPath: string;
  ssiBindings: SsiBinding[];
  cgiActions: CgiAction[];
  boardPreset: LwipBoardPreset;
};

export type LwipGeneratedFile = {
  name: string;
  content: string;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

function shortHash(input: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function cIdentifierForPath(path: string, used: Set<string>) {
  let symbol = path.replace(/[^a-zA-Z0-9]/g, "_").replace(/_+/g, "_");
  symbol = symbol.replace(/_+$/g, "") || "_root";
  if (symbol.length > 48) symbol = `${symbol.slice(0, 39)}_${shortHash(path)}`;
  let unique = symbol;
  if (used.has(unique.toLowerCase())) unique = `${symbol}_${shortHash(path)}`;
  used.add(unique.toLowerCase());
  return unique;
}

function cString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function toHexLines(bytes: Uint8Array, bytesPerLine = 16) {
  if (!bytes.length) return "  0x00,";
  const lines: string[] = [];
  for (let index = 0; index < bytes.length; index += bytesPerLine) {
    const values = Array.from(bytes.slice(index, index + bytesPerLine), (byte) =>
      `0x${byte.toString(16).padStart(2, "0")}`,
    );
    lines.push(`  ${values.join(", ")},`);
  }
  return lines.join("\n");
}

function concatBytes(parts: Uint8Array[]) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function normalizedContentType(mime: string) {
  const safe = /^[\x20-\x7e]+$/.test(mime) && !/[\r\n]/.test(mime)
    ? mime
    : "application/octet-stream";
  return safe.replace(/charset=utf-8/gi, "charset=UTF-8");
}

function containsSsi(asset: WebAsset) {
  if (/\.(?:shtml?|ssi)$/i.test(asset.path)) return true;
  const textLike =
    asset.mime.startsWith("text/") ||
    asset.mime.includes("javascript") ||
    asset.mime.includes("json") ||
    asset.mime.includes("xml") ||
    /\.(?:html?|shtml?|ssi|css|m?js|json|xml|txt)$/i.test(asset.path);
  if (!textLike) {
    return false;
  }
  return /(?:<!--\s*#[a-zA-Z0-9_.-]+\s*-->|\/\*\s*#[a-zA-Z0-9_.-]+\s*\*\/)/.test(decoder.decode(asset.bytes));
}

function align4(value: number) {
  return (value + 3) & ~3;
}

type PackedAsset = WebAsset & {
  symbol: string;
  dataSymbol: string;
  fileSymbol: string;
  pathAreaLength: number;
  packed: Uint8Array;
  ssi: boolean;
};

function packAssets(assets: WebAsset[]) {
  const used = new Set<string>();
  return [...assets]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((asset): PackedAsset => {
      const symbol = cIdentifierForPath(asset.path, used);
      const pathBytes = encoder.encode(asset.path);
      const pathAreaLength = align4(pathBytes.length + 1);
      const pathArea = new Uint8Array(pathAreaLength);
      pathArea.set(pathBytes);
      const ssi = containsSsi(asset);
      const header = encoder.encode(
        `HTTP/1.0 200 OK\r\nContent-Type: ${normalizedContentType(asset.mime)}\r\n${ssi ? "Pragma: no-cache\r\n" : ""}\r\n`,
      );
      return {
        ...asset,
        symbol,
        dataSymbol: `data_${symbol}`,
        fileSymbol: `file_${symbol}`,
        pathAreaLength,
        packed: concatBytes([pathArea, header, asset.bytes]),
        ssi,
      };
    });
}

export function generateLwipFsdataSource(assets: WebAsset[]) {
  const packed = packAssets(assets);
  const hasSsi = packed.some((asset) => asset.ssi);
  const arrays = packed
    .map(
      (asset, index) => `#if FSDATA_FILE_ALIGNMENT == 1
static const unsigned int dummy_align_${asset.symbol} = ${index};
#endif
static const unsigned char FSDATA_ALIGN_PRE ${asset.dataSymbol}[] FSDATA_ALIGN_POST = {
${toHexLines(asset.packed)}
};`,
    )
    .join("\n\n");

  const records: string[] = [];
  for (let index = packed.length - 1; index >= 0; index -= 1) {
    const asset = packed[index];
    const next = index + 1 < packed.length ? packed[index + 1].fileSymbol : "file_NULL";
    const flags = asset.ssi
      ? "FS_FILE_FLAGS_HEADER_INCLUDED | FS_FILE_FLAGS_SSI"
      : "FS_FILE_FLAGS_HEADER_INCLUDED";
    records.push(`const struct fsdata_file ${asset.fileSymbol}[] = { {
  ${next},
  ${asset.dataSymbol},
  ${asset.dataSymbol} + ${asset.pathAreaLength},
  sizeof(${asset.dataSymbol}) - ${asset.pathAreaLength},
  ${flags},
#if HTTPD_PRECALCULATED_CHECKSUM
  0,
  NULL,
#endif
} };`);
  }

  return `/*
 * lwIP HTTPD embedded file system
 * Generated deterministically by WebFS Studio.
 *
 * This file is included by lwIP fs.c through HTTPD_FSDATA_FILE.
 * Do not compile it as a separate translation unit.
 */
#include "lwip/apps/fs.h"
#include "lwip/def.h"

#define file_NULL ((const struct fsdata_file *)NULL)

#ifndef FS_FILE_FLAGS_HEADER_INCLUDED
#define FS_FILE_FLAGS_HEADER_INCLUDED 1
#endif
#if ${hasSsi ? "1" : "0"} && !defined(FS_FILE_FLAGS_SSI)
#error "The selected lwIP fs.h does not expose FS_FILE_FLAGS_SSI. Enable/update lwIP HTTPD SSI support."
#elif !defined(FS_FILE_FLAGS_SSI)
#define FS_FILE_FLAGS_SSI 0
#endif
#ifndef FSDATA_FILE_ALIGNMENT
#define FSDATA_FILE_ALIGNMENT 0
#endif
#if (FSDATA_FILE_ALIGNMENT < 0) || (FSDATA_FILE_ALIGNMENT > 2)
#error "FSDATA_FILE_ALIGNMENT must be 0, 1 or 2."
#elif FSDATA_FILE_ALIGNMENT == 2
#include "fsdata_alignment.h"
#endif
#ifndef FSDATA_ALIGN_PRE
#define FSDATA_ALIGN_PRE
#endif
#ifndef FSDATA_ALIGN_POST
#define FSDATA_ALIGN_POST
#endif

${arrays || "/* No web assets were supplied. */"}

${records.join("\n\n") || "/* No file records were supplied. */"}

#define FS_ROOT ${packed[0]?.fileSymbol ?? "file_NULL"}
#define FS_NUMFILES ${packed.length}
`;
}

function uniqueSsiTags(bindings: SsiBinding[]) {
  const tags = new Set<string>();
  for (const binding of bindings) {
    tags.add(binding.tag);
  }
  return [...tags].sort((a, b) => a.localeCompare(b));
}

function uniqueCgiPaths(actions: CgiAction[]) {
  return [...new Set(actions.map((action) => action.path))].sort((a, b) => a.localeCompare(b));
}

function generateLwipHeader(hasSsi: boolean, hasCgi: boolean) {
  return `#ifndef WEBFS_LWIP_H
#define WEBFS_LWIP_H

#ifdef __cplusplus
extern "C" {
#endif

/* Initializes lwIP HTTPD, registers${hasSsi ? " SSI" : ""}${hasSsi && hasCgi ? " and" : ""}${hasCgi ? " CGI" : ""} handlers and initializes the board adapter. */
void webfs_lwip_start(void);

/* Call continuously from the bare-metal main loop for debounce and device work. */
void webfs_lwip_poll(void);

#ifdef __cplusplus
}
#endif
#endif
`;
}

function generateLwipBridge(input: LwipGenerationInput) {
  const tags = uniqueSsiTags(input.ssiBindings);
  const cgiPaths = uniqueCgiPaths(input.cgiActions);
  const longestTag = Math.max(0, ...tags.map((tag) => tag.length));
  const ssiSection = tags.length
    ? `#if !LWIP_HTTPD_SSI
#error "WebFS package contains SSI tags. Set LWIP_HTTPD_SSI to 1 in lwipopts.h."
#endif
#if LWIP_HTTPD_MAX_TAG_NAME_LEN < ${longestTag}
#error "LWIP_HTTPD_MAX_TAG_NAME_LEN is too small for the generated WebFS SSI tags."
#endif

static const char *webfs_ssi_tags[] = {
${tags.map((tag) => `  "${cString(tag)}",`).join("\n")}
};

static u16_t webfs_ssi_handler(
#if LWIP_HTTPD_SSI_RAW
    const char *ssi_tag_name,
#else
    int index,
#endif
    char *insert, int insert_length
#if LWIP_HTTPD_SSI_MULTIPART
    , u16_t current_tag_part, u16_t *next_tag_part
#endif
#if defined(LWIP_HTTPD_FILE_STATE) && LWIP_HTTPD_FILE_STATE
    , void *connection_state
#endif
) {
  const char *tag;
  int written;
#if LWIP_HTTPD_SSI_RAW
  tag = ssi_tag_name;
#else
  if (index < 0 || index >= (int)(sizeof(webfs_ssi_tags) / sizeof(webfs_ssi_tags[0]))) {
    return 0;
  }
  tag = webfs_ssi_tags[index];
#endif
#if LWIP_HTTPD_SSI_MULTIPART
  (void)current_tag_part;
  if (next_tag_part != NULL) *next_tag_part = (u16_t)0xFFFFU;
#endif
#if defined(LWIP_HTTPD_FILE_STATE) && LWIP_HTTPD_FILE_STATE
  (void)connection_state;
#endif
  if (tag == NULL || insert == NULL || insert_length <= 0) return 0;
  written = webfs_board_read_ssi(tag, insert, (size_t)insert_length);
  if (written < 0) {
    written = snprintf(insert, (size_t)insert_length, "N/A");
  }
  if (written < 0) return 0;
  if (written >= insert_length) written = insert_length - 1;
  return (u16_t)written;
}`
    : "";

  const cgiSection = cgiPaths.length
    ? `#if !LWIP_HTTPD_CGI
#error "WebFS package contains CGI actions. Set LWIP_HTTPD_CGI to 1 in lwipopts.h."
#endif

static const char *webfs_cgi_paths[] = {
${cgiPaths.map((path) => `  "${cString(path)}",`).join("\n")}
};

static const char *webfs_cgi_handler(int index, int parameter_count,
                                     char *parameters[], char *values[]) {
  int parameter_index;
  if (index < 0 || index >= (int)(sizeof(webfs_cgi_paths) / sizeof(webfs_cgi_paths[0]))) {
    return "${cString(input.entryPath)}";
  }
  for (parameter_index = 0; parameter_index < parameter_count; parameter_index++) {
    if (parameters[parameter_index] != NULL && values[parameter_index] != NULL) {
      (void)webfs_board_apply_cgi(webfs_cgi_paths[index],
                                  parameters[parameter_index],
                                  values[parameter_index]);
    }
  }
  return "${cString(input.entryPath)}";
}

static const tCGI webfs_cgi_table[] = {
${cgiPaths.map((path) => `  { "${cString(path)}", webfs_cgi_handler },`).join("\n")}
};`
    : "";

  const registrations = [
    tags.length
      ? "  http_set_ssi_handler(webfs_ssi_handler, webfs_ssi_tags, (int)(sizeof(webfs_ssi_tags) / sizeof(webfs_ssi_tags[0])));"
      : "",
    cgiPaths.length
      ? "  http_set_cgi_handlers(webfs_cgi_table, (int)(sizeof(webfs_cgi_table) / sizeof(webfs_cgi_table[0])));"
      : "",
  ].filter(Boolean);

  return `#include "webfs_lwip.h"
#include "webfs_board.h"
#include "lwip/apps/httpd.h"
#include "lwip/apps/httpd_opts.h"
#include <stddef.h>
#include <stdio.h>

#if !LWIP_HTTPD
#error "Set LWIP_HTTPD to 1 in lwipopts.h."
#endif

${ssiSection}

${cgiSection}

void webfs_lwip_start(void) {
  webfs_board_init();
${registrations.join("\n") || "  /* Static-only package: no dynamic handler registration is required. */"}
  httpd_init();
}

void webfs_lwip_poll(void) {
  webfs_board_poll();
}
`;
}

function generateBoardHeader() {
  return `#ifndef WEBFS_BOARD_H
#define WEBFS_BOARD_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

void webfs_board_init(void);
void webfs_board_poll(void);
int webfs_board_read_ssi(const char *tag, char *buffer, size_t capacity);
int webfs_board_apply_cgi(const char *path, const char *parameter, const char *value);

#ifdef __cplusplus
}
#endif
#endif
`;
}

function generateGenericBoardPort() {
  return `#include "webfs_board.h"
#include <stdio.h>
#include <string.h>

#ifndef WEBFS_WEAK
#if defined(__GNUC__) || defined(__clang__)
#define WEBFS_WEAK __attribute__((weak))
#elif defined(__ICCARM__) || defined(__CC_ARM) || defined(__ARMCC_VERSION)
#define WEBFS_WEAK __weak
#else
#define WEBFS_WEAK
#endif
#endif

/*
 * Safe generic adapter. Override these weak functions in your board project.
 * The defaults never drive a GPIO and report dynamic values as unavailable.
 */
WEBFS_WEAK void webfs_board_init(void) {}
WEBFS_WEAK void webfs_board_poll(void) {}

WEBFS_WEAK int webfs_board_read_ssi(const char *tag, char *buffer, size_t capacity) {
  (void)tag;
  if (buffer != NULL && capacity > 0U) buffer[0] = '\\0';
  return -1;
}

WEBFS_WEAK int webfs_board_apply_cgi(const char *path, const char *parameter, const char *value) {
  (void)path; (void)parameter; (void)value;
  return -1;
}
`;
}

function generateNucleoF756BoardPort() {
  return `#include "webfs_board.h"
#include "stm32f7xx_hal.h"
#include <stdio.h>
#include <string.h>

#if !defined(STM32F756xx)
#error "This generated board adapter is only for NUCLEO-F756ZG / STM32F756xx."
#endif

#define WEBFS_GREEN_PIN GPIO_PIN_0
#define WEBFS_BLUE_PIN  GPIO_PIN_7
#define WEBFS_RED_PIN   GPIO_PIN_14
#define WEBFS_LED_PINS  (WEBFS_GREEN_PIN | WEBFS_BLUE_PIN | WEBFS_RED_PIN)
#define WEBFS_BUTTON_PIN GPIO_PIN_13
#define WEBFS_DEBOUNCE_MS 30U

static uint32_t webfs_button_count;
static uint32_t webfs_button_changed_at;
static GPIO_PinState webfs_button_raw;
static GPIO_PinState webfs_button_stable;

static GPIO_PinState webfs_led_state(uint16_t pin) {
  return HAL_GPIO_ReadPin(GPIOB, pin);
}

static void webfs_led_write(uint16_t pin, int on) {
  HAL_GPIO_WritePin(GPIOB, pin, on ? GPIO_PIN_SET : GPIO_PIN_RESET);
}

void webfs_board_init(void) {
  GPIO_InitTypeDef gpio = {0};
  __HAL_RCC_GPIOB_CLK_ENABLE();
  __HAL_RCC_GPIOC_CLK_ENABLE();

  HAL_GPIO_WritePin(GPIOB, WEBFS_LED_PINS, GPIO_PIN_RESET);
  gpio.Pin = WEBFS_LED_PINS;
  gpio.Mode = GPIO_MODE_OUTPUT_PP;
  gpio.Pull = GPIO_NOPULL;
  gpio.Speed = GPIO_SPEED_FREQ_LOW;
  HAL_GPIO_Init(GPIOB, &gpio);

  gpio.Pin = WEBFS_BUTTON_PIN;
  gpio.Mode = GPIO_MODE_INPUT;
  gpio.Pull = GPIO_NOPULL;
  HAL_GPIO_Init(GPIOC, &gpio);

  webfs_button_count = 0U;
  webfs_button_raw = HAL_GPIO_ReadPin(GPIOC, WEBFS_BUTTON_PIN);
  webfs_button_stable = webfs_button_raw;
  webfs_button_changed_at = HAL_GetTick();
}

void webfs_board_poll(void) {
  const uint32_t now = HAL_GetTick();
  const GPIO_PinState reading = HAL_GPIO_ReadPin(GPIOC, WEBFS_BUTTON_PIN);
  if (reading != webfs_button_raw) {
    webfs_button_raw = reading;
    webfs_button_changed_at = now;
  }
  if ((uint32_t)(now - webfs_button_changed_at) >= WEBFS_DEBOUNCE_MS &&
      reading != webfs_button_stable) {
    webfs_button_stable = reading;
    if (webfs_button_stable == GPIO_PIN_SET) webfs_button_count++;
  }
}

int webfs_board_read_ssi(const char *tag, char *buffer, size_t capacity) {
  const char *state = NULL;
  if (tag == NULL || buffer == NULL || capacity == 0U) return -1;
  if (strcmp(tag, "count") == 0) {
    return snprintf(buffer, capacity, "%lu", (unsigned long)webfs_button_count);
  }
  if (strcmp(tag, "green") == 0) state = webfs_led_state(WEBFS_GREEN_PIN) == GPIO_PIN_SET ? "ACIK" : "KAPALI";
  if (strcmp(tag, "blue") == 0) state = webfs_led_state(WEBFS_BLUE_PIN) == GPIO_PIN_SET ? "ACIK" : "KAPALI";
  if (strcmp(tag, "red") == 0) state = webfs_led_state(WEBFS_RED_PIN) == GPIO_PIN_SET ? "ACIK" : "KAPALI";
  return state == NULL ? -1 : snprintf(buffer, capacity, "%s", state);
}

int webfs_board_apply_cgi(const char *path, const char *parameter, const char *value) {
  int on;
  if (path == NULL || parameter == NULL || value == NULL) return -1;
  if (strcmp(path, "/led.cgi") != 0 || strcmp(parameter, "cmd") != 0) return -1;
  if (strcmp(value, "all_on") == 0 || strcmp(value, "all_off") == 0) {
    on = strcmp(value, "all_on") == 0;
    webfs_led_write(WEBFS_LED_PINS, on);
    return 0;
  }
  if (strcmp(value, "green_on") == 0 || strcmp(value, "green_off") == 0) {
    webfs_led_write(WEBFS_GREEN_PIN, strcmp(value, "green_on") == 0);
    return 0;
  }
  if (strcmp(value, "blue_on") == 0 || strcmp(value, "blue_off") == 0) {
    webfs_led_write(WEBFS_BLUE_PIN, strcmp(value, "blue_on") == 0);
    return 0;
  }
  if (strcmp(value, "red_on") == 0 || strcmp(value, "red_off") == 0) {
    webfs_led_write(WEBFS_RED_PIN, strcmp(value, "red_on") == 0);
    return 0;
  }
  return -1;
}
`;
}

function generateLwipOptions(input: LwipGenerationInput) {
  const tags = uniqueSsiTags(input.ssiBindings);
  const longestTag = Math.max(8, ...tags.map((tag) => tag.length));
  return `#ifndef LWIPOPTS_WEBFS_H
#define LWIPOPTS_WEBFS_H

/* Include this file near the end of your project lwipopts.h. */
#ifndef LWIP_HTTPD
#define LWIP_HTTPD 1
#elif LWIP_HTTPD != 1
#error "WebFS requires LWIP_HTTPD=1."
#endif

${tags.length ? `#ifndef LWIP_HTTPD_SSI
#define LWIP_HTTPD_SSI 1
#elif LWIP_HTTPD_SSI != 1
#error "WebFS SSI tags require LWIP_HTTPD_SSI=1."
#endif
#ifndef LWIP_HTTPD_MAX_TAG_NAME_LEN
#define LWIP_HTTPD_MAX_TAG_NAME_LEN ${longestTag}
#elif LWIP_HTTPD_MAX_TAG_NAME_LEN < ${longestTag}
#error "Increase LWIP_HTTPD_MAX_TAG_NAME_LEN for this WebFS package."
#endif` : `#ifndef LWIP_HTTPD_SSI
#define LWIP_HTTPD_SSI 0
#endif`}

${input.cgiActions.length ? `#ifndef LWIP_HTTPD_CGI
#define LWIP_HTTPD_CGI 1
#elif LWIP_HTTPD_CGI != 1
#error "WebFS CGI actions require LWIP_HTTPD_CGI=1."
#endif` : `#ifndef LWIP_HTTPD_CGI
#define LWIP_HTTPD_CGI 0
#endif`}

/* The supplied fsdata carries complete HTTP response headers. */
#ifndef LWIP_HTTPD_DYNAMIC_HEADERS
#define LWIP_HTTPD_DYNAMIC_HEADERS 0
#endif

/* Avoid incompatible custom dynamic-read copies of fs.c. */
#ifndef LWIP_HTTPD_DYNAMIC_FILE_READ
#define LWIP_HTTPD_DYNAMIC_FILE_READ 0
#elif LWIP_HTTPD_DYNAMIC_FILE_READ != 0
#error "Set LWIP_HTTPD_DYNAMIC_FILE_READ to 0 for this generated static fsdata package."
#endif

#ifdef HTTPD_FSDATA_FILE
#undef HTTPD_FSDATA_FILE
#endif
#define HTTPD_FSDATA_FILE "fsdata.c"

#endif /* LWIPOPTS_WEBFS_H */
`;
}

function generateManifest(input: LwipGenerationInput) {
  return JSON.stringify(
    {
      schemaVersion: 1,
      generator: "WebFS Studio lwIP HTTPD",
      entryPath: input.entryPath,
      boardPreset: input.boardPreset,
      assets: [...input.assets]
        .sort((a, b) => a.path.localeCompare(b.path))
        .map((asset) => ({
          path: asset.path,
          mime: asset.mime,
          bytes: asset.bytes.length,
          ssi: containsSsi(asset),
        })),
      ssiTags: uniqueSsiTags(input.ssiBindings),
      cgiActions: input.cgiActions.map(({ path, parameter, value }) => ({ path, parameter, value })),
      integration: {
        fsdataInclude: "fsdata.c",
        initOrder: ["MX_LWIP_Init()", "webfs_lwip_start()"],
        mainLoop: ["MX_LWIP_Process()", "webfs_lwip_poll()"],
      },
    },
    null,
    2,
  );
}

function generateReadme(input: LwipGenerationInput) {
  const preset = input.boardPreset === "nucleo-f756zg";
  return `# STM32Cube + lwIP Embedded WebFS paketi

Bu paket ${input.assets.length} web dosyasını lwIP HTTPD'nin doğrudan okuyacağı
\`fsdata.c\` biçiminde üretir. Giriş yolu: \`${input.entryPath}\`.

## Kurulum

1. \`fsdata.c\`, \`webfs_lwip.c/.h\` ve \`webfs_board.c/.h\` dosyalarını lwIP HTTPD
   kaynaklarının erişebileceği dizine kopyalayın.
2. \`lwipopts_webfs.h\` dosyasını projeye ekleyin ve proje \`lwipopts.h\` dosyasının
   sonuna \`#include "lwipopts_webfs.h"\` satırını ekleyin.
3. \`fsdata.c\` dosyasını IDE/build sisteminde **ayrı bir C kaynak dosyası olarak
   derlemeyin**. lwIP \`fs.c\` bu dosyayı \`HTTPD_FSDATA_FILE\` ile içerir.
4. Başlatma sırasında \`MX_LWIP_Init(); webfs_lwip_start();\` sırasını kullanın.
5. Bare-metal ana döngüde \`MX_LWIP_Process();\` ile birlikte
   \`webfs_lwip_poll();\` çağırın.
6. Hedef SDK'nın kendi \`httpd.c\`, \`fs.c\` ve \`httpd_structs.h\` dosyalarını
   kullanın; yüklenen klasördeki kopyaları projeye ikinci kez eklemeyin.
7. Projeniz \`FSDATA_FILE_ALIGNMENT=2\` kullanıyorsa portunuza ait
   \`fsdata_alignment.h\` dosyasını include yolunda sağlayın. Varsayılan mod 0'dır;
   mod 1 için gerekli benzersiz hizalama değişkenleri \`fsdata.c\` içinde üretilir.

## Dinamik web bağlantıları

- SSI etiketleri: ${uniqueSsiTags(input.ssiBindings).length ? uniqueSsiTags(input.ssiBindings).map((tag) => `\`${tag}\``).join(", ") : "yok"}
- CGI yolları: ${uniqueCgiPaths(input.cgiActions).length ? uniqueCgiPaths(input.cgiActions).map((path) => `\`${path}\``).join(", ") : "yok"}

Eski lwIP CGI tablosu yalnız GET sorgularını işler. POST gereken akışları projenizin
\`httpd_post_*\` callback'leriyle ayrıca uygulayın.

${preset ? `## Algılanan kart portu

Web varlıklarındaki kart, pin ve SSI/CGI sözleşmesi birlikte eşleştiği için
NUCLEO-F756ZG portu üretildi:
LD1 PB0, LD2 PB7, LD3 PB14 ve B1 PC13. LED'ler güvenli başlangıçta kapatılır,
buton 30 ms debounce ile sayılır. Bu port yalnız \`STM32F756xx\` tanımı varken
derlenir; farklı kartta yanlış GPIO sürülmesini önlemek için derleme hatası verir.
Kart üzerindeki solder-bridge ve CubeMX pin ayarlarını yine doğrulayın.` : `## Kart portu gerekli

Kaynak içinde güvenle seçilebilecek bir kart modeli bulunmadı. Üretilen
\`webfs_board.c\` zayıf ve güvenli hook'lar içerir; hiçbir GPIO sürmez. Hedef kart
için bu fonksiyonları güçlü HAL uygulamalarıyla override edin.`}

## Önemli

Bu çıktı web dosyası ve HTTP entegrasyon kaynağıdır; programlanabilir Intel HEX
firmware değildir. Son proje, seçilen STM32Cube sürümü ve gerçek kart toolchain'i
ile derlenmelidir.
`;
}

export function generateLwipProjectFiles(input: LwipGenerationInput): LwipGeneratedFile[] {
  const boardSource = input.boardPreset === "nucleo-f756zg"
    ? generateNucleoF756BoardPort()
    : generateGenericBoardPort();
  return [
    { name: "fsdata.c", content: generateLwipFsdataSource(input.assets) },
    { name: "webfs_lwip.h", content: generateLwipHeader(input.ssiBindings.length > 0, input.cgiActions.length > 0) },
    { name: "webfs_lwip.c", content: generateLwipBridge(input) },
    { name: "webfs_board.h", content: generateBoardHeader() },
    { name: "webfs_board.c", content: boardSource },
    { name: "lwipopts_webfs.h", content: generateLwipOptions(input) },
    { name: "webfs_lwip_manifest.json", content: generateManifest(input) },
    { name: "STM32_LWIP_README.md", content: generateReadme(input) },
  ];
}
