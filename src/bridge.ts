export type SafeStyleId = "industrial" | "bank" | "braun" | "antique" | "cyber";

export interface VaultSettings {
  style: SafeStyleId;
  sound_enabled: boolean;
  sound_volume: number;
  auto_lock_seconds: number;
  always_on_top: boolean;
  deposit_mode: "move" | "copy";
  restore_mode: "original" | "ask";
  decoy_enabled: boolean;
}

export interface VaultItem {
  id: string;
  name: string;
  ext: string;
  size: number;
  stored_at_ms: number;
  is_dir_archive: boolean;
  via_night_drop: boolean;
  original_path?: string | null;
  original_dir?: string | null;
  original_name?: string | null;
}

export interface VaultStatus {
  is_open: boolean;
  is_decoy: boolean;
  sealed_count: number;
  pending_count: number;
  initialized: boolean;
  has_custom_combo: boolean;
  recovery_question: string | null;
  vault_dir: string;
  settings: VaultSettings;
}

export interface UnlockResult {
  status: VaultStatus;
  items: VaultItem[];
  ingested_drops: number;
}

export interface DepositResult {
  status: VaultStatus;
  added_count: number;
  names: string[];
  items: VaultItem[] | null;
}

export interface ExtractResult {
  extracted_path: string;
  status: VaultStatus;
  items: VaultItem[];
}

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const MOCK_KEY = "wuming_vault_mock_v2";

interface MockStore {
  combo: [number, number, number];
  passphrase: string;
  decoyCombo: [number, number, number];
  initialized: boolean;
  hasCustomCombo: boolean;
  recoveryQuestion: string | null;
  recoveryAnswer: string | null;
  settings: VaultSettings;
  realItems: VaultItem[];
  decoyItems: VaultItem[];
  pendingCount: number;
}

function defaultMock(): MockStore {
  return {
    combo: [15, 40, 75],
    passphrase: "",
    decoyCombo: [0, 0, 0],
    initialized: false,
    hasCustomCombo: false,
    recoveryQuestion: "我大学宿舍门牌号和暗号？",
    recoveryAnswer: "402-wukong",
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
    realItems: [
      {
        id: "mock-1",
        name: "股权分配协议_签章.pdf",
        ext: "PDF",
        size: 6_710_886,
        stored_at_ms: Date.now() - 86_400_000,
        is_dir_archive: false,
        via_night_drop: false,
        original_path: "~/Documents/合同归档/股权分配协议_签章.pdf",
        original_dir: "~/Documents/合同归档",
        original_name: "股权分配协议_签章.pdf",
      },
      {
        id: "mock-2",
        name: "护照扫描件_高清.png",
        ext: "PNG",
        size: 3_250_585,
        stored_at_ms: Date.now() - 3 * 86_400_000,
        is_dir_archive: false,
        via_night_drop: true,
        original_path: "~/Desktop/护照扫描件_高清.png",
        original_dir: "~/Desktop",
        original_name: "护照扫描件_高清.png",
      },
    ],
    decoyItems: [],
    pendingCount: 0,
  };
}

function loadMock(): MockStore {
  const base = defaultMock();
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...base, ...parsed, settings: { ...base.settings, ...(parsed.settings || {}) } };
    }
  } catch {
    // ignore
  }
  return base;
}

function saveMock(m: MockStore) {
  try {
    localStorage.setItem(MOCK_KEY, JSON.stringify(m));
  } catch {
    // ignore
  }
}

let mockSession: { isOpen: boolean; isDecoy: boolean } = { isOpen: false, isDecoy: false };
let mockStore = loadMock();

function mockStatus(): VaultStatus {
  return {
    is_open: mockSession.isOpen,
    is_decoy: mockSession.isDecoy,
    sealed_count: mockSession.isOpen
      ? mockSession.isDecoy
        ? mockStore.decoyItems.length
        : mockStore.realItems.length
      : mockStore.realItems.length + mockStore.pendingCount,
    pending_count: mockStore.pendingCount,
    initialized: mockStore.initialized,
    has_custom_combo: mockStore.hasCustomCombo,
    recovery_question: mockStore.recoveryQuestion,
    vault_dir: "~/Library/Application Support/WVault (演示模式)",
    settings: { ...mockStore.settings },
  };
}

export async function getStatus(): Promise<VaultStatus> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultStatus>("get_status");
  }
  return mockStatus();
}

