import "./styles.css";
import { SafeAudioEngine } from "./audio/safeAudio";
import {
  changeCombination,
  deleteFile,
  depositPaths,
  exportWvault,
  extractFile,
  getStatus,
  hideWindow,
  isTauri,
  lockVault,
  minimizeWindow,
  openVaultFolder,
  pickExtractFolder,
  pickFilesToDeposit,
  pickSaveWvault,
  subscribeNativeDragDrop,
  subscribeTrayToggleSound,
  unlockVault,
  updateSettings,
  type ThemeId,
  type VaultItem,
  type VaultSettings,
  type VaultStatus,
} from "./bridge";

const THEMES: Array<{ id: ThemeId; label: string; tag: string }> = [
  { id: "dark", label: "暗夜枪灰", tag: "DARK" },
  { id: "retro", label: "博朗米白", tag: "RETRO" },
  { id: "brass", label: "复古黄铜", tag: "BRASS" },
  { id: "titanium", label: "原色钛银", tag: "TITAN" },
  { id: "stealth", label: "战术曜黑", tag: "STEALTH" },
];

const pad2 = (n: number) => String(((n % 100) + 100) % 100).padStart(2, "0");
const pad3 = (n: number) => String(n).padStart(3, "0");
const fmtSize = (b: number) => {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
};
const fmtTime = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

const audio = new SafeAudioEngine();

if (!isTauri()) {
  document.body.classList.add("browser-preview");
}

