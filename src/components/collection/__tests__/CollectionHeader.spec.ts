import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import CollectionHeader from "../CollectionHeader.vue";

vi.mock("@/stores/cardStore", () => ({
  useCardStore: () => ({
    totalCards: 1585,
    totalCollection: 42,
    collectionProgress: 3,
    isSyncing: false,
    lastSync: null,
    formatLastSync: "",
  }),
}));

let authenticated = true;
vi.mock("@/stores/authStore", () => ({
  useAuthStore: () => ({ isAuthenticated: authenticated }),
}));

const { toastSuccess, toastError } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/composables/useToast", () => ({
  useToast: () => ({ success: toastSuccess, error: toastError }),
}));

const {
  getMyProfile,
  getMyCollectionPublic,
  setCollectionPublic,
} = vi.hoisted(() => ({
  getMyProfile: vi.fn(),
  getMyCollectionPublic: vi.fn(),
  setCollectionPublic: vi.fn(),
}));
vi.mock("@/services/profileService", () => ({
  getMyProfile,
  getMyCollectionPublic,
  setCollectionPublic,
}));

function mountHeader() {
  return mount(CollectionHeader, {
    global: { stubs: { RouterLink: true } },
  });
}

describe("CollectionHeader — partage de la collection", () => {
  beforeEach(() => {
    authenticated = true;
    toastSuccess.mockClear();
    toastError.mockClear();
    getMyProfile.mockReset();
    getMyCollectionPublic.mockReset();
    setCollectionPublic.mockReset();
  });

  it("ne montre pas le panneau de partage si non authentifié", async () => {
    authenticated = false;
    const w = mountHeader();
    await flushPromises();
    expect(w.text()).not.toContain("Partage");
  });

  it("invite à définir un pseudo si aucun n'existe", async () => {
    getMyProfile.mockResolvedValue(null);
    getMyCollectionPublic.mockResolvedValue(false);
    const w = mountHeader();
    await flushPromises();
    expect(w.text()).toContain("Définis d'abord un");
    expect(w.find("router-link-stub").attributes("to")).toBe("/profil");
    expect(w.find('input[type="checkbox"]').exists()).toBe(false);
  });

  it("affiche le lien de partage quand la collection est déjà publique", async () => {
    getMyProfile.mockResolvedValue({ username: "KareyDass62" });
    getMyCollectionPublic.mockResolvedValue(true);
    const w = mountHeader();
    await flushPromises();
    expect(w.text()).toContain("/collection/publique/KareyDass62");
  });

  it("active le partage au clic sur la case à cocher", async () => {
    getMyProfile.mockResolvedValue({ username: "KareyDass62" });
    getMyCollectionPublic.mockResolvedValue(false);
    setCollectionPublic.mockResolvedValue({ ok: true });
    const w = mountHeader();
    await flushPromises();

    const checkbox = w.get('input[type="checkbox"]');
    expect((checkbox.element as HTMLInputElement).checked).toBe(false);
    await checkbox.setValue(true);

    expect(setCollectionPublic).toHaveBeenCalledWith(true);
    await flushPromises();
    expect(toastSuccess).toHaveBeenCalled();
    expect(w.text()).toContain("/collection/publique/KareyDass62");
  });

  it("annule visuellement le bascule si l'activation échoue", async () => {
    getMyProfile.mockResolvedValue({ username: "KareyDass62" });
    getMyCollectionPublic.mockResolvedValue(false);
    setCollectionPublic.mockResolvedValue({ ok: false, error: "denied" });
    const w = mountHeader();
    await flushPromises();

    const checkbox = w.get('input[type="checkbox"]');
    await checkbox.setValue(true);
    await flushPromises();

    expect((checkbox.element as HTMLInputElement).checked).toBe(false);
    expect(toastError).toHaveBeenCalledWith("denied");
  });
});
