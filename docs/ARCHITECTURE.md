# FlownaKasa — İlk Aşama Mimari Kararları

Bu belge, tek Windows bilgisayarda çevrimdışı çalışacak FlownaKasa'nın ilk aşama mimarisini ve değişmez veri kurallarını tanımlar. Amaç, React arayüzünü veritabanından ve Windows'a özgü cihaz ayrıntılarından ayırırken satış ile stok kayıtlarını atomik ve denetlenebilir tutmaktır.

## 1. Kapsam ve çalışma modeli

- İlk sürüm **tek bilgisayar / tek yerel veritabanı** modelidir.
- Satış, ürün, stok ve raporlama için internet bağlantısı gerekmez.
- SQLite dosyası Tauri'nin uygulamaya özel yerel veri dizininde (`appLocalDataDir`) tutulur; kaynak kod, kurulum veya çalıştırılabilir dosya dizinine yazılmaz.
- Aynı SQLite dosyası ağ paylaşımı üzerinden birden fazla kasaya açılmaz. Çoklu kasa, ayrı bir sunucu/API ve senkronizasyon tasarımı gerektirir.
- Ağ, bulut yedekleme, merkezi yönetim ve güncelleme ileride eklenebilecek adaptörlerdir; çekirdek satış akışının önkoşulu değildir.

## 2. Katmanlar ve bağımlılık yönü

```text
React + TypeScript
  └─ typed invoke istemcisi
       └─ Tauri Rust commands
            └─ uygulama servisleri / iş kuralları
                 └─ repository + transaction sınırı
                      └─ rusqlite (bundled SQLite)
                           └─ appLocalDataDir/flowna-kasa.sqlite3
```

Bağımlılıklar yalnızca aşağı doğru ilerler:

1. **React** ekran durumu, kullanıcı etkileşimi ve sunumdan sorumludur.
2. **Typed invoke istemcisi**, React modellerini serileştirilebilir komut istek/yanıtlarına çevirir. Arayüzde SQL metni veya dosya yolu bulunmaz.
3. **Rust commands**, Tauri IPC sınırıdır. Girdiyi doğrular, uygulama servisini çağırır ve öngörülebilir hata kodları döndürür.
4. **Uygulama servisleri**, satış tamamlama, stok girişi, düzeltme ve ürün güncelleme gibi kullanım senaryolarının kurallarını uygular.
5. **Repository**, SQL ve migration ayrıntılarını kapsüller. Transaction açma/commit/rollback sorumluluğu bu sınırdadır.
6. **rusqlite**, `bundled` özelliğiyle uygulamanın kendi SQLite sürümünü derler; hedef bilgisayardaki ayrı bir SQLite kurulumuna güvenilmez.

Frontend'e genel amaçlı `execute_sql` komutu veya `sql:allow-execute` yetkisi verilmeyecektir. Her yazma işlemi, adı ve girdisi belirli bir Rust kullanım senaryosu üzerinden yapılır. Böylece UI hatası ya da değiştirilmiş bir frontend, stok hareketi oluşturmadan stok değiştiremez.

## 3. Veritabanı yaşam döngüsü

Uygulama açılışında Rust katmanı:

1. `appLocalDataDir` yolunu çözer ve uygulama veri dizinini oluşturur.
2. SQLite bağlantısını açar.
3. Her bağlantı için en az `PRAGMA foreign_keys = ON` ayarını yapar.
4. Sürüm numaralı, sıralı migration'ları transaction içinde uygular.
5. Gerekli çalışma ayarlarını (`journal_mode`, bekleme süresi gibi) doğrular.
6. Sağlık kontrolünde şema sürümünü, son yedeği ve gerektiğinde `quick_check` sonucunu raporlar.

SQLite erişimi senkron/bloklayıcı olduğundan, veritabanı işi Tauri ana UI thread'inde çalıştırılmaz. Komutlar ayrı bir blocking worker üzerinde çalışır ve yazma erişimi uygulama içinde seri hâle getirilir. Bir bağlantı kilidi `await` noktası boyunca elde tutulmaz.

## 4. Sayısal ve kimlik veri kuralları

### Para

- Bütün parasal değerler `i64`/SQLite `INTEGER` olarak **kuruş** cinsinden saklanır.
- `39,90 TL`, veritabanında `3990` olur.
- JavaScript `number` ile ondalıklı para hesabı yapılmaz. UI yalnızca integer kuruşu biçimlendirir; toplam ve indirim doğrulaması Rust tarafında yeniden hesaplanır.
- Toplamlar istemciden otorite olarak kabul edilmez. Satış toplamı, Rust servisinde satır snapshot'larından hesaplanır.

### Miktar