const appRoot = document.getElementById("app")!;
appRoot.innerHTML = `
  <div class="widget-stage">
    <div class="vault-shell">
      <div class="vault-shadow"></div>
      <div class="vault-chassis" id="vaultChassis">
        <span class="hex-bolt tl"></span>
        <span class="hex-bolt tr"></span>
        <span class="hex-bolt bl"></span>
        <span class="hex-bolt br"></span>

        <!-- Top CNC Drag Bar (NO visible mute icon on main face!) -->
        <div class="chassis-topbar" data-tauri-drag-region>
          <!-- Hidden Easter-egg: clicking the top speaker grille toggles sound silently -->
          <button class="speaker-grille" id="speakerGrille" aria-label="机械发声孔" title="V-05 机械声学开孔">
            <span></span><span></span><span></span><span></span><span></span><span></span>
            <span></span><span></span><span></span><span></span><span></span><span></span>
            <span></span><span></span><span></span><span></span>
          </button>

          <div class="micro-controls">
            <button class="micro-btn" id="openSettingsBtn" title="设置（主题 / 音效 / 密码）" aria-label="打开设置">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
            </button>
            <button class="micro-btn" id="minWinBtn" title="最小化" aria-label="最小化窗口">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
            </button>
            <button class="micro-btn" id="hideWinBtn" title="隐藏到系统托盘" aria-label="隐藏到托盘">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                <line x1="6" y1="6" x2="18" y2="18"></line>
                <line x1="18" y1="6" x2="6" y2="18"></line>
              </svg>
            </button>
          </div>
        </div>

        <!-- Night-Drop Slot (Encrypted while locked via X25519) -->
        <div class="night-drop" id="nightDropSlot" title="拖入文件/文件夹直接加密封装，或点击选择">
          <div class="slot-mouth-glow"></div>
          <div class="slot-flap"></div>
          <div class="slot-label">
            <strong>快速投递暗槽</strong>
            <span>NIGHT DROP</span>
          </div>
          <span class="slot-tag">拖入/选择</span>
        </div>

        <!-- OLED Status Display -->
        <div class="oled-module" aria-live="polite">
          <div class="oled-row-top">
            <div class="oled-brand">
              <span class="status-led" id="statusLed"></span>
              <span class="model-code">V-05</span>
              <span class="theme-pill" id="themePill">DARK</span>
            </div>
            <div class="oled-count">
              <span id="countLabel">SEALED</span>
              <strong id="oledCount">000</strong>
            </div>
          </div>

          <div class="oled-status-line" id="oledStatusLine">
            <span id="oledMsg">● LOCKED · 拨动刻度盘输入密码</span>
            <span id="autoLockText"></span>
          </div>

          <div class="oled-tumblers" id="oledTumblers">
            <div class="tumbler-slot active" data-step="0">
              <span class="tumbler-dir">↻</span>
              <span class="tumbler-val">00</span>
            </div>
            <span class="tumbler-arrow">›</span>
            <div class="tumbler-slot" data-step="1">
              <span class="tumbler-dir">↺</span>
              <span class="tumbler-val">--</span>
            </div>
            <span class="tumbler-arrow">›</span>
            <div class="tumbler-slot" data-step="2">
              <span class="tumbler-dir">↻</span>
              <span class="tumbler-val">--</span>
            </div>
          </div>
        </div>

        <!-- 3D Armored Door & Velvet Chamber -->
        <div class="vault-bay" id="vaultBay">
          <div class="vault-chamber">
            <div class="chamber-header">
              <span>金库内胆 · 拖入文件直接封存</span>
              <span class="chamber-badge" id="chamberBadge">AES-256-GCM</span>
            </div>

            <div class="chamber-list" id="chamberList"></div>

            <div class="chamber-footer">
              <button class="slam-btn" id="slamLockBtn">关门上锁 SLAM LOCK</button>
              <button class="chamber-sec-btn" id="chamberDepositBtn">投递</button>
            </div>
          </div>

          <button class="door-close-tab" id="doorCloseTab" title="点击门板关门上锁">关门</button>

          <div class="vault-door" id="vaultDoor">
            <span class="hinge top"></span>
            <span class="hinge bottom"></span>

            <div class="door-front">
              <div class="bolts-rail" aria-hidden="true">
                <div class="bolt"></div>
                <div class="bolt"></div>
                <div class="bolt"></div>
              </div>

              <div class="door-controls">
                <div class="dial-assembly" id="dialAssembly" tabindex="0" role="slider"
                     aria-label="机械密码拨盘" aria-valuemin="0" aria-valuemax="99" aria-valuenow="0">
                  <div class="dial-bezel-shadow"></div>
                  <div class="dial-pointer"></div>
                  <div class="dial-rotor" id="dialRotor">
                    <svg class="dial-svg" viewBox="0 0 220 220" id="dialSvg"></svg>
                  </div>
                  <svg class="dwell-ring" viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="3"></circle>
                    <circle id="dwellArc" cx="50" cy="50" r="45" fill="none" stroke="var(--accent)" stroke-width="3.2"
                            stroke-linecap="round" stroke-dasharray="282.74" stroke-dashoffset="282.74"></circle>
                  </svg>
                  <button class="dial-cap" id="dialConfirmBtn" title="点击确认当前数字（停顿 0.85s 自动入槽）">
                    <span class="dial-readout" id="dialReadout">00</span>
                    <span class="dial-sub" id="dialSub">按压确认</span>
                  </button>
                </div>

                <div class="handle-zone" id="handleZone" title="输入正确密码后旋开">
                  <div class="handle-hub"></div>
                  <div class="handle-arm"></div>
                </div>
              </div>

              <div class="door-caption">
                <span>LOCAL OFFLINE VAULT</span>
                <span>ARGON2ID · X25519</span>
              </div>
            </div>

            <div class="door-back">
              <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4">
                <rect x="4" y="10" width="16" height="10" rx="2"></rect>
                <path d="M8 10V7a4 4 0 0 1 8 0v3"></path>
              </svg>
              <span>STEEL DOOR · 42MM</span>
            </div>
          </div>
        </div>

        <!-- In-Chassis Settings Overlay -->
        <div class="settings-sheet" id="settingsSheet" aria-label="设置面板">
          <div class="settings-head">
            <h3>系统设置 · V-05</h3>
            <button class="settings-close" id="closeSettingsBtn">完成</button>
          </div>

          <div class="settings-body">
            <!-- 5 Hardware Themes -->
            <div class="s-group">
              <div class="s-label">
                <span>机身主题外观</span>
                <span id="settingsThemeName">暗夜枪灰</span>
              </div>
              <div class="theme-grid" id="themeGrid"></div>
            </div>

            <!-- Discreet Audio Settings -->
            <div class="s-group">
              <div class="s-label"><span>拟真机械音效</span><span>静音亦可用快捷键 M</span></div>
              <div class="s-card">
                <div class="s-row">
                  <div>
                    <strong>启用保险箱机械音效</strong>
                    <small>也可隐蔽点击顶部发声孔或系统托盘开关</small>
                  </div>
                  <button class="s-switch on" id="soundSwitch" role="switch" aria-checked="true"></button>
                </div>
                <div class="s-row" style="flex-direction:column;align-items:stretch;gap:4px;">
                  <div style="display:flex;justify-content:space-between;font-size:10.5px;">
                    <span>机械反馈音量</span>
                    <span id="volumeVal">88%</span>
                  </div>
                  <input type="range" class="s-slider" id="volumeSlider" min="0" max="100" value="88" />
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                  <button class="s-btn" id="previewUnlockAudioBtn">试听开锁机械声</button>
                  <button class="s-btn" id="previewSlamAudioBtn">试听甩门落锁声</button>
                </div>
              </div>
            </div>

            <!-- Security & Storage -->
            <div class="s-group">
              <div class="s-label"><span>安全与存储</span></div>
              <div class="s-card">
                <div class="s-row">
                  <div>
                    <strong>伪装密码（诱饵空库）</strong>
                    <small>输入 00-00-00 打开独立空白金库</small>
                  </div>
                  <button class="s-switch on" id="decoySwitch" role="switch" aria-checked="true"></button>
                </div>
                <div class="s-row">
                  <div>
                    <strong>窗口置顶</strong>
                    <small>保持保险柜悬浮于桌面最前端</small>
                  </div>
                  <button class="s-switch" id="aotSwitch" role="switch" aria-checked="false"></button>
                </div>
                <div class="s-row">
                  <span>投递方式</span>
                  <select class="s-select" id="depositModeSelect">
                    <option value="copy">保留原文件（安全）</option>
                    <option value="move">加密后覆写移除原文件</option>
                  </select>
                </div>
                <div class="s-row">
                  <span>闲置自动甩门</span>
                  <select class="s-select" id="autoLockSelect">
                    <option value="0">关闭</option>
                    <option value="60">60 秒</option>
                    <option value="300">5 分钟</option>
                  </select>
                </div>
              </div>
            </div>

            <!-- Change Combo -->
            <div class="s-group">
              <div class="s-label"><span>修改主密码（开锁后生效）</span></div>
              <div class="s-card">
                <div class="combo-row">
                  <input class="s-input" id="newCombo0" type="number" min="0" max="99" value="15" aria-label="第1组" />
                  <input class="s-input" id="newCombo1" type="number" min="0" max="99" value="40" aria-label="第2组" />
                  <input class="s-input" id="newCombo2" type="number" min="0" max="99" value="75" aria-label="第3组" />
                </div>
                <input class="s-input" id="newPassphrase" type="password" placeholder="可选附加口令（增强 Argon2id 抗暴力破解）" />
                <button class="s-btn primary" id="saveComboBtn">更新主密码</button>
                <div class="s-note" id="comboNote">初始演示密码：15 — 40 — 75（顺 → 逆 → 顺）。</div>
              </div>
            </div>

            <!-- Data Folder -->
            <div class="s-group">
              <button class="s-btn" id="openFolderBtn">在访达 / 资源管理器打开加密数据目录</button>
              <div class="s-note" id="vaultDirNote">本地目录：加载中...</div>
            </div>
          </div>
        </div>

        <div class="mini-toast" id="miniToast"></div>
      </div>
    </div>
  </div>
`;

