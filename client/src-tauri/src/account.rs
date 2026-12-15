//! Neara v2 M2: 账号登录、同账号设备心跳/状态同步与控制端公钥自动互信绑定。
//!
//! - 不改底层 QUIC 协议，复用 Airhand 原生端到端公钥信任表（`[[paired]]`）；
//! - 登录同一账号的设备自动交换控制端公钥并写入本机 `Pairing::trust_peer`，
//!   点击设备卡片即可在 2 秒内免密直连（自动选路：物理 LAN > P2P > 中继）。

use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use airhand_link::secure::hex;
use serde::{Deserialize, Serialize};
use tracing::{debug, info, warn};

use crate::config;
use crate::status::StatusHub;

const ACCOUNT_FILE: &str = "neara_account.json";
const DEFAULT_ACCOUNT_SERVER: &str = match option_env!("NEARA_ACCOUNT_SERVER") {
    Some(v) if !v.is_empty() => v,
    _ => "",
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountDevice {
    pub device_id: String,
    pub name: String,
    pub os: String,
    pub control_code: String,
    pub host_pubkey: String,
    pub controller_pubkey: String,
    #[serde(default)]
    pub lan_ips: Vec<String>,
    pub last_seen_at: i64,
    pub online: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SavedAccount {
    pub server: String,
    pub username: String,
    pub token: String,
    pub device_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    pub server: String,
    pub logged_in: bool,
    pub username: String,
    pub device_id: String,
    pub devices: Vec<AccountDevice>,
    pub last_error: Option<String>,
}

pub struct AccountManager {
    saved: Mutex<SavedAccount>,
    devices: Mutex<Vec<AccountDevice>>,
    last_error: Mutex<Option<String>>,
}

impl AccountManager {
    pub fn load() -> Self {
        let mut saved = load_saved().unwrap_or_default();
        if saved.server.trim().is_empty() && !DEFAULT_ACCOUNT_SERVER.is_empty() {
            saved.server = DEFAULT_ACCOUNT_SERVER.to_owned();
        }
        if saved.device_id.trim().is_empty() {
            saved.device_id = derive_device_id();
            let _ = save_account(&saved);
        }
        Self {
            saved: Mutex::new(saved),
            devices: Mutex::new(Vec::new()),
            last_error: Mutex::new(None),
        }
    }

    pub fn view(&self) -> AccountView {
        let s = self.saved.lock().unwrap().clone();
        let devices = self.devices.lock().unwrap().clone();
        let last_error = self.last_error.lock().unwrap().clone();
        AccountView {
            server: s.server,
            logged_in: !s.token.is_empty(),
            username: s.username,
            device_id: s.device_id,
            devices,
            last_error,
        }
    }

    pub fn is_logged_in(&self) -> bool {
        !self.saved.lock().unwrap().token.is_empty()
    }

    pub fn login(
        &self,
        server: String,
        username: String,
        password: String,
        register: bool,
    ) -> Result<AccountView, String> {
        let base = normalize_server(&server)?;
        let endpoint = if register {
            format!("{base}/api/v1/auth/register")
        } else {
            format!("{base}/api/v1/auth/login")
        };
        let payload = serde_json::json!({
            "username": username.trim(),
            "password": password,
        });
        let resp_json = post_json(&endpoint, None, &payload)?;
        let token = resp_json
            .get("token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "服务器返回缺少 token".to_owned())?
            .to_owned();
        let user = resp_json
            .get("username")
            .and_then(|v| v.as_str())
            .unwrap_or(username.trim())
            .to_owned();
        {
            let mut s = self.saved.lock().unwrap();
            s.server = base;
            s.username = user;
            s.token = token;
            if s.device_id.trim().is_empty() {
                s.device_id = derive_device_id();
            }
            if let Err(e) = save_account(&s) {
                warn!("failed to save neara_account.json: {e}");
            }
        }
        *self.last_error.lock().unwrap() = None;
        Ok(self.view())
    }

    pub fn logout(&self) -> AccountView {
        let old = {
            let mut s = self.saved.lock().unwrap();
            let prev = s.clone();
            s.token.clear();
            s.username.clear();
            let _ = save_account(&s);
            prev
        };
        if !old.server.is_empty() && !old.token.is_empty() {
            let url = format!("{}/api/v1/auth/logout", old.server.trim_end_matches('/'));
            let _ = post_json(&url, Some(&old.token), &serde_json::json!({}));
        }
        self.devices.lock().unwrap().clear();
        *self.last_error.lock().unwrap() = None;
        self.view()
    }

    /// 执行一次设备心跳上报，返回同账号设备列表，并通过回调自动互信绑定同账号其他设备的控制端公钥。
    pub fn sync<F>(&self, hub: &StatusHub, mut trust_fn: F) -> Result<AccountView, String>
    where
        F: FnMut(String, String),
    {
        let saved = self.saved.lock().unwrap().clone();
        if saved.token.is_empty() || saved.server.is_empty() {
            return Ok(self.view());
        }

        let (name, os) = crate::sysinfo::host_identity();
        let control_code = hub
            .borrow()
            .host
            .code
            .map(|c| format!("{c:06}"))
            .unwrap_or_default();
        let (ctrl_id, _) = config::controller_identity();
        let controller_pubkey = hex(ctrl_id.public());
        let host_pubkey = config::host_security()
            .key
            .map(|k| hex(airhand_link::secure::Identity::from_private(k).public()))
            .unwrap_or_default();
        let lan_ips = airhand_link::direct::physical_lan_ipv4s();

        let payload = serde_json::json!({
            "deviceId": saved.device_id,
            "name": name,
            "os": os,
            "controlCode": control_code,
            "hostPubkey": host_pubkey,
            "controllerPubkey": controller_pubkey,
            "lanIps": lan_ips,
        });
        let url = format!(
            "{}/api/v1/devices/heartbeat",
            saved.server.trim_end_matches('/')
        );
        match post_json(&url, Some(&saved.token), &payload) {
            Ok(resp) => {
                let list: Vec<AccountDevice> = resp
                    .get("devices")
                    .cloned()
                    .and_then(|v| serde_json::from_value(v).ok())
                    .unwrap_or_default();
                for dev in &list {
                    if dev.device_id != saved.device_id && dev.controller_pubkey.len() == 64 {
                        trust_fn(dev.controller_pubkey.clone(), dev.name.clone());
                    }
                }
                debug!(count = list.len(), "Neara account heartbeat synced");
                *self.devices.lock().unwrap() = list;
                *self.last_error.lock().unwrap() = None;
                Ok(self.view())
            }
            Err(e) => {
                *self.last_error.lock().unwrap() = Some(e.clone());
                Err(e)
            }
        }
    }

    pub fn remove_device(&self, device_id: &str) -> Result<AccountView, String> {
        let saved = self.saved.lock().unwrap().clone();
        if saved.token.is_empty() || saved.server.is_empty() {
            return Err("尚未登录账号".to_owned());
        }
        let url = format!(
            "{}/api/v1/devices/{}",
            saved.server.trim_end_matches('/'),
            device_id.trim()
        );
        let resp = delete_json(&url, &saved.token)?;
        let list: Vec<AccountDevice> = resp
            .get("devices")
            .cloned()
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        *self.devices.lock().unwrap() = list;
        Ok(self.view())
    }
}

fn account_file_path() -> Option<PathBuf> {
    config::path().and_then(|p| p.parent().map(|dir| dir.join(ACCOUNT_FILE)))
}

fn load_saved() -> Option<SavedAccount> {
    let p = account_file_path()?;
    let text = std::fs::read_to_string(p).ok()?;
    serde_json::from_str(&text).ok()
}

fn save_account(s: &SavedAccount) -> Result<(), String> {
    let p = account_file_path().ok_or_else(|| "无法确定账号配置路径".to_owned())?;
    if let Some(parent) = p.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    std::fs::write(&p, text).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600));
    }
    info!("saved neara account config");
    Ok(())
}

