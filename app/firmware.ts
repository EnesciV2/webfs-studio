/* Embedded C/C++ string literals intentionally retain escaped double quotes. */
/* eslint-disable no-useless-escape */

import { generatePortableFirmwareFiles } from "./portable-firmware";
import {
  getPlatformProfile,
  type FirmwareTarget,
} from "./platforms";

export type HardwareFeature =
  | "led"
  | "button"
  | "motor"
  | "temperature"
  | "relay"
  | "servo";

export type SensorType = "lm35" | "dht22" | "ds18b20";

export type CustomChannelKind =
  | "digital-output"
  | "pwm-output"
  | "digital-input"
  | "analog-input"
  | "custom-hook";

export type CustomChannel = {
  id: string;
  name: string;
  endpoint: string;
  method: DiscoveredEndpoint["method"];
  pin: number;
  kind: CustomChannelKind;
};

export type FirmwareConfig = {
  features: Record<HardwareFeature, boolean>;
  pins: {
    led: number;
    button: number;
    motorPwm: number;
    motorIn1: number;
    motorIn2: number;
    temperature: number;
    relay: number;
    servo: number;
  };
  sensorType: SensorType;
  customChannels: CustomChannel[];
};

export type DiscoveredEndpoint = {
  path: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
};

export type FirmwareGeneratedFile = {
  name: string;
  content: string;
};

export const DEFAULT_FIRMWARE_CONFIG: FirmwareConfig = {
  features: {
    led: true,
    button: true,
    motor: false,
    temperature: false,
    relay: false,
    servo: false,
  },
  pins: {
    led: 2,
    button: 4,
    motorPwm: 25,
    motorIn1: 26,
    motorIn2: 27,
    temperature: 34,
    relay: 23,
    servo: 18,
  },
  sensorType: "lm35",
  customChannels: [],
};

const featureRoutes: Record<HardwareFeature, DiscoveredEndpoint[]> = {
  led: [{ path: "/api/led", method: "PUT" }],
  button: [{ path: "/api/button/reset", method: "POST" }],
  motor: [{ path: "/api/motor", method: "PUT" }],
  temperature: [{ path: "/api/temperature", method: "GET" }],
  relay: [{ path: "/api/relay", method: "PUT" }],
  servo: [{ path: "/api/servo", method: "PUT" }],
};

function sanitizeIdentifier(value: string) {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  return /^[a-zA-Z]/.test(normalized) ? normalized : `io_${normalized || "channel"}`;
}

function normalizeEndpoint(value: string) {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9/_-]/g, "-").replace(/\/+/g, "/");
  const path = cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
  return path.startsWith("/api/") ? path : `/api${path === "/" ? "/custom" : path}`;
}

function httpMethodForChannel(kind: CustomChannelKind) {
  return kind === "digital-input" || kind === "analog-input" ? "GET" : "PUT";
}

function webServerMethod(method: DiscoveredEndpoint["method"]) {
  return {
    GET: "HTTP_GET",
    POST: "HTTP_POST",
    PUT: "HTTP_PUT",
    PATCH: "HTTP_PATCH",
    DELETE: "HTTP_DELETE",
  }[method];
}

