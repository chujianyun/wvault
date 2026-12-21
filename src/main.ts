import "./styles.css";
import { SafeAudioEngine } from "./audio/safeAudio";
import {
  changeCombination,
  completeInitialSetup,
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
  recoverAndResetCombo,
  subscribeNativeDragDrop,
  subscribeTrayToggleSound,
  unlockVault,
  updateRecoveryQa,
  updateSettings,
  verifyRecoveryAnswer,
  type SafeStyleId,
  type VaultItem,
  type VaultSettings,
  type VaultStatus,
} from "./bridge";

const STYLES: Array<{ id: SafeStyleId; name: string; tag: string }> = [
  { id: "industrial", name: "工业极简", tag: "INDUSTRIAL" },
  { id: "bank", name: "银行金库", tag: "BANK VAULT" },
  { id: "braun", name: "博朗复古", tag: "BRAUN 1968" },
  { id: "antique", name: "古董黄铜", tag: "ANTIQUE" },
  { id: "cyber", name: "赛博装甲", tag: "CYBER" },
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
if (!isTauri()) document.body.classList.add("browser-preview");

const appRoot = document.getElementById("app")!;
appRoot.innerHTML = `
  <div class="widget-stage">
    <div class="vault-shell">
      <div class="vault-shadow"></div>
      <div class="vault-chassis" id="vaultChassis">
        <!-- Hardware Structural Ornaments (per style) -->
        <div class="hw-deco">
          <span class="hex-bolt tl"></span>
          <span class="hex-bolt tr"></span>
          <span class="hex-bolt bl"></span>
          <span class="hex-bolt br"></span>
          <div class="rivet-frame" id="rivetFrame"></div>
          <div class="brass-corners">
            <div class="brass-corner tl"></div>
            <div class="brass-corner tr"></div>
            <div class="brass-corner bl"></div>
            <div class="brass-corner br"></div>
          </div>
          <div class="hazard-stripe"></div>
          <div class="braun-stripe">
            <i style="background:#e04a1e"></i>
            <i style="background:#eab308"></i>
            <i style="background:#2563eb"></i>
          </div>
        </div>
        <div class="bank-plaque">◆ WUMING RESERVE · NO.05 ◆</div>

        <!-- Top CNC Drag Bar (NO mute icon on main face!) -->
        <div class="chassis-topbar" data-tauri-drag-region>
          <button class="speaker-grille" id="speakerGrille" aria-label="机械发声孔" title="V-05 声学开孔">
            <span></span><span></span><span></span><span></span><span></span><span></span>
            <span></span><span></span><span></span><span></span>
          </button>
          <span class="brand-center" data-tauri-drag-region>悟鸣文件保险箱</span>
          <div class="micro-controls">
            <button class="micro-btn" id="openSettingsBtn" title="设置" aria-label="打开设置">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
            </button>
            <button class="micro-btn" id="minWinBtn" title="最小化" aria-label="最小化">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
            </button>
            <button class="micro-btn" id="hideWinBtn" title="隐藏到托盘" aria-label="隐藏到托盘">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
                <line x1="6" y1="6" x2="18" y2="18"></line>
                <line x1="18" y1="6" x2="6" y2="18"></line>
              </svg>
            </button>
          </div>
        </div>

        <!-- Night-Drop Slot -->
        <div class="night-drop" id="nightDropSlot" title="拖入文件/文件夹直接加密移入（记住原路径）">
          <div class="slot-mouth-glow"></div>
          <div class="slot-flap"></div>
          <div class="slot-label">
            <strong>快速投递暗槽</strong>
            <span>NIGHT DROP</span>
          </div>
          <span class="slot-tag" id="slotModeTag">移入加密</span>
        </div>

        <!-- OLED Display -->
        <div class="oled-module" aria-live="polite">
          <div class="oled-row-top">
            <div class="oled-brand">
              <span class="status-led" id="statusLed"></span>
              <span class="model-code">V-05</span>
              <span class="style-pill-oled" id="oledStyleTag">BANK VAULT</span>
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
            <div class="tumbler-slot active" data-step="0"><span class="tumbler-dir">↻</span><span class="tumbler-val">00</span></div>
            <span class="tumbler-arrow">›</span>
            <div class="tumbler-slot" data-step="1"><span class="tumbler-dir">↺</span><span class="tumbler-val">--</span></div>
            <span class="tumbler-arrow">›</span>
            <div class="tumbler-slot" data-step="2"><span class="tumbler-dir">↻</span><span class="tumbler-val">--</span></div>
          </div>
        </div>

        <!-- 3D Armored Door & Velvet Chamber -->
        <div class="vault-bay" id="vaultBay">
          <div class="vault-chamber">
            <div class="chamber-header">
              <span>金库内胆 · 已记住原始路径</span>
              <span class="chamber-badge" id="chamberBadge">AES-256-GCM</span>
            </div>
            <div class="chamber-list" id="chamberList"></div>
            <div class="chamber-footer">
              <button class="slam-btn" id="slamLockBtn">关门上锁 SLAM LOCK</button>
              <button class="chamber-sec-btn" id="chamberDepositBtn">投递</button>
            </div>
          </div>

          <button class="door-close-tab" id="doorCloseTab" title="关门上锁">关门</button>

          <div class="vault-door" id="vaultDoor">
            <div class="door-front">
              <div class="bolts-rail" aria-hidden="true">
                <div class="bolt"></div>
                <div class="bolt"></div>
                <div class="bolt"></div>
              </div>

              <div class="door-controls">
                <div class="dial-assembly" id="dialAssembly" tabindex="0" role="slider"
                     aria-label="机械密码拨盘" aria-valuemin="0" aria-valuemax="99" aria-valuenow="0">
                  <div class="dial-pointer"></div>
                  <div class="dial-rotor" id="dialRotor">
                    <svg class="dial-svg" viewBox="0 0 220 220" id="dialSvg"></svg>
                  </div>
                  <svg class="dwell-ring" viewBox="0 0 100 100" aria-hidden="true">
                    <circle cx="50" cy="50" r="45" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="3"></circle>
                    <circle id="dwellArc" cx="50" cy="50" r="45" fill="none" stroke="var(--accent)" stroke-width="3.2"
                            stroke-linecap="round" stroke-dasharray="282.74" stroke-dashoffset="282.74"></circle>
                  </svg>
                  <button class="dial-cap" id="dialConfirmBtn" title="点击锁定数字（停顿 0.85s 自动入槽）">
                    <span class="dial-readout" id="dialReadout">00</span>
                    <span class="dial-sub" id="dialSub">按压确认</span>
                  </button>
                </div>
                <div class="handle-zone" id="handleZone" title="输入正确密码后旋开"></div>
              </div>

              <div class="door-caption">
                <span>LOCAL OFFLINE VAULT</span>
                <button class="forgot-btn" id="openRecoveryBtn">忘记密码？</button>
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

        <!-- FIRST-RUN ONBOARDING SHEET -->
        <div class="settings-sheet" id="onboardingSheet" aria-label="首次使用初始化">
          <div class="settings-head">
            <h3>欢迎使用 · 悟鸣文件保险箱</h3>
          </div>
          <div class="settings-body">
            <div class="intro-box">
              首次启动请设置 <strong>3 组初始密码</strong>，并<strong>自定义</strong>一个恢复问题与答案。忘记密码时，答对即可重设密码，文件 100% 保留。
            </div>
            <div class="s-group">
              <div class="s-label"><span>1. 初始机械密码（00–99）</span></div>
              <div class="combo-row">
                <input class="s-input" id="initC0" type="number" min="0" max="99" value="15" aria-label="第1组" />
                <input class="s-input" id="initC1" type="number" min="0" max="99" value="40" aria-label="第2组" />
                <input class="s-input" id="initC2" type="number" min="0" max="99" value="75" aria-label="第3组" />
              </div>
            </div>
            <div class="s-group">
              <div class="s-label"><span>2. 自定义恢复问题（自由输入）</span></div>
              <input class="s-input" id="initQuestion" type="text" placeholder="自由输入你的问题，如：只有我知道的暗号？" />
              <div class="chip-row">
                <button class="q-chip" type="button" data-q="我第一只宠物的名字？">宠物名字</button>
                <button class="q-chip" type="button" data-q="只有我知道的暗号是什么？">专属暗号</button>
                <button class="q-chip" type="button" data-q="我最难忘的旅行城市？">旅行城市</button>
              </div>
            </div>
            <div class="s-group">
              <div class="s-label"><span>3. 自定义恢复答案（Argon2id 加密，不存明文）</span></div>
              <input class="s-input" id="initAnswer" type="text" placeholder="自由输入你的答案（忽略首尾空格与大小写）" />
            </div>
            <button class="s-btn primary" id="finishInitBtn">完成初始化并启用保险箱</button>
          </div>
        </div>

        <!-- FORGOT PASSWORD RECOVERY SHEET -->
        <div class="settings-sheet" id="recoverySheet" aria-label="密码恢复">
          <div class="settings-head">
            <h3>密码恢复 · 自定义密保</h3>
            <button class="settings-close" id="closeRecoveryBtn">返回</button>
          </div>
          <div class="settings-body">
            <div id="recoveryStep1" style="display:flex;flex-direction:column;gap:10px;">
              <div class="intro-box">回答你自定义的恢复问题，验证通过后将解封主密钥并允许重新设置新密码。</div>
              <div class="s-card">
                <div class="s-label"><span>你的自定义问题</span></div>
                <div id="recoveryQuestionText" style="font-size:13px;font-weight:700;">—</div>
              </div>
              <div class="s-group">
                <div class="s-label"><span>请输入答案</span></div>
                <input class="s-input" id="verifyAnswerInp" type="text" placeholder="输入自定义答案..." />
                <div id="recoveryErrorText" style="display:none;font-size:12.5px;color:#ff7b72;">✕ 答案不正确，请重试</div>
              </div>
              <button class="s-btn primary" id="verifyAnswerBtn">验证答案并重设密码</button>
            </div>
            <div id="recoveryStep2" style="display:none;flex-direction:column;gap:10px;">
              <div class="intro-box" style="border-color:rgba(61,255,143,0.45);background:rgba(61,255,143,0.08);">
                ✓ 验证通过！请设置新的 3 组机械密码，原有加密文件 100% 保留。
              </div>
              <div class="combo-row">
                <input class="s-input" id="resetC0" type="number" min="0" max="99" value="18" />
                <input class="s-input" id="resetC1" type="number" min="0" max="99" value="52" />
                <input class="s-input" id="resetC2" type="number" min="0" max="99" value="88" />
              </div>
              <input class="s-input" id="resetPassphrase" type="password" placeholder="可选附加口令（留空表示不设置）" />
              <button class="s-btn primary" id="saveResetBtn">保存新密码并开启金库</button>
            </div>
          </div>
        </div>

        <!-- SETTINGS SHEET -->
        <div class="settings-sheet" id="settingsSheet" aria-label="系统设置">
          <div class="settings-head">
            <h3>系统设置 · 悟鸣文件保险箱</h3>
            <button class="settings-close" id="closeSettingsBtn">完成</button>
          </div>
          <div class="settings-body">
            <!-- 5 Structural Styles -->
            <div class="s-group">
              <div class="s-label"><span>保险箱造型样式</span><span id="settingsStyleName">银行金库</span></div>
              <div class="style-grid" id="styleGrid"></div>
            </div>

            <!-- Deposit & Restore Modes -->
            <div class="s-group">
              <div class="s-label"><span>拖入与取出策略</span></div>
              <div class="s-card">
                <div class="radio-stack">
                  <label class="radio-opt">
                    <input type="radio" name="depositMode" value="move" checked />
                    <span><strong>默认移入</strong>（加密落盘后原文件消失）</span>
                  </label>
                  <label class="radio-opt">
                    <input type="radio" name="depositMode" value="copy" />
                    <span>仅复制加密备份（保留原文件）</span>
                  </label>
                </div>
                <div class="radio-stack">
                  <label class="radio-opt">
                    <input type="radio" name="restoreMode" value="original" checked />
                    <span><strong>取出默认还原到原始位置</strong></span>
                  </label>
                  <label class="radio-opt">
                    <input type="radio" name="restoreMode" value="ask" />
                    <span>取出时每次手动选择新位置</span>
                  </label>
                </div>
              </div>
            </div>

            <!-- Custom Recovery Q&A Management -->
            <div class="s-group">
              <div class="s-label"><span>自定义密保问题与答案</span><span>开锁后可改</span></div>
              <div class="s-card">
                <input class="s-input" id="editQuestionInp" type="text" placeholder="输入自定义恢复问题..." />
                <input class="s-input" id="editAnswerInp" type="text" placeholder="输入新答案（留空则保持原答案不变）" />
                <button class="s-btn primary" id="saveQaBtn">更新自定义密保</button>
              </div>
            </div>

            <!-- Discreet Audio Controls -->
            <div class="s-group">
              <div class="s-label"><span>拟真机械音效</span><span>静音亦可用 M 键</span></div>
              <div class="s-card">
                <div class="s-row">
                  <div><strong>启用机械音效</strong><small>可隐蔽点击顶部发声孔或系统托盘开关</small></div>
                  <button class="s-switch on" id="soundSwitch" role="switch" aria-checked="true"></button>
                </div>
                <div class="s-row" style="flex-direction:column;align-items:stretch;gap:4px;">
                  <div style="display:flex;justify-content:space-between;font-size:12px;"><span>反馈音量</span><span id="volumeVal">88%</span></div>
                  <input type="range" class="s-slider" id="volumeSlider" min="0" max="100" value="88" />
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                  <button class="s-btn" id="previewUnlockAudioBtn">试听开锁声</button>
                  <button class="s-btn" id="previewSlamAudioBtn">试听甩门声</button>
                </div>
              </div>
            </div>

            <!-- Security & Window -->
            <div class="s-group">
              <div class="s-label"><span>安全与窗口</span></div>
              <div class="s-card">
                <div class="s-row">
                  <div><strong>伪装密码（00-00-00）</strong><small>打开独立空白诱饵金库</small></div>
                  <button class="s-switch on" id="decoySwitch" role="switch" aria-checked="true"></button>
                </div>
                <div class="s-row">
                  <div><strong>窗口置顶</strong><small>保持保险柜悬浮于最前端</small></div>
                  <button class="s-switch" id="aotSwitch" role="switch" aria-checked="false"></button>
                </div>
                <div class="s-row">
                  <span>闲置自动甩门</span>
                  <select class="s-select" id="autoLockSelect" style="width:110px;">
                    <option value="0">关闭</option>
                    <option value="60">60 秒</option>
                    <option value="300">5 分钟</option>
                  </select>
                </div>
              </div>
            </div>

            <!-- Change Master Combo -->
            <div class="s-group">
              <div class="s-label"><span>修改主密码（开锁后生效）</span></div>
              <div class="s-card">
                <div class="combo-row">
                  <input class="s-input" id="newCombo0" type="number" min="0" max="99" value="15" />
                  <input class="s-input" id="newCombo1" type="number" min="0" max="99" value="40" />
                  <input class="s-input" id="newCombo2" type="number" min="0" max="99" value="75" />
                </div>
                <input class="s-input" id="newPassphrase" type="password" placeholder="可选附加口令" />
                <button class="s-btn primary" id="saveComboBtn">更新主密码</button>
              </div>
            </div>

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

const el = {
  chassis: document.getElementById("vaultChassis")!,
  rivetFrame: document.getElementById("rivetFrame")!,
  speakerGrille: document.getElementById("speakerGrille")!,
  openSettingsBtn: document.getElementById("openSettingsBtn")!,
  closeSettingsBtn: document.getElementById("closeSettingsBtn")!,
  settingsSheet: document.getElementById("settingsSheet")!,
  onboardingSheet: document.getElementById("onboardingSheet")!,
  recoverySheet: document.getElementById("recoverySheet")!,
  openRecoveryBtn: document.getElementById("openRecoveryBtn")!,
  closeRecoveryBtn: document.getElementById("closeRecoveryBtn")!,
  recoveryStep1: document.getElementById("recoveryStep1")!,
  recoveryStep2: document.getElementById("recoveryStep2")!,
  recoveryQuestionText: document.getElementById("recoveryQuestionText")!,
  verifyAnswerInp: document.getElementById("verifyAnswerInp") as HTMLInputElement,
  recoveryErrorText: document.getElementById("recoveryErrorText")!,
  verifyAnswerBtn: document.getElementById("verifyAnswerBtn")!,
  resetC0: document.getElementById("resetC0") as HTMLInputElement,
  resetC1: document.getElementById("resetC1") as HTMLInputElement,
  resetC2: document.getElementById("resetC2") as HTMLInputElement,
  resetPassphrase: document.getElementById("resetPassphrase") as HTMLInputElement,
  saveResetBtn: document.getElementById("saveResetBtn")!,
  initC0: document.getElementById("initC0") as HTMLInputElement,
  initC1: document.getElementById("initC1") as HTMLInputElement,
  initC2: document.getElementById("initC2") as HTMLInputElement,
  initQuestion: document.getElementById("initQuestion") as HTMLInputElement,
  initAnswer: document.getElementById("initAnswer") as HTMLInputElement,
  finishInitBtn: document.getElementById("finishInitBtn")!,
  minWinBtn: document.getElementById("minWinBtn")!,
  hideWinBtn: document.getElementById("hideWinBtn")!,
  nightDropSlot: document.getElementById("nightDropSlot")!,
  slotModeTag: document.getElementById("slotModeTag")!,
  statusLed: document.getElementById("statusLed")!,
  oledStyleTag: document.getElementById("oledStyleTag")!,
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
  styleGrid: document.getElementById("styleGrid")!,
  settingsStyleName: document.getElementById("settingsStyleName")!,
  editQuestionInp: document.getElementById("editQuestionInp") as HTMLInputElement,
  editAnswerInp: document.getElementById("editAnswerInp") as HTMLInputElement,
  saveQaBtn: document.getElementById("saveQaBtn")!,
  soundSwitch: document.getElementById("soundSwitch")!,
  volumeSlider: document.getElementById("volumeSlider") as HTMLInputElement,
  volumeVal: document.getElementById("volumeVal")!,
  previewUnlockAudioBtn: document.getElementById("previewUnlockAudioBtn")!,
  previewSlamAudioBtn: document.getElementById("previewSlamAudioBtn")!,
  decoySwitch: document.getElementById("decoySwitch")!,
  aotSwitch: document.getElementById("aotSwitch")!,
  autoLockSelect: document.getElementById("autoLockSelect") as HTMLSelectElement,
  newCombo0: document.getElementById("newCombo0") as HTMLInputElement,
  newCombo1: document.getElementById("newCombo1") as HTMLInputElement,
  newCombo2: document.getElementById("newCombo2") as HTMLInputElement,
  newPassphrase: document.getElementById("newPassphrase") as HTMLInputElement,
  saveComboBtn: document.getElementById("saveComboBtn")!,
  openFolderBtn: document.getElementById("openFolderBtn")!,
  vaultDirNote: document.getElementById("vaultDirNote")!,
  miniToast: document.getElementById("miniToast")!,
};

let status: VaultStatus = {
  is_open: false,
  is_decoy: false,
  sealed_count: 0,
  pending_count: 0,
  initialized: true,
  has_custom_combo: false,
  recovery_question: null,
  vault_dir: "",
  settings: {
    style: "bank",
    sound_enabled: true,
    sound_volume: 0.88,
    auto_lock_seconds: 60,
    always_on_top: false,
    deposit_mode: "move",
    restore_mode: "original",
    decoy_enabled: true,
  },
};

let items: VaultItem[] = [];
let dialValue = 0;
let dialRotationDeg = 0;
let lastDialDir = 0;
let entered: number[] = [];
let isBusy = false;
let autoLockTimer: number | null = null;
let autoLockRemaining = 0;
let toastTimer: number | null = null;

function showToast(msg: string) {
  el.miniToast.textContent = msg;
  el.miniToast.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.miniToast.classList.remove("show"), 2500);
}

function setOledMsg(msg: string, tone: "normal" | "amber" | "error" = "normal") {
  el.oledMsg.textContent = msg;
  el.oledStatusLine.className =
    "oled-status-line" + (tone === "error" ? " is-error" : tone === "amber" ? " is-amber" : "");
}

function buildRivets() {
  const pts = [
    [13, 13], [150, 13], [282, 13], [418, 13],
    [13, 198], [418, 198], [13, 392], [418, 392],
    [13, 574], [150, 574], [282, 574], [418, 574],
  ];
  el.rivetFrame.innerHTML = pts
    .map(([x, y]) => `<span class="rivet" style="left:${x - 4.5}px;top:${y - 4.5}px;"></span>`)
    .join("");
}

function renderDialSvg(style: SafeStyleId) {
  let ticks = "";
  for (let i = 0; i < 100; i++) {
    const deg = i * 3.6;
    const rad = ((deg - 90) * Math.PI) / 180;
    const isTen = i % 10 === 0;
    const isFive = i % 5 === 0;
    const rOut = 92;
    const rIn = isTen ? 78 : isFive ? 82 : 86;
    const col =
      style === "antique"
        ? isFive ? "#ffe3a1" : "#a88240"
        : style === "cyber"
          ? isFive ? "#4efce0" : "#1f7a6c"
          : style === "braun"
            ? isFive ? "#fff" : "#8b8579"
            : isFive ? "#f2f5f9" : "#8f98a6";
    ticks += `<line x1="${(110 + Math.cos(rad) * rOut).toFixed(1)}" y1="${(110 + Math.sin(rad) * rOut).toFixed(1)}" x2="${(110 + Math.cos(rad) * rIn).toFixed(1)}" y2="${(110 + Math.sin(rad) * rIn).toFixed(1)}" stroke="${col}" stroke-width="${isTen ? 2 : isFive ? 1.4 : 0.9}"/>`;
    if (isTen) {
      const tx = 110 + Math.cos(rad) * 68;
      const ty = 110 + Math.sin(rad) * 68;
      ticks += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="${col}" font-size="9" font-weight="800" font-family="ui-monospace, monospace" text-anchor="middle" dominant-baseline="central" transform="rotate(${deg} ${tx.toFixed(1)} ${ty.toFixed(1)})">${pad2(i)}</text>`;
    }
  }

  if (style === "cyber") {
    el.dialSvg.innerHTML = `
      <polygon points="110,8 200,59 200,161 110,212 20,161 20,59" fill="#0d131a" stroke="#28e0b9" stroke-width="3.2"/>
      <polygon points="110,22 186,66 186,154 110,198 34,154 34,66" fill="#080c11" stroke="rgba(40,224,185,0.34)" stroke-width="1.2"/>
      ${ticks}
    `;
  } else if (style === "antique") {
    el.dialSvg.innerHTML = `
      <circle cx="110" cy="110" r="104" fill="#2b1e10" stroke="#dfb45e" stroke-width="5"/>
      <circle cx="110" cy="110" r="95" fill="#1b130a" stroke="rgba(235,195,105,0.45)" stroke-width="1.4" stroke-dasharray="4 3"/>
      ${ticks}
    `;
  } else if (style === "braun") {
    el.dialSvg.innerHTML = `
      <circle cx="110" cy="110" r="104" fill="#22201c" stroke="#c8c0b2" stroke-width="3.2"/>
      <circle cx="110" cy="110" r="95" fill="#161513"/>
      ${ticks}
    `;
  } else if (style === "bank") {
    el.dialSvg.innerHTML = `
      <circle cx="110" cy="110" r="105" fill="#232830" stroke="#9aa5b5" stroke-width="4"/>
      <circle cx="110" cy="110" r="95" fill="#14181e" stroke="#c89e48" stroke-width="1.8"/>
      ${ticks}
    `;
  } else {
    el.dialSvg.innerHTML = `
      <circle cx="110" cy="110" r="105" fill="#1a1d22" stroke="#4f5662" stroke-width="3"/>
      <circle cx="110" cy="110" r="95" fill="#121418"/>
      ${ticks}
    `;
  }
}