- Stok ve satış miktarı `i64`/SQLite `INTEGER` olarak **milli birim** cinsinden saklanır.
- `1 adet = 1000`, `1,250 kg = 1250` milli birimdir.
- Parçalı satılamayan ürünlerde miktarın `1000` katı olması iş kuralıyla doğrulanır.
- Sıfır veya negatif **satış satırı miktarı** reddedilir; satılan miktar daima pozitiftir.
- Tanımlı bir ürünün mevcut stoğu satış miktarından az olabilir. Satış stok defterine negatif delta yazar ve ürün bakiyesi eksiye düşebilir.

### Barkod

- Barkod daima `TEXT` olarak tutulur; baştaki sıfırlar ve uzun kodlar korunur.
- Aktif ürünler arasında barkod benzersizdir. Barkodun kullanıcıya gösterilen biçimi ile arama için uygulanan güvenli normalizasyon açıkça ayrılır; bilimsel gösterime veya sayıya dönüştürme yapılmaz.
- Terazi barkodu çözümleme ileride ayrı bir parser/adaptör olacaktır; ham barkod da kayıtta korunur.

### Oranlar ve tarihler

- KDV gibi oranlar float yerine integer baz puanla tutulur (`%20 = 2000` baz puan).
- Kalıcı zaman damgaları UTC olarak üretilir; yerel saat dilimi yalnızca gösterimde uygulanır.
- İstemci tekrarlarını ayırt eden `operation_id`/idempotency anahtarları `TEXT UNIQUE` olarak saklanır.

## 5. Stok defteri otoritesi ve hızlı stok önbelleği

`stok_hareketleri` append-only stok defteridir ve stok geçmişinin **otoritatif kaynağıdır**. Kaydedilmiş hareket güncellenmez veya silinmez; hata, ters işaretli ve önceki kayda referans veren telafi hareketiyle düzeltilir.

`urunler.stok_miktari_milli`, ekran ve satış doğrulaması için kullanılan bir **türetilmiş önbellek/projeksiyondur**. Bu alan:

- ürün düzenleme komutundan doğrudan değiştirilemez;
- hareket ekleme ile aynı transaction içinde hareket miktarı kadar güncellenir;
- gerektiğinde hareket defterinin toplamından yeniden üretilebilir;
- sağlık kontrolünde defter toplamıyla karşılaştırılabilir.

Başlangıç stoğu da ürün satırına doğrudan yazılmaz; `OPENING_BALANCE` türünde stok hareketi oluşturur. Satış, alış, iade, sayım farkı, fire ve manuel düzeltme farklı hareket türleridir. Her hareket en az ürün, milli miktar, tür, zaman, kullanıcı, açıklama ve kaynak belge/satış kimliği taşır.

Negatif stok bilinçli bir iş kuralıdır: tanımlı barkod ve fiyat varsa satış yetersiz
stok nedeniyle engellenmez. Önbellek atomik delta ile negatife düşebilir; hareket
kaydındaki önceki ve sonraki bakiyeler de eksi değerleri kabul eder. Kritik stok
sorgusu negatif bakiyeleri doğal olarak kapsar. Tanımsız barkod ise fiyat ve ürün
kimliği olmadığı için önce hızlı ürün tanımlama akışına gider.

## 6. Transaction ve idempotency

Stok değiştiren yazma senaryoları `BEGIN IMMEDIATE` ile başlatılır. Böylece yazma kilidi transaction'ın başında alınır; kilitlenme, satışın yarısında değil erken ve yönetilebilir biçimde görülür.

Bir satış tamamlama transaction'ı asgari olarak şu adımların tamamını kapsar:

1. `operation_id` daha önce işlendi mi kontrol et.
2. Aktif ürünleri ve hızlı stok önbelleğini doğrula.
3. Fiyatları, vergiyi, indirimleri ve toplamı Rust tarafında hesapla.
4. Satış başlığını oluştur.
5. Değişmez satış kalemi snapshot'larını oluştur.
6. Ödeme kayıt türlerini oluştur.
7. Her ürün için stok hareketini ekle.
8. Aynı delta ile stok önbelleğini güncelle.
9. Denetim kaydını ekle.
10. `operation_id` sonucunu kalıcılaştır ve commit et.

Herhangi bir adım başarısız olursa transaction bütünüyle rollback olur. “Satış var ama stok düşmedi” veya “stok düştü ama satış yok” durumu kabul edilmez.

Ödeme düğmesi ilk tıklamada UI'da kilitlense bile bu yalnızca kullanıcı deneyimi önlemidir. Asıl çift kayıt koruması, frontend'in her denemede gönderdiği değişmez `operation_id` ve veritabanındaki benzersiz kısıttır. Aynı anahtar yeniden gelirse servis yeni satış oluşturmaz; önceki başarılı sonucu döndürür veya önceki denemenin durumunu bildirir.

