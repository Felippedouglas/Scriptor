use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager, State};

/// Estado do download de atualização (cancelamento pela interface).
struct DownloadState(Arc<AtomicBool>);

/// Estado do login do Google no desktop (cancelamento pela interface:
/// fechar a aba do navegador não pode deixar o app esperando).
struct LoginState(Arc<AtomicBool>);

/// Pasta temporária (cache do aplicativo) dos instaladores de
/// atualização: não polui a pasta Downloads da pessoa, igual ao
/// celular. Limpa ao abrir o aplicativo e antes de cada download.
fn updates_dir(app: &AppHandle) -> PathBuf {
    let base = app
        .path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("scriptor"));
    base.join("updates")
}

fn clear_updates_dir(app: &AppHandle) {
    let dir = updates_dir(app);
    if let Ok(entries) = std::fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

/// Baixa o instalador da nova versão para o cache do aplicativo,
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
    clear_updates_dir(&app);
    let dir = updates_dir(&app);
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Não foi possível preparar o download: {e}"))?;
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

fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    fn value(byte: u8) -> Option<u32> {
        match byte {
            b'A'..=b'Z' => Some((byte - b'A') as u32),
            b'a'..=b'z' => Some((byte - b'a' + 26) as u32),
            b'0'..=b'9' => Some((byte - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let mut out = Vec::with_capacity(input.len() * 3 / 4);
    let mut acc: u32 = 0;
    let mut bits = 0;
    for &byte in input.as_bytes() {
        if byte == b'=' || byte.is_ascii_whitespace() {
            continue;
        }
        let v = value(byte).ok_or("Arquivo exportado inválido.")?;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    Ok(out)
}

/// Grava o arquivo exportado na pasta de downloads e devolve o caminho.
#[tauri::command]
fn save_export_file(app: AppHandle, file_name: String, base64: String) -> Result<String, String> {
    let safe_name = Path::new(&file_name)
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .filter(|name| !name.is_empty())
        .unwrap_or_else(|| "livro".to_string());
    let dir = app
        .path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    // Não sobrescreve exportação anterior: "livro.pdf", "livro (1).pdf"…
    let mut target = dir.join(&safe_name);
    if target.exists() {
        let stem = Path::new(&safe_name)
            .file_stem()
            .map(|v| v.to_string_lossy().into_owned())
            .unwrap_or_else(|| "livro".to_string());
        let ext = Path::new(&safe_name)
            .extension()
            .map(|v| format!(".{}", v.to_string_lossy()))
            .unwrap_or_default();
        let mut i = 1;
        loop {
            target = dir.join(format!("{stem} ({i}){ext}"));
            if !target.exists() {
                break;
            }
            i += 1;
        }
    }
    let bytes = decode_base64(&base64)?;
    std::fs::write(&target, bytes)
        .map_err(|e| format!("Não foi possível salvar o arquivo exportado: {e}"))?;
    Ok(target.to_string_lossy().into_owned())
}

/// Mostra o arquivo exportado na pasta, já selecionado quando possível.
#[tauri::command]
fn reveal_export_file(path: String) -> Result<(), String> {
    let file = Path::new(&path);
    if !file.exists() {
        return Err("Arquivo exportado não encontrado.".to_string());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{path}"))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        let dir = file.parent().unwrap_or(file);
        std::process::Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Abre o arquivo exportado com o aplicativo padrão do sistema.
#[tauri::command]
fn open_export_file(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err("Arquivo exportado não encontrado.".to_string());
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
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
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

/// Porta fixa do retorno do login Google no desktop. Precisa ser fixa
/// para o endereço de retorno poder ser cadastrado uma única vez no
/// cliente OAuth Web (ver docs/GOOGLE-DRIVE.md).
pub const GOOGLE_LOOPBACK_PORT: u16 = 47821;
pub const GOOGLE_REDIRECT_URI: &str = "http://127.0.0.1:47821/oauth2callback";

fn percent_encode(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(byte) = u8::from_str_radix(hex, 16) {
                    out.push(byte);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (name, value) = pair.split_once('=')?;
        (name == key).then(|| percent_decode(value))
    })
}

/// Valor imprevisível para o parâmetro `state` (confere o retorno).
fn random_state() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut seed = (nanos as u64) ^ ((nanos >> 64) as u64) ^ (std::process::id() as u64) << 32;
    let mut out = String::new();
    for _ in 0..4 {
        // xorshift64*: suficiente para um state local de uso único.
        seed ^= seed >> 12;
        seed ^= seed << 25;
        seed ^= seed >> 27;
        out.push_str(&format!("{:016x}", seed.wrapping_mul(0x2545F4914F6CDD1D)));
    }
    out
}

fn open_in_system_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        // rundll32, não `cmd /C start`: o cmd cortaria a URL nos `&`.
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o navegador do sistema: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o navegador do sistema: {e}"))?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o navegador do sistema: {e}"))?;
    }
    Ok(())
}

const LOGIN_DONE_PAGE: &str = "<!doctype html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\">\
<title>Scriptor</title></head><body style=\"font-family:Arial,sans-serif;background:#0b0e13;\
color:#ece7db;display:flex;align-items:center;justify-content:center;height:100vh;margin:0\">\
<div style=\"text-align:center;padding:24px\"><h1 style=\"font-size:22px\">Login concluído</h1>\
<p>Pode fechar esta aba e voltar ao Scriptor.</p></div>\
<script>fetch('/token?'+location.hash.slice(1)).catch(function(){});</script></body></html>";

/// Login do Google Drive no desktop pelo navegador do sistema.
///
/// O Google recusa o login dentro do WebView embutido do Tauri (a origem
/// tauri://localhost não é uma origem autorizada do cliente OAuth Web),
/// por isso o desktop abre a tela do Google no navegador padrão e
/// recebe o token de volta num endereço local (loopback), o fluxo que o
/// próprio Google recomenda para aplicativos de computador. Devolve
/// { accessToken, expiresIn } para a interface guardar a sessão igual
/// às outras plataformas.
/// Cancela o login do Google em andamento, liberando a porta de
/// retorno para a próxima tentativa.
#[tauri::command]
fn google_desktop_login_cancel(state: State<'_, LoginState>) {
    state.0.store(true, Ordering::SeqCst);
}

#[tauri::command]
async fn google_desktop_login(
    state: State<'_, LoginState>,
    client_id: String,
    scope: String,
    login_hint: Option<String>,
) -> Result<serde_json::Value, String> {
    let cancelled = state.0.clone();
    cancelled.store(false, Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> {
        let listener = TcpListener::bind(("127.0.0.1", GOOGLE_LOOPBACK_PORT)).map_err(|_| {
            format!(
                "Não foi possível preparar o retorno do login (porta {GOOGLE_LOOPBACK_PORT} ocupada). Feche outras janelas de login do Scriptor e tente de novo."
            )
        })?;
        listener
            .set_nonblocking(true)
            .map_err(|e| e.to_string())?;
        let state = random_state();
        // Conta já conhecida (login_hint): o Google pula a escolha de
        // conta e, com a sessão dele ativa, costuma pedir só a
        // confirmação — sem digitar senha de novo.
        let hint = login_hint
            .filter(|value| !value.trim().is_empty())
            .map(|value| format!("&login_hint={}", percent_encode(value.trim())))
            .unwrap_or_default();
        let url = format!(
            "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=token&scope={}&state={}&include_granted_scopes=true{}",
            percent_encode(&client_id),
            percent_encode(GOOGLE_REDIRECT_URI),
            percent_encode(&scope),
            percent_encode(&state),
            hint,
        );
        open_in_system_browser(&url)?;

        let deadline = Instant::now() + Duration::from_secs(120);
        loop {
            if cancelled.load(Ordering::SeqCst) {
                return Err("Login cancelado.".to_string());
            }
            if Instant::now() > deadline {
                return Err(
                    "O login não foi concluído no navegador (a aba pode ter sido fechada). Nada foi alterado; conecte quando quiser. Se o Google mostrou erro de redirecionamento (redirect_uri_mismatch), cadastre o endereço de retorno no cliente OAuth Web (ver docs/GOOGLE-DRIVE.md)."
                        .to_string(),
                );
            }
            let (mut stream, _) = match listener.accept() {
                Ok(pair) => pair,
                Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                    std::thread::sleep(Duration::from_millis(120));
                    continue;
                }
                Err(e) => return Err(format!("Falha no retorno do login: {e}")),
            };
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            let mut buffer = [0u8; 8192];
            let read = stream.read(&mut buffer).unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]).into_owned();
            let path = request
                .lines()
                .next()
                .and_then(|line| line.split_whitespace().nth(1))
                .unwrap_or("")
                .to_string();
            if path.starts_with("/oauth2callback") {
                let _ = write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    LOGIN_DONE_PAGE.len(),
                    LOGIN_DONE_PAGE
                );
                continue;
            }
            if let Some(query) = path.strip_prefix("/token?") {
                let respond = |stream: &mut std::net::TcpStream| {
                    let _ = write!(
                        stream,
                        "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok"
                    );
                };
                if query_param(query, "state").as_deref() != Some(state.as_str()) {
                    respond(&mut stream);
                    return Err(
                        "O retorno do login não confere com o pedido. Tente conectar de novo."
                            .to_string(),
                    );
                }
                if let Some(error) = query_param(query, "error") {
                    respond(&mut stream);
                    return Err(format!(
                        "O Google não autorizou o acesso ({error}). Confira se a conta aceitou as permissões e tente de novo."
                    ));
                }
                let token = query_param(query, "access_token").ok_or_else(|| {
                    "O Google não devolveu o acesso ao Drive. Tente conectar de novo.".to_string()
                })?;
                let expires_in: u64 = query_param(query, "expires_in")
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(3600);
                respond(&mut stream);
                return Ok(serde_json::json!({
                    "accessToken": token,
                    "expiresIn": expires_in,
                }));
            }
            let _ = write!(
                stream,
                "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Identificador do aplicativo (o mesmo do tauri.conf.json): define as
/// pastas de dados/cache do perfil do WebView em cada sistema.
const APP_IDENTIFIER: &str = "app.scriptor.estudio";

/// Marcador da última versão que abriu neste aparelho. Fica na pasta de
/// dados do aplicativo, fora do perfil do WebView.
const VERSION_MARKER_FILE: &str = ".scriptor-version";

/// Pastas de CACHE do perfil do WebView que podem ser apagadas sem
/// tocar nos livros: cache HTTP, cache de código, service worker e
/// CacheStorage. São elas que guardam a página da versão anterior e,
/// depois de atualizar, servem um index antigo apontando para arquivos
/// que não existem mais — a janela abre vazia e o código novo nem chega
/// a rodar para se limpar (foi o que aconteceu na 0.6.6). Por isso a
/// limpeza é nativa, antes de a janela existir.
const WEBVIEW_CACHE_DIRS: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnCache",
    "ShaderCache",
    "GrShaderCache",
    "Service Worker",
    "CacheStorage",
    "ServiceWorkers",
    "serviceworkers",
    "WebKitCache",
];

/// Pastas que NUNCA são apagadas nem percorridas: é onde vivem os
/// livros e a sessão (localStorage `scriptor-state-v1`, IndexedDB,
/// cookies). Apagar qualquer uma destas apagaria os livros da pessoa.
const WEBVIEW_PROTECTED_DIRS: &[&str] = &[
    "Local Storage",
    "LocalStorage",
    "localstorage",
    "IndexedDB",
    "indexeddb",
    "databases",
    "Session Storage",
    "Network",
];

fn env_path(name: &str) -> Option<PathBuf> {
    std::env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

/// (pasta de dados do aplicativo, raízes do perfil do WebView) por
/// sistema, calculadas sem depender do Tauri para a limpeza rodar
/// antes de qualquer janela/WebView ser criado.
///
/// - Windows (WebView2): perfil em
///   `%LOCALAPPDATA%\app.scriptor.estudio\EBWebView\Default`, com os
///   livros em `Default\Local Storage` e o cache em `Default\Cache`,
///   `Default\Code Cache`, `Default\Service Worker` etc.
/// - macOS (WKWebView): dados em `~/Library/WebKit/app.scriptor.estudio`
///   (livros em `WebsiteData/LocalStorage`), cache também em
///   `~/Library/Caches/app.scriptor.estudio`.
/// - Linux (WebKitGTK): dados em `~/.local/share/app.scriptor.estudio`
///   (livros em `localstorage`), cache em
///   `~/.cache/app.scriptor.estudio`.
fn webview_profile_roots() -> Option<(PathBuf, Vec<PathBuf>)> {
    #[cfg(target_os = "windows")]
    {
        let data = env_path("LOCALAPPDATA")?.join(APP_IDENTIFIER);
        let profile = data.join("EBWebView");
        Some((data, vec![profile]))
    }
    #[cfg(target_os = "macos")]
    {
        let home = env_path("HOME")?;
        let data = home
            .join("Library")
            .join("Application Support")
            .join(APP_IDENTIFIER);
        let webkit = home.join("Library").join("WebKit").join(APP_IDENTIFIER);
        let cache = home.join("Library").join("Caches").join(APP_IDENTIFIER);
        Some((data, vec![webkit, cache]))
    }
    #[cfg(target_os = "linux")]
    {
        let home = env_path("HOME")?;
        let data_base = env_path("XDG_DATA_HOME")
            .unwrap_or_else(|| home.join(".local").join("share"));
        let cache_base =
            env_path("XDG_CACHE_HOME").unwrap_or_else(|| home.join(".cache"));
        let data = data_base.join(APP_IDENTIFIER);
        let cache = cache_base.join(APP_IDENTIFIER);
        Some((data.clone(), vec![data, cache]))
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        None
    }
}

/// Apaga as pastas de cache conhecidas dentro de `root`, descendo no
/// máximo 5 níveis (o macOS guarda os dados em subpastas com hash) e
/// sem entrar nas pastas protegidas. Devolve `false` se algo que
/// existia não pôde ser apagado (ex.: arquivo travado), para a
/// limpeza ser tentada de novo na próxima abertura.
fn clear_webview_caches_in(root: &Path, depth: usize) -> bool {
    if depth == 0 || !root.is_dir() {
        return true;
    }
    let mut all_ok = true;
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return true,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if WEBVIEW_PROTECTED_DIRS.contains(&name.as_str()) {
            continue;
        }
        if WEBVIEW_CACHE_DIRS.contains(&name.as_str()) {
            if std::fs::remove_dir_all(&path).is_err() && path.exists() {
                all_ok = false;
            }
            continue;
        }
        if !clear_webview_caches_in(&path, depth - 1) {
            all_ok = false;
        }
    }
    all_ok
}

/// Na primeira abertura de uma versão nova, limpa o cache do WebView
/// (nunca os livros) antes de a janela ser criada, para o aplicativo
/// atualizado nunca abrir com a página da versão anterior. O marcador
/// de versão só é gravado se a limpeza concluir; se falhar, a próxima
/// abertura tenta de novo.
fn prepare_webview_for_current_version() {
    let Some((data_dir, roots)) = webview_profile_roots() else {
        return;
    };
    let marker = data_dir.join(VERSION_MARKER_FILE);
    let current = env!("CARGO_PKG_VERSION");
    if std::fs::read_to_string(&marker)
        .map(|saved| saved.trim() == current)
        .unwrap_or(false)
    {
        return;
    }
    let mut all_ok = true;
    for root in &roots {
        if !clear_webview_caches_in(root, 5) {
            all_ok = false;
        }
    }
    if all_ok {
        let _ = std::fs::create_dir_all(&data_dir);
        let _ = std::fs::write(&marker, current);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_e_livros_nunca_se_misturam() {
        for protected in WEBVIEW_PROTECTED_DIRS {
            assert!(
                !WEBVIEW_CACHE_DIRS.contains(protected),
                "{protected} está nas duas listas"
            );
        }
        assert!(WEBVIEW_CACHE_DIRS.contains(&"Service Worker"));
        assert!(WEBVIEW_PROTECTED_DIRS.contains(&"Local Storage"));
    }

    #[test]
    fn limpa_cache_da_versao_anterior_e_preserva_livros() {
        let base = std::env::temp_dir().join(format!(
            "scriptor-webview-test-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&base);
        let profile = base.join("EBWebView").join("Default");
        // Livros: localStorage com o estado do aplicativo.
        let books = profile.join("Local Storage").join("leveldb");
        std::fs::create_dir_all(&books).unwrap();
        std::fs::write(books.join("000003.log"), "scriptor-state-v1 livros").unwrap();
        // Cache da versão anterior: index antigo + service worker.
        for dir in ["Cache", "Code Cache", "Service Worker"] {
            let cache = profile.join(dir);
            std::fs::create_dir_all(&cache).unwrap();
            std::fs::write(cache.join("index-antigo"), "velho").unwrap();
        }
        assert!(clear_webview_caches_in(&base.join("EBWebView"), 5));
        assert!(books.join("000003.log").exists(), "livros apagados!");
        for dir in ["Cache", "Code Cache", "Service Worker"] {
            assert!(!profile.join(dir).exists(), "{dir} não foi limpo");
        }
        let _ = std::fs::remove_dir_all(&base);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Antes de qualquer janela: se a versão mudou, o cache do WebView
    // da versão anterior é limpo pelo lado nativo (os livros ficam).
    prepare_webview_for_current_version();
    tauri::Builder::default()
        .manage(DownloadState(Arc::new(AtomicBool::new(false))))
        .manage(LoginState(Arc::new(AtomicBool::new(false))))
        .setup(|app| {
            // Instalador da atualização anterior já cumpriu o papel:
            // limpa o cache para não acumular arquivos.
            clear_updates_dir(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            download_update,
            cancel_update_download,
            open_update,
            save_export_file,
            open_export_file,
            reveal_export_file,
            google_desktop_login,
            google_desktop_login_cancel
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Scriptor");
}
