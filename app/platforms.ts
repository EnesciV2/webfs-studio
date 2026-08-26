export type FirmwareTarget =
  | "arduino-esp32"
  | "arduino-mega-w5500"
  | "stm32duino-w5500"
  | "stm32cube-lwip"
  | "esp-idf"
  | "generic-hal";

export type PlatformFamily = "esp32" | "avr" | "stm32" | "generic";

export type PlatformNetwork =
  | "wifi"
  | "w5500-ethernet"
  | "lwip"
  | "esp-netif"
  | "hal-provided";

export type FirmwareSupport =
  | "source-generator"
  | "experimental-source"
  | "integration-scaffold"
  | "portable-scaffold";

export type WebfsStorage =
  | "esp32-progmem"
  | "avr-progmem"
  | "memory-mapped-flash"
  | "linker-section"
  | "rodata"
  | "hal-defined";

export type PlatformProfile = Readonly<{
  id: FirmwareTarget;
  label: string;
  family: PlatformFamily;
  framework: string;
  network: PlatformNetwork;
  firmwareSupport: FirmwareSupport;
  webfsStorage: WebfsStorage;
  maxPin: number | null;
  reservedPins: readonly number[];
  outputForbiddenPins: readonly number[];
  pwmPins: readonly number[];
  flashBudgetBytes: number | null;
  notes: readonly string[];
}>;

export const PLATFORM_PROFILES: Readonly<
  Record<FirmwareTarget, PlatformProfile>
