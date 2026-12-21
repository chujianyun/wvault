# 悟鸣文件保险箱官网与 `wuming-admin` 对接验收报告

- **官网地址**：https://vault.wumingai.xyz/
- **管理后台**：https://admin.wumingai.xyz/#vault/visits （站点 ID：`vault`，支持下载模块与 GEO 看板）
- **GitHub Release**：https://github.com/chujianyun/wvault/releases/tag/v0.2.2
- **部署架构**：腾讯云轻量服务器 `43.156.59.156`，独立目录 `/var/www/wvault` + 独立端口 `8796` + Nginx `80 → 443` HTTP/2 HTTPS 反代 + Let's Encrypt 证书（到期 `2027-03-21`，自动续期）+ Cloudflare `A` 记录（`DNS only` 灰云）
- **验收时间**：2026-12-22

---

## 1. 部署与校验结果

| 检查项 | 结果 | 详情 |
| --- | --- | --- |
| HTTP → HTTPS 跳转 | PASS | `http://vault.wumingai.xyz/` 返回 `301 Moved Permanently` |
| HTTPS 主站 | PASS | `https://vault.wumingai.xyz/` 返回 `HTTP/2 200`（含 `Accept-CH`） |
| 静态清单与动态接口 | PASS | `/releases.json`、`/api/releases` 均返回 `200` |
| 子页面与 GEO 资产 | PASS | `/docs/`、`/releases/`、`/robots.txt`、`/sitemap.xml`、`/llms.txt` 均返回 `200` |
| OSS 安装包托管与 SHA-256 | PASS | macOS DMG (`3.98 MB`) 与 Windows x64 EXE (`2.35 MB`) 均返回 `200`，流式 SHA-256 与本地一致 |
| OSS 图片资源 | PASS | 15 张图标/产品截图/二维码均通过 `picgo` 上传至阿里云 OSS 并验证 `200` |
| 前端加载与图片完整性 | PASS | `ego-browser` 实测 `totalImgs: 12`、`brokenImgs: []`、`pageErrors: []` |
| 交互验证 | PASS | Hero 5 款保险箱外观切换、浅/深色主题切换、界面预览 Tab 切换、SHA-256 展开均正常 |
| `wuming-admin` 登记与访问统计 | PASS | 线上已注册 `vault`（`has_downloads: 1`），Admin API 与后台页面均实时显示 `PV: 3`、`UV: 1` |
| GitHub Release | PASS | `v0.2.2` 已创建并上传双平台安装包 |

### OSS 安装包清单（`v0.2.2`）

- **macOS (Apple Silicon)**：`https://mingmingruyue-hz.oss-cn-hangzhou.aliyuncs.com/2025/wvault_0.2.2_macos-arm64.dmg`
  - 大小：`3.98 MB` (`4177764` bytes)
  - SHA-256：`ea8cfb7156f03696c113baa0ff9082b480191dd1b4ba21c7de053465b545e603`
- **Windows 64 位 (x64)**：`https://mingmingruyue-hz.oss-cn-hangzhou.aliyuncs.com/2025/wvault_0.2.2_windows-x64-setup.exe`
  - 大小：`2.35 MB` (`2462944` bytes)
  - SHA-256：`38077cd377b0a6dcb59d39469a787b0ff7998eaea5a5786114b3b4773515c716`

---

## 2. 界面验收截图（2× Retina）

### 官网首页 · 浅色主题（含 Hero 保险箱外观切换）
![官网首页浅色主题](/Users/wuming/.gemini/antigravity/brain/6f1f23a3-03fe-405f-a703-841cfd4b7929/screenshots/website-01-hero-light.png)

### 官网首页 · 深色主题（已切换为「工业重装」外观）
![官网首页深色主题](/Users/wuming/.gemini/antigravity/brain/6f1f23a3-03fe-405f-a703-841cfd4b7929/screenshots/website-02-hero-dark.png)

### 界面预览区（开柜原位还原与 Tab 切换）
![界面预览区](/Users/wuming/.gemini/antigravity/brain/6f1f23a3-03fe-405f-a703-841cfd4b7929/screenshots/website-03-preview.png)

### 下载区（自动推荐当前设备与展开 SHA-256）
![下载区](/Users/wuming/.gemini/antigravity/brain/6f1f23a3-03fe-405f-a703-841cfd4b7929/screenshots/website-04-downloads.png)

### 联系我们模块（微信、公众号与 GitHub 仓库）
![联系我们模块](/Users/wuming/.gemini/antigravity/brain/6f1f23a3-03fe-405f-a703-841cfd4b7929/screenshots/website-05-contact.png)

### `admin.wumingai.xyz` 实时访问统计（`vault` 站点）
![wuming-admin 访问统计](/Users/wuming/.gemini/antigravity/brain/6f1f23a3-03fe-405f-a703-841cfd4b7929/screenshots/website-08-admin-vault.png)

---

## 3. 代码提交与归档

- `wuming-admin`：`main` 已提交并推送（`28f4e5f`），单元测试 `21/21` 全绿。
- `wvault`：`website/`、`site-server/nginx/wuming-vault.conf`、`scripts/deploy-site.sh`、`scripts/sync-site-version.py`、测试截图与报告已就绪并推送到 `main`。