/* =========================================================
   STATE & DOM REFS
   ========================================================= */
const el = {
  chassis: document.getElementById("vaultChassis")!,
  speakerGrille: document.getElementById("speakerGrille")!,
  openSettingsBtn: document.getElementById("openSettingsBtn")!,
  closeSettingsBtn: document.getElementById("closeSettingsBtn")!,
  settingsSheet: document.getElementById("settingsSheet")!,
  minWinBtn: document.getElementById("minWinBtn")!,
  hideWinBtn: document.getElementById("hideWinBtn")!,
  nightDropSlot: document.getElementById("nightDropSlot")!,
  statusLed: document.getElementById("statusLed")!,
  themePill: document.getElementById("themePill")!,
  countLabel: document.getElementById("countLabel")!,
  oledCount: document.getElementById("oledCount")!,
  oledStatusLine: document.getElementById("oledStatusLine")!,
  oledMsg: document.getElementById("oledMsg")!,
  autoLockText: document.getElementById("autoLockText")!,
  oledTumblers: document.getElementById("oledTumblers")!,
  vaultBay: document.getElementById("vaultBay")!,
  vaultDoor: document.getElementById("vaultDoor")!,
  doorCloseTab: document.getElementById("doorCloseTab")!,
  chamberBadge: document.getElementById("chamberBadge")!,
  chamberList: document.getElementById("chamberList")!,
  slamLockBtn: document.getElementById("slamLockBtn")!,
  chamberDepositBtn: document.getElementById("chamberDepositBtn")!,
  dialAssembly: document.getElementById("dialAssembly")!,
  dialRotor: document.getElementById("dialRotor")!,
  dialSvg: document.getElementById("dialSvg")!,
  dwellArc: document.getElementById("dwellArc")!,
  dialConfirmBtn: document.getElementById("dialConfirmBtn")!,
  dialReadout: document.getElementById("dialReadout")!,
  dialSub: document.getElementById("dialSub")!,
  handleZone: document.getElementById("handleZone")!,
  themeGrid: document.getElementById("themeGrid")!,
  settingsThemeName: document.getElementById("settingsThemeName")!,
  soundSwitch: document.getElementById("soundSwitch")!,
  volumeSlider: document.getElementById("volumeSlider") as HTMLInputElement,
  volumeVal: document.getElementById("volumeVal")!,
  previewUnlockAudioBtn: document.getElementById("previewUnlockAudioBtn")!,
  previewSlamAudioBtn: document.getElementById("previewSlamAudioBtn")!,
  decoySwitch: document.getElementById("decoySwitch")!,
  aotSwitch: document.getElementById("aotSwitch")!,
  depositModeSelect: document.getElementById("depositModeSelect") as HTMLSelectElement,
  autoLockSelect: document.getElementById("autoLockSelect") as HTMLSelectElement,
  newCombo0: document.getElementById("newCombo0") as HTMLInputElement,
  newCombo1: document.getElementById("newCombo1") as HTMLInputElement,
  newCombo2: document.getElementById("newCombo2") as HTMLInputElement,
  newPassphrase: document.getElementById("newPassphrase") as HTMLInputElement,
  saveComboBtn: document.getElementById("saveComboBtn")!,
  comboNote: document.getElementById("comboNote")!,
  openFolderBtn: document.getElementById("openFolderBtn")!,
  vaultDirNote: document.getElementById("vaultDirNote")!,
  miniToast: document.getElementById("miniToast")!,
};

let status: VaultStatus = {
  is_open: false,
  is_decoy: false,
  sealed_count: 0,
  pending_count: 0,
  has_custom_combo: false,
  vault_dir: "",
  settings: {
    theme: "dark",
    sound_enabled: true,
    sound_volume: 0.88,
    auto_lock_seconds: 60,
    always_on_top: false,
    deposit_mode: "copy",
    decoy_enabled: true,
  },
};

