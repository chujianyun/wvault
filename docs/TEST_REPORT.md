# WVault（V-05 机械密码保险柜）测试报告

**测试时间**：2026-12-21  
**版本**：`v0.1.0`  
**GitHub 仓库**：https://github.com/chujianyun/wvault

---

## 一、核心需求核验清单

| 需求项 | 实现与验证结果 | 状态 |
| --- | --- | --- |
| **1. 支持 Mac 和 Windows** | 基于 Tauri 2 + Rust 跨平台构建；本地已完成 macOS ARM64 `.app` / `.dmg` 与 Windows x64 NSIS `.exe` 打包，并配置 GitHub Actions 双平台自动构建矩阵 | ✅ 通过 |
| **2. 多主题且在设置内可切换** | 内置 5 套工业硬件主题：`DARK` 暗夜枪灰、`RETRO` 博朗米白、`BRASS` 复古黄铜、`TITAN` 原色钛银、`STEALTH` 战术曜黑；在右上角 `⚙` 设置面板内点击即时切换并持久化到 `config.json` | ✅ 通过 |
| **3. 超拟真保险箱音效 + 隐蔽静音** | 自研 Web Audio 物理声学引擎（钢质空腔卷积混响、棘轮与换向黄铜飞轮拾取声、双段式铜栅/钢杠杆落槽、三栓错落回缩 + 气密铰链、52Hz 重型钢门甩门落锁、死栓震动、暗槽挡板碰撞声）；主界面无显眼静音按钮，可通过 `⚙` 设置、点击顶部微孔发声格栅、快捷键 `M` 或系统托盘菜单开关 | ✅ 通过 |
| **4. My 文件夹创建项目 & GitHub 关联** | 已创建 `/Users/wuming/Documents/Coding/my/wvault`，关联并推送至 `https://github.com/chujianyun/wvault` | ✅ 通过 |

---

## 二、自动化与打包测试结果

### 1. Rust 加密与保险柜核心测试（`cargo test`）
- `crypto::tests::roundtrip_aes_and_tamper_detection` ... **PASS**（Argon2id + AES-256-GCM 加解密、错密拒绝、篡改检测）
- `crypto::tests::night_drop_x25519_seal_and_open` ... **PASS**（X25519 公钥封存 / 私钥解封）
- `vault::tests::full_vault_lifecycle_night_drop_decoy_and_combo_change` ... **PASS**（关门投递自动入库、错密拒绝、伪装空金库隔离、文件夹自动 ZIP 封存、解密原样还原、改密码免重加密历史文件、覆写零销毁、设置持久化）

### 2. 前端类型检查与构建（`pnpm typecheck && pnpm build`）
- `tsc --noEmit`：**0 错误**
- `vite build`：95ms 构建成功

### 3. 跨平台打包与本地启动
- **macOS App**：`src-tauri/target/release/bundle/macos/WVault.app`（`11.58 MiB`）
- **macOS DMG**：`src-tauri/target/release/bundle/dmg/WVault_0.1.0_aarch64.dmg`（`3.92 MiB`）
- **Windows x64 NSIS 安装包**：`src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/WVault_0.1.0_x64-setup.exe`（`2.31 MiB`）
- **本机安装与启动**：已替换安装到 `/Applications/WVault.app` 并启动运行（`PID 27392`）。

---

## 三、界面与主题视觉验证截图

### 1. 默认暗夜枪灰（`DARK`）锁定态 — 主界面无静音图标
![DARK 锁定态](screenshots/01-dark-locked.png)

### 2. 3D 装甲门开启态 — 金库内胆 100% 无遮挡
![DARK 开启态](screenshots/02-dark-open.png)

### 3. 设置面板 — 5 套主题 + 拟真音效开关/音量/试听 + 安全策略
![设置面板](screenshots/03-settings-themes-audio.png)

### 4. 其余 4 套主题实测对比
| `RETRO` 博朗米白 | `BRASS` 复古黄铜 |
| --- | --- |
| ![RETRO](screenshots/04-theme-retro.png) | ![BRASS](screenshots/05-theme-brass.png) |

| `TITAN` 原色钛银 | `STEALTH` 战术曜黑 |
| --- | --- |
| ![TITAN](screenshots/06-theme-titanium.png) | ![STEALTH](screenshots/07-theme-stealth.png) |

---

## 四、视觉复查中发现并已修复的问题
1. **3D 开门视角遮挡**：初版 `perspective-origin` 居中导致钢门在 `-98°` 时遮挡内胆左侧，已改为 `perspective-origin: 0% 50%` + `rotateY(-102deg)`，开门后内胆完全无遮挡。
2. **浅色主题暗槽对比度**：优化 `RETRO` 与 `TITAN` 主题下 `night-drop` 金属翻盖渐变及文字颜色，确保标签清晰可读。
3. **文件列表标签换行**：为 `.v-item-sub`、`.cipher-pill`、`.drop-pill` 增加 `white-space: nowrap; flex-shrink: 0;` 避免徽章竖排断行。
4. **防浏览器翻译插件干扰**：`index.html` 添加 `translate="no" class="notranslate"`。