function renderHandleSvg(style: SafeStyleId) {
  if (style === "bank") {
    let spokes = "";
    for (let i = 0; i < 5; i++) {
      const a = ((i * 72 - 90) * Math.PI) / 180;
      const x2 = 50 + Math.cos(a) * 38;
      const y2 = 70 + Math.sin(a) * 38;
      spokes += `<line x1="50" y1="70" x2="${x2}" y2="${y2}" stroke="#d9e0ea" stroke-width="7" stroke-linecap="round"/>`;
      spokes += `<circle cx="${x2}" cy="${y2}" r="5.5" fill="#e6be6c" stroke="#232830" stroke-width="1.5"/>`;
    }
    el.handleZone.innerHTML = `
      <svg viewBox="0 0 100 140">
        <circle cx="50" cy="70" r="40" fill="none" stroke="#9aa6b8" stroke-width="6"/>
        ${spokes}
        <circle cx="50" cy="70" r="14" fill="#d4b165" stroke="#1b1f26" stroke-width="2.5"/>
        <circle cx="50" cy="70" r="5" fill="#262c35"/>
      </svg>`;
  } else if (style === "antique") {
    el.handleZone.innerHTML = `
      <svg viewBox="0 0 100 140">
        <defs><linearGradient id="brassH" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffe296"/><stop offset="55%" stop-color="#b68635"/><stop offset="100%" stop-color="#5a3f15"/></linearGradient></defs>
        <rect x="34" y="54" width="32" height="32" rx="16" fill="#5e4318" stroke="#f0c875" stroke-width="2.5"/>
        <rect x="12" y="62" width="76" height="16" rx="8" fill="url(#brassH)" stroke="#4f3611" stroke-width="1.5"/>
        <rect x="44" y="38" width="12" height="64" rx="6" fill="url(#brassH)" opacity="0.9"/>
        <circle cx="50" cy="70" r="9" fill="#ffe196" stroke="#5c4116" stroke-width="2"/>
      </svg>`;
  } else if (style === "braun") {
    el.handleZone.innerHTML = `
      <svg viewBox="0 0 100 140">
        <circle cx="50" cy="70" r="24" fill="#d1c9ba" stroke="#9e9687" stroke-width="2"/>
        <rect x="40" y="22" width="20" height="86" rx="10" fill="#e04a1e" stroke="#a6310e" stroke-width="1.5"/>
        <circle cx="50" cy="70" r="10" fill="#f7f4ee"/>
      </svg>`;
  } else if (style === "cyber") {
    el.handleZone.innerHTML = `
      <svg viewBox="0 0 100 140">
        <rect x="26" y="20" width="12" height="100" rx="2" fill="#18222e" stroke="#28e0b9" stroke-width="1.5"/>
        <rect x="62" y="20" width="12" height="100" rx="2" fill="#18222e" stroke="#28e0b9" stroke-width="1.5"/>
        <rect x="18" y="56" width="64" height="28" rx="3" fill="#0f1720" stroke="#facc15" stroke-width="2"/>
        <line x1="28" y1="70" x2="72" y2="70" stroke="#28e0b9" stroke-width="3" stroke-dasharray="6 4"/>
      </svg>`;
  } else {
    el.handleZone.innerHTML = `
      <svg viewBox="0 0 100 140">
        <defs><linearGradient id="chBar" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#4e5561"/><stop offset="36%" stop-color="#f2f6fa"/><stop offset="70%" stop-color="#9ca5b2"/><stop offset="100%" stop-color="#434a54"/></linearGradient></defs>
        <circle cx="50" cy="70" r="21" fill="#8b94a3" stroke="#22252b" stroke-width="2"/>
        <rect x="40" y="10" width="20" height="120" rx="10" fill="url(#chBar)"/>
        <circle cx="50" cy="70" r="12" fill="#dce2ea" stroke="#454c57" stroke-width="1.5"/>
      </svg>`;
  }
}

