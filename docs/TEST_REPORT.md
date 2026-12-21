# 悟鸣文件保险箱 v0.2.0 测试报告

**测试时间**：2026-12-21  
**版本**：`v0.2.2`  
**GitHub 仓库**：https://github.com/chujianyun/wvault

---

## 一、v0.2.0 需求核验清单

| 需求项 | 实现与验证结果 | 状态 |
| --- | --- | --- |
| **1. 软件更名「悟鸣文件保险箱」** | 同步更新 `tauri.conf.json`、窗口/托盘标题、设置页、macOS `.app`/`.dmg` 与 Windows NSIS 安装包命名 | ✅ 通过 |
| **2. 记住原路径 & 默认取出还原原位置** | 拖入文件/文件夹（含暗槽）均加密保存 `original_path` / `original_dir` / `original_name`；取出默认自动还原回原位置（原目录被删自动重建、同名避重命名）；设置支持切换「每次手动选择新位置」 | ✅ 通过 |
| **3. 默认拖入后原始文件消失** | 默认 `deposit_mode = "move"`，严格先加密落盘 `sync_all()` 再安全移除原文件/原目录；设置可切回保留原文件 | ✅ 通过 |
| **4. 首次初始化 & 自定义密保问题与答案恢复** | 首次打开引导设置初始 3 组密码 + 自由自定义问题与答案；答案归一化后经独立 Argon2id KEK 包裹主 DEK（不存明文）；忘记密码答对即可重设新密码且文件 100% 保留 | ✅ 通过 |
| **5. 5 款不同结构保险箱造型** | 银行金库（默认）、工业极简、博朗复古、古董黄铜、赛博装甲——每款拥有独立门框、表盘、门栓与旋转把手 | ✅ 通过 |
| **6. 双平台支持 & 隐蔽静音拟真音效** | Mac + Windows 均打包成功；主立面无静音图标，可通过设置、点击顶部发声孔、`M` 键、系统托盘切换 | ✅ 通过 |

---

## 二、自动化测试与打包结果

- **Rust 核心测试（`cargo test`）**：**4/4 PASS（0 警告）**
  - `crypto::tests::roundtrip_aes_and_tamper_detection` ... ok
  - `crypto::tests::night_drop_x25519_seal_and_open` ... ok
  - `crypto::tests::recovery_kek_normalizes_answer` ... ok
  - `vault::tests::v02_onboarding_move_restore_original_and_recovery_flow` ... ok
- **TypeScript / Vite**：`tsc --noEmit` 0 错误，`vite build` 113ms
- **打包产物**：
  - macOS App：`/Applications/悟鸣文件保险箱.app`（`11.70 MiB`，已启动运行 PID `55030`）
  - macOS DMG：`src-tauri/target/release/bundle/dmg/悟鸣文件保险箱_0.2.2_aarch64.dmg`（`3.98 MiB`）
  - Windows x64 NSIS：`src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/悟鸣文件保险箱_0.2.2_x64-setup.exe`（`2.35 MiB`）
- **拨盘拖拽松手选定自动化验证（`ego-browser`）**：**PASS**（按住旋转至 `86` 后持续按住 `1200ms` 不自动入槽：`entered=[]`、`松手选定 #1`；松手 `pointerup` 后立即入槽：`entered=[86]`、`输入第 2 组`）

---

## 三、视觉验证截图（2× Retina）

### 1. 首次启动引导
![首次启动引导](screenshots/01-onboarding.png)

### 2. 默认「银行金库」造型（锁定态，无静音图标）
![银行金库造型](screenshots/02-style-bank.png)

### 3. 忘记密码 · 自定义密保恢复
![自定义密保恢复](screenshots/03-recovery.png)

### 4. 3D 装甲门开启态 — 原路径清晰显示且门板无遮挡
![开锁内胆与原路径](screenshots/04-open-original-path.png)

### 5. 系统设置 — 5 款结构造型 + 移入/原路还原 + 自定义密保编辑
![系统设置](screenshots/05-settings.png)

### 6. 其余 4 款结构造型对比
| 工业极简款 | 博朗复古款 |
| --- | --- |
| ![工业极简](screenshots/06-style-industrial.png) | ![博朗复古](screenshots/07-style-braun.png) |

| 古董黄铜款 | 赛博装甲款 |
| --- | --- |
| ![古董黄铜](screenshots/08-style-antique.png) | ![赛博装甲](screenshots/09-style-cyber.png) |
