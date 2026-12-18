export interface GroupPreferences {
  activeTab: string;
  sortOrder: string;
  statusFilter?: string;
  searchQuery?: string;
}

export type GroupListFilter = "all" | "active" | "archived";
export type GroupListSortOrder = "newest" | "oldest" | "name-asc" | "name-desc";
export type GroupListView = "grid" | "list";

export interface GroupListPreferences {
  filter: GroupListFilter;
  sortOrder: GroupListSortOrder;
  view: GroupListView;
}

export const DEFAULT_GROUP_LIST_PREFERENCES: GroupListPreferences = {
  filter: "all",
  sortOrder: "newest",
  view: "grid",
};

const GROUP_LIST_STORAGE_KEY = "mergepay:group-list-preferences:v1";

export function getStoredGroupListPreferences(): GroupListPreferences {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_GROUP_LIST_PREFERENCES };

  try {
    const raw = storage.getItem(GROUP_LIST_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GROUP_LIST_PREFERENCES };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_GROUP_LIST_PREFERENCES };
    }
    const value = parsed as Record<string, unknown>;
    return {
      filter:
        value.filter === "active" || value.filter === "archived" || value.filter === "all"
          ? value.filter
          : DEFAULT_GROUP_LIST_PREFERENCES.filter,
      sortOrder:
        value.sortOrder === "oldest" ||
        value.sortOrder === "name-asc" ||
        value.sortOrder === "name-desc" ||
        value.sortOrder === "newest"
          ? value.sortOrder
          : DEFAULT_GROUP_LIST_PREFERENCES.sortOrder,
      view: value.view === "list" || value.view === "grid" ? value.view : DEFAULT_GROUP_LIST_PREFERENCES.view,
    };
  } catch {
    return { ...DEFAULT_GROUP_LIST_PREFERENCES };
  }
}

export function setStoredGroupListPreferences(
  preferences: GroupListPreferences
): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(GROUP_LIST_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Ignore storage quota or disabled storage errors.
  }
}

export const DEFAULT_GROUP_PREFERENCES: GroupPreferences = {
  activeTab: "overview",
  sortOrder: "newest",
  statusFilter: "all",
  searchQuery: "",
};

const STORAGE_KEY_PREFIX = "mergepay:group_preferences:";

function getStorageKey(groupId: string): string {
  return `${STORAGE_KEY_PREFIX}${groupId}`;
}

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function sanitizePreferences(raw: unknown): GroupPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_GROUP_PREFERENCES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    activeTab:
      typeof obj.activeTab === "string" && obj.activeTab.length > 0
        ? obj.activeTab
        : DEFAULT_GROUP_PREFERENCES.activeTab,
    sortOrder:
      typeof obj.sortOrder === "string" && obj.sortOrder.length > 0
        ? obj.sortOrder
        : DEFAULT_GROUP_PREFERENCES.sortOrder,
    statusFilter:
      typeof obj.statusFilter === "string"
        ? obj.statusFilter
        : DEFAULT_GROUP_PREFERENCES.statusFilter,
    searchQuery:
      typeof obj.searchQuery === "string"
        ? obj.searchQuery
        : DEFAULT_GROUP_PREFERENCES.searchQuery,
  };
}

export function getStoredGroupPreferences(groupId: string): GroupPreferences {
  const storage = getStorage();
  if (!storage) return { ...DEFAULT_GROUP_PREFERENCES };

  try {
    const raw = storage.getItem(getStorageKey(groupId));
    if (!raw) return { ...DEFAULT_GROUP_PREFERENCES };
    const parsed: unknown = JSON.parse(raw);
    return sanitizePreferences(parsed);
  } catch {
    // Corrupted JSON or restricted storage
  }

  return { ...DEFAULT_GROUP_PREFERENCES };
}

export function setStoredGroupPreferences(
  groupId: string,
  prefs: Partial<GroupPreferences>
): void {
  const storage = getStorage();
  if (!storage) return;

  try {
    const current = getStoredGroupPreferences(groupId);
    const updated = sanitizePreferences({ ...current, ...prefs });
    storage.setItem(getStorageKey(groupId), JSON.stringify(updated));
  } catch {
    // Quota exceeded or storage disabled
  }
}