function miniStyleSvg(style: SafeStyleId): string {
  if (style === "bank") return `<svg viewBox="0 0 36 36"><rect x="3" y="3" width="30" height="30" rx="4" fill="#2c333d" stroke="#8a96a8" stroke-width="2"/><circle cx="15" cy="18" r="6" fill="none" stroke="#e6be6c" stroke-width="1.8"/><circle cx="26" cy="18" r="4" fill="none" stroke="#dce2ea" stroke-width="1.6"/></svg>`;
  if (style === "braun") return `<svg viewBox="0 0 36 36"><rect x="3" y="3" width="30" height="30" rx="9" fill="#ece6da" stroke="#a69e8e" stroke-width="1.6"/><circle cx="15" cy="19" r="6" fill="#22201c"/><rect x="24" y="10" width="4" height="17" rx="2" fill="#e04a1e"/></svg>`;
  if (style === "antique") return `<svg viewBox="0 0 36 36"><rect x="3" y="3" width="30" height="30" rx="3" fill="#46321b" stroke="#e6be6c" stroke-width="2"/><circle cx="15" cy="18" r="6" fill="#1e150b" stroke="#e6be6c" stroke-width="1.5"/><rect x="22" y="16" width="8" height="4" rx="2" fill="#e6be6c"/></svg>`;
  if (style === "cyber") return `<svg viewBox="0 0 36 36"><polygon points="9,3 27,3 33,9 33,27 27,33 9,33 3,27 3,9" fill="#0f1720" stroke="#28e0b9" stroke-width="1.8"/><polygon points="15,12 20,15 20,21 15,24 10,21 10,15" fill="none" stroke="#28e0b9" stroke-width="1.6"/><rect x="23" y="14" width="6" height="8" fill="#facc15"/></svg>`;
  return `<svg viewBox="0 0 36 36"><rect x="3" y="3" width="30" height="30" rx="7" fill="#252930" stroke="#626975" stroke-width="1.6"/><circle cx="15" cy="18" r="6" fill="#14171b" stroke="#cfd6e0" stroke-width="1.4"/><rect x="24" y="9" width="4" height="18" rx="2" fill="#cfd6e0"/></svg>`;
}