SQLite aynı anda yalnızca bir yazara izin verdiği için kısa transaction'lar kullanılacaktır. Yazdırma, dosya seçme, ağ isteği veya kullanıcıdan yanıt bekleme transaction içinde yapılmaz.

## 7. Geçmiş kayıt snapshot'ları

Geçmiş raporlar güncel ürün kartına bağlı olmamalıdır. `satis_kalemleri` en az şu satış anı değerlerinin snapshot'ını saklar:

- barkod;
- ürün adı;
- birim satış fiyatı (kuruş);
- miktar (milli birim);
- KDV oranı ve hesaplanan KDV;
- uygulanan indirim;
- satış anındaki maliyet;
- satır toplamı.

Ürün adı, barkodu, fiyatı, KDV'si veya maliyeti sonradan değişse de tamamlanmış satış değişmez. İade, orijinal satış kalemine referans verir ve satılmış/iade edilmiş miktardan fazlasına izin vermez. Ürünler fiziksel olarak silinmez; `aktif = false` ile pasifleştirilir.

Fiş yeniden yazdırma da güncel ürün kartından değil, tamamlanmış satış snapshot'ından üretilir.

## 8. WAL ve yerel çalışma sınırı

Yerel veritabanında `journal_mode = WAL` kullanılabilir. Bu, rapor okuması ile kısa satış yazmalarının aynı makinede daha az birbirini engellemesini sağlar. Aşağıdaki sınırlar değişmezdir:

- WAL yalnızca aynı makinedeki yerel dosya için kullanılır.
- Veritabanı veya WAL dosyaları ağ sürücüsü/SMB paylaşımında çalıştırılmaz.
- `-wal` ve `-shm` dosyaları uygulama çalışırken veritabanının bir parçası kabul edilir.
- Uygulama `busy_timeout` ve kullanıcıya anlaşılır “veritabanı meşgul” hatası kullanır; sınırsız tekrar döngüsü kurmaz.
- WAL checkpoint ve yedekleme davranışı otomatik testlerle doğrulanmadan ham dosya kopyası “yedek” sayılmaz.

## 9. Çevrimdışı çalışma

Satış için gerekli ürün, fiyat, stok, kullanıcı/rol ve ayarlar yerel veritabanındadır. İnternet kesildiğinde:

- barkod okutma ve ürün arama;
- satış tamamlama;
- nakit/kart kayıt türü seçme;
- stok düşümü;
- yerel raporlar;
- fiş/etiket önizlemesi

çalışmaya devam eder.

Gelecekte bulut senkronizasyonu eklenirse yerel transaction tamamlandıktan sonra ayrı bir outbox kuyruğuna olay yazar. Uzak servis yanıtı yerel satış transaction'ını açık tutmaz ve satışın tamamlanması için zorunlu olmaz.

## 10. Ödeme ve fiziksel POS/ÖKC kapsam sınırı

> **Önemli:** İlk aşamada fiziksel banka POS terminali, yazarkasa, yeni nesil ödeme kaydedici cihaz (YN ÖKC), mali mühür, GİB servisi veya e-belge entegrasyonu **kapsam dışıdır**.

`CARD` / `KART` değeri yalnızca kasiyerin seçtiği **yerel ödeme kayıt türüdür**. Bu seçim:

- banka terminaline tutar göndermez;
- karttan provizyon/çekim yapmaz;
- bankadan başarı veya ret cevabı almaz;
- terminal slip'i üretmez;
- mutabakat veya gün sonu yapmaz;
- mali fiş oluşturmaz ve mevzuata uygunluk iddiası taşımaz.

Kasiyer, harici terminalde işlemi ayrı olarak tamamladıktan sonra uygulamada `CARD` seçer. Gerçek cihaz entegrasyonu; marka/model, üretici SDK/protokolü, yetkili servis, sertifikasyon ve güncel mevzuat belirlendikten sonra ayrı bir adaptör/modül ve ayrı kabul testleriyle ele alınacaktır.

Uygulamanın ilk aşamada ürettiği çıktı yalnızca bilgi fişi/satış özeti olabilir; resmî mali belge olarak tanımlanmaz.

## 11. Yazdırma sınırı

Çekirdek katman yazıcı API'sine doğrudan bağımlı olmaz. Servisler yalnızca değişmez bir `PrintDocument`/`PrintJob` modeli üretir. Adaptörler bu modeli:

- ekranda önizlemeye;
- PDF veya HTML çıktısına;
- ileride Windows yazdırma sistemi ya da cihaz üreticisi sürücüsüne

