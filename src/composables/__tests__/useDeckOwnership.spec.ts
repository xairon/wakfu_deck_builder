import { describe, it, expect, beforeEach, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";
import { useCardStore } from "@/stores/cardStore";
import { useAuthStore } from "@/stores/authStore";
import {
  useDeckOwnership,
  ownershipStatus,
  SHOW_OWNED_STORAGE_KEY,
} from "@/composables/useDeckOwnership";
import { createMockAllyCard } from "tests/factories/card";

const iopAmakna = createMockAllyCard({ id: "iop-amakna", name: "Iop Fougueux" });
const iopAstrub = createMockAllyCard({ id: "iop-astrub", name: "Iop Fougueux" });
const cra = createMockAllyCard({ id: "cra", name: "Crâ Tireur" });
const sram = createMockAllyCard({ id: "sram", name: "Sram Fourbe" });

function setup(collection: Record<string, { normal: number; foil: number }>) {
  const cardStore = useCardStore();
  cardStore.setCards([iopAmakna, iopAstrub, cra, sram]);
  cardStore.collection = collection;
  useAuthStore().user = { id: "u1", email: "t@example.com" } as never;
  return useDeckOwnership();
}

describe("useDeckOwnership", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    // État d'interrupteur partagé (module) : repartir de « affiché ».
    useDeckOwnership().setShowOwned(true);
    vi.mocked(localStorage.setItem).mockClear();
  });

  it("devrait additionner normal + foil de toutes les éditions d'une carte", () => {
    const o = setup({
      "iop-amakna": { normal: 1, foil: 1 },
      "iop-astrub": { normal: 1, foil: 0 },
    });
    expect(o.ownedCopies(iopAmakna)).toBe(3);
    expect(o.ownedCopies(iopAstrub)).toBe(3);
    expect(o.ownedCopies(cra)).toBe(0);
  });

  it("devrait plafonner au besoin et agréger les éditions dans le bilan", () => {
    const o = setup({
      "iop-amakna": { normal: 2, foil: 0 },
      cra: { normal: 5, foil: 0 },
    });
    // 2 lignes du même Iop (2 éditions) = 3 requis, 2 possédés ;
    // Crâ : 5 possédés mais 2 requis → 2 ; Sram : 0 ; entrée non résolue : 0.
    const s = o.summarize([
      { card: iopAmakna, quantity: 2 },
      { card: iopAstrub, quantity: 1 },
      { card: cra, quantity: 2 },
      { card: sram, quantity: 1 },
      { card: null, quantity: 1 },
    ]);
    expect(s).toEqual({ owned: 4, total: 7, missing: 3 });
  });

  it("ne devrait être disponible que connecté avec une collection non vide", () => {
    const empty = setup({});
    expect(empty.available.value).toBe(false);

    useCardStore().collection = { cra: { normal: 1, foil: 0 } };
    expect(empty.available.value).toBe(true);

    useAuthStore().user = null;
    expect(empty.available.value).toBe(false);
  });

  it("devrait mémoriser l'interrupteur et désactiver l'affichage", () => {
    const o = setup({ cra: { normal: 1, foil: 0 } });
    expect(o.active.value).toBe(true);

    o.setShowOwned(false);
    expect(o.active.value).toBe(false);
    expect(localStorage.setItem).toHaveBeenCalledWith(
      SHOW_OWNED_STORAGE_KEY,
      "0",
    );

    o.setShowOwned(true);
    expect(o.active.value).toBe(true);
  });

  it("devrait classer le statut complet / partiel / absent", () => {
    expect(ownershipStatus(3, 3)).toBe("full");
    expect(ownershipStatus(4, 3)).toBe("full");
    expect(ownershipStatus(1, 3)).toBe("partial");
    expect(ownershipStatus(0, 2)).toBe("none");
  });
});