let items: VaultItem[] = [];
let dialValue = 0;
let dialRotationDeg = 0;
let lastDialDir = 0;
let entered: number[] = [];
let isBusy = false;
let dwellTimer: number | null = null;
let dwellRaf: number | null = null;
let dwellStart = 0;
let autoLockTimer: number | null = null;
let autoLockRemaining = 0;
let toastTimer: number | null = null;

const DWELL_MS = 850;
const ARC_CIRC = 2 * Math.PI * 45;

/* =========================================================
   HELPERS & UI SYNC
   ========================================================= */
function showToast(msg: string) {
  el.miniToast.textContent = msg;
  el.miniToast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.miniToast.classList.remove("show"), 2200);
}

function setOledMsg(msg: string, tone: "normal" | "amber" | "error" = "normal") {
  el.oledMsg.textContent = msg;
  el.oledStatusLine.className =
    "oled-status-line" + (tone === "error" ? " is-error" : tone === "amber" ? " is-amber" : "");
}

function applyTheme(theme: ThemeId) {
  document.documentElement.setAttribute("data-theme", theme);
  const meta = THEMES.find((t) => t.id === theme) || THEMES[0];
  el.themePill.textContent = meta.tag;
  el.settingsThemeName.textContent = meta.label;
  el.themeGrid.querySelectorAll(".theme-card").forEach((c) => {
    c.classList.toggle("active", (c as HTMLElement).dataset.theme === theme);
  });
}

function syncSwitch(btn: HTMLElement, on: boolean) {
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-checked", String(on));
}

function syncSettingsUi(s: VaultSettings) {
  applyTheme(s.theme);
  audio.configure(s.sound_enabled, s.sound_volume);
  syncSwitch(el.soundSwitch, s.sound_enabled);
  const pct = Math.round(s.sound_volume * 100);
  el.volumeSlider.value = String(pct);
  el.volumeVal.textContent = `${pct}%`;
  syncSwitch(el.decoySwitch, s.decoy_enabled);
  syncSwitch(el.aotSwitch, s.always_on_top);
  el.depositModeSelect.value = s.deposit_mode;
  el.autoLockSelect.value = String(s.auto_lock_seconds);
  el.vaultDirNote.textContent = `本地加密目录：${status.vault_dir}`;
  el.comboNote.textContent = status.has_custom_combo
    ? "已使用自定义主密码；开锁后可随时更新。"
    : "首次默认演示密码：15 — 40 — 75（顺 → 逆 → 顺），建议开锁后修改。";
}

function updateTumblerUi() {
  const slots = el.oledTumblers.querySelectorAll(".tumbler-slot");
  slots.forEach((slot, i) => {
    const valNode = slot.querySelector(".tumbler-val")!;
    slot.classList.remove("active", "locked");
    if (i < entered.length) {
      slot.classList.add("locked");
      valNode.textContent = pad2(entered[i]);
    } else if (i === entered.length && !status.is_open) {
      slot.classList.add("active");
      valNode.textContent = pad2(dialValue);
    } else {
      valNode.textContent = "--";
    }
  });
  el.oledCount.textContent = pad3(status.sealed_count);
  el.countLabel.textContent =
    !status.is_open && status.pending_count > 0 ? `SEALED+${status.pending_count}` : "SEALED";
}

function renderChamber() {
  el.chamberBadge.textContent = status.is_decoy ? "DECOY 诱饵空库" : "AES-256-GCM";
  el.chamberBadge.className = "chamber-badge" + (status.is_decoy ? " is-decoy" : "");

  el.chamberList.innerHTML = "";
  if (items.length === 0) {
    el.chamberList.innerHTML = `
      <div class="chamber-empty">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.7">
          <rect x="3" y="7" width="18" height="13" rx="2"></rect>
          <path d="M8 7V5a4 4 0 0 1 8 0v2"></path>
        </svg>
        <div>${status.is_decoy ? "此诱饵金库当前为空" : "金库内暂无加密文件"}</div>
        <div style="font-size:10px;opacity:0.7;">拖入文件或点击下方「投递」加密封存</div>
      </div>`;
    updateTumblerUi();
    return;
  }

  for (const item of items) {
    const row = document.createElement("div");
    row.className = "v-item";
    row.innerHTML = `
      <div class="v-item-icon">${item.ext.slice(0, 4)}</div>
      <div class="v-item-meta">
        <div class="v-item-name" title="${item.name}">${item.name}</div>
        <div class="v-item-sub">
          <span>${fmtSize(item.size)}</span>
          <span class="cipher-pill">.wvault</span>
          ${item.via_night_drop ? `<span class="drop-pill">暗槽</span>` : ""}
          <span>${fmtTime(item.stored_at_ms)}</span>
        </div>
      </div>
      <div class="v-item-actions">
        <button class="v-btn" data-act="export" title="导出原始 .wvault 密文">密文</button>
        <button class="v-btn restore" data-act="extract">取出</button>
        <button class="v-btn destroy" data-act="delete" title="覆写零并彻底销毁">✕</button>
      </div>
    `;
    row.querySelector('[data-act="export"]')?.addEventListener("click", async () => {
      resetAutoLock();
      const dest = await pickSaveWvault(item.name);
      if (!dest) return;
      try {
        await exportWvault(item.id, dest);
        showToast("已导出原始 .wvault 密文");
      } catch (e) {
        showToast(String(e));
      }
    });
    row.querySelector('[data-act="extract"]')?.addEventListener("click", async () => {
      resetAutoLock();
      const destDir = await pickExtractFolder();
      if (!destDir) return;
      try {
        await extractFile(item.id, destDir);
        audio.playTumblerEngage(1);
        showToast(`已解密取出：${item.name}`);
      } catch (e) {
        showToast(String(e));
      }
    });
    row.querySelector('[data-act="delete"]')?.addEventListener("click", async () => {
      resetAutoLock();
      try {
        const res = await deleteFile(item.id);
        status = res.status;
        items = res.items;
        audio.playSlamLock();
        renderChamber();
        showToast(`已覆写销毁：${item.name}`);
      } catch (e) {
        showToast(String(e));
      }
    });
    el.chamberList.appendChild(row);
  }
  updateTumblerUi();
}