function applyStyle(styleId: SafeStyleId) {
  document.documentElement.setAttribute("data-style", styleId);
  const meta = STYLES.find((s) => s.id === styleId) || STYLES[1];
  el.oledStyleTag.textContent = meta.tag;
  el.settingsStyleName.textContent = meta.name;
  renderDialSvg(styleId);
  renderHandleSvg(styleId);
  el.styleGrid.querySelectorAll(".style-card").forEach((c) => {
    c.classList.toggle("active", (c as HTMLElement).dataset.style === styleId);
  });
}

function buildStyleGrid() {
  el.styleGrid.innerHTML = STYLES.map(
    (s) => `
    <button class="style-card" data-style="${s.id}" title="${s.name}">
      ${miniStyleSvg(s.id)}
      <span>${s.name.slice(0, 2)}</span>
    </button>`
  ).join("");
  el.styleGrid.querySelectorAll(".style-card").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const styleId = (btn as HTMLElement).dataset.style as SafeStyleId;
      audio.playDialTick(true, false);
      applyStyle(styleId);
      status = await updateSettings({ style: styleId });
    });
  });
}

function syncSwitch(btn: HTMLElement, on: boolean) {
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-checked", String(on));
}

function syncSettingsUi(s: VaultSettings) {
  applyStyle(s.style);
  audio.configure(s.sound_enabled, s.sound_volume);
  syncSwitch(el.soundSwitch, s.sound_enabled);
  const pct = Math.round(s.sound_volume * 100);
  el.volumeSlider.value = String(pct);
  el.volumeVal.textContent = `${pct}%`;
  syncSwitch(el.decoySwitch, s.decoy_enabled);
  syncSwitch(el.aotSwitch, s.always_on_top);
  el.autoLockSelect.value = String(s.auto_lock_seconds);
  el.slotModeTag.textContent = s.deposit_mode === "move" ? "移入加密" : "备份加密";
  document.querySelectorAll<HTMLInputElement>('input[name="depositMode"]').forEach((r) => {
    r.checked = r.value === s.deposit_mode;
  });
  document.querySelectorAll<HTMLInputElement>('input[name="restoreMode"]').forEach((r) => {
    r.checked = r.value === s.restore_mode;
  });
  el.editQuestionInp.value = status.recovery_question || "";
  el.vaultDirNote.textContent = `本地加密目录：${status.vault_dir}`;
  el.openRecoveryBtn.style.display = status.recovery_question ? "inline-flex" : "none";
}

