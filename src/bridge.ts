export type ThemeId = "dark" | "retro" | "brass" | "titanium" | "stealth";

export interface VaultSettings {
  theme: ThemeId;
  sound_enabled: boolean;
  sound_volume: number;
  auto_lock_seconds: number;
  always_on_top: boolean;
  deposit_mode: "copy" | "move";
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
}

export interface VaultStatus {
  is_open: boolean;
  is_decoy: boolean;
  sealed_count: number;
  pending_count: number;
  has_custom_combo: boolean;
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

export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const MOCK_KEY = "wvault_mock_state_v1";

interface MockStore {
  combo: [number, number, number];
  passphrase: string;
  decoyCombo: [number, number, number];
  hasCustomCombo: boolean;
  settings: VaultSettings;
  realItems: VaultItem[];
  decoyItems: VaultItem[];
  pendingCount: number;
}

function loadMock(): MockStore {
  const defaults: MockStore = {
    combo: [15, 40, 75],
    passphrase: "",
    decoyCombo: [0, 0, 0],
    hasCustomCombo: false,
    settings: {
      theme: "dark",
      sound_enabled: true,
      sound_volume: 0.88,
      auto_lock_seconds: 60,
      always_on_top: false,
      deposit_mode: "copy",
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
      },
      {
        id: "mock-2",
        name: "护照扫描件_高清.png",
        ext: "PNG",
        size: 3_250_585,
        stored_at_ms: Date.now() - 3 * 86_400_000,
        is_dir_archive: false,
        via_night_drop: true,
      },
    ],
    decoyItems: [],
    pendingCount: 0,
  };
  try {
    const raw = localStorage.getItem(MOCK_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return defaults;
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
      ? (mockSession.isDecoy ? mockStore.decoyItems.length : mockStore.realItems.length)
      : mockStore.realItems.length + mockStore.pendingCount,
    pending_count: mockStore.pendingCount,
    has_custom_combo: mockStore.hasCustomCombo,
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
    for (const name of names) {
      const ext = (name.split(".").pop() || "FILE").toUpperCase();
      list.unshift({
        id: "mock-" + Date.now() + Math.random().toString(16).slice(2, 6),
        name,
        ext,
        size: 1_240_500,
        stored_at_ms: Date.now(),
        is_dir_archive: false,
        via_night_drop: false,
      });
    }
    saveMock(mockStore);
    return { status: mockStatus(), added_count: names.length, names, items: [...list] };
  }
  mockStore.pendingCount += names.length;
  saveMock(mockStore);
  return { status: mockStatus(), added_count: names.length, names, items: null };
}

export async function extractFile(id: string, destDir: string): Promise<string> {
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("extract_file", { id, destDir });
  }
  return `${destDir}/${id}`;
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
    title: directory ? "选择要加密封装的文件夹" : "选择要加密封装的文件",
  });
  if (!res) return [];
  return Array.isArray(res) ? res : [res];
}

export async function pickExtractFolder(): Promise<string | null> {
  if (!isTauri()) return "~/Downloads";
  const { open } = await import("@tauri-apps/plugin-dialog");
  const res = await open({ directory: true, multiple: false, title: "选择解密保存位置" });
  return typeof res === "string" ? res : null;
}

export async function pickSaveWvault(defaultName: string): Promise<string | null> {
  if (!isTauri()) return `~/Downloads/${defaultName}.wvault`;
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({
    defaultPath: `${defaultName}.wvault`,
    filters: [{ name: "WVault 密文", extensions: ["wvault"] }],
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