function buildThemeGrid() {
  el.themeGrid.innerHTML = "";
  for (const t of THEMES) {
    const btn = document.createElement("button");
    btn.className = "theme-card";
    btn.dataset.theme = t.id;
    btn.innerHTML = `<span class="t-swatch ${t.id}"></span><span>${t.label.slice(0, 2)}</span>`;
    btn.title = t.label;
    btn.addEventListener("click", async () => {
      audio.playDialTick(true, false);
      applyTheme(t.id);
      status = await updateSettings({ theme: t.id });
    });
    el.themeGrid.appendChild(btn);
  }
}

function buildDialSvg() {
  const ns = "http://www.w3.org/2000/svg";
  const mk = (tag: string, attrs: Record<string, string | number>) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const g = el.dialSvg;
  g.innerHTML = "";
  g.appendChild(mk("circle", { cx: 110, cy: 110, r: 106, fill: "var(--dial-outer)", stroke: "rgba(255,255,255,0.12)", "stroke-width": 1.2 }));
  g.appendChild(mk("circle", { cx: 110, cy: 110, r: 96, fill: "var(--dial-face)", stroke: "rgba(255,255,255,0.06)", "stroke-width": 1 }));
  g.appendChild(mk("circle", { cx: 110, cy: 110, r: 62, fill: "none", stroke: "rgba(255,255,255,0.08)", "stroke-width": 1 }));

  for (let i = 0; i < 60; i++) {
    const a = ((i * 6 - 90) * Math.PI) / 180;
    g.appendChild(mk("circle", {
      cx: (110 + Math.cos(a) * 101).toFixed(2),
      cy: (110 + Math.sin(a) * 101).toFixed(2),
      r: 1.15,
      fill: "rgba(255,255,255,0.18)",
    }));
  }

  for (let i = 0; i < 100; i++) {
    const deg = i * 3.6;
    const rad = ((deg - 90) * Math.PI) / 180;
    const isTen = i % 10 === 0;
    const isFive = i % 5 === 0;
    const rOut = 94;
    const rIn = isTen ? 80 : isFive ? 84 : 88.5;
    g.appendChild(mk("line", {
      x1: (110 + Math.cos(rad) * rOut).toFixed(2),
      y1: (110 + Math.sin(rad) * rOut).toFixed(2),
      x2: (110 + Math.cos(rad) * rIn).toFixed(2),
      y2: (110 + Math.sin(rad) * rIn).toFixed(2),
      stroke: isFive ? "var(--dial-tick-major)" : "var(--dial-tick)",
      "stroke-width": isTen ? 2 : isFive ? 1.4 : 0.9,
      "stroke-linecap": "round",
      opacity: isFive ? "1" : "0.62",
    }));
    if (isFive) {
      const rTxt = 70.5;
      const tx = 110 + Math.cos(rad) * rTxt;
      const ty = 110 + Math.sin(rad) * rTxt;
      const text = mk("text", {
        x: tx.toFixed(2),
        y: ty.toFixed(2),
        fill: isTen ? "var(--dial-tick-major)" : "var(--dial-tick)",
        "font-size": isTen ? 9.5 : 7.5,
        "font-weight": isTen ? 800 : 600,
        "font-family": "ui-monospace, SF Mono, Menlo, monospace",
        "text-anchor": "middle",
        "dominant-baseline": "central",
        transform: `rotate(${deg} ${tx.toFixed(2)} ${ty.toFixed(2)})`,
      });
      text.textContent = pad2(i);
      g.appendChild(text);
    }
  }
}

/* =========================================================
   DIAL MECHANICS & UNLOCK / SLAM LOCK SEQUENCES
   ========================================================= */
function clearDwell() {
  if (dwellTimer) clearTimeout(dwellTimer);
  if (dwellRaf) cancelAnimationFrame(dwellRaf);
  dwellTimer = null;
  dwellRaf = null;
  el.dwellArc.style.strokeDashoffset = String(ARC_CIRC);
}

function scheduleDwell() {
  clearDwell();
  if (status.is_open || isBusy) return;
  dwellStart = performance.now();
  const frame = (now: number) => {
    const p = Math.min(1, (now - dwellStart) / DWELL_MS);
    el.dwellArc.style.strokeDashoffset = String(ARC_CIRC * (1 - p));
    if (p < 1 && dwellTimer) dwellRaf = requestAnimationFrame(frame);
  };
  dwellRaf = requestAnimationFrame(frame);
  dwellTimer = window.setTimeout(() => {
    clearDwell();
    void commitCurrentDigit();
  }, DWELL_MS);
}