function updateTumblerUi() {
  el.oledTumblers.querySelectorAll(".tumbler-slot").forEach((slot, i) => {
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
        <div style="font-size:9.5px;opacity:0.75;">拖入文件或点「投递」移入保险箱</div>
      </div>`;
    updateTumblerUi();
    return;
  }

  for (const item of items) {
    const row = document.createElement("div");
    row.className = "v-item";
    const originShort = item.original_dir ? item.original_dir : "未记录原路径";
    row.innerHTML = `
      <div class="v-item-icon">${item.ext.slice(0, 4)}</div>
      <div class="v-item-meta">
        <div class="v-item-name" title="${item.name}">${item.name}</div>
        <div class="v-item-origin" title="${item.original_path || originShort}">原: ${originShort}</div>
        <div class="v-item-sub">
          <span>${fmtSize(item.size)}</span>
          <span class="cipher-pill">.wvault</span>
          ${item.via_night_drop ? `<span class="drop-pill">暗槽</span>` : ""}
          <span>${fmtTime(item.stored_at_ms)}</span>
        </div>
      </div>
      <div class="v-item-actions">
        <button class="v-btn" data-act="export" title="导出密文">密文</button>
        <button class="v-btn restore" data-act="extract" title="${status.settings.restore_mode === "original" ? "还原到原始位置" : "选择新位置还原"}">取出</button>
        <button class="v-btn destroy" data-act="delete" title="覆写销毁">✕</button>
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
      let destDir: string | null = null;
      if (status.settings.restore_mode === "ask" || !item.original_dir) {
        destDir = await pickExtractFolder();
        if (!destDir) return;
      }
      try {
        const res = await extractFile(item.id, destDir);
        status = res.status;
        items = res.items;
        audio.playTumblerEngage(1);
        renderChamber();
        showToast(
          destDir
            ? `已还原到新位置：${item.name}`
            : `✓ 已还原回原位置：${item.original_dir}`
        );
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

/* =========================================================
   DIAL, UNLOCK, LOCK, AUTO-LOCK
   ========================================================= */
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
    el.dialSub.textContent = draggingDial
      ? `松手选定 #${entered.length + 1}`
      : `按压确认 #${entered.length + 1}`;
  }
}

function animateDoorOpen(isDecoy: boolean, ingestedDrops: number) {
  el.openRecoveryBtn.classList.remove("pulse");
  el.dialSub.textContent = "解锁成功";
  setOledMsg(isDecoy ? "◇ DECOY · 诱饵金库开启中..." : "● VERIFIED · 门栓缩回中...");
  audio.playUnlockSequence();
  el.vaultDoor.classList.add("bolts-retracted");
  window.setTimeout(() => el.vaultDoor.classList.add("handle-turned"), 210);
  window.setTimeout(() => {
    el.statusLed.className = "status-led " + (isDecoy ? "decoy" : "open");
    el.vaultBay.classList.add("is-open");
    el.vaultDoor.classList.add("is-open");
    renderChamber();
    if (isDecoy) {
      setOledMsg("◇ DECOY OPEN · 独立空白诱饵金库");
    } else if (ingestedDrops > 0) {
      setOledMsg(`● UNLOCKED · 自动收纳入库 ${ingestedDrops} 项`);
      showToast(`暗槽已解封并入库 ${ingestedDrops} 个文件`);
    } else {
      setOledMsg("● UNLOCKED · 安全门已开启");
    }
    isBusy = false;
    resetAutoLock();
  }, 460);
}

async function commitCurrentDigit() {
  if (status.is_open || isBusy || entered.length >= 3) return;
  entered.push(dialValue);
  audio.playTumblerEngage(entered.length - 1);
  updateTumblerUi();
  if (entered.length < 3) {
    const next = entered.length + 1;
    el.dialSub.textContent = `输入第 ${next} 组`;
    setOledMsg(`● LOCKED · 已入槽 #${entered.length}，请${next === 2 ? "逆时针 ↺" : "顺时针 ↻"}`, "amber");
    return;
  }

  isBusy = true;
  try {
    const res = await unlockVault([entered[0], entered[1], entered[2]], el.newPassphrase.value || "");
    status = res.status;
    items = res.items;
    animateDoorOpen(status.is_decoy, res.ingested_drops);
  } catch {
    audio.playLockedRattle();
    el.statusLed.className = "status-led error";
    el.dialSub.textContent = "密码错误";
    setOledMsg("✕ ACCESS DENIED · 可点下方「忘记密码？」恢复", "error");
    el.openRecoveryBtn.classList.add("pulse");
    el.chassis.classList.remove("is-shaking");
    void el.chassis.offsetWidth;
    el.chassis.classList.add("is-shaking");
    window.setTimeout(() => {
      entered = [];
      el.statusLed.className = "status-led";
      el.dialSub.textContent = "按压确认";
      updateTumblerUi();
      setOledMsg("● LOCKED · 拨动刻度盘输入密码");
      isBusy = false;
    }, 950);
  }
}

async function slamCloseVault() {
  if (!status.is_open && entered.length === 0) return;
  stopAutoLock();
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

function animateSwallow(label: string) {
  const chip = document.createElement("div");
  chip.className = "drop-swallow-chip";
  chip.textContent = `🔒 ${label}`;
  el.nightDropSlot.classList.add("is-receiving");
  el.nightDropSlot.appendChild(chip);
  window.setTimeout(() => { chip.remove(); el.nightDropSlot.classList.remove("is-receiving"); }, 620);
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
      setOledMsg(`● SEALED · 已移入 ${res.added_count} 项`);
    } else {
      updateTumblerUi();
      setOledMsg(`● NIGHT DROP · 已暗槽密文封存 ${res.added_count} 项`);
    }
    showToast(
      status.settings.deposit_mode === "move"
        ? `已移入 ${res.added_count} 项（原文件已消失，记住原路径）`
        : `已加密备份 ${res.added_count} 项（保留原文件）`
    );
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
    if (el.oledMsg.textContent?.includes("AUDIO")) setOledMsg(prev);
  }, 1200);
}