export async function completeInitialSetup(
  combo: [number, number, number],
  passphrase: string,
  recoveryQuestion: string,
  recoveryAnswer: string
): Promise<VaultStatus> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultStatus>("complete_initial_setup", {
      combo,
      passphrase,
      recoveryQuestion,
      recoveryAnswer,
    });
  }
  if (!recoveryQuestion.trim() || !recoveryAnswer.trim()) {
    throw new Error("请输入自定义恢复问题与答案");
  }
  mockStore.combo = [...combo];
  mockStore.passphrase = passphrase.trim();
  mockStore.recoveryQuestion = recoveryQuestion.trim();
  mockStore.recoveryAnswer = recoveryAnswer.trim().toLowerCase();
  mockStore.initialized = true;
  mockStore.hasCustomCombo = true;
  saveMock(mockStore);
  return mockStatus();
}

export async function verifyRecoveryAnswer(recoveryAnswer: string): Promise<boolean> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<boolean>("verify_recovery_answer", { recoveryAnswer });
  }
  return (
    !!mockStore.recoveryAnswer &&
    recoveryAnswer.trim().toLowerCase() === mockStore.recoveryAnswer.trim().toLowerCase()
  );
}

export async function recoverAndResetCombo(
  recoveryAnswer: string,
  newCombo: [number, number, number],
  newPassphrase = ""
): Promise<UnlockResult> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<UnlockResult>("recover_and_reset_combo", {
      recoveryAnswer,
      newCombo,
      newPassphrase,
    });
  }
  const ok = await verifyRecoveryAnswer(recoveryAnswer);
  if (!ok) throw new Error("恢复问题答案不正确，请重试");
  mockStore.combo = [...newCombo];
  mockStore.passphrase = newPassphrase.trim();
  mockStore.initialized = true;
  mockStore.hasCustomCombo = true;
  mockSession = { isOpen: true, isDecoy: false };
  saveMock(mockStore);
  return { status: mockStatus(), items: [...mockStore.realItems], ingested_drops: 0 };
}

export async function updateRecoveryQa(
  recoveryQuestion: string,
  recoveryAnswer?: string
): Promise<VaultStatus> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultStatus>("update_recovery_qa", {
      recoveryQuestion,
      recoveryAnswer: recoveryAnswer || null,
    });
  }
  if (!mockSession.isOpen || mockSession.isDecoy) throw new Error("请先使用主密码开锁后再修改");
  mockStore.recoveryQuestion = recoveryQuestion.trim();
  if (recoveryAnswer && recoveryAnswer.trim()) {
    mockStore.recoveryAnswer = recoveryAnswer.trim().toLowerCase();
  }
  saveMock(mockStore);
  return mockStatus();
}

export async function unlockVault(
  combo: [number, number, number],
  passphrase = ""
): Promise<UnlockResult> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<UnlockResult>("unlock_vault", { combo, passphrase });
  }
  const realMatch =
    combo[0] === mockStore.combo[0] &&
    combo[1] === mockStore.combo[1] &&
    combo[2] === mockStore.combo[2] &&
    passphrase.trim() === mockStore.passphrase;
  if (realMatch) {
    mockSession = { isOpen: true, isDecoy: false };
    const ingested = mockStore.pendingCount;
    mockStore.pendingCount = 0;
    saveMock(mockStore);
    return { status: mockStatus(), items: [...mockStore.realItems], ingested_drops: ingested };
  }
  const decoyMatch =
    mockStore.settings.decoy_enabled &&
    combo[0] === mockStore.decoyCombo[0] &&
    combo[1] === mockStore.decoyCombo[1] &&
    combo[2] === mockStore.decoyCombo[2];
  if (decoyMatch) {
    mockSession = { isOpen: true, isDecoy: true };
    return { status: mockStatus(), items: [...mockStore.decoyItems], ingested_drops: 0 };
  }
  throw new Error("密码错误，门栓已锁死");
}

export async function lockVault(): Promise<VaultStatus> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultStatus>("lock_vault");
  }
  mockSession = { isOpen: false, isDecoy: false };
  return mockStatus();
}