function applyDialVisual(autoEase = false) {
  el.dialRotor.classList.toggle("is-auto", autoEase);
  el.dialRotor.style.transform = `rotate(${dialRotationDeg}deg)`;
  el.dialReadout.textContent = pad2(dialValue);
  el.dialAssembly.setAttribute("aria-valuenow", String(dialValue));
  updateTumblerUi();
}

function stepDial(delta: number, autoMode = false) {
  if (status.is_open || (isBusy && !autoMode)) return;
  const dir = delta > 0 ? 1 : delta < 0 ? -1 : 0;
  const dirChanged = dir !== 0 && lastDialDir !== 0 && dir !== lastDialDir;
  if (dir !== 0) lastDialDir = dir;

  dialValue = (dialValue + delta + 100) % 100;
  dialRotationDeg -= delta * 3.6;
  applyDialVisual(autoMode);
  audio.playDialTick(dialValue % 5 === 0, dirChanged);

  if (!autoMode) {
    el.dialSub.textContent = `停顿确认 #${entered.length + 1}`;
    scheduleDwell();
  }
}

async function commitCurrentDigit() {
  if (status.is_open || isBusy || entered.length >= 3) return;
  clearDwell();
  const stepIdx = entered.length;
  entered.push(dialValue);
  audio.playTumblerEngage(stepIdx);
  updateTumblerUi();

  if (entered.length < 3) {
    const next = entered.length + 1;
    el.dialSub.textContent = `输入第 ${next} 组`;
    setOledMsg(`● LOCKED · 已入槽 #${entered.length}，请${next === 2 ? "逆时针 ↺" : "顺时针 ↻"}`, "amber");
    return;
  }

  isBusy = true;
  const comboTuple: [number, number, number] = [entered[0], entered[1], entered[2]];
  try {
    const res = await unlockVault(comboTuple, el.newPassphrase.value || "");
    status = res.status;
    items = res.items;

    el.dialSub.textContent = "解锁成功";
    setOledMsg(
      status.is_decoy ? "◇ DECOY · 诱饵金库开启中..." : "● VERIFIED · 门栓缩回中..."
    );
    audio.playUnlockSequence();
    el.vaultDoor.classList.add("bolts-retracted");
    window.setTimeout(() => el.vaultDoor.classList.add("handle-turned"), 210);
    window.setTimeout(() => {
      el.statusLed.className = "status-led " + (status.is_decoy ? "decoy" : "open");
      el.vaultBay.classList.add("is-open");
      el.vaultDoor.classList.add("is-open");
      renderChamber();
      if (status.is_decoy) {
        setOledMsg("◇ DECOY OPEN · 独立空白诱饵金库");
      } else if (res.ingested_drops > 0) {
        setOledMsg(`● UNLOCKED · 已自动收纳入库 ${res.ingested_drops} 项`);
        showToast(`暗槽已自动解封收纳入库 ${res.ingested_drops} 个文件`);
      } else {
        setOledMsg("● UNLOCKED · 安全门已开启");
      }
      isBusy = false;
      resetAutoLock();
    }, 460);
  } catch {
    audio.playLockedRattle();
    el.statusLed.className = "status-led error";
    el.dialSub.textContent = "密码错误";
    setOledMsg("✕ ACCESS DENIED · 密码错误已归零", "error");
    el.chassis.classList.remove("is-shaking");
    void el.chassis.offsetWidth;
    el.chassis.classList.add("is-shaking");
    window.setTimeout(() => {
      entered = [];
      el.statusLed.className = "status-led";
      el.dialSub.textContent = "按压确认";
      updateTumblerUi();
      setOledMsg(
        status.has_custom_combo
          ? "● LOCKED · 拨动刻度盘输入密码"
          : "● LOCKED · 默认 15-40-75"
      );
      isBusy = false;
    }, 900);
  }
}

async function slamCloseVault() {
  if (!status.is_open && entered.length === 0) return;
  stopAutoLock();
  clearDwell();
  isBusy = true;

  el.vaultDoor.classList.add("is-closing");
  el.vaultDoor.classList.remove("is-open");
  el.vaultBay.classList.remove("is-open");

  status = await lockVault();
  items = [];
  entered = [];

  window.setTimeout(() => {
    el.vaultDoor.classList.remove("handle-turned", "bolts-retracted", "is-closing");
    el.chassis.classList.remove("is-slamming");
    void el.chassis.offsetWidth;
    el.chassis.classList.add("is-slamming");
    audio.playSlamLock();

    const scramble = Math.floor(Math.random() * 24) + 7;
    dialValue = (dialValue + scramble) % 100;
    dialRotationDeg -= scramble * 3.6;
    applyDialVisual(true);

    el.statusLed.className = "status-led";
    el.dialSub.textContent = "按压确认";
    setOledMsg("● LOCKED · 门栓已落锁，拨盘已打乱");
    isBusy = false;
  }, 340);
}

function stopAutoLock() {
  if (autoLockTimer) clearInterval(autoLockTimer);
  autoLockTimer = null;
  autoLockRemaining = 0;
  el.autoLockText.textContent = "";
}

