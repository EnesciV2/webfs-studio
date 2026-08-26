/* Generated C/C++ snippets intentionally contain nested escaped strings. */
/* eslint-disable no-useless-escape */

import type {
  DiscoveredEndpoint,
  FirmwareConfig,
  FirmwareGeneratedFile,
} from "./firmware";
import type { FirmwareTarget } from "./platforms";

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

function cString(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function methodForChannel(kind: FirmwareConfig["customChannels"][number]["kind"]) {
  return kind === "digital-input" || kind === "analog-input" ? "GET" : "PUT";
}

function arduinoEthernetFirmware(
  target: "arduino-mega-w5500" | "stm32duino-w5500",
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
  webfsPrefix: string,
) {
  const isMega = target === "arduino-mega-w5500";
  const prefix = sanitizeIdentifier(webfsPrefix).slice(0, 12);
  const { features, pins } = config;
  const includes = [
    "#include <Arduino.h>",
    "#include <SPI.h>",
    "#include <Ethernet.h>",
    "#include <math.h>",
    "#include <stdio.h>",
    "#include <string.h>",
    '#include "webfs_generated.h"',
  ];
  if (features.temperature && config.sensorType === "dht22") includes.push("#include <DHT.h>");
  if (features.temperature && config.sensorType === "ds18b20") {
    includes.push("#include <OneWire.h>", "#include <DallasTemperature.h>");
  }
  if (features.servo) includes.push("#include <Servo.h>");

  const constants = [
    "constexpr size_t MAX_API_BODY_BYTES = 512;",
    "constexpr size_t MAX_REQUEST_LINE_BYTES = 144;",
    "constexpr size_t MAX_HEADER_LINES = 16;",
    "constexpr size_t MAX_HEADER_BYTES = 1024;",
    "constexpr uint32_t MAX_HTTP_REQUEST_MS = 1500;",
    "constexpr uint8_t ETHERNET_CS_PIN = 10;",
    isMega
      ? "constexpr float ADC_REFERENCE_MV = 5000.0f;"
      : "constexpr float ADC_REFERENCE_MV = 3300.0f;",
    isMega ? "constexpr float ADC_MAX_VALUE = 1023.0f;" : "constexpr float ADC_MAX_VALUE = 4095.0f;",
  ];
  const state: string[] = [];
  const setup: string[] = [];
  const loop: string[] = [];
  const helpers: string[] = [];
  const routes: string[] = [];
  const status = ['  String json = "{";'];

  if (features.led) {
    constants.push(`constexpr uint16_t LED_PIN = ${pins.led};`);
    state.push("bool ledOn = false;");
    setup.push("  pinMode(LED_PIN, OUTPUT);", "  digitalWrite(LED_PIN, LOW);");
    status.push('  json += "\\\"ledOn\\\":" + String(ledOn ? "true" : "false") + ",";');
    routes.push(`  if (strcmp(method, "PUT") == 0 && strcmp(path, "/api/led") == 0) {
    bool requestedLedOn = false;
    if (!jsonBoolRequired(body, "on", requestedLedOn)) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Expected boolean field: on\\\"}");
      return true;
    }
    ledOn = requestedLedOn;
    digitalWrite(LED_PIN, ledOn ? HIGH : LOW);
    sendStatus(client);
    return true;
  }`);
  }

  if (features.button) {
    constants.push(`constexpr uint16_t BUTTON_PIN = ${pins.button};`);
    state.push(
      "uint32_t buttonCount = 0;",
      "bool lastButtonReading = HIGH;",
      "bool stableButtonState = HIGH;",
      "uint32_t lastButtonChangeMs = 0;",
    );
    setup.push("  pinMode(BUTTON_PIN, INPUT_PULLUP);");
    loop.push(`  const bool buttonReading = digitalRead(BUTTON_PIN);
  if (buttonReading != lastButtonReading) {
    lastButtonChangeMs = millis();
    lastButtonReading = buttonReading;
  }
  if (millis() - lastButtonChangeMs > 30 && buttonReading != stableButtonState) {
    stableButtonState = buttonReading;
    if (stableButtonState == LOW) buttonCount++;
  }`);
    status.push('  json += "\\\"buttonCount\\\":" + String(buttonCount) + ",";');
    routes.push(`  if (strcmp(method, "POST") == 0 && strcmp(path, "/api/button/reset") == 0) {
    buttonCount = 0;
    sendStatus(client);
    return true;
  }`);
  }

  if (features.motor) {
    constants.push(
      `constexpr uint16_t MOTOR_PWM_PIN = ${pins.motorPwm};`,
      `constexpr uint16_t MOTOR_IN1_PIN = ${pins.motorIn1};`,
      `constexpr uint16_t MOTOR_IN2_PIN = ${pins.motorIn2};`,
      "constexpr uint16_t MOTOR_DIRECTION_DEAD_TIME_MS = 10;",
      "constexpr uint32_t MOTOR_WATCHDOG_MS = 5000;",
    );
    state.push("int motorSpeed = 0;", "int motorDirection = 0;", "uint32_t motorLastCommandMs = 0;");
    setup.push(
      "  pinMode(MOTOR_PWM_PIN, OUTPUT);",
      "  pinMode(MOTOR_IN1_PIN, OUTPUT);",
      "  pinMode(MOTOR_IN2_PIN, OUTPUT);",
      "  analogWrite(MOTOR_PWM_PIN, 0);",
      "  digitalWrite(MOTOR_IN1_PIN, LOW);",
      "  digitalWrite(MOTOR_IN2_PIN, LOW);",
    );
    helpers.push(`void setMotor(int requestedSpeed, int requestedDirection) {
  const int nextSpeed = constrain(requestedSpeed, 0, 255);
  const int nextDirection = constrain(requestedDirection, -1, 1);
  if (nextDirection != motorDirection) {
    analogWrite(MOTOR_PWM_PIN, 0);
    digitalWrite(MOTOR_IN1_PIN, LOW);
    digitalWrite(MOTOR_IN2_PIN, LOW);
    delay(MOTOR_DIRECTION_DEAD_TIME_MS);
  }
  if (nextSpeed == 0 || nextDirection == 0) {
    analogWrite(MOTOR_PWM_PIN, 0);
    digitalWrite(MOTOR_IN1_PIN, LOW);
    digitalWrite(MOTOR_IN2_PIN, LOW);
    motorSpeed = 0;
    motorDirection = nextDirection;
    return;
  }
  digitalWrite(MOTOR_IN1_PIN, nextDirection > 0 ? HIGH : LOW);
  digitalWrite(MOTOR_IN2_PIN, nextDirection < 0 ? HIGH : LOW);
  analogWrite(MOTOR_PWM_PIN, nextSpeed);
  motorSpeed = nextSpeed;
  motorDirection = nextDirection;
}`);
    loop.push("  serviceSafety();");
    status.push(
      '  json += "\\\"motorSpeed\\\":" + String(motorSpeed) + ",";',
      '  json += "\\\"motorDirection\\\":" + String(motorDirection) + ",";',
    );
    routes.push(`  if (strcmp(method, "PUT") == 0 && strcmp(path, "/api/motor") == 0) {
    int requestedSpeed = 0;
    int requestedDirection = 0;
    if (!jsonIntRequired(body, "speed", 0, 255, requestedSpeed) ||
        !jsonIntRequired(body, "direction", -1, 1, requestedDirection)) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Expected speed 0..255 and direction -1..1\\\"}");
      return true;
    }
    setMotor(requestedSpeed, requestedDirection);
    motorLastCommandMs = millis();
    sendStatus(client);
    return true;
  }`);
  }

  if (features.temperature) {
    constants.push(
      `constexpr uint16_t TEMPERATURE_PIN = ${pins.temperature};`,
      "constexpr uint32_t TEMPERATURE_SAMPLE_INTERVAL_MS = 2000;",
    );
    state.push(
      "float cachedTemperatureC = NAN;",
      "bool temperatureValid = false;",
      "uint32_t lastTemperatureSampleMs = 0;",
    );
    if (config.sensorType === "dht22") {
      state.push("DHT temperatureSensor(TEMPERATURE_PIN, DHT22);");
      setup.push("  temperatureSensor.begin();");
      helpers.push("float readTemperatureC() { return temperatureSensor.readTemperature(); }");
    } else if (config.sensorType === "ds18b20") {
      state.push("OneWire oneWire(TEMPERATURE_PIN);", "DallasTemperature temperatureSensor(&oneWire);");
      setup.push("  temperatureSensor.begin();");
      helpers.push(`float readTemperatureC() {
  temperatureSensor.requestTemperatures();
  return temperatureSensor.getTempCByIndex(0);
}`);
    } else {
      helpers.push(`float readTemperatureC() {
  const float millivolts = analogRead(TEMPERATURE_PIN) * (ADC_REFERENCE_MV / ADC_MAX_VALUE);
  return millivolts / 10.0f;
}`);
    }
    helpers.push(`void updateTemperatureCache() {
  if (millis() - lastTemperatureSampleMs < TEMPERATURE_SAMPLE_INTERVAL_MS) return;
  lastTemperatureSampleMs = millis();
  const float value = readTemperatureC();
  temperatureValid = !isnan(value) && !isinf(value) && value > -126.0f;
  cachedTemperatureC = temperatureValid ? value : NAN;
}`);
    loop.push("  updateTemperatureCache();");
    status.push(
      '  json += "\\\"temperatureC\\\":";',
      '  json += temperatureValid ? String(cachedTemperatureC, 2) : "null";',
      '  json += ",";',
      '  json += "\\\"temperatureValid\\\":" + String(temperatureValid ? "true" : "false") + ",";',
    );
    routes.push(`  if (strcmp(method, "GET") == 0 && strcmp(path, "/api/temperature") == 0) {
    if (!temperatureValid) sendJson(client, 503, "{\\\"celsius\\\":null,\\\"valid\\\":false}");
    else sendJson(client, 200, "{\\\"celsius\\\":" + String(cachedTemperatureC, 2) + ",\\\"valid\\\":true}");
    return true;
  }`);
  }

  if (features.relay) {
    constants.push(`constexpr uint16_t RELAY_PIN = ${pins.relay};`);
    state.push("bool relayOn = false;");
    setup.push("  pinMode(RELAY_PIN, OUTPUT);", "  digitalWrite(RELAY_PIN, LOW);");
    status.push('  json += "\\\"relayOn\\\":" + String(relayOn ? "true" : "false") + ",";');
    routes.push(`  if (strcmp(method, "PUT") == 0 && strcmp(path, "/api/relay") == 0) {
    bool requestedRelayOn = false;
    if (!jsonBoolRequired(body, "on", requestedRelayOn)) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Expected boolean field: on\\\"}");
      return true;
    }
    relayOn = requestedRelayOn;
    digitalWrite(RELAY_PIN, relayOn ? HIGH : LOW);
    sendStatus(client);
    return true;
  }`);
  }

  if (features.servo) {
    constants.push(`constexpr uint16_t SERVO_PIN = ${pins.servo};`);
    state.push("Servo deviceServo;", "int servoAngle = 90;", "bool servoAttached = false;");
    status.push('  json += "\\\"servoAngle\\\":" + String(servoAngle) + ",";');
    routes.push(`  if (strcmp(method, "PUT") == 0 && strcmp(path, "/api/servo") == 0) {
    int requestedAngle = 0;
    if (!jsonIntRequired(body, "angle", 0, 180, requestedAngle)) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Expected angle 0..180\\\"}");
      return true;
    }
    servoAngle = requestedAngle;
    if (!servoAttached) { deviceServo.attach(SERVO_PIN); servoAttached = true; }
    deviceServo.write(servoAngle);
    sendStatus(client);
    return true;
  }`);
  }

  for (const [channelIndex, channel] of config.customChannels.entries()) {
    const symbol = `${sanitizeIdentifier(channel.name)}_${channelIndex}`;
    const endpoint = normalizeEndpoint(channel.endpoint);
    const method = channel.method ?? methodForChannel(channel.kind);
    const constant = `CUSTOM_${symbol.toUpperCase()}_PIN`;
    if (channel.kind !== "custom-hook") constants.push(`constexpr uint16_t ${constant} = ${channel.pin};`);

    if (channel.kind === "digital-output") {
      state.push(`bool ${symbol}Value = false;`);
      setup.push(`  pinMode(${constant}, OUTPUT);`, `  digitalWrite(${constant}, LOW);`);
      status.push(`  json += "\\\"${symbol}\\\":" + String(${symbol}Value ? "true" : "false") + ",";`);
      routes.push(`  if (strcmp(method, "${method}") == 0 && strcmp(path, "${endpoint}") == 0) {
    bool requestedValue = false;
    if (!jsonBoolRequired(body, "value", requestedValue)) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Expected boolean field: value\\\"}");
      return true;
    }
    ${symbol}Value = requestedValue;
    digitalWrite(${constant}, ${symbol}Value ? HIGH : LOW);
    sendStatus(client);
    return true;
  }`);
    } else if (channel.kind === "pwm-output") {
      state.push(`int ${symbol}Value = 0;`);
      setup.push(`  pinMode(${constant}, OUTPUT);`, `  analogWrite(${constant}, 0);`);
      status.push(`  json += "\\\"${symbol}\\\":" + String(${symbol}Value) + ",";`);
      routes.push(`  if (strcmp(method, "${method}") == 0 && strcmp(path, "${endpoint}") == 0) {
    int requestedValue = 0;
    if (!jsonIntRequired(body, "value", 0, 255, requestedValue)) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Expected value 0..255\\\"}");
      return true;
    }
    ${symbol}Value = requestedValue;
    analogWrite(${constant}, ${symbol}Value);
    sendStatus(client);
    return true;
  }`);
    } else if (channel.kind === "digital-input") {
      setup.push(`  pinMode(${constant}, INPUT_PULLUP);`);
      status.push(`  json += "\\\"${symbol}\\\":" + String(digitalRead(${constant}) == HIGH ? "true" : "false") + ",";`);
      routes.push(`  if (strcmp(method, "${method}") == 0 && strcmp(path, "${endpoint}") == 0) {
    sendJson(client, 200, "{\\\"value\\\":" + String(digitalRead(${constant}) == HIGH ? "true" : "false") + "}");
    return true;
  }`);
    } else if (channel.kind === "analog-input") {
      status.push(`  json += "\\\"${symbol}\\\":" + String(analogRead(${constant})) + ",";`);
      routes.push(`  if (strcmp(method, "${method}") == 0 && strcmp(path, "${endpoint}") == 0) {
    sendJson(client, 200, "{\\\"value\\\":" + String(analogRead(${constant})) + "}");
    return true;
  }`);
    } else {
      helpers.push(`bool __attribute__((weak)) handle_${symbol}(EthernetClient &client, const char *method, const char *body) {
  (void)client; (void)method; (void)body;
  return false;
}`);
      routes.push(`  if (strcmp(method, "${method}") == 0 && strcmp(path, "${endpoint}") == 0) {
    if (!handle_${symbol}(client, method, body)) sendJson(client, 501, "{\\\"error\\\":\\\"Custom driver hook is not implemented\\\"}");
    return true;
  }`);
    }
  }

  const configured = new Set(["GET:/api/status"]);
  const featureRoutes: Array<[boolean, string]> = [
    [features.led, "PUT:/api/led"],
    [features.button, "POST:/api/button/reset"],
    [features.motor, "PUT:/api/motor"],
    [features.temperature, "GET:/api/temperature"],
    [features.relay, "PUT:/api/relay"],
    [features.servo, "PUT:/api/servo"],
  ];
  for (const [enabled, route] of featureRoutes) if (enabled) configured.add(route);
  for (const channel of config.customChannels) {
    configured.add(`${channel.method ?? methodForChannel(channel.kind)}:${normalizeEndpoint(channel.endpoint)}`);
  }
  for (const [index, route] of discovered.entries()) {
    if (configured.has(`${route.method}:${route.path}`)) continue;
    const hook = `handle_unmapped_${index}_${sanitizeIdentifier(`${route.method}_${route.path}`)}`;
    helpers.push(`bool __attribute__((weak)) ${hook}(EthernetClient &client, const char *body) {
  (void)client; (void)body;
  return false;
}`);
    routes.push(`  if (strcmp(method, "${route.method}") == 0 && strcmp(path, "${cString(route.path)}") == 0) {
    if (!${hook}(client, body)) sendJson(client, 501, "{\\\"error\\\":\\\"Discovered endpoint has no hardware mapping\\\"}");
    return true;
  }`);
  }

  helpers.push(`void serviceSafety() {
${features.motor ? `  if (motorSpeed > 0 && millis() - motorLastCommandMs > MOTOR_WATCHDOG_MS) {
    setMotor(0, 0);
  }` : "  /* No time-critical output is enabled. */"}
}`);

  status.push('  json += "\\\"uptimeMs\\\":" + String(millis());', '  json += "}";', "  return json;");

  return `/*
 * WebFS Studio · ${isMega ? "Arduino Mega 2560 + W5500" : "STM32duino Nucleo + W5500"}
 * Requires an Arduino-compatible W5500 Ethernet module or shield.
 */
${includes.join("\n")}

/* Change this locally administered MAC before deploying identical firmware to multiple devices. */
byte ethernetMac[] = { 0x02, 0x57, 0x45, 0x42, 0x46, 0x53 };
EthernetServer server(80);
bool networkReady = false;

${constants.join("\n")}

${state.join("\n")}

bool jsonIntRequired(const char *body, const char *key, int minimum, int maximum, int &result) {
  char marker[40];
  if (snprintf(marker, sizeof(marker), "\\\"%s\\\"", key) <= 0) return false;
  const char *cursor = strstr(body, marker);
  if (cursor == nullptr || (cursor = strchr(cursor, ':')) == nullptr) return false;
  char *end = nullptr;
  const long value = strtol(cursor + 1, &end, 10);
  if (end == cursor + 1 || value < minimum || value > maximum) return false;
  while (*end == ' ' || *end == '\\t' || *end == '\\r' || *end == '\\n') end++;
  if (*end != '\\0' && *end != ',' && *end != '}') return false;
  result = static_cast<int>(value);
  return true;
}

bool jsonBoolRequired(const char *body, const char *key, bool &result) {
  char marker[40];
  if (snprintf(marker, sizeof(marker), "\\\"%s\\\"", key) <= 0) return false;
  const char *cursor = strstr(body, marker);
  if (cursor == nullptr || (cursor = strchr(cursor, ':')) == nullptr) return false;
  cursor++;
  while (*cursor == ' ' || *cursor == '\\t') cursor++;
  if (strncmp(cursor, "true", 4) == 0) {
    const char *end = cursor + 4;
    while (*end == ' ' || *end == '\\t' || *end == '\\r' || *end == '\\n') end++;
    if (*end == '\\0' || *end == ',' || *end == '}') { result = true; return true; }
  }
  if (strncmp(cursor, "false", 5) == 0) {
    const char *end = cursor + 5;
    while (*end == ' ' || *end == '\\t' || *end == '\\r' || *end == '\\n') end++;
    if (*end == '\\0' || *end == ',' || *end == '}') { result = false; return true; }
  }
  return false;
}

void sendJson(EthernetClient &client, int status, const String &body) {
  client.print("HTTP/1.1 "); client.print(status); client.println(status == 200 ? " OK" : " Error");
  client.println("Content-Type: application/json");
  client.print("Content-Length: "); client.println(body.length());
  client.println("Connection: close"); client.println(); client.print(body);
}

${helpers.join("\n\n")}

String statusJson() {
${status.join("\n")}
}

void sendStatus(EthernetClient &client) { sendJson(client, 200, statusJson()); }

bool routeApi(EthernetClient &client, const char *method, const char *path, const char *body) {
  if (strcmp(method, "GET") == 0 && strcmp(path, "/api/status") == 0) {
    sendStatus(client);
    return true;
  }
${routes.join("\n")}
  return false;
}

void sendWebAsset(EthernetClient &client, const char *path) {
  const ${prefix}_file_t *file = ${prefix}_find(path);
  if (file == nullptr) {
    sendJson(client, 404, "{\\\"error\\\":\\\"Not found\\\"}");
    return;
  }
  client.println("HTTP/1.1 200 OK");
  client.print("Content-Type: "); client.println(file->mime_type);
  client.print("Content-Length: "); client.println(file->length);
  client.println("Connection: close"); client.println();
#if defined(ARDUINO_ARCH_AVR)
  for (size_t index = 0; index < file->length; index++) {
    client.write(pgm_read_byte(file->data + index));
  }
#else
  client.write(file->data, file->length);
#endif
}

bool readHttpLine(EthernetClient &client, char *buffer, size_t capacity, uint32_t requestStartedAt) {
  size_t length = 0;
  bool overflow = false;
  while (millis() - requestStartedAt < MAX_HTTP_REQUEST_MS) {
    serviceSafety();
    while (client.available()) {
      const int value = client.read();
      if (value == '\\n') { buffer[length] = '\\0'; return !overflow; }
      if (value != '\\r') {
        if (length + 1 < capacity) buffer[length++] = static_cast<char>(value);
        else overflow = true;
      }
    }
    if (!client.connected()) break;
  }
  buffer[length] = '\\0';
  return length > 0;
}

void handleHttpClient(EthernetClient client) {
  const uint32_t requestStartedAt = millis();
  char line[MAX_REQUEST_LINE_BYTES] = {0};
  char method[8] = {0};
  char path[96] = {0};
  char version[16] = {0};
  if (!readHttpLine(client, line, sizeof(line), requestStartedAt) ||
      sscanf(line, "%7s %95s %15s", method, path, version) != 3) {
    sendJson(client, 400, "{\\\"error\\\":\\\"Bad request\\\"}"); client.stop(); return;
  }
  char *query = strchr(path, '?'); if (query != nullptr) *query = '\\0';

  size_t contentLength = 0;
  bool contentLengthSeen = false;
  size_t headerLines = 0;
  size_t headerBytes = 0;
  while (true) {
    if (headerLines >= MAX_HEADER_LINES ||
        !readHttpLine(client, line, sizeof(line), requestStartedAt)) {
      sendJson(client, 431, "{\\\"error\\\":\\\"Headers are too large or too slow\\\"}"); client.stop(); return;
    }
    headerLines++;
    headerBytes += strlen(line) + 2;
    if (headerBytes > MAX_HEADER_BYTES) {
      sendJson(client, 431, "{\\\"error\\\":\\\"Headers are too large\\\"}"); client.stop(); return;
    }
    if (line[0] == '\\0') break;
    if (strncmp(line, "Transfer-Encoding:", 18) == 0 ||
        strncmp(line, "transfer-encoding:", 18) == 0) {
      sendJson(client, 400, "{\\\"error\\\":\\\"Transfer-Encoding is not supported\\\"}"); client.stop(); return;
    }
    if (strncmp(line, "Content-Length:", 15) == 0 ||
        strncmp(line, "content-length:", 15) == 0) {
      if (contentLengthSeen) {
        sendJson(client, 400, "{\\\"error\\\":\\\"Duplicate Content-Length\\\"}"); client.stop(); return;
      }
      char *valueStart = line + 15;
      while (*valueStart == ' ' || *valueStart == '\\t') valueStart++;
      char *valueEnd = nullptr;
      const unsigned long parsedLength = strtoul(valueStart, &valueEnd, 10);
      while (valueEnd != nullptr && (*valueEnd == ' ' || *valueEnd == '\\t')) valueEnd++;
      if (valueEnd == valueStart || valueEnd == nullptr || *valueEnd != '\\0' ||
          parsedLength > static_cast<unsigned long>(MAX_API_BODY_BYTES)) {
        sendJson(client, 413, "{\\\"error\\\":\\\"Invalid or oversized Content-Length\\\"}"); client.stop(); return;
      }
      contentLength = static_cast<size_t>(parsedLength);
      contentLengthSeen = true;
    }
  }

  char body[MAX_API_BODY_BYTES + 1] = {0};
  size_t received = 0;
  while (received < contentLength && millis() - requestStartedAt < MAX_HTTP_REQUEST_MS) {
    serviceSafety();
    while (client.available() && received < contentLength) body[received++] = static_cast<char>(client.read());
  }
  body[received] = '\\0';
  if (received != contentLength) {
    sendJson(client, 408, "{\\\"error\\\":\\\"Request body timeout\\\"}"); client.stop(); return;
  }

  if (strncmp(path, "/api/", 5) == 0) {
    if (!routeApi(client, method, path, body)) sendJson(client, 404, "{\\\"error\\\":\\\"Unknown API route\\\"}");
  } else if (strcmp(method, "GET") == 0) {
    sendWebAsset(client, path);
  } else {
    sendJson(client, 405, "{\\\"error\\\":\\\"Method not allowed\\\"}");
  }
  delay(1); client.stop();
}

void setup() {
  Serial.begin(115200);
${isMega ? "  pinMode(4, OUTPUT);\n  digitalWrite(4, HIGH); /* Deselect the Ethernet Shield microSD on the shared SPI bus. */\n" : "  analogReadResolution(12);\n"}${setup.join("\n")}
  Ethernet.init(ETHERNET_CS_PIN);
  if (Ethernet.begin(ethernetMac) == 0) {
    Serial.println("DHCP failed; edit the generated network setup before deployment.");
    return;
  }
  networkReady = true;
  delay(1000);
  server.begin();
  Serial.print("WebFS address: http://"); Serial.println(Ethernet.localIP());
}

void loop() {
  if (networkReady) {
    EthernetClient client = server.available();
    if (client) handleHttpClient(client);
    Ethernet.maintain();
  }
${loop.join("\n")}
}
`;
}

function portableHalFiles(
  target: "stm32cube-lwip" | "esp-idf" | "generic-hal",
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
) {
  const targetLabel = {
    "stm32cube-lwip": "STM32Cube HAL + lwIP",
    "esp-idf": "ESP-IDF native",
    "generic-hal": "Generic C HAL",
  }[target];
  const capabilities = Object.entries(config.features)
    .filter(([, enabled]) => enabled)
    .map(([feature]) => feature);
  const hookSpecs: Array<{ signature: string; definition: string }> = [
    {
      signature: "int device_project_init(void);",
      definition: "DEVICE_WEAK int device_project_init(void) { return -1; }",
    },
    {
      signature: "void device_project_tick(uint32_t now_ms);",
      definition: "DEVICE_WEAK void device_project_tick(uint32_t now_ms) { (void)now_ms; }",
    },
    {
      signature: "void device_safe_stop(void);",
      definition: "DEVICE_WEAK void device_safe_stop(void) {}",
    },
  ];
  if (config.features.led) {
    hookSpecs.push(
      {
        signature: "int device_led_set(int on);",
        definition: `DEVICE_WEAK int device_led_set(int on) {
  (void)on;
  return -1;
}`,
      },
      {
        signature: "int device_led_get(int *on);",
        definition: `DEVICE_WEAK int device_led_get(int *on) {
  (void)on;
  return -1;
}`,
      },
    );
  }
  if (config.features.button) {
    hookSpecs.push(
      {
        signature: "int device_button_count(unsigned long *count);",
        definition: `DEVICE_WEAK int device_button_count(unsigned long *count) {
  (void)count;
  return -1;
}`,
      },
      {
        signature: "int device_button_reset(void);",
        definition: "DEVICE_WEAK int device_button_reset(void) { return -1; }",
      },
    );
  }
  if (config.features.motor) {
    hookSpecs.push({
      signature: "int device_motor_set(int speed, int direction);",
      definition: `DEVICE_WEAK int device_motor_set(int speed, int direction) {
  (void)speed; (void)direction;
  return -1;
}`,
    });
  }
  if (config.features.temperature) {
    hookSpecs.push({
      signature: "int device_temperature_read(float *celsius);",
      definition: `DEVICE_WEAK int device_temperature_read(float *celsius) {
  (void)celsius;
  return -1;
}`,
    });
  }
  if (config.features.relay) {
    hookSpecs.push({
      signature: "int device_relay_set(int on);",
      definition: `DEVICE_WEAK int device_relay_set(int on) {
  (void)on;
  return -1;
}`,
    });
  }
  if (config.features.servo) {
    hookSpecs.push({
      signature: "int device_servo_set(int angle);",
      definition: `DEVICE_WEAK int device_servo_set(int angle) {
  (void)angle;
  return -1;
}`,
    });
  }
  for (const [channelIndex, channel] of config.customChannels.entries()) {
    const name = `device_${sanitizeIdentifier(channel.name)}_${channelIndex}_handle`;
    hookSpecs.push({
      signature: `int ${name}(const char *request_json, char *response_json, size_t response_capacity);`,
      definition: `DEVICE_WEAK int ${name}(const char *request_json, char *response_json, size_t response_capacity) {
  (void)request_json; (void)response_json; (void)response_capacity;
  return -1;
}`,
    });
  }
  const hooks = hookSpecs.map(({ signature }) => signature);
  const sourceHooks = hookSpecs.map(({ definition }) => definition);
  const configuredRoutes = [
    { method: "GET", path: "/api/status", mapped: true },
    ...(config.features.led ? [{ method: "PUT", path: "/api/led", mapped: true }] : []),
    ...(config.features.button ? [{ method: "POST", path: "/api/button/reset", mapped: true }] : []),
    ...(config.features.motor ? [{ method: "PUT", path: "/api/motor", mapped: true }] : []),
    ...(config.features.temperature ? [{ method: "GET", path: "/api/temperature", mapped: true }] : []),
    ...(config.features.relay ? [{ method: "PUT", path: "/api/relay", mapped: true }] : []),
    ...(config.features.servo ? [{ method: "PUT", path: "/api/servo", mapped: true }] : []),
    ...config.customChannels.map((channel) => ({
      method: channel.method ?? methodForChannel(channel.kind),
      path: normalizeEndpoint(channel.endpoint),
      mapped: true,
    })),
  ];
  const routeKeys = new Set(configuredRoutes.map((route) => `${route.method}:${route.path}`));
  const routes = [
    ...configuredRoutes,
    ...discovered
      .filter((route) => !routeKeys.has(`${route.method}:${route.path}`))
      .map((route) => ({ ...route, mapped: false })),
  ];

  const header = `#ifndef DEVICE_PORTABLE_HAL_H
#define DEVICE_PORTABLE_HAL_H

#include <stddef.h>
#include <stdint.h>

#ifndef DEVICE_WEAK
#if defined(__GNUC__) || defined(__clang__)
#define DEVICE_WEAK __attribute__((weak))
#elif defined(__ICCARM__) || defined(__CC_ARM) || defined(__ARMCC_VERSION)
#define DEVICE_WEAK __weak
#else
#define DEVICE_WEAK
#endif
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* Target scaffold: ${targetLabel} */
${hooks.join("\n") || "int device_project_init(void);"}

#ifdef __cplusplus
}
#endif
#endif
`;
  const source = `#include "device_portable_hal.h"

/*
 * Weak hooks keep the generated package linkable. Replace each required hook
 * with a strong implementation in the board project. Unknown hardware is never
 * driven automatically.
 */
${sourceHooks.join("\n\n") || "DEVICE_WEAK int device_project_init(void) { return -1; }"}
`;
  const routeTable = routes
    .map(
      (route) =>
        `  { "${cString(route.method)}", "${cString(route.path)}", ${route.mapped ? "1" : "0"} },`,
    )
    .join("\n");
  const webfsInclude = target === "stm32cube-lwip"
    ? '#include "webfs_lwip.h"'
    : '#include "webfs_generated.h"';
  const adapter = `/* ${targetLabel} HTTP integration scaffold
 *
 * ${target === "stm32cube-lwip" ? "1. Call webfs_lwip_start() after MX_LWIP_Init(); lwIP serves generated fsdata.c." : "1. Register /api routes before the static WebFS fallback."}
 * 2. Bound request bodies to 512 bytes.
 * ${target === "stm32cube-lwip" ? "3. Call webfs_lwip_poll() from the bare-metal loop when board polling is used." : "3. Call webfs_find(path) for static assets."}
 * 4. Wire the generated device_* hooks to the selected board drivers.
 *
 * ${
   target === "stm32cube-lwip"
     ? "CubeMX must generate GPIO, timers, ADC and lwIP. Bind these hooks from the tcpip thread or your chosen HTTP server callback."
     : target === "esp-idf"
       ? "Register handlers with esp_http_server, then register the wildcard WebFS handler last."
       : "Implement the HTTP transport and GPIO/ADC/PWM HAL for your RTOS or bare-metal platform."
 }
 */
#include "device_portable_hal.h"
${webfsInclude}

typedef struct {
  const char *method;
  const char *path;
  int has_hardware_mapping;
} device_route_descriptor_t;

const device_route_descriptor_t device_routes[] = {
${routeTable}
};

const size_t device_route_count = sizeof(device_routes) / sizeof(device_routes[0]);
`;
  const manifest = JSON.stringify(
    {
      schemaVersion: 2,
      target,
      targetLabel,
      routes,
      capabilities,
      pins: config.pins,
      customChannels: config.customChannels,
    },
    null,
    2,
  );
  const readme = `# ${targetLabel} entegrasyonu

Bu çıktı taşınabilir WebFS dosyalarını, API sözleşmesini ve weak HAL bağlama
noktalarını üretir. Hedef kartın pinmux, clock, ADC/PWM timer ve ağ yığını proje
araçlarıyla yapılandırılmalıdır.

Bu profil "tam otomatik firmware" değildir; çünkü kart modeli, PHY/ağ sürücüsü,
RTOS ve üretici HAL sürümü bilinmeden güvenli başlangıç kodu üretilemez.
`;
  return [
    { name: "device_portable_hal.h", content: header },
    { name: "device_portable_hal.c", content: source },
    { name: "target_http_adapter.c", content: adapter },
    { name: "target_api_contract.json", content: manifest },
    { name: "TARGET_README.md", content: readme },
  ];
}

export function generatePortableFirmwareFiles(
  target: Exclude<FirmwareTarget, "arduino-esp32">,
  config: FirmwareConfig,
  discovered: DiscoveredEndpoint[],
  webfsPrefix: string,
): FirmwareGeneratedFile[] {
  if (target === "arduino-mega-w5500" || target === "stm32duino-w5500") {
    const content = arduinoEthernetFirmware(target, config, discovered, webfsPrefix);
    return [
      {
        name:
          target === "arduino-mega-w5500"
            ? "firmware_arduino_mega_w5500.ino"
            : "firmware_stm32duino_w5500.ino",
        content,
      },
    ];
  }
  return portableHalFiles(target, config, discovered);
}