aktarabilir.

İlk aşama; yazdırma sözleşmesini, fiş/etiket veri modelini ve önizlemeyi hazırlayabilir. Sessiz termal yazdırma, etiket kesme, çekmece açma ve yazıcı durum okuma; yazıcı modeli, sürücüsü, DPI, kâğıt/etiket ölçüsü ve bağlantı biçimi belirlenene kadar tamamlanmış özellik sayılmaz.

Satış önce veritabanında commit edilir, ardından yazdırma denenir. Yazdırma hatası tamamlanmış satışı rollback etmez. Başarısız deneme ayrıca kaydedilir ve aynı satış snapshot'ından güvenli yeniden yazdırma yapılabilir.

Tauri'nin resmî eklenti kataloğunda genel amaçlı bir masaüstü yazdırma eklentisi bulunmadığından, fiziksel yazdırma adaptörü ayrıca tasarlanıp hedef Windows/yazıcı kombinasyonunda test edilecektir.

## 12. Yedekleme ve geri yükleme sınırı

Yedekleme Rust servisinin sorumluluğudur; React veritabanı dosyasını doğrudan kopyalamaz. Çalışan veritabanı için SQLite Online Backup API veya tutarlı bir snapshot yöntemi kullanılır. Sadece açık `.sqlite3` dosyasını kopyalamak, özellikle WAL etkinken, geçerli yedek garantisi vermez.

İlk aşama sınırı:

- manuel yerel yedek oluşturma sözleşmesi;
- yedek zamanı, şema sürümü, boyut ve checksum metadatası;
- yedeği geçici konumda açıp `integrity_check` ile doğrulama;
- geri yüklemeden önce mevcut veritabanının güvenlik kopyasını alma;
- aktif satış/transaction varken geri yüklemeyi reddetme;
- geri yükleme sonrası migration ve bütünlük kontrolü

olarak belirlenir.

Aynı fiziksel diskteki yedek disk arızasına karşı koruma sağlamaz. USB, ağ hedefi veya bulut kopyası ileriki adaptörlerdir. Yedek şifreleme, otomatik zamanlama ve uzak kopyanın başarı takibi ayrıca tasarlanmadıkça var kabul edilmez.

## 13. Değişmez kabul kriterleri

- React kaynaklarında SQL sorgusu bulunmaz.
- Para ve miktar için float kullanılmaz.
- Barkod sayısal tipe dönüştürülmez.
- Stok değişikliği, stok hareketi olmadan commit edilemez.
- Satış, kalem, ödeme, stok hareketi ve stok önbelleği tek transaction'dır.
- Tekrarlanan aynı `operation_id`, ikinci satış oluşturmaz.
- Geçmiş satış, güncel ürün kartı değişikliklerinden etkilenmez.
- Ürün fiziksel olarak silinmez.
- SQLite dosyası ağ paylaşımından çalıştırılmaz.
- Yazdırma başarısızlığı satış kaydını kaybettirmez.
- `CARD`, banka işlemi değil yalnızca yerel kayıt türüdür.
- Çıktılar ÖKC/mali fiş olarak sunulmaz.

## 14. Resmî ve birincil kaynaklar

- Tauri — [Calling Rust from the Frontend](https://v2.tauri.app/develop/calling-rust/)
- Tauri — [State Management](https://v2.tauri.app/develop/state-management/)
- Tauri — [Path API ve uygulama veri dizinleri](https://v2.tauri.app/reference/javascript/api/namespacepath/)
- Tauri — [Resmî eklenti çalışma alanı](https://github.com/tauri-apps/plugins-workspace)
- rusqlite — [Kaynak depo ve `bundled` SQLite açıklaması](https://github.com/rusqlite/rusqlite)
- rusqlite — [`Transaction` belgeleri](https://docs.rs/rusqlite/latest/rusqlite/struct.Transaction.html)
- SQLite — [Transaction kontrolü ve `BEGIN IMMEDIATE`](https://www.sqlite.org/lang_transaction.html)
- SQLite — [Write-Ahead Logging](https://www.sqlite.org/wal.html)
- SQLite — [Foreign key desteği ve `PRAGMA foreign_keys`](https://www.sqlite.org/foreignkeys.html)
- SQLite — [Veri tipleri](https://www.sqlite.org/datatype3.html)
- SQLite — [Online Backup API](https://www.sqlite.org/backup.html)
- SQLite — [`integrity_check` ve diğer PRAGMA'lar](https://www.sqlite.org/pragma.html#pragma_integrity_check)
- Microsoft WebView2 — [Yazdırma seçenekleri ve sınırları](https://learn.microsoft.com/en-us/microsoft-edge/webview2/how-to/print)