/* =========================================================
   EVENT WIRING
   ========================================================= */
let wheelAcc = 0;
el.dialAssembly.addEventListener("wheel", (e) => {
  e.preventDefault();
  wheelAcc += e.deltaY;
  if (Math.abs(wheelAcc) >= 22) { const d = wheelAcc > 0 ? 1 : -1; wheelAcc = 0; stepDial(d); }
}, { passive: false });

let draggingDial = false;
let dragMovedTicks = 0;
let lastAngle = 0;
let dragAccum = 0;
const ptrAngle = (ev: PointerEvent) => {
  const r = el.dialAssembly.getBoundingClientRect();
  return (Math.atan2(ev.clientY - (r.top + r.height / 2), ev.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
};
el.dialAssembly.addEventListener("pointerdown", (e) => {
  if ((e.target as HTMLElement).closest("#dialConfirmBtn") || status.is_open || isBusy) return;
  draggingDial = true;
  dragMovedTicks = 0;
  lastAngle = ptrAngle(e);
  dragAccum = 0;
  el.dialRotor.classList.add("is-dragging");
  el.dialSub.textContent = `松手选定 #${entered.length + 1}`;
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
    const t = Math.trunc(dragAccum / 3.6);
    dragAccum -= t * 3.6;
    dragMovedTicks += Math.abs(t);
    stepDial(-t, false);
  }
});
el.dialAssembly.addEventListener("pointerup", () => {
  if (!draggingDial) return;
  const moved = dragMovedTicks > 0;
  draggingDial = false;
  dragMovedTicks = 0;
  el.dialRotor.classList.remove("is-dragging");
  if (moved) {
    void commitCurrentDigit();
  } else {
    el.dialSub.textContent = "按压确认";
  }
});
el.dialAssembly.addEventListener("pointercancel", () => {
  draggingDial = false;
  dragMovedTicks = 0;
  el.dialRotor.classList.remove("is-dragging");
  if (!status.is_open && !isBusy) el.dialSub.textContent = "按压确认";
});
el.dialConfirmBtn.addEventListener("click", (e) => { e.stopPropagation(); void commitCurrentDigit(); });
el.dialAssembly.addEventListener("keydown", (e) => {
  if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); stepDial(1); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); stepDial(-1); }
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void commitCurrentDigit(); }
  else if (e.key === "Backspace" || e.key === "Escape") {
    if (!status.is_open && !isBusy && entered.length > 0) {
      e.preventDefault();
      entered = [];
      updateTumblerUi();
      el.dialSub.textContent = "按压确认";
      setOledMsg("● LOCKED · 已清空输入，请重新拨盘");
    }
  }
});

