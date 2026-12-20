use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{AppHandle, Emitter, Manager, State};

/// Estado do download de atualização (cancelamento pela interface).
struct DownloadState(Arc<AtomicBool>);

/// Baixa o instalador da nova versão para a pasta de downloads,
/// emitindo o evento "update-download-progress" com
/// { downloaded, total, percent }. Devolve o caminho do arquivo.
/// A instalação só acontece depois, em `open_update`, com a
/// confirmação da pessoa na interface e no sistema.
#[tauri::command]
async fn download_update(
    app: AppHandle,
    state: State<'_, DownloadState>,
    url: String,
    file_name: String,
) -> Result<String, String> {
    let cancelled = state.0.clone();
    cancelled.store(false, Ordering::SeqCst);
    let safe_name = Path::new(&file_name)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "Scriptor-atualizacao".to_string());
    let dir = app
        .path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    let target: PathBuf = dir.join(&safe_name);
    let partial: PathBuf = dir.join(format!("{safe_name}.part"));

    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let client = reqwest::blocking::Client::builder()
            .user_agent("Scriptor-Desktop")
            .build()
            .map_err(|e| e.to_string())?;
        let mut response = client
            .get(&url)
            .send()
            .and_then(|r| r.error_for_status())
            .map_err(|e| format!("Falha no download da atualização: {e}"))?;
        let total = response.content_length().unwrap_or(0);
        let mut file = std::fs::File::create(&partial)
            .map_err(|e| format!("Não foi possível salvar o download: {e}"))?;
        let mut downloaded: u64 = 0;
        let mut last_notified: u64 = 0;
        let mut buffer = [0u8; 64 * 1024];
        loop {
            if cancelled.load(Ordering::SeqCst) {
                drop(file);
                let _ = std::fs::remove_file(&partial);
                return Err("CANCELLED".to_string());
            }
            let read = response
                .read(&mut buffer)
                .map_err(|e| format!("Falha no download da atualização: {e}"))?;
            if read == 0 {
                break;
            }
            file.write_all(&buffer[..read])
                .map_err(|e| format!("Não foi possível salvar o download: {e}"))?;
            downloaded += read as u64;
            if downloaded - last_notified >= 128 * 1024 || downloaded == total {
                last_notified = downloaded;
                let percent = if total > 0 {
                    ((downloaded * 100) / total).min(100) as i64
                } else {
                    -1
                };
                let _ = app.emit(
                    "update-download-progress",
                    serde_json::json!({
                        "downloaded": downloaded,
                        "total": total,
                        "percent": percent,
                    }),
                );
            }
        }
        drop(file);
        if target.exists() {
            let _ = std::fs::remove_file(&target);
        }
        std::fs::rename(&partial, &target)
            .map_err(|e| format!("Não foi possível concluir o download: {e}"))?;
        Ok(target.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_update_download(state: State<'_, DownloadState>) {
    state.0.store(true, Ordering::SeqCst);
}

/// Abre o instalador baixado para a pessoa confirmar a instalação:
/// Windows executa o instalador, macOS monta o DMG (arrastar para
/// Aplicativos), Linux abre o AppImage novo ou o instalador .deb.
#[tauri::command]
fn open_update(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("Arquivo de atualização não encontrado. Baixe novamente.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        if path.to_lowercase().ends_with(".appimage") {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755));
            std::process::Command::new(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
        } else {
            std::process::Command::new("xdg-open")
                .arg(&path)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(DownloadState(Arc::new(AtomicBool::new(false))))
        .invoke_handler(tauri::generate_handler![
            download_update,
            cancel_update_download,
            open_update
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Scriptor");
}