export async function depositPaths(paths: string[]): Promise<DepositResult> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<DepositResult>("deposit_paths", { paths });
  }
  const names = paths.map((p) => p.split(/[\\/]/).pop() || "file");
  if (mockSession.isOpen) {
    const list = mockSession.isDecoy ? mockStore.decoyItems : mockStore.realItems;
    for (const raw of paths) {
      const name = raw.split(/[\\/]/).pop() || "file";
      const ext = (name.split(".").pop() || "FILE").toUpperCase();
      list.unshift({
        id: "mock-" + Date.now() + Math.random().toString(16).slice(2, 6),
        name,
        ext,
        size: 1_240_500,
        stored_at_ms: Date.now(),
        is_dir_archive: false,
        via_night_drop: false,
        original_path: raw,
        original_dir: raw.includes("/") ? raw.slice(0, raw.lastIndexOf("/")) : "~/Desktop",
        original_name: name,
      });
    }
    saveMock(mockStore);
    return { status: mockStatus(), added_count: names.length, names, items: [...list] };
  }
  mockStore.pendingCount += names.length;
  saveMock(mockStore);
  return { status: mockStatus(), added_count: names.length, names, items: null };
}

export async function extractFile(id: string, destDir: string | null): Promise<ExtractResult> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<ExtractResult>("extract_file", { id, destDir });
  }
  const list = mockSession.isDecoy ? mockStore.decoyItems : mockStore.realItems;
  const idx = list.findIndex((x) => x.id === id);
  const item = idx >= 0 ? list.splice(idx, 1)[0] : null;
  saveMock(mockStore);
  const dir = destDir || item?.original_dir || "~/Desktop";
  return {
    extracted_path: `${dir}/${item?.name || id}`,
    status: mockStatus(),
    items: [...list],
  };
}

export async function exportWvault(id: string, destPath: string): Promise<string> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("export_wvault", { id, destPath });
  }
  return destPath;
}

export async function deleteFile(id: string): Promise<UnlockResult> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<UnlockResult>("delete_file", { id });
  }
  const list = mockSession.isDecoy ? mockStore.decoyItems : mockStore.realItems;
  const idx = list.findIndex((x) => x.id === id);
  if (idx >= 0) list.splice(idx, 1);
  saveMock(mockStore);
  return { status: mockStatus(), items: [...list], ingested_drops: 0 };
}

export async function changeCombination(
  newCombo: [number, number, number],
  newPassphrase = ""
): Promise<VaultStatus> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultStatus>("change_combination", { newCombo, newPassphrase });
  }
  mockStore.combo = [...newCombo];
  mockStore.passphrase = newPassphrase.trim();
  mockStore.hasCustomCombo = true;
  saveMock(mockStore);
  return mockStatus();
}

export async function updateSettings(patch: Partial<VaultSettings>): Promise<VaultStatus> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<VaultStatus>("update_settings", { patch });
  }
  mockStore.settings = { ...mockStore.settings, ...patch };
  saveMock(mockStore);
  return mockStatus();
}

export async function openVaultFolder(): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("open_vault_folder");
  }
}

export async function hideWindow(): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("hide_window");
  }
}

export async function minimizeWindow(): Promise<void> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("minimize_window");
  }
}

export async function pickFilesToDeposit(directory = false): Promise<string[]> {
  if (!isTauri()) return [];
  const { open } = await import("@tauri-apps/plugin-dialog");
  const res = await open({
    multiple: !directory,
    directory,
    title: directory ? "选择要移入保险箱的文件夹" : "选择要移入保险箱的文件",
  });
  if (!res) return [];
  return Array.isArray(res) ? res : [res];
}

export async function pickExtractFolder(): Promise<string | null> {
  if (!isTauri()) return "~/Downloads";
  const { open } = await import("@tauri-apps/plugin-dialog");
  const res = await open({ directory: true, multiple: false, title: "选择还原保存位置" });
  return typeof res === "string" ? res : null;
}

export async function pickSaveWvault(defaultName: string): Promise<string | null> {
  if (!isTauri()) return `~/Downloads/${defaultName}.wvault`;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({
    defaultPath: `${defaultName}.wvault`,
    filters: [{ name: "悟鸣保险箱密文", extensions: ["wvault"] }],
    title: "导出 .wvault 加密文件",
  });
}

export async function subscribeNativeDragDrop(
  onHover: (hovering: boolean) => void,
  onDrop: (paths: string[]) => void
): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === "enter" || event.payload.type === "over") {
      onHover(true);
    } else if (event.payload.type === "leave") {
      onHover(false);
    } else if (event.payload.type === "drop") {
      onHover(false);
      if (event.payload.paths && event.payload.paths.length > 0) {
        onDrop(event.payload.paths);
      }
    }
  });
  return unlisten;
}

export async function subscribeTrayToggleSound(cb: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen("tray-toggle-sound", () => cb());
}