window.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement)?.tagName;
  if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
  if (e.key.toLowerCase() === "m") void toggleSoundDiscreetly();
});
el.speakerGrille.addEventListener("click", () => void toggleSoundDiscreetly());

el.handleZone.addEventListener("click", () => {
  if (status.is_open || isBusy) return;
  audio.playLockedRattle();
  el.chassis.classList.remove("is-shaking");
  void el.chassis.offsetWidth;
  el.chassis.classList.add("is-shaking");
  setOledMsg("● LOCKED · 请先旋转密码盘开锁", "amber");
});
el.slamLockBtn.addEventListener("click", () => void slamCloseVault());
el.doorCloseTab.addEventListener("click", () => void slamCloseVault());

const triggerPickFiles = async () => {
  if (isTauri()) {
    const picked = await pickFilesToDeposit(false);
    if (picked.length) await handleDepositPaths(picked);
  } else {
    await handleDepositPaths([`~/Desktop/保密文档_${Math.floor(Math.random() * 90 + 10)}.pdf`]);
  }
};
el.nightDropSlot.addEventListener("click", () => void triggerPickFiles());
el.chamberDepositBtn.addEventListener("click", () => void triggerPickFiles());

// Onboarding
document.querySelectorAll(".q-chip").forEach((c) => {
  c.addEventListener("click", () => {
    el.initQuestion.value = (c as HTMLElement).dataset.q || "";
    el.initQuestion.focus();
  });
});
el.finishInitBtn.addEventListener("click", async () => {
  const q = el.initQuestion.value.trim();
  const a = el.initAnswer.value.trim();
  if (!q || !a) { showToast("请填写自定义恢复问题与答案"); return; }
  const c: [number, number, number] = [
    Math.min(99, Math.max(0, parseInt(el.initC0.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.initC1.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.initC2.value, 10) || 0)),
  ];
  try {
    status = await completeInitialSetup(c, "", q, a);
    syncSettingsUi(status.settings);
    el.onboardingSheet.classList.remove("open");
    audio.playTumblerEngage(2);
    setOledMsg("● READY · 初始化完成，请拧盘开锁");
    showToast(`✓ 初始化完成！主密码 ${c.map(pad2).join("-")}`);
  } catch (e) {
    showToast(String(e));
  }
});

// Forgot password recovery
let verifiedAnswerCache = "";
el.openRecoveryBtn.addEventListener("click", () => {
  if (!status.recovery_question) { showToast("尚未配置密保问题"); return; }
  el.recoveryQuestionText.textContent = status.recovery_question;
  el.verifyAnswerInp.value = "";
  el.recoveryErrorText.style.display = "none";
  el.recoveryStep1.style.display = "flex";
  el.recoveryStep2.style.display = "none";
  el.recoverySheet.classList.add("open");
});
el.closeRecoveryBtn.addEventListener("click", () => el.recoverySheet.classList.remove("open"));
el.verifyAnswerBtn.addEventListener("click", async () => {
  const ans = el.verifyAnswerInp.value.trim();
  if (!ans) return;
  try {
    const ok = await verifyRecoveryAnswer(ans);
    if (ok) {
      verifiedAnswerCache = ans;
      el.recoveryErrorText.style.display = "none";
      el.recoveryStep1.style.display = "none";
      el.recoveryStep2.style.display = "flex";
      audio.playTumblerEngage(1);
    } else {
      el.recoveryErrorText.style.display = "block";
      audio.playLockedRattle();
      el.chassis.classList.remove("is-shaking");
      void el.chassis.offsetWidth;
      el.chassis.classList.add("is-shaking");
    }
  } catch (e) {
    showToast(String(e));
  }
});
el.saveResetBtn.addEventListener("click", async () => {
  const nc: [number, number, number] = [
    Math.min(99, Math.max(0, parseInt(el.resetC0.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.resetC1.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.resetC2.value, 10) || 0)),
  ];
  try {
    const res = await recoverAndResetCombo(verifiedAnswerCache, nc, el.resetPassphrase.value || "");
    verifiedAnswerCache = "";
    status = res.status;
    items = res.items;
    el.recoverySheet.classList.remove("open");
    animateDoorOpen(false, res.ingested_drops);
    showToast(`✓ 新密码 ${nc.map(pad2).join("-")} 已生效，文件完好无损`);
  } catch (e) {
    showToast(String(e));
  }
});