fn derive_device_id() -> String {
    let (ctrl_id, _) = config::controller_identity();
    let full = hex(ctrl_id.public());
    format!("neara-{}", &full[..16])
}

fn normalize_server(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("请输入账号服务器地址（例如 http://your-server:8443）".to_owned());
    }
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        Ok(trimmed.to_owned())
    } else {
        Ok(format!("http://{trimmed}"))
    }
}

fn http_agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(false)
        .timeout_connect(Some(Duration::from_secs(6)))
        .timeout_recv_response(Some(Duration::from_secs(8)))
        .http_status_as_error(false)
        .build()
        .new_agent()
}

fn post_json(
    url: &str,
    token: Option<&str>,
    body: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let agent = http_agent();
    let mut req = agent
        .post(url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json");
    if let Some(t) = token {
        req = req.header("Authorization", &format!("Bearer {t}"));
    }
    let payload = serde_json::to_string(body).map_err(|e| e.to_string())?;
    let mut resp = req.send(payload).map_err(|e| format!("无法连接账号服务: {e}"))?;
    let status = resp.status().as_u16();
    let text = resp
        .body_mut()
        .with_config()
        .limit(2 << 20)
        .read_to_string()
        .map_err(|e| format!("读取响应失败: {e}"))?;
    let parsed: serde_json::Value =
        serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({ "error": text }));
    if (200..300).contains(&status) {
        Ok(parsed)
    } else {
        let msg = parsed
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("请求失败");
        Err(format!("HTTP {status}: {msg}"))
    }
}

fn delete_json(url: &str, token: &str) -> Result<serde_json::Value, String> {
    let agent = http_agent();
    let mut resp = agent
        .delete(url)
        .header("Accept", "application/json")
        .header("Authorization", &format!("Bearer {token}"))
        .call()
        .map_err(|e| format!("无法连接账号服务: {e}"))?;
    let status = resp.status().as_u16();
    let text = resp
        .body_mut()
        .with_config()
        .limit(2 << 20)
        .read_to_string()
        .map_err(|e| format!("读取响应失败: {e}"))?;
    let parsed: serde_json::Value =
        serde_json::from_str(&text).unwrap_or_else(|_| serde_json::json!({ "error": text }));
    if (200..300).contains(&status) {
        Ok(parsed)
    } else {
        let msg = parsed
            .get("error")
            .and_then(|v| v.as_str())
            .unwrap_or("删除失败");
        Err(format!("HTTP {status}: {msg}"))
    }
}