function resetAutoLock() {
  stopAutoLock();
  const secs = status.settings.auto_lock_seconds;
  if (!status.is_open || secs <= 0) return;
  autoLockRemaining = secs;
  el.autoLockText.textContent = `AUTO ${autoLockRemaining}s`;
  autoLockTimer = window.setInterval(() => {
    autoLockRemaining -= 1;
    if (autoLockRemaining <= 0) {
      stopAutoLock();
      void slamCloseVault();
      showToast("闲置超时，已自动甩门落锁");
    } else {
      el.autoLockText.textContent = `AUTO ${autoLockRemaining}s`;
    }
  }, 1000);
}

/* =========================================================
   DEPOSIT & DISCREET SOUND TOGGLE
   ========================================================= */
function animateSwallow(label: string) {
  const chip = document.createElement("div");
  chip.className = "drop-swallow-chip";
  chip.textContent = `🔒 ${label}`;
  el.nightDropSlot.classList.add("is-receiving");
  el.nightDropSlot.appendChild(chip);
  window.setTimeout(() => {
    chip.remove();
    el.nightDropSlot.classList.remove("is-receiving");
  }, 620);
}

async function handleDepositPaths(paths: string[]) {
  if (!paths.length) return;
  try {
    audio.playNightDrop();
    const res = await depositPaths(paths);
    status = res.status;
    if (res.items) items = res.items;
    const first = res.names[0] || "文件";
    animateSwallow(res.names.length > 1 ? `${first} 等 ${res.names.length} 项` : first);
    if (status.is_open) {
      renderChamber();
      resetAutoLock();
      setOledMsg(`● SEALED · 已封存 ${res.added_count} 项`);
    } else {
      updateTumblerUi();
      setOledMsg(`● NIGHT DROP · 已密文投递 ${res.added_count} 项`);
    }
    showToast(`已加密封存 ${res.added_count} 项`);
  } catch (e) {
    showToast(`封存失败：${String(e)}`);
  }
}

async function toggleSoundDiscreetly() {
  const next = !status.settings.sound_enabled;
  status = await updateSettings({ sound_enabled: next });
  syncSettingsUi(status.settings);
  if (next) audio.playDialTick(true, false);
  const prev = el.oledMsg.textContent || "";
  setOledMsg(next ? "● AUDIO ON · 机械音效已开启" : "● AUDIO MUTED · 机械音效已静音", "amber");
  window.setTimeout(() => {
    if (el.oledMsg.textContent?.includes("AUDIO")) {
      setOledMsg(prev);
    }
  }, 1200);
}

/* =========================================================
   EVENT WIRING
   ========================================================= */
let wheelAcc = 0;
el.dialAssembly.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) >= 22) {
      const dir = wheelAcc > 0 ? 1 : -1;
      wheelAcc = 0;
      stepDial(dir, false);
    }
  },
  { passive: false }
);

let draggingDial = false;
let lastAngle = 0;
let dragAccum = 0;
const ptrAngle = (ev: PointerEvent) => {
  const r = el.dialAssembly.getBoundingClientRect();
  return (Math.atan2(ev.clientY - (r.top + r.height / 2), ev.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
};

el.dialAssembly.addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest("#dialConfirmBtn") || status.is_open || isBusy) return;
  draggingDial = true;
  lastAngle = ptrAngle(e);
  dragAccum = 0;
  el.dialAssembly.setPointerCapture(e.pointerId);
  el.dialAssembly.focus();
});
el.dialAssembly.addEventListener("pointermove", (e) => {
  if (!draggingDial) return;
  const cur = ptrAngle(e);
  let diff = cur - lastAngle;
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  lastAngle = cur;
  dragAccum += diff;
  if (Math.abs(dragAccum) >= 3.6) {
    const ticks = Math.trunc(dragAccum / 3.6);
    dragAccum -= ticks * 3.6;
    stepDial(-ticks, false);
  }
});
el.dialAssembly.addEventListener("pointerup", () => { draggingDial = false; });
el.dialAssembly.addEventListener("pointercancel", () => { draggingDial = false; });

el.dialConfirmBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  void commitCurrentDigit();
});

el.dialAssembly.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); stepDial(1); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); stepDial(-1); }
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void commitCurrentDigit(); }
});

// Global discreet mute hotkey: M
window.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  if (e.key.toLowerCase() === "m") {
    void toggleSoundDiscreetly();
  }
});

// Hidden Easter-egg: clicking the top speaker grille silently toggles mute
el.speakerGrille.addEventListener("click", () => {
  void toggleSoundDiscreetly();
});

el.handleZone.addEventListener("click", () => {
  if (status.is_open || isBusy) return;
  audio.playLockedRattle();
  el.chassis.classList.remove("is-shaking");
  void el.chassis.offsetWidth;
  el.chassis.classList.add("is-shaking");
  setOledMsg("● LOCKED · 请先拨动密码盘开锁", "amber");
});

el.slamLockBtn.addEventListener("click", () => void slamCloseVault());
el.doorCloseTab.addEventListener("click", () => void slamCloseVault());