// Settings
el.openSettingsBtn.addEventListener("click", () => {
  syncSettingsUi(status.settings);
  el.settingsSheet.classList.add("open");
});
el.closeSettingsBtn.addEventListener("click", () => el.settingsSheet.classList.remove("open"));
el.minWinBtn.addEventListener("click", () => void minimizeWindow());
el.hideWinBtn.addEventListener("click", () => void hideWindow());

document.querySelectorAll<HTMLInputElement>('input[name="depositMode"]').forEach((r) => {
  r.addEventListener("change", async () => {
    status = await updateSettings({ deposit_mode: r.value as "move" | "copy" });
    syncSettingsUi(status.settings);
    showToast(r.value === "move" ? "已切换：默认移入（原文件消失）" : "已切换：保留原文件");
  });
});
document.querySelectorAll<HTMLInputElement>('input[name="restoreMode"]').forEach((r) => {
  r.addEventListener("change", async () => {
    status = await updateSettings({ restore_mode: r.value as "original" | "ask" });
    renderChamber();
    showToast(r.value === "original" ? "已切换：取出默认还原原位置" : "已切换：取出时手动选新位置");
  });
});
el.saveQaBtn.addEventListener("click", async () => {
  if (!status.is_open || status.is_decoy) { showToast("请先使用主密码开锁后再修改密保"); return; }
  const q = el.editQuestionInp.value.trim();
  if (!q) { showToast("自定义恢复问题不能为空"); return; }
  try {
    status = await updateRecoveryQa(q, el.editAnswerInp.value.trim() || undefined);
    el.editAnswerInp.value = "";
    syncSettingsUi(status.settings);
    audio.playTumblerEngage(2);
    showToast("✓ 自定义密保问题与答案已更新");
  } catch (e) {
    showToast(String(e));
  }
});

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
  status = await updateSettings({ sound_volume: Number(el.volumeSlider.value) / 100 });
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
el.autoLockSelect.addEventListener("change", async () => {
  status = await updateSettings({ auto_lock_seconds: Number(el.autoLockSelect.value) });
  resetAutoLock();
});
el.saveComboBtn.addEventListener("click", async () => {
  if (!status.is_open || status.is_decoy) { showToast("请先使用主密码开锁后再修改"); return; }
  const c: [number, number, number] = [
    Math.min(99, Math.max(0, parseInt(el.newCombo0.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.newCombo1.value, 10) || 0)),
    Math.min(99, Math.max(0, parseInt(el.newCombo2.value, 10) || 0)),
  ];
  try {
    status = await changeCombination(c, el.newPassphrase.value || "");
    audio.playTumblerEngage(2);
    showToast(`✓ 主密码已更新：${c.map(pad2).join("-")}`);
  } catch (e) {
    showToast(String(e));
  }
});
el.openFolderBtn.addEventListener("click", () => void openVaultFolder());

el.chassis.addEventListener("dragover", (e) => { e.preventDefault(); el.chassis.classList.add("drag-hover"); });
el.chassis.addEventListener("dragleave", () => el.chassis.classList.remove("drag-hover"));
el.chassis.addEventListener("drop", (e) => {
  e.preventDefault();
  el.chassis.classList.remove("drag-hover");
  if (!isTauri() && e.dataTransfer?.files?.length) {
    void handleDepositPaths(Array.from(e.dataTransfer.files).map((f) => `~/Desktop/${f.name}`));
  }
});

async function boot() {
  buildRivets();
  buildStyleGrid();
  status = await getStatus();
  syncSettingsUi(status.settings);
  applyDialVisual(false);
  updateTumblerUi();
  if (!status.initialized) {
    el.onboardingSheet.classList.add("open");
    setOledMsg("● SETUP · 请完成首次初始化");
  } else {
    setOledMsg("● LOCKED · 拨动刻度盘输入密码");
  }

  await subscribeNativeDragDrop(
    (hovering) => el.chassis.classList.toggle("drag-hover", hovering),
    (paths) => void handleDepositPaths(paths)
  );
  await subscribeTrayToggleSound(() => void toggleSoundDiscreetly());
}

void boot();

(window as unknown as Record<string, unknown>).__WVAULT__ = {
  showOnboarding: () => {
    el.settingsSheet.classList.remove("open");
    el.recoverySheet.classList.remove("open");
    el.onboardingSheet.classList.add("open");
  },
  showRecovery: () => {
    el.onboardingSheet.classList.remove("open");
    el.settingsSheet.classList.remove("open");
    el.recoveryQuestionText.textContent = status.recovery_question || "我大学宿舍门牌号和暗号？";
    el.recoveryStep1.style.display = "flex";
    el.recoveryStep2.style.display = "none";
    el.recoverySheet.classList.add("open");
  },
  openSettings: () => {
    el.onboardingSheet.classList.remove("open");
    el.recoverySheet.classList.remove("open");
    syncSettingsUi(status.settings);
    el.settingsSheet.classList.add("open");
  },
  closeSheets: () => {
    el.onboardingSheet.classList.remove("open");
    el.recoverySheet.classList.remove("open");
    el.settingsSheet.classList.remove("open");
  },
  setStyle: async (s: SafeStyleId) => {
    applyStyle(s);
    status = await updateSettings({ style: s });
  },
  demoUnlock: async () => {
    el.onboardingSheet.classList.remove("open");
    el.recoverySheet.classList.remove("open");
    el.settingsSheet.classList.remove("open");
    entered = [15, 40];
    dialValue = 75;
    dialRotationDeg = -75 * 3.6;
    applyDialVisual(true);
    await commitCurrentDigit();
  },
  slamLock: () => slamCloseVault(),
  getEntered: () => [...entered],
  getDialValue: () => dialValue,
};
