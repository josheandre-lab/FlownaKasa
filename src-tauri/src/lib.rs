mod commands;
mod db;
mod error;
mod models;
mod repository;
mod service;

#[cfg(test)]
mod tests;

use commands::AppState;
use db::Database;
use service::PosService;
use tauri::{AppHandle, Manager};

const MIN_SPLASH_DURATION: std::time::Duration = std::time::Duration::from_secs(4);

#[cfg(all(windows, not(debug_assertions)))]
use tauri_plugin_updater::UpdaterExt;

#[cfg(all(windows, not(debug_assertions)))]
use serde::{Deserialize, Serialize};

#[cfg(all(windows, not(debug_assertions)))]
use sha2::{Digest, Sha256};

#[cfg(all(windows, not(debug_assertions)))]
use std::{
    fs,
    path::{Path, PathBuf},
};

fn reveal_main_window(app: &AppHandle) {
    if let Some(splash) = app.get_webview_window("splashscreen") {
        let _ = splash.close();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.maximize();
        let _ = main.show();
        let _ = main.set_focus();
    }
}

fn reveal_main_window_after_minimum_delay(app: AppHandle, started_at: std::time::Instant) {
    std::thread::spawn(move || {
        let elapsed = started_at.elapsed();
        if elapsed < MIN_SPLASH_DURATION {
            std::thread::sleep(MIN_SPLASH_DURATION - elapsed);
        }
        reveal_main_window(&app);
    });
}

#[cfg(all(windows, not(debug_assertions)))]
#[derive(Debug, Deserialize, Serialize)]
#[cfg(all(windows, not(debug_assertions)))]
#[serde(rename_all = "camelCase")]
struct PendingUpdate {
    version: String,
    sha256: String,
}

#[cfg(all(windows, not(debug_assertions)))]
fn pending_update_paths(data_directory: &Path) -> (PathBuf, PathBuf) {
    (
        data_directory.join("pending-update.bin"),
        data_directory.join("pending-update.json"),
    )
}

#[cfg(all(windows, not(debug_assertions)))]
fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(all(windows, not(debug_assertions)))]
async fn update_in_background(
    app: AppHandle,
    data_directory: PathBuf,
    apply_pending: bool,
    splash_started_at: std::time::Instant,
) {
    let result: tauri_plugin_updater::Result<()> = async {
        let updater = app
            .updater_builder()
            .timeout(std::time::Duration::from_secs(15))
            .build()?;

        let (package_path, metadata_path) = pending_update_paths(&data_directory);
        if let Some(update) = updater.check().await? {
            if apply_pending {
                let metadata = fs::read(&metadata_path)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<PendingUpdate>(&bytes).ok());
                let bytes = fs::read(&package_path).ok();
                if let (Some(metadata), Some(bytes)) = (metadata, bytes) {
                    if metadata.version == update.version && metadata.sha256 == sha256_hex(&bytes) {
                        update.install(bytes)?;
                    }
                }
                let _ = fs::remove_file(&package_path);
                let _ = fs::remove_file(&metadata_path);
            }

            let bytes = update.download(|_, _| {}, || {}).await?;
            let pending = PendingUpdate {
                version: update.version.clone(),
                sha256: sha256_hex(&bytes),
            };
            let package_temp = package_path.with_extension("bin.tmp");
            let metadata_temp = metadata_path.with_extension("json.tmp");
            fs::write(&package_temp, bytes)?;
            fs::write(&metadata_temp, serde_json::to_vec(&pending)?)?;
            fs::rename(package_temp, package_path)?;
            fs::rename(metadata_temp, metadata_path)?;
        } else {
            let _ = fs::remove_file(package_path);
            let _ = fs::remove_file(metadata_path);
        }
        Ok(())
    }
    .await;

    if let Err(error) = result {
        eprintln!("silent update check failed: {error}");
    }
    if apply_pending {
        reveal_main_window_after_minimum_delay(app, splash_started_at);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let splash_started_at = std::time::Instant::now();
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .setup(move |app| {
            let data_directory = app.path().app_local_data_dir()?;
            let database = Database::open(data_directory.join("flowna-kasa.sqlite3"))?;
            app.manage(AppState::new(PosService::new(database)));

            let handle = app.handle().clone();
            #[cfg(all(windows, not(debug_assertions)))]
            {
                let (package_path, metadata_path) = pending_update_paths(&data_directory);
                let apply_pending = package_path.is_file() && metadata_path.is_file();
                if !apply_pending {
                    reveal_main_window_after_minimum_delay(handle.clone(), splash_started_at);
                }
                tauri::async_runtime::spawn(update_in_background(
                    handle,
                    data_directory,
                    apply_pending,
                    splash_started_at,
                ));
            }
            #[cfg(any(not(windows), debug_assertions))]
            reveal_main_window_after_minimum_delay(handle, splash_started_at);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_dashboard_summary,
            commands::list_products,
            commands::list_sales,
            commands::create_product,
            commands::update_product_price,
            commands::record_stock_movement,
            commands::complete_sale,
        ])
        .run(tauri::generate_context!())
        .expect("FlownaKasa başlatılamadı");
}
