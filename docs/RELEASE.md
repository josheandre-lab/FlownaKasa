# FlownaKasa release ve otomatik güncelleme

Uygulama şu manifesti sessizce kontrol eder:

`https://github.com/josheandre-lab/FlownaKasa/releases/latest/download/latest.json`

GitHub deposu bu çalışma sırasında boştu. Kaynaklar depoya gönderildikten sonra iki Actions secret tanımlanmalıdır:

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

İmzalama özel anahtarı repoya veya ZIP'e eklenmez. Anahtar kaybolursa kurulu uygulamalara yeni güncelleme yayımlanamaz. Tauri güncelleme imzası zorunludur ve kapatılamaz.

Secrets hazır olduğunda `.github/workflows/release.yml` Windows NSIS kurulum EXE'sini, imzayı ve `latest.json` manifestini üretir. Workflow elle çalıştırılabilir veya `app-v*` etiketiyle tetiklenebilir.

Sürüm yayımlamadan önce `package.json`, `src-tauri/Cargo.toml` ve `src-tauri/tauri.conf.json` sürümleri aynı SemVer değerine yükseltilmelidir.

Otomatik güncelleme kullanıcı menüsünde görünmez. Release build ana ekranı geciktirmeden açar ve güncellemeyi arka planda kontrol eder. Yeni sürüm varsa imzalı paket doğrulanarak uygulamanın yerel veri dizinine hazırlanır. Kullanıcının bir sonraki uygulama açılışında paket sessiz NSIS kurulumu ile uygulanır ve yeni sürüm açılır. Ağ veya GitHub hatası satış ekranını engellemez. SQLite veritabanı kurulum dizininde değil `appLocalDataDir` altında tutulduğundan güncelleme sırasında korunur.

Dağıtılan NSIS kurulum paketi WebView2 offline installer içerir. Hedef bilgisayarda Node.js, Rust, Visual Studio Build Tools veya ayrı bir WebView2 kurulumu gerekmez.
