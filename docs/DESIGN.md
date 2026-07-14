# FlownaKasa tasarım sistemi

Ana referans: [`design/pos-primary-screen.png`](design/pos-primary-screen.png)

## Görsel yön

- Ana yüzey gerçek beyaz (`#ffffff`), uygulama zemini soğuk açık gri (`#f4f6f8`).
- Sol gezinme lacivert (`#06294b`), seçili öğe mavi (`#0b63b6`).
- Birincil işlem zümrüt yeşili (`#078b54`); kritik stok yalnız amber ile belirtilir.
- Ana çalışma alanı tablo temellidir. Gereksiz kart ızgaraları, gradyan ve cam efekti kullanılmaz.
- Dokunmatik hedefler en az 44 px, kritik kasa işlemleri 52–64 px yüksekliğindedir.
- Rakamlar ve toplam tutar yüksek kontrastlı, tabular numerals ile gösterilir.

## Tipografi ve ölçüler

- UI yazı tipi: `Inter`, `Segoe UI`, sistem sans-serif yedeği.
- Gövde 14–16 px; tablo başlığı 13 px / 650; sayfa başlığı 24 px / 720.
- Toplam tutar 38–42 px / 760.
- Köşe yarıçapı küçük kontrollerde 8 px, ana panellerde 12 px; her yüzey kartlaştırılmaz.
- Ana boşluk ölçeği: 4, 8, 12, 16, 20, 24, 32 px.

## Birincil ekran envanteri

- Sol menü: Satış, Ürünler, Stok, Etiketler, Raporlar, Ayarlar.
- Üst durum: Kasa 1, çevrimdışı hazır, kasiyer adı ve yerel saat.
- Büyük barkod/ürün arama alanı her zaman hızlı odaklanabilir.
- Sepet tablosu: ürün, adet, birim fiyat, toplam ve satır silme.
- Sağ ödeme özeti: ara toplam, indirim, genel toplam, nakit/kart kayıt türü.
- Kritik stok uyarı şeridi ve alt hızlı ürünler.

`Kart`, yalnız ödeme kayıt türüdür; fiziksel POS cihazı veya banka entegrasyonu değildir.

Tanımlı bir ürünün stoğu yetersizse satış engellenmez. Sepet satırı amber uyarı
gösterir; satış transaction'ı stok defterine düşümü yazar ve bakiye negatif olabilir.
Tanımsız barkod ise fiyatı bilinmediğinden önce hızlı ürün tanımlama akışına gider.