const triggerPickFiles = async () => {
  if (isTauri()) {
    const picked = await pickFilesToDeposit(false);
    if (picked.length) await handleDepositPaths(picked);
  } else {
    await handleDepositPaths([`/demo/机密文档_${Math.floor(Math.random() * 90 + 10)}.pdf`]);
  }
};
el.nightDropSlot.addEventListener("click", () => void triggerPickFiles());
el.chamberDepositBtn.addEventListener("click", () => void triggerPickFiles());

// Settings drawer
el.openSettingsBtn.addEventListener("click", () => {
  syncSettingsUi(status.settings);
  el.settingsSheet.classList.add("open");
});
el.closeSettingsBtn.addEventListener("click", () => el.settingsSheet.classList.remove("open"));
el.minWinBtn.addEventListener("click", () => void minimizeWindow());
el.hideWinBtn.addEventListener("click", () => void hideWindow());

el.soundSwitch.addEventListener("click", async () => {
  const next = !status.settings.sound_enabled;
  status = await updateSettings({ sound_enabled: next });
  syncSettingsUi(status.settings);
  if (next) audio.playDialTick(true, false);
});
el.volumeSlider.addEventListener("input", () => {
  const v = Number(el.volumeSlider.value) / 100;
  el.volumeVal.textContent = `${el.volumeSlider.value}%`;
  audio.configure(status.settings.sound_enabled, v);
});
el.volumeSlider.addEventListener("change", async () => {
  const v = Number(el.volumeSlider.value) / 100;
  status = await updateSettings({ sound_volume: v });
  audio.playDialTick(true, false);
});
el.previewUnlockAudioBtn.addEventListener("click", () => audio.playUnlockSequence());
el.previewSlamAudioBtn.addEventListener("click", () => audio.playSlamLock());

el.decoySwitch.addEventListener("click", async () => {
  status = await updateSettings({ decoy_enabled: !status.settings.decoy_enabled });
  syncSettingsUi(status.settings);
});
el.aotSwitch.addEventListener("click", async () => {
  status = await updateSettings({ always_on_top: !status.settings.always_on_top });
  syncSettingsUi(status.settings);
});
el.depositModeSelect.addEventListener("change", async () => {
  status = await updateSettings({ deposit_mode: el.depositModeSelect.value as "copy" | "move" });
  showToast(status.settings.deposit_mode === "move" ? "已切换：加密后覆写移除原文件" : "已切换：保留原文件");
});
el.autoLockSelect.addEventListener("change", async () => {
  status = await updateSettings({ auto_lock_seconds: Number(el.autoLockSelect.value) });
  resetAutoLock();
});

el.saveComboBtn.addEventListener("click", async () => {
  if (!status.is_open || status.is_decoy) {
    showToast("请先使用主密码开锁后再修改");
    return;
  }
  const c: [number, number, number] = [
    Math.min(99, Math.max(0, parseInt(el.newCombo0.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.newCombo1.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.newCombo2.value, 10) || 0)),
  ];
  try {
    status = await changeCombination(c, el.newPassphrase.value || "");
    syncSettingsUi(status.settings);
    audio.playTumblerEngage(2);
    showToast(`主密码已更新：${c.map(pad2).join(" — ")}`);
  } catch (e) {
    showToast(String(e));
  }
});

el.openFolderBtn.addEventListener("click", () => {
  void openVaultFolder();
});

/* Browser fallback drag/drop for dev preview */
el.chassis.addEventListener("dragover", (e) => {
  e.preventDefault();
  el.chassis.classList.add("drag-hover");
});
el.chassis.addEventListener("dragleave", () => el.chassis.classList.remove("drag-hover"));
el.chassis.addEventListener("drop", (e) => {
  e.preventDefault();
  el.chassis.classList.remove("drag-hover");
  if (!isTauri() && e.dataTransfer?.files?.length) {
    void handleDepositPaths(Array.from(e.dataTransfer.files).map((f) => f.name));
  }
});

/* =========================================================
   BOOTSTRAP
   ========================================================= */
async function boot() {
  buildThemeGrid();
  buildDialSvg();
  status = await getStatus();
  syncSettingsUi(status.settings);
  applyDialVisual(false);
  updateTumblerUi();
  setOledMsg(
    status.has_custom_combo ? "● LOCKED · 拨动刻度盘输入密码" : "● LOCKED · 默认 15-40-75"
  );

  await subscribeNativeDragDrop(
    (hovering) => el.chassis.classList.toggle("drag-hover", hovering),
    (paths) => void handleDepositPaths(paths)
  );
  await subscribeTrayToggleSound(() => void toggleSoundDiscreetly());
}

void boot();

// Expose lightweight helper for automated screenshot QA
(window as unknown as Record<string, unknown>).__WVAULT__ = {
  openSettings: () => el.openSettingsBtn.click(),
  closeSettings: () => el.closeSettingsBtn.click(),
  setTheme: async (t: ThemeId) => {
    applyTheme(t);
    status = await updateSettings({ theme: t });
  },
  autoUnlockDefault: async () => {
    entered = [15, 40];
    dialValue = 75;
    dialRotationDeg = -75 * 3.6;
    applyDialVisual(true);
    await commitCurrentDigit();
  },
  slamLock: () => slamCloseVault(),
  getState: () => ({ isOpen: status.is_open, theme: status.settings.theme, sealed: status.sealed_count }),
};
