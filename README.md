# WebFS Studio

WebFS Studio; HTML, CSS, JavaScript, görsel ve diğer web varlıklarını gömülü
sistemlerde kullanılabilecek C byte dizilerine dönüştüren, seçilen kart ve ağ
profiline göre kaynak kod veya entegrasyon iskeleti oluşturan tarayıcı tabanlı
bir araçtır.

Üretilen gömülü kaynaklar tarayıcı içinde paketlenir; hedef kartın kendi
toolchain'iyle derlenip gerçek donanımda doğrulanmadıkça hazır veya tam firmware
olarak değerlendirilmemelidir.

## Neler var?

- Dosya, web klasörü veya yapıştırılan HTML kaynağını içe aktarma
- UTF-8 ve binary-safe hexadecimal C dizisi dönüşümü
- Altı kart/framework/ağ profili ve açık destek seviyesi
- Yol, MIME tipi, byte uzunluğu ve arama fonksiyonunu içeren WebFS manifesti
- LED, buton, PWM motor, sıcaklık sensörü, röle ve servo şablonları
- Hedefe özgü ayrılmış pin, yalnız-giriş, PWM ve flash bütçesi tanıları
- HTML/JS içindeki sabit `fetch('/api/...')` çağrılarını bulup rota eşleştirme
- Bilinmeyen donanımlar için dijital/analog/PWM I/O ve sürücü hook'ları
- C/H kaynakları, API sözleşmesi, hedef notları ve ZIP paket indirme
- Çakışan dosya yollarını güvenli biçimde yeniden adlandırma

Tüm dönüşüm tarayıcı içinde gerçekleşir; seçilen proje dosyaları bir sunucuya
gönderilmez.

## Hedefler ve destek seviyeleri

| Hedef | Ağ/framework | Sağlanan çıktı | Destek seviyesi |
| --- | --- | --- | --- |
| Arduino ESP32 | Arduino ESP32 Core 3.x, dahili Wi-Fi | Hedefe özgü `.ino` kaynak üretimi | Kaynak üretimi |
| Arduino Mega 2560 + W5500 | Arduino AVR Core, W5500 Ethernet | Hedefe özgü `.ino` kaynak üretimi | Deneysel kaynak |
| STM32duino Nucleo + W5500 | STM32duino, W5500 Ethernet | Hedefe özgü `.ino` kaynak üretimi | Deneysel kaynak |
| STM32Cube + lwIP | STM32Cube HAL ve proje tarafından sağlanan lwIP | Taşınabilir HAL ve HTTP adaptör iskeleti | Entegrasyon iskeleti |
| ESP-IDF | ESP-IDF ve proje tarafından sağlanan `esp_netif` yaşam döngüsü | Taşınabilir HAL ve HTTP adaptör iskeleti | Entegrasyon iskeleti |
| Generic C/HAL | C11 ve kullanıcı tarafından sağlanan ağ/HAL | Taşınabilir HAL iskeleti | Entegrasyon iskeleti |

Destek seviyelerinin anlamı:

- **Kaynak üretimi:** Hedefe özgü başlangıç kaynakları oluşturulur. Çıktının
  ilgili kart toolchain'iyle derlenmesi ve donanım üzerinde sınanması gerekir.
- **Deneysel kaynak:** Hedefe özgü kaynak oluşturulur ancak kart varyantı,
  kütüphane sürümü, pin eşlemesi ve bellek sınırları ayrıca doğrulanmalıdır.
- **Entegrasyon iskeleti:** WebFS tablosu, API sözleşmesi ve bağlama noktaları
  hazırlanır; pinmux, clock, ağ yaşam döngüsü ve üretici HAL uygulaması hedef
  projede tamamlanır.

## Üretilen paket

Her hedefte ortak olarak:

- `webfs_generated.h`
- `webfs_generated.c`
- `ENTEGRASYON.md`
- `api_contract.json`
- `FIRMWARE_README.md`

Kaynak üreten profillerden biri seçildiğinde:

- `firmware_arduino_esp32.ino`, veya
- `firmware_arduino_mega_w5500.ino`, veya
- `firmware_stm32duino_w5500.ino`

İskelet profillerinden biri seçildiğinde:

- `device_portable_hal.h`
- `device_portable_hal.c`
- `target_http_adapter.c`
- `target_api_contract.json`
- `TARGET_README.md`

LED/buton demo arayüzü aşağıdaki API sözleşmesini bekler:

```text
GET  /api/status
PUT  /api/led
POST /api/button/reset
```

Bir HTML dosyası sensör modelini, motor sürücüsünü, ağ donanımını veya
kablolamayı güvenli biçimde belirleyemez. Kart profili, pinler ve donanım
özellikleri arayüzden seçilmeli; üretilen uyarılar hedef kartın şeması ve
dokümantasyonuyla karşılaştırılmalıdır.

> Çıktıdaki “HEX”, C içindeki hexadecimal byte dizisidir; Intel HEX firmware
> dosyası değildir.

## Yerel geliştirme

Node.js 22.13 veya daha yeni bir sürüm gerekir.

```bash
npm ci
npm run dev
npm run build
npm test
```