export function discoverApiEndpoints(
  assets: Array<{ mime: string; bytes: Uint8Array }>,
): DiscoveredEndpoint[] {
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const discovered = new Map<string, DiscoveredEndpoint>();

  for (const asset of assets) {
    if (
      !asset.mime.startsWith("text/") &&
      !asset.mime.includes("javascript") &&
      !asset.mime.includes("json")
    ) {
      continue;
    }

    const source = decoder.decode(asset.bytes);
    const pattern = /fetch\s*\(\s*["'`](\/api\/[a-zA-Z0-9/_-]+)["'`]([\s\S]{0,220}?)(?:\)|;)/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source))) {
      const methodMatch = match[2].match(/method\s*:\s*["'](GET|POST|PUT|PATCH|DELETE)["']/i);
      const method = (methodMatch?.[1]?.toUpperCase() ?? "GET") as DiscoveredEndpoint["method"];
      const path = normalizeEndpoint(match[1]);
      discovered.set(`${method}:${path}`, { method, path });
    }
  }

  return [...discovered.values()].sort((a, b) =>
    `${a.path}:${a.method}`.localeCompare(`${b.path}:${b.method}`),
  );
}

export function configuredRoutes(config: FirmwareConfig) {
  const routes: DiscoveredEndpoint[] = [{ path: "/api/status", method: "GET" }];
  for (const [feature, enabled] of Object.entries(config.features) as Array<
    [HardwareFeature, boolean]
  >) {
    if (enabled) routes.push(...featureRoutes[feature]);
  }
  for (const channel of config.customChannels) {
    routes.push({
      path: normalizeEndpoint(channel.endpoint),
      method: channel.method ?? httpMethodForChannel(channel.kind),
    });
  }
  return routes;
}

function generateArduinoFirmware(
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
  webfsPrefix: string,
) {
  const prefix = sanitizeIdentifier(webfsPrefix).slice(0, 12);
  const { features, pins } = config;
  const includes = [
    "#include <Arduino.h>",
    "#include <WiFi.h>",
    "#include <WebServer.h>",
    '#include "webfs_generated.h"',
  ];
  if (features.temperature && config.sensorType === "dht22") includes.push("#include <DHT.h>");
  if (features.temperature && config.sensorType === "ds18b20") {
    includes.push("#include <OneWire.h>", "#include <DallasTemperature.h>");
  }
  if (features.servo) includes.push("#include <ESP32Servo.h>");

  const constants: string[] = [];
  const state: string[] = [];
  const setupLines: string[] = [];
  const loopLines: string[] = [];
  const helpers: string[] = [];
  const routeLines: string[] = [];
  const statusLines: string[] = ['  String json = "{";'];

  constants.push("constexpr size_t MAX_API_BODY_BYTES = 512;");

  if (features.led) {
    constants.push(`constexpr uint8_t LED_PIN = ${pins.led};`);
    state.push("bool ledOn = false;");
    setupLines.push("  pinMode(LED_PIN, OUTPUT);", "  digitalWrite(LED_PIN, LOW);");
    statusLines.push('  json += "\\\"ledOn\\\":" + String(ledOn ? "true" : "false") + ",";');
    routeLines.push(`  server.on("/api/led", HTTP_PUT, []() {
    const String body = server.arg("plain");
    if (!ensureApiBodyLimit(body)) return;
    ledOn = jsonBool(body, "on", ledOn);
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
    sendStatus();
  });`);
  }

  if (features.button) {
    constants.push(`constexpr uint8_t BUTTON_PIN = ${pins.button};`);
    state.push(
      "uint32_t buttonCount = 0;",
      "bool lastButtonReading = HIGH;",
      "bool stableButtonState = HIGH;",
      "uint32_t lastButtonChangeMs = 0;",
    );
    setupLines.push("  pinMode(BUTTON_PIN, INPUT_PULLUP);");
    loopLines.push(`  const bool buttonReading = digitalRead(BUTTON_PIN);
  if (buttonReading != lastButtonReading) {
    lastButtonChangeMs = millis();
    lastButtonReading = buttonReading;
  }
  if (millis() - lastButtonChangeMs > 30 && buttonReading != stableButtonState) {
    stableButtonState = buttonReading;
    if (stableButtonState == LOW) buttonCount++;
  }`);
    statusLines.push('  json += "\\\"buttonCount\\\":" + String(buttonCount) + ",";');
    routeLines.push(`  server.on("/api/button/reset", HTTP_POST, []() {
    buttonCount = 0;
    sendStatus();
  });`);
  }

  if (features.motor) {
    constants.push(
      `constexpr uint8_t MOTOR_PWM_PIN = ${pins.motorPwm};`,
      `constexpr uint8_t MOTOR_IN1_PIN = ${pins.motorIn1};`,
      `constexpr uint8_t MOTOR_IN2_PIN = ${pins.motorIn2};`,
      "constexpr uint32_t MOTOR_PWM_FREQUENCY = 20000;",
      "constexpr uint8_t MOTOR_PWM_RESOLUTION = 8;",
      "constexpr uint16_t MOTOR_DIRECTION_DEAD_TIME_MS = 10;",
      "constexpr uint32_t MOTOR_WATCHDOG_MS = 5000;",
    );
    state.push(
      "int motorSpeed = 0;",
      "int motorDirection = 0;",
      "uint32_t motorLastCommandMs = 0;",
    );
    setupLines.push(
      "  pinMode(MOTOR_PWM_PIN, OUTPUT);",
      "  pinMode(MOTOR_IN1_PIN, OUTPUT);",
      "  pinMode(MOTOR_IN2_PIN, OUTPUT);",
      "  digitalWrite(MOTOR_PWM_PIN, LOW);",
      "  digitalWrite(MOTOR_IN1_PIN, LOW);",
      "  digitalWrite(MOTOR_IN2_PIN, LOW);",
      "  ledcAttach(MOTOR_PWM_PIN, MOTOR_PWM_FREQUENCY, MOTOR_PWM_RESOLUTION);",
      "  ledcWrite(MOTOR_PWM_PIN, 0);",
    );
    helpers.push(`void setMotor(int speedValue, int directionValue) {
  const int nextSpeed = constrain(speedValue, 0, 255);
  const int nextDirection = constrain(directionValue, -1, 1);

  if (nextDirection != motorDirection) {
    ledcWrite(MOTOR_PWM_PIN, 0);
    digitalWrite(MOTOR_IN1_PIN, LOW);
    digitalWrite(MOTOR_IN2_PIN, LOW);
    delay(MOTOR_DIRECTION_DEAD_TIME_MS);
  }

  if (nextSpeed == 0 || nextDirection == 0) {
    ledcWrite(MOTOR_PWM_PIN, 0);
    digitalWrite(MOTOR_IN1_PIN, LOW);
    digitalWrite(MOTOR_IN2_PIN, LOW);
    motorSpeed = 0;
    motorDirection = nextDirection;
    return;
  }

  digitalWrite(MOTOR_IN1_PIN, nextDirection > 0 ? HIGH : LOW);
  digitalWrite(MOTOR_IN2_PIN, nextDirection < 0 ? HIGH : LOW);
  ledcWrite(MOTOR_PWM_PIN, nextSpeed);
  motorSpeed = nextSpeed;
  motorDirection = nextDirection;
}`);
    loopLines.push(`  if (motorSpeed > 0 && millis() - motorLastCommandMs > MOTOR_WATCHDOG_MS) {
    setMotor(0, 0);
  }`);
    statusLines.push(
      '  json += "\\\"motorSpeed\\\":" + String(motorSpeed) + ",";',
      '  json += "\\\"motorDirection\\\":" + String(motorDirection) + ",";',
    );
    routeLines.push(`  server.on("/api/motor", HTTP_PUT, []() {
    const String body = server.arg("plain");
    if (!ensureApiBodyLimit(body)) return;
    setMotor(jsonInt(body, "speed", motorSpeed), jsonInt(body, "direction", motorDirection));
    motorLastCommandMs = millis();
    sendStatus();
  });`);
  }

  if (features.temperature) {
    constants.push(
      `constexpr uint8_t TEMPERATURE_PIN = ${pins.temperature};`,
      "constexpr uint32_t TEMPERATURE_SAMPLE_INTERVAL_MS = 2000;",
    );
    state.push(
      "float cachedTemperatureC = NAN;",
      "bool temperatureValid = false;",
      "bool temperatureHasSampled = false;",
      "uint32_t lastTemperatureSampleMs = 0;",
    );
    if (config.sensorType === "dht22") {
      state.push("DHT temperatureSensor(TEMPERATURE_PIN, DHT22);");
      setupLines.push("  temperatureSensor.begin();");
      helpers.push(`float readTemperatureC() {
  return temperatureSensor.readTemperature();
}

bool isTemperatureReadingValid(float value) {
  return !isnan(value) && !isinf(value);
}`);
    } else if (config.sensorType === "ds18b20") {
      state.push(
        "OneWire oneWire(TEMPERATURE_PIN);",
        "DallasTemperature temperatureSensor(&oneWire);",
      );
      setupLines.push("  temperatureSensor.begin();");
      helpers.push(`float readTemperatureC() {
  temperatureSensor.requestTemperatures();
  return temperatureSensor.getTempCByIndex(0);
}

bool isTemperatureReadingValid(float value) {
  return !isnan(value) && !isinf(value) && value != DEVICE_DISCONNECTED_C;
}`);
    } else {
      helpers.push(`float readTemperatureC() {
  const uint32_t millivolts = analogReadMilliVolts(TEMPERATURE_PIN);
  return millivolts / 10.0f;  // LM35: 10 mV / °C
}

bool isTemperatureReadingValid(float value) {
  return !isnan(value) && !isinf(value);
}`);
    }
    helpers.push(`void updateTemperatureCache() {
  const uint32_t now = millis();
  if (temperatureHasSampled &&
      now - lastTemperatureSampleMs < TEMPERATURE_SAMPLE_INTERVAL_MS) {
    return;
  }

  temperatureHasSampled = true;
  lastTemperatureSampleMs = now;
  const float value = readTemperatureC();
  temperatureValid = isTemperatureReadingValid(value);
  cachedTemperatureC = temperatureValid ? value : NAN;
}`);
    loopLines.push("  updateTemperatureCache();");
    statusLines.push(
      '  json += "\\\"temperatureC\\\":";',
      '  json += temperatureValid ? String(cachedTemperatureC, 2) : "null";',
      '  json += ",";',
      '  json += "\\\"temperatureValid\\\":" + String(temperatureValid ? "true" : "false") + ",";',
    );
    routeLines.push(`  server.on("/api/temperature", HTTP_GET, []() {
    if (!temperatureValid) {
      server.send(503, "application/json", "{\\\"celsius\\\":null,\\\"valid\\\":false}");
      return;
    }
    server.send(200, "application/json",
      "{\\\"celsius\\\":" + String(cachedTemperatureC, 2) + ",\\\"valid\\\":true}");
  });`);
  }

  if (features.relay) {
    constants.push(`constexpr uint8_t RELAY_PIN = ${pins.relay};`);
    state.push("bool relayOn = false;");
    setupLines.push("  pinMode(RELAY_PIN, OUTPUT);", "  digitalWrite(RELAY_PIN, LOW);");
    statusLines.push('  json += "\\\"relayOn\\\":" + String(relayOn ? "true" : "false") + ",";');
    routeLines.push(`  server.on("/api/relay", HTTP_PUT, []() {
    const String body = server.arg("plain");
    if (!ensureApiBodyLimit(body)) return;
    relayOn = jsonBool(body, "on", relayOn);
    digitalWrite(RELAY_PIN, relayOn ? HIGH : LOW);
    sendStatus();
  });`);
  }

  if (features.servo) {
    constants.push(`constexpr uint8_t SERVO_PIN = ${pins.servo};`);
    state.push("Servo deviceServo;", "int servoAngle = 90;");
    setupLines.push("  deviceServo.attach(SERVO_PIN);", "  deviceServo.write(servoAngle);");
    statusLines.push('  json += "\\\"servoAngle\\\":" + String(servoAngle) + ",";');
    routeLines.push(`  server.on("/api/servo", HTTP_PUT, []() {
    const String body = server.arg("plain");
    if (!ensureApiBodyLimit(body)) return;
    servoAngle = constrain(jsonInt(body, "angle", servoAngle), 0, 180);
    deviceServo.write(servoAngle);
    sendStatus();
  });`);
  }

  for (const channel of config.customChannels) {
    const symbol = sanitizeIdentifier(channel.name);
    const endpoint = normalizeEndpoint(channel.endpoint);
    const constant = `CUSTOM_${symbol.toUpperCase()}_PIN`;
    const serverMethod = webServerMethod(channel.method ?? httpMethodForChannel(channel.kind));
    if (channel.kind !== "custom-hook") {
      constants.push(`constexpr uint8_t ${constant} = ${channel.pin};`);
    }

    if (channel.kind === "digital-output") {
      state.push(`bool ${symbol}Value = false;`);
      setupLines.push(`  pinMode(${constant}, OUTPUT);`);
      statusLines.push(
        `  json += "\\\"${symbol}\\\":" + String(${symbol}Value ? "true" : "false") + ",";`,
      );
      routeLines.push(`  server.on("${endpoint}", ${serverMethod}, []() {
    const String body = server.arg("plain");
    if (!ensureApiBodyLimit(body)) return;
    ${symbol}Value = jsonBool(body, "value", ${symbol}Value);
    digitalWrite(${constant}, ${symbol}Value ? HIGH : LOW);
    sendStatus();
  });`);
    } else if (channel.kind === "pwm-output") {
      state.push(`int ${symbol}Value = 0;`);
      setupLines.push(`  ledcAttach(${constant}, 5000, 8);`);
      statusLines.push(`  json += "\\\"${symbol}\\\":" + String(${symbol}Value) + ",";`);
      routeLines.push(`  server.on("${endpoint}", ${serverMethod}, []() {
    const String body = server.arg("plain");
    if (!ensureApiBodyLimit(body)) return;
    ${symbol}Value = constrain(jsonInt(body, "value", ${symbol}Value), 0, 255);
    ledcWrite(${constant}, ${symbol}Value);
    sendStatus();
  });`);
    } else if (channel.kind === "digital-input") {
      setupLines.push(`  pinMode(${constant}, INPUT_PULLUP);`);
      statusLines.push(
        `  json += "\\\"${symbol}\\\":" + String(digitalRead(${constant}) == HIGH ? "true" : "false") + ",";`,
      );
      routeLines.push(`  server.on("${endpoint}", ${serverMethod}, []() {
    server.send(200, "application/json", "{\\\"value\\\":" + String(digitalRead(${constant}) == HIGH ? "true" : "false") + "}");
  });`);
    } else if (channel.kind === "analog-input") {
      statusLines.push(
        `  json += "\\\"${symbol}\\\":" + String(analogRead(${constant})) + ",";`,
      );
      routeLines.push(`  server.on("${endpoint}", ${serverMethod}, []() {
    server.send(200, "application/json", "{\\\"value\\\":" + String(analogRead(${constant})) + "}");
  });`);
    } else {
      helpers.push(`bool __attribute__((weak)) handle_${symbol}(WebServer &http) {
  (void)http;
  return false;
}`);
      routeLines.push(`  server.on("${endpoint}", ${serverMethod}, []() {
    if (!handle_${symbol}(server)) {
      server.send(501, "application/json",
        "{\\\"error\\\":\\\"Custom driver hook must be implemented\\\"}");
    }
  });`);
    }
  }

  const configured = new Set(
    configuredRoutes(config).map((route) => `${route.method}:${route.path}`),
  );
  for (const [index, route] of discovered.entries()) {
    if (configured.has(`${route.method}:${route.path}`)) continue;
    const hook = `handle_unmapped_${index}_${sanitizeIdentifier(`${route.method}_${route.path}`)}`;
    helpers.push(`bool __attribute__((weak)) ${hook}(WebServer &http) {
  (void)http;
  return false;
}`);
    routeLines.push(`  server.on("${route.path}", ${webServerMethod(route.method)}, []() {
    if (!${hook}(server)) {
      server.send(501, "application/json",
        "{\\\"error\\\":\\\"Endpoint was discovered in the web UI but has no hardware mapping\\\"}");
    }
  });`);
  }

  statusLines.push('  json += "\\\"uptimeMs\\\":" + String(millis());', '  json += "}";', "  return json;");

  return `/*
 * WebFS Studio · Full-stack firmware adapter
 * Runtime: Arduino ESP32 Core 3.x
 *
 * Edit WIFI_SSID and WIFI_PASSWORD before flashing.
 */
${includes.join("\n")}

const char *WIFI_SSID = "YOUR_WIFI_SSID";
const char *WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
WebServer server(80);

${constants.join("\n")}

${state.join("\n")}

bool ensureApiBodyLimit(const String &body) {
  if (body.length() <= MAX_API_BODY_BYTES) return true;
  server.send(413, "application/json", "{\\\"error\\\":\\\"Request body is too large\\\"}");
  return false;
}

int jsonInt(const String &body, const char *key, int fallback) {
  const String marker = String("\\\"") + key + "\\\"";
  int cursor = body.indexOf(marker);
  if (cursor < 0) return fallback;
  cursor = body.indexOf(':', cursor + marker.length());
  if (cursor < 0) return fallback;
  cursor++;
  while (cursor < body.length() && isspace(body[cursor])) cursor++;
  bool negative = cursor < body.length() && body[cursor] == '-';
  if (negative) cursor++;
  long value = 0;
  bool found = false;
  while (cursor < body.length() && isDigit(body[cursor])) {
    found = true;
    if (value > 100000L) return fallback;
    value = value * 10 + (body[cursor++] - '0');
  }
  if (!found) return fallback;
  return static_cast<int>(negative ? -value : value);
}

bool jsonBool(const String &body, const char *key, bool fallback) {
  const String marker = String("\\\"") + key + "\\\"";
  int cursor = body.indexOf(marker);
  if (cursor < 0) return fallback;
  cursor = body.indexOf(':', cursor + marker.length());
  if (cursor < 0) return fallback;
  cursor++;
  while (cursor < body.length() && isspace(body[cursor])) cursor++;
  if (cursor >= body.length()) return fallback;
  if (body.substring(cursor, cursor + 4) == "true" || body[cursor] == '1') return true;
  if (body.substring(cursor, cursor + 5) == "false" || body[cursor] == '0') return false;
  return fallback;
}

${helpers.join("\n\n")}

String statusJson() {
${statusLines.join("\n")}
}

void sendStatus() {
  server.send(200, "application/json", statusJson());
}

void serveWebAsset() {
  const String requestPath = server.uri();
  const ${prefix}_file_t *file = ${prefix}_find(requestPath.c_str());
  if (file == nullptr) {
    server.send(404, "application/json", "{\\\"error\\\":\\\"Not found\\\"}");
    return;
  }
  server.send_P(
    200,
    file->mime_type,
    reinterpret_cast<PGM_P>(file->data),
    file->length
  );
}

void registerRoutes() {
  server.on("/api/status", HTTP_GET, sendStatus);
${routeLines.join("\n")}
  server.onNotFound(serveWebAsset);
}

void connectNetwork() {
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  const uint32_t startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < 20000) {
    delay(250);
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("WebFS address: http://");
    Serial.println(WiFi.localIP());
    return;
  }

  WiFi.mode(WIFI_AP);
  WiFi.softAP("WebFS-Device");
  Serial.print("Fallback access point: http://");
  Serial.println(WiFi.softAPIP());
}

void setup() {
  Serial.begin(115200);
${setupLines.join("\n")}
  connectNetwork();
  registerRoutes();
  server.begin();
}

void loop() {
  server.handleClient();
${loopLines.join("\n")}
  delay(2);
}
`;
}

function generateContract(
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
  target: FirmwareTarget,
) {
  const profile = getPlatformProfile(target);
  const configured = configuredRoutes(config);
  const keys = new Set(configured.map((route) => `${route.method}:${route.path}`));
  const routes = [
    ...configured.map((route) => ({ ...route, mapped: true })),
    ...discovered
      .filter((route) => !keys.has(`${route.method}:${route.path}`))
      .map((route) => ({ ...route, mapped: false })),
  ];

  return JSON.stringify(
    {
      schemaVersion: 2,
      target,
      runtime: profile.framework,
      firmwareSupport: profile.firmwareSupport,
      network: profile.network,
      routes,
      hardware: {
        features: config.features,
        pins: config.pins,
        sensorType: config.sensorType,
        customChannels: config.customChannels.map((channel) => ({
          ...channel,
          endpoint: normalizeEndpoint(channel.endpoint),
        })),
      },
    },
    null,
    2,
  );
}

function generateReadme(
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
  target: FirmwareTarget,
) {
  const profile = getPlatformProfile(target);
  const dependencies = [profile.framework];
  if (target === "arduino-mega-w5500" || target === "stm32duino-w5500") {
    dependencies.push("Arduino Ethernet library + W5500 Ethernet hardware");
  }
  if (config.features.temperature && config.sensorType === "dht22") {
    dependencies.push("Adafruit DHT sensor library");
  }
  if (config.features.temperature && config.sensorType === "ds18b20") {
    dependencies.push("OneWire", "DallasTemperature");
  }
  if (config.features.servo) {
    dependencies.push(target === "arduino-esp32" ? "ESP32Servo" : "Servo-compatible target library");
  }

  const entryFile = {
    "arduino-esp32": "firmware_arduino_esp32.ino",
    "arduino-mega-w5500": "firmware_arduino_mega_w5500.ino",
    "stm32duino-w5500": "firmware_stm32duino_w5500.ino",
    "stm32cube-lwip": "target_http_adapter.c + device_portable_hal.c/.h",
    "esp-idf": "target_http_adapter.c + device_portable_hal.c/.h",
    "generic-hal": "target_http_adapter.c + device_portable_hal.c/.h",
  }[target];
  const isSourceEmitter =
    profile.firmwareSupport === "source-generator" ||
    profile.firmwareSupport === "experimental-source";

  const unresolved = discovered.filter((candidate) =>
    !configuredRoutes(config).some(
      (configured) =>
        configured.method === candidate.method && configured.path === candidate.path,
    ),
  );

  return `# WebFS Studio firmware paketi

Hedef: ${profile.label} · ${profile.framework} · ${profile.network}

Bu paket web dosyalarını, API sözleşmesini ve seçilen hedef için
${isSourceEmitter ? "hedefe özgü başlangıç firmware kaynağını" : "taşınabilir entegrasyon/HAL iskeletini"} içerir.

Destek seviyesi: ${profile.firmwareSupport}. Bu paket hedef kartın gerçek toolchain'iyle
derlenip donanımda doğrulanmadan build-doğrulanmış firmware sayılmaz.

## Kullanım

1. ${target === "stm32cube-lwip" ? "fsdata.c, webfs_lwip.c/.h ve webfs_board.c/.h dosyalarını STM32Cube projesine ekleyin; fsdata.c dosyasını ayrı translation unit olarak derlemeyin." : "webfs_generated.c ve webfs_generated.h dosyalarını hedef projesine ekleyin."}
2. ${entryFile} dosyasını hedef projenize ekleyin.
3. Kartın ağ, pinmux, clock ve bellek ayarlarını doğrulayın.
4. Aşağıdaki framework/kütüphaneleri kurup hedef kartta derleyin.

## Gereksinimler

${dependencies.map((dependency) => `- ${dependency}`).join("\n")}

## Hedef notları

${profile.notes.map((note) => `- ${note}`).join("\n")}

## Güvenlik

Üretilen API yerel ağ kullanımı için bir başlangıçtır. Motor, röle veya başka
fiziksel çıkışlar internete açılacaksa kimlik doğrulama, hız sınırı, acil durdurma
ve donanımsal emniyet katmanları eklenmelidir.${
  isSourceEmitter
    ? " İstek gövdeleri 512 byte ile sınırlıdır. Motor açılışta durur, yön değişiminde PWM kesilir ve yeni bir komut gelmezse 5 saniyelik watchdog motoru durdurur."
    : " Scaffold hedefte bu güvenlik davranışları gerçek HAL uygulamasında tamamlanmalıdır."
}

## HTML içinde bulunup eşlenmeyen API'ler

${
  unresolved.length
    ? unresolved
        .map((route) => `- ${route.method} ${route.path} → 501 döndürür; Özel I/O alanından eşleyin.`)
        .join("\n")
    : "- Yok. Tespit edilen tüm API çağrıları bir donanım yeteneğine eşlenmiş."
}

Karmaşık I2C/SPI/UART aygıtlarında model ve sürücü bilinmeden güvenli donanım
kodu üretilemez. Bu aygıtlar için Özel Sürücü Hook'u API rotasını hazırlar;
üretilen weak 'handle_*' fonksiyonunu ayrı bir C++ dosyasında gerçek sürücüyle
override etmeniz gerekir.
`;
}

export function generateFirmwareFiles(
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
  webfsPrefix: string,
  target: FirmwareTarget = "arduino-esp32",
): FirmwareGeneratedFile[] {
  const targetFiles: FirmwareGeneratedFile[] =
    target === "arduino-esp32"
      ? [
          {
            name: "firmware_arduino_esp32.ino",
            content: generateArduinoFirmware(config, discovered, webfsPrefix),
          },
        ]
      : generatePortableFirmwareFiles(target, config, discovered, webfsPrefix);

  return [
    ...targetFiles,
    {
      name: "api_contract.json",
      content: generateContract(config, discovered, target),
    },
    {
      name: "FIRMWARE_README.md",
      content: generateReadme(config, discovered, target),
    },
  ];
}
