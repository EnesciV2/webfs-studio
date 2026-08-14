# WebFS Studio

WebFS Studio; HTML, CSS, JavaScript, görsel ve diğer web varlıklarını gömülü
sistemlerde kullanılabilecek C byte dizilerine dönüştüren, seçilen donanım ve
API tanımından Arduino ESP32 firmware adaptörü üreten tarayıcı tabanlı bir araçtır.

## Neler var?

- Dosya veya web klasörü yükleme ve sürükle-bırak
- UTF-8 ve binary-safe hexadecimal dönüşüm
- Generic C, Arduino/ESP32 `PROGMEM` ve ESP-IDF hedefleri
- Yol, MIME tipi, byte uzunluğu ve arama fonksiyonunu içeren manifest
- LED, buton, güvenli PWM motor, LM35/DHT22/DS18B20, röle ve servo şablonları
- Pin çakışması, yalnız-giriş GPIO ve tekrarlanan API yolu doğrulaması
- HTML/JS içindeki sabit `fetch('/api/...')` çağrılarını bulup rota eşleştirme
- Bilinmeyen donanımlar için dijital/analog/PWM I/O veya weak sürücü hook'u
- C/H, Arduino `.ino`, API sözleşmesi, entegrasyon notu ve ZIP paket indirme
- Çakışan yolları güvenli şekilde yeniden adlandırma

Tüm dönüşüm tarayıcı içinde gerçekleşir; seçilen proje dosyaları bir sunucuya
gönderilmez.

## Yerel geliştirme

Node.js 22.13 veya daha yeni bir sürüm gerekir.

```bash
npm ci
npm run dev
npm run build
npm test
```

## Üretilen paket

- `webfs_generated.h`
- `webfs_generated.c`
- `ENTEGRASYON.md`
- `firmware_arduino_esp32.ino`
- `api_contract.json`
- `FIRMWARE_README.md`

LED/buton demo arayüzü aşağıdaki firmware sözleşmesini bekler:

```text
GET  /api/status
PUT  /api/led
POST /api/button/reset
```

Hazır şablonlarda GPIO, PWM, HTTP rotaları ve durum cevapları Arduino ESP32 Core
3.x için üretilir. Bir HTML dosyası sensör modelini, motor sürücüsünü veya
kablolamayı güvenli biçimde bildiremez; bunlar arayüzden seçilmelidir. Hazır
listede olmayan aygıtlar için sistem API ve weak hook üretir, aygıta özgü sürücü
fonksiyonu kullanıcı tarafından tamamlanır.

> Çıktıdaki “HEX”, C içindeki hexadecimal byte dizisidir; Intel HEX firmware
> dosyası değildir.
