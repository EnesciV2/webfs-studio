# WebFS Studio

WebFS Studio; HTML, CSS, JavaScript, görsel ve diğer web varlıklarını gömülü
sistemlerde kullanılabilecek C byte dizilerine dönüştüren, algılanan kart ve ağ
profiline göre kaynak kod veya entegrasyon iskeleti oluşturan tarayıcı tabanlı
bir araçtır.

Üretilen gömülü kaynaklar tarayıcı içinde paketlenir; hedef kartın kendi
toolchain'iyle derlenip gerçek donanımda doğrulanmadıkça hazır veya tam firmware
olarak değerlendirilmemelidir.

## Neler var?

- Dosya, web klasörü veya yapıştırılan HTML kaynağını içe aktarma
- Eski STM32/lwIP `http/fs` klasörlerini, `.shtml`, SSI ve CGI yapılarını otomatik tanıma
- `fs/` web kökünü ayırıp `httpd.c`, `fs.c`, eski `fsdata.c` ve build araçlarını web paketinden çıkarma
- UTF-8 ve binary-safe hexadecimal C dizisi dönüşümü
- Kaynak/proje işaretlerinden otomatik hedef önerisi; kanıt yoksa güvenli Generic C/HAL geri dönüşü
- İsteğe bağlı “Kendim seçeyim” modu ile hedef profilini elle geçersiz kılma
- Altı kart/framework/ağ profili ve açık destek seviyesi
- Yol, MIME tipi, byte uzunluğu ve arama fonksiyonunu içeren WebFS manifesti
- LED, buton, PWM motor, sıcaklık sensörü, röle ve servo şablonları
- Hedefe özgü ayrılmış pin, yalnız-giriş, PWM ve flash bütçesi tanıları
- HTML/JS içindeki sabit `fetch('/api/...')` çağrılarını bulup rota eşleştirme
- Bilinmeyen donanımlar için dijital/analog/PWM I/O ve sürücü hook'ları
- C/H kaynakları, API sözleşmesi, hedef notları ve ZIP paket indirme
- lwIP için çok dosyalı `fsdata.c`, SSI/CGI kayıt kodu, `lwipopts` ayarları ve kart HAL portu üretimi
- “Klasör seç” ile projeyi bütünüyle yenileme; “Dosya ekle” ile aynı yoldaki varlığı bağlantıları bozmadan güncelleme

Tüm dönüşüm tarayıcı içinde gerçekleşir; seçilen proje dosyaları bir sunucuya
gönderilmez.

## Hedefler ve destek seviyeleri

| Hedef | Ağ/framework | Sağlanan çıktı | Destek seviyesi |
| --- | --- | --- | --- |
| Arduino ESP32 | Arduino ESP32 Core 3.x, dahili Wi-Fi | Hedefe özgü `.ino` kaynak üretimi | Kaynak üretimi |
| Arduino Mega 2560 + W5500 | Arduino AVR Core, W5500 Ethernet | Hedefe özgü `.ino` kaynak üretimi | Deneysel kaynak |
| STM32duino Nucleo + W5500 | STM32duino, W5500 Ethernet | Hedefe özgü `.ino` kaynak üretimi | Deneysel kaynak |
| STM32Cube + lwIP | STM32Cube HAL ve proje tarafından sağlanan lwIP | Native `fsdata.c`, SSI/CGI handler, kart portu ve REST/HAL iskeleti | Entegrasyon iskeleti |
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

STM32Cube + lwIP dışındaki hedeflerde ortak WebFS çıktıları:

- `webfs_generated.h`
- `webfs_generated.c`
- `ENTEGRASYON.md`

Kaynak üreten profillerden biri seçildiğinde:

- `firmware_arduino_esp32.ino`, veya
- `firmware_arduino_mega_w5500.ino`, veya
- `firmware_stm32duino_w5500.ino`
- `api_contract.json`
- `FIRMWARE_README.md`

İskelet profillerinden biri seçildiğinde bunlara ek olarak:

- `device_portable_hal.h`
- `device_portable_hal.c`
- `target_http_adapter.c`
- `target_api_contract.json`
- `TARGET_README.md`
- `api_contract.json`
- `FIRMWARE_README.md`

STM32Cube + lwIP hedefinde ortak `webfs_generated.*` yerine native paket üretilir:

- `fsdata.c`
- `webfs_lwip.c` / `webfs_lwip.h`
- `webfs_board.c` / `webfs_board.h`
- `lwipopts_webfs.h`
- `webfs_lwip_manifest.json`
- `STM32_LWIP_README.md`

Statik/REST bir proje STM32Cube + lwIP hedefiyle üretilirse native pakete taşınabilir
HAL/API iskeleti de eklenir. Eski SSI/CGI projesinde ise dinamik handler ve kart hook'ları
native paketin içinde olduğundan yalnız yukarıdaki sekiz lwIP dosyası oluşturulur.

## Eski STM32/lwIP klasörü kullanımı

`http/fs/index.shtml` ile birlikte `httpd.c`, `fs.c` ve eski `fsdata.c` içeren bir
klasör seçildiğinde uygulama yalnız gerçek web kökünü gömer. `.shtml` içindeki
`<!--#tag-->` ve `/*#tag*/` SSI alanları ile HTML veya sabit JavaScript içindeki
`.cgi?...` eylemleri bulunur, STM32Cube + lwIP hedefi
otomatik seçilir ve güncel dosyalardan yeni `fsdata.c` üretilir.

Kaynak içinde `NUCLEO-F756ZG`, PB0, PB7, PB14 ve PC13 eşlemesiyle birlikte beklenen
`count/green/blue/red` SSI etiketleri ve `/led.cgi?cmd=...` komut sözleşmesi açıkça
bulunuyorsa üç LED ile debounce uygulanmış buton sayacı için kart portu da oluşturulur.
Sözleşme eksikse veya kart farklıysa sistem GPIO tahmini yapmaz; güvenli
`webfs_board_*` hook'ları üretir.

lwIP'nin eski CGI tablosu yalnız GET sorgularını işler. `.cgi` adresine POST yapan bir
sayfa algılanırsa uygulama uyarı verir; o işlem hedef projede lwIP POST callback'iyle
tamamlanmalıdır.

Üretilen `fsdata.c`, lwIP `fs.c` tarafından `HTTPD_FSDATA_FILE` üzerinden içeri
alınır. Bu nedenle aynı dosya IDE içinde ayrıca C translation unit olarak
derlenmemelidir; paketteki `STM32_LWIP_README.md` doğru ekleme sırasını açıklar.

## Başlangıç REST demosu

Legacy SSI/CGI örneğinden bağımsız olan başlangıç LED/buton demosu aşağıdaki REST
API sözleşmesini bekler:

```text
GET  /api/status
PUT  /api/led
POST /api/button/reset
```

Bir HTML dosyası sensör modelini, motor sürücüsünü, ağ donanımını veya
kablolamayı güvenli biçimde belirleyemez. Uygulama açık proje işaretlerini
otomatik kullanır; yeterli kanıt yoksa GPIO tahmini yapmak yerine Generic C/HAL
profiline döner. Gerekirse “Kendim seçeyim” modu kullanılmalı; pinler ve donanım
özellikleri hedef kartın şeması ve dokümantasyonuyla karşılaştırılmalıdır.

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
