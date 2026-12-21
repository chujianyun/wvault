mod crypto;
mod vault;

use std::process::Command;
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WindowEvent,
};
use vault::{
    DepositResultDto, ExtractResultDto, SettingsPatch, UnlockResultDto, VaultManager,
    VaultStatusDto,
};

fn map_err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
fn get_status(mgr: State<'_, VaultManager>) -> Result<VaultStatusDto, String> {
    mgr.status().map_err(map_err)
}

#[tauri::command]
fn complete_initial_setup(
    mgr: State<'_, VaultManager>,
    combo: [u8; 3],
    passphrase: Option<String>,
    recovery_question: String,
    recovery_answer: String,
) -> Result<VaultStatusDto, String> {
    mgr.complete_initial_setup(
        combo,
        passphrase.as_deref().unwrap_or(""),
        &recovery_question,
        &recovery_answer,
    )
    .map_err(map_err)
}

#[tauri::command]
fn verify_recovery_answer(
    mgr: State<'_, VaultManager>,
    recovery_answer: String,
) -> Result<bool, String> {
    mgr.verify_recovery_answer(&recovery_answer)
        .map_err(map_err)
}

#[tauri::command]
fn recover_and_reset_combo(
    mgr: State<'_, VaultManager>,
    recovery_answer: String,
    new_combo: [u8; 3],
    new_passphrase: Option<String>,
) -> Result<UnlockResultDto, String> {
    mgr.recover_and_reset_combo(
        &recovery_answer,
        new_combo,
        new_passphrase.as_deref().unwrap_or(""),
    )
    .map_err(map_err)
}

#[tauri::command]
fn update_recovery_qa(
    mgr: State<'_, VaultManager>,
    recovery_question: String,
    recovery_answer: Option<String>,
) -> Result<VaultStatusDto, String> {
    mgr.update_recovery_qa(&recovery_question, recovery_answer.as_deref())
        .map_err(map_err)
}

#[tauri::command]
fn unlock_vault(
    mgr: State<'_, VaultManager>,
    combo: [u8; 3],
    passphrase: Option<String>,
) -> Result<UnlockResultDto, String> {
    mgr.unlock(combo, passphrase.as_deref().unwrap_or(""))
        .map_err(map_err)
}

#[tauri::command]
fn lock_vault(mgr: State<'_, VaultManager>) -> Result<VaultStatusDto, String> {
    mgr.lock().map_err(map_err)
}

#[tauri::command]
fn deposit_paths(
    mgr: State<'_, VaultManager>,
    paths: Vec<String>,
) -> Result<DepositResultDto, String> {
    mgr.deposit_paths(paths).map_err(map_err)
}

#[tauri::command]
fn extract_file(
    mgr: State<'_, VaultManager>,
    id: String,
    dest_dir: Option<String>,
) -> Result<ExtractResultDto, String> {
    mgr.extract_file(&id, dest_dir).map_err(map_err)
}

#[tauri::command]
fn export_wvault(
    mgr: State<'_, VaultManager>,
    id: String,
    dest_path: String,
) -> Result<String, String> {
    mgr.export_wvault(&id, &dest_path).map_err(map_err)
}

#[tauri::command]
fn delete_file(
    mgr: State<'_, VaultManager>,
    id: String,
) -> Result<UnlockResultDto, String> {
    mgr.delete_file(&id).map_err(map_err)
}

#[tauri::command]
fn change_combination(
    mgr: State<'_, VaultManager>,
    new_combo: [u8; 3],
    new_passphrase: Option<String>,
) -> Result<VaultStatusDto, String> {
    mgr.change_combination(new_combo, new_passphrase.as_deref().unwrap_or(""))
        .map_err(map_err)
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    mgr: State<'_, VaultManager>,
    patch: SettingsPatch,
) -> Result<VaultStatusDto, String> {
    let status = mgr.update_settings(patch).map_err(map_err)?;
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_always_on_top(status.settings.always_on_top);
    }
    Ok(status)
}

#[tauri::command]
fn open_vault_folder(mgr: State<'_, VaultManager>) -> Result<(), String> {
    let dir = mgr.vault_dir().map_err(map_err)?;
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(&dir).spawn().map_err(map_err)?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer").arg(&dir).spawn().map_err(map_err)?;
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        Command::new("xdg-open").arg(&dir).spawn().map_err(map_err)?;
    }
    Ok(())
}

#[tauri::command]
fn hide_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn minimize_window(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.minimize();
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show_item = MenuItem::with_id(app, "show", "显示 / 隐藏保险箱", true, None::<&str>)?;
    let mute_item = MenuItem::with_id(app, "toggle_sound", "静音 / 开启机械音效", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出悟鸣文件保险箱", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show_item, &mute_item, &sep, &quit_item])?;

    let tray_bytes = include_bytes!("../icons/tray.png");
    let icon = Image::from_bytes(tray_bytes)?;

    let builder = TrayIconBuilder::with_id("wvault-tray");
    #[cfg(target_os = "macos")]
    let builder = builder.icon_templated(icon);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.icon(icon);

    builder
        .tooltip("悟鸣文件保险箱 · V-05")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        show_main_window(app);
                    }
                }
            }
            "toggle_sound" => {
                let _ = app.emit("tray-toggle-sound", ());
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_root = dirs::data_local_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("WVault");

    let manager = VaultManager::open(data_root).expect("无法初始化本地保险箱目录");
    let initial_aot = manager
        .status()
        .map(|s| s.settings.always_on_top)
        .unwrap_or(false);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(manager)
        .setup(move |app| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_always_on_top(initial_aot);
                let _ = win.show();
            }
            let _ = setup_tray(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_status,
            complete_initial_setup,
            verify_recovery_answer,
            recover_and_reset_combo,
            update_recovery_qa,
            unlock_vault,
            lock_vault,
            deposit_paths,
            extract_file,
            export_wvault,
            delete_file,
            change_combination,
            update_settings,
            open_vault_folder,
            hide_window,
            minimize_window,
        ])
        .run(tauri::generate_context!())
        .expect("运行悟鸣文件保险箱时发生错误");
}
