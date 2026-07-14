# Geliştirme ortamı

Bu rapor 10 Temmuz 2026 tarihinde Windows üzerinde salt okunur olarak yapılan denetimi kaydeder. Denetim sırasında hiçbir program kurulmadı, sistem ayarı değiştirilmedi ve kullanıcı onayı olmadan herhangi bir sistem değişikliği yapılmadı.

## Mevcut durum

| Bileşen | Durum | Denetim sonucu |
| --- | --- | --- |
| İşletim sistemi | Hazır | Windows 11 Pro `10.0.26200` (Build 26200), 64 bit / AMD64 |
| Node.js | Hazır | `v26.4.0` — `C:\Program Files\nodejs\node.exe` |
| npm | Hazır | `11.17.0` — `C:\Program Files\nodejs\npm.cmd` |
| npx | Hazır | `11.17.0` — `C:\Program Files\nodejs\npx.cmd` |
| WebView2 Runtime | Hazır | `150.0.4078.48` — `C:\Program Files (x86)\Microsoft\EdgeWebView\Application` |
| Git | Eksik | `git` PATH içinde bulunamadı |
| Rust / rustup / Cargo | Eksik | `rustc`, `rustup` ve `cargo` PATH içinde bulunamadı |
| Visual Studio Build Tools / MSVC | Eksik | `vswhere`, `cl`, `link` ve `msbuild` bulunamadı |
| Windows SDK | Eksik | Windows Kits kayıt anahtarı ve SDK kitaplık dizini bulunamadı |
| Tauri CLI | Henüz yok | `cargo-tauri` ve `tauri` PATH içinde bulunamadı; proje bağımlılıkları kurulunca yerel CLI kullanılacak |
| CMake | Kurulu değil | Çekirdek Tauri kurulumu için zorunlu değildir; yalnızca seçilecek yerel bir bağımlılık isterse ayrıca değerlendirilmelidir |

Makinede “Visual Studio Tools for Applications” kayıtları bulunuyor. Bu bileşenler Visual Studio C++ Build Tools, MSVC derleyicisi veya Windows SDK yerine geçmez.

## PowerShell ve npm

Bu makinede PowerShell komutlarında `npm` ve `npx` yerine doğrudan `npm.cmd` ve `npx.cmd` kullanılmalıdır. Böylece PowerShell yürütme ilkesi nedeniyle `npm.ps1` veya `npx.ps1` betiklerinin engellenmesi önlenir.

Örnekler:

```powershell
npm.cmd install
npm.cmd run dev
npm.cmd run tauri -- dev
npm.cmd run tauri -- build
npx.cmd --version
```

Eski `npm install --global windows-build-tools` yaklaşımı kullanılmayacaktır. Güncel Windows derleme araçları Microsoft'un Visual Studio Installer uygulaması üzerinden kurulmalıdır.

## Eksik bileşenlerin resmî kurulum kaynakları

Kurulumlar ancak kullanıcı açıkça onay verdikten sonra yapılmalıdır.

1. [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) indirilir. Visual Studio Installer içinde **Desktop development with C++** iş yükü seçilir. Bu iş yükünde güncel MSVC x64/x86 derleme araçları ile bir Windows 10 veya Windows 11 SDK bileşeninin seçili olduğu doğrulanır.
2. [Rust kurulumu](https://www.rust-lang.org/tools/install) resmî `rustup` yöntemiyle yapılır. Windows için varsayılan MSVC hedefi `x86_64-pc-windows-msvc` olmalıdır. Alternatif resmî başlangıç adresi: [rustup.rs](https://rustup.rs/).
3. [Git for Windows](https://git-scm.com/download/win) kurulur ve kurulumda Git'in komut satırından erişilebilir olması seçilir.
4. Kurulumlar tamamlandıktan sonra tüm açık PowerShell/Codex terminalleri kapatılıp yeniden açılır; PATH değişiklikleri ancak yeni oturumda görünür olabilir.

Node.js, npm ve Microsoft Edge WebView2 Runtime zaten mevcut olduğundan bunlar için yeniden kurulum gerekmiyor. WebView2'nin resmî dağıtım sayfası gerektiğinde [Microsoft Edge WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) adresidir.

## Kurulum sonrası doğrulama

Yeni bir PowerShell penceresinde aşağıdaki komutlar çalıştırılmalıdır:

```powershell
node --version
npm.cmd --version
npx.cmd --version

git --version

rustup --version
rustc --version
cargo --version
rustup show active-toolchain
rustup target list --installed
```

Rust çıktısında `x86_64-pc-windows-msvc` hedefi görünmelidir. Visual Studio Build Tools ve MSVC kurulumu şu şekilde doğrulanabilir:

```powershell
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
& $vswhere -products * -requires Microsoft.VisualStudio.Workload.VCTools -property installationPath
& $vswhere -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath

Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots' |
  Select-Object KitsRoot10, KitsRoot11
Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\Lib" -Directory
```

Visual Studio Installer tarafından sağlanan **Developer PowerShell for VS** penceresinde derleyiciler ayrıca kontrol edilebilir:

```powershell
cl
link
```

WebView2 kurulumu mevcut olsa da yeniden doğrulamak gerekirse:

```powershell
Get-ItemProperty `
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}' |
  Select-Object name, pv
```

Tüm zorunlu kontroller başarılı olduktan sonra proje bağımlılıkları `npm.cmd install` ile kurulabilir ve Tauri geliştirme derlemesi `npm.cmd run tauri -- dev` ile doğrulanabilir.
