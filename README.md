# WebFS Studio

WebFS Studio; HTML, CSS, JavaScript, görsel ve diğer web varlıklarını gömülü
sistemlerde kullanılabilecek C byte dizilerine dönüştüren tarayıcı tabanlı bir
üretim aracıdır.

## İlk sürümde neler var?

- Dosya veya web klasörü yükleme ve sürükle-bırak
- UTF-8 ve binary-safe hexadecimal dönüşüm
- Generic C, Arduino/ESP32 `PROGMEM` ve ESP-IDF hedefleri
- Yol, MIME tipi, byte uzunluğu ve arama fonksiyonunu içeren manifest
- Hazır LED aç/kapat ve buton sayacı web arayüzü
- C/H kod önizlemesi, kopyalama ve ZIP paket indirme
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

LED/buton demo arayüzü aşağıdaki firmware sözleşmesini bekler:

```text
GET  /api/status
PUT  /api/led
POST /api/button/reset
```

Fiziksel buton kesmesi ve GPIO kontrolü firmware tarafında uygulanır. WebFS
Studio yalnızca cihazın sunacağı web varlıklarını ve bunların C manifestini
üretir.
