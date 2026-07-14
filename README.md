# FlownaKasa

Windows için çevrimdışı barkodlu satış ve stok takip uygulaması.

## Hazır özellikler

- USB barkod okuyucu ve manuel barkod girişi
- Sepette elle miktar girişi; kg/litre için üç ondalık basamak
- Nakit ve kart ödeme türü kaydı (fiziksel POS cihazı bağlantısı yok)
- Stok yetersizken satışı sürdürme ve negatif stok kaydı
- Ürün, fiyat, kritik stok ve append-only stok hareketleri
- EAN-13 etiket oluşturma ve Windows yazdırma penceresi
- SQLite yerel veritabanı ve atomik satış/stok transaction'ı
- PNG FlownaKasa marka seti, splash ekranı ve masaüstü kısayolu
- GitHub Releases üzerinden sessiz, imzalı otomatik güncelleme altyapısı

## Tarayıcıda hemen çalıştırma

```powershell
npm.cmd install
npm.cmd run dev
```

Ardından `http://127.0.0.1:1420/` adresini açın. Tarayıcı ön izlemesi geçici örnek veri kullanır; gerçek masaüstü uygulaması SQLite kullanır.

## Windows masaüstü çalıştırma

Önce Rust stable-msvc ve Visual Studio Build Tools içindeki **Desktop development with C++** + Windows SDK kurulmalıdır. Ayrıntılar: [`docs/ENVIRONMENT.md`](docs/ENVIRONMENT.md).

```powershell
npm.cmd run tauri dev
```

Kurulum EXE'si:

```powershell
npm.cmd run tauri build -- --bundles nsis
```

Çıktı `src-tauri/target/release/bundle/nsis/` altında oluşur.

## Release ve otomatik güncelleme

Güvenli release adımları ve gerekli GitHub secrets: [`docs/RELEASE.md`](docs/RELEASE.md).