> = {
  "arduino-esp32": {
    id: "arduino-esp32",
    label: "Arduino ESP32",
    family: "esp32",
    framework: "Arduino ESP32 Core 3.x",
    network: "wifi",
    firmwareSupport: "source-generator",
    webfsStorage: "esp32-progmem",
    maxPin: 39,
    reservedPins: [6, 7, 8, 9, 10, 11, 20, 24, 28, 29, 30, 31, 37, 38],
    outputForbiddenPins: [34, 35, 36, 37, 38, 39],
    pwmPins: [
      0, 1, 2, 3, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25,
      26, 27, 32, 33,
    ],
    flashBudgetBytes: 1_048_576,
    notes: [
      "Pin profili klasik ESP32-WROOM geliştirme kartını temel alır.",
      "GPIO 6-11 dahili flash içindir; GPIO 34-39 yalnız giriş yeteneğine sahiptir.",
      "Strapping, UART ve PSRAM pinleri seçilen ESP32 modülüne göre ayrıca denetlenmelidir.",
      "WebFS bütçesi bölüm tablosuna ve uygulama boyutuna bağlı konservatif bir tahmindir.",
    ],
  },
  "arduino-mega-w5500": {
    id: "arduino-mega-w5500",
    label: "Arduino Mega 2560 + W5500",
    family: "avr",
    framework: "Arduino AVR Core + Ethernet",
    network: "w5500-ethernet",
    firmwareSupport: "experimental-source",
    webfsStorage: "avr-progmem",
    maxPin: 69,
    reservedPins: [4, 10, 50, 51, 52, 53],
    outputForbiddenPins: [],
    pwmPins: [2, 3, 5, 6, 7, 8, 9, 11, 12, 13, 44, 45, 46],
    flashBudgetBytes: 49_152,
    notes: [
      "W5500 için varsayılan CS D10, SPI hattı D50-D53 olarak ayrılmıştır.",
      "D4, Ethernet Shield üzerindeki microSD seçme hattı için rezerve edilmiştir.",
      "PROGMEM verisi AVR üzerinde doğrudan RAM işaretçisi gibi okunamaz; üretici pgm_read_byte kullanmalıdır.",
      "WebFS için 48 KB ön kontrol sınırı, yakın PROGMEM adreslemesinin alt 64 KB koşuluna pay bırakır; son karar derleyici haritasıyla verilmelidir.",
      "256 KB flash ve 8 KB SRAM nedeniyle büyük web paketleri ve dinamik String kullanımı sınırlandırılmalıdır.",
    ],
  },
  "stm32duino-w5500": {
    id: "stm32duino-w5500",
    label: "STM32duino Nucleo + W5500",
    family: "stm32",
    framework: "STM32duino + Ethernet",
    network: "w5500-ethernet",
    firmwareSupport: "experimental-source",
    webfsStorage: "memory-mapped-flash",
    maxPin: 21,
    reservedPins: [10, 11, 12, 13],
    outputForbiddenPins: [],
    pwmPins: [3, 5, 6, 9],
    flashBudgetBytes: 196_608,
    notes: [
      "Sayısal pin sınırları Nucleo-64 Arduino başlık düzenini temel alan konservatif bir profildir.",
      "W5500, D10 seçme hattı ve D11-D13 SPI hattını kullanacak şekilde kabul edilmiştir.",
      "PWM ve pin eşlemeleri seçilen Nucleo varyantının PeripheralPins tablosuyla doğrulanmalıdır.",
      "Flash bütçesi 512 KB sınıfı Nucleo kartlar için tahmindir; daha küçük MCU'larda düşürülmelidir.",
    ],
  },
  "stm32cube-lwip": {
    id: "stm32cube-lwip",
    label: "STM32Cube + lwIP",
    family: "stm32",
    framework: "STM32Cube HAL",
    network: "lwip",
    firmwareSupport: "integration-scaffold",
    webfsStorage: "linker-section",
    maxPin: null,
    reservedPins: [],
    outputForbiddenPins: [],
    pwmPins: [],
    flashBudgetBytes: null,
    notes: [
      "Kart, MCU, linker bölümü, netif ve lwIP HTTP sunucusu mevcut CubeMX projesinden sağlanmalıdır.",
      "STM32Cube GPIO'ları tek bir sayısal aralık yerine port ve pin çiftiyle tanımlandığından otomatik pin doğrulaması kapalıdır.",
      "Çıktı, lwIP-native fsdata.c, SSI/CGI kayıtları, lwipopts ayarları ve kart/HAL hook'ları üretir; ağ yaşam döngüsü mevcut CubeMX projesiyle birleştirilir.",
    ],
  },
  "esp-idf": {
    id: "esp-idf",
    label: "ESP-IDF",
    family: "esp32",
    framework: "ESP-IDF",
    network: "esp-netif",
    firmwareSupport: "integration-scaffold",
    webfsStorage: "rodata",
    maxPin: null,
    reservedPins: [],
    outputForbiddenPins: [],
    pwmPins: [],
    flashBudgetBytes: null,
    notes: [
      "GPIO ve çevrebirim sınırları seçilen ESP32 SoC ile kart tanımından alınmalıdır.",
      "Çıktı esp_http_server kayıtlarını ve bileşen iskeletini üretir; Wi-Fi ve esp_netif yaşam döngüsü uygulamaya aittir.",
      "WebFS kapasitesi seçilen partition table içindeki uygulama bölümüne göre hesaplanmalıdır.",
    ],
  },
  "generic-hal": {
    id: "generic-hal",
    label: "Generic C/HAL",
    family: "generic",
    framework: "C11 + kullanıcı HAL'i",
    network: "hal-provided",
    firmwareSupport: "portable-scaffold",
    webfsStorage: "hal-defined",
    maxPin: null,
    reservedPins: [],
    outputForbiddenPins: [],
    pwmPins: [],
    flashBudgetBytes: null,
    notes: [
      "Taşınabilir C WebFS tabloları üretilir; GPIO, PWM, sensör, zaman ve HTTP işlemleri HAL callback'lerine bırakılır.",
      "Pin sınırları, bellek yerleşimi ve flash erişim kuralları hedef projede tanımlanmalıdır.",
    ],
  },
};

export function getPlatformProfile(target: FirmwareTarget): PlatformProfile {
  return PLATFORM_PROFILES[target];
}
