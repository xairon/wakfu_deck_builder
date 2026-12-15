import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import { useCardStore } from "@/stores/cardStore";
import { useAuthStore } from "@/stores/authStore";
import { useDeckOwnership } from "@/composables/useDeckOwnership";

const show = vi.fn();
const hide = vi.fn();
vi.mock("@/composables/useCardPreview", () => ({
  useCardPreview: () => ({
    show,
    hide,
    card: { value: null },
    mouseX: { value: 0 },
    mouseY: { value: 0 },
  }),
}));

import DeckCardGrid from "@/components/deck/DeckCardGrid.vue";
import type { DeckGalleryGroup } from "@/components/deck/deckGallery";
import type { Card } from "@/types/cards";

const groups: DeckGalleryGroup[] = [
  {
    section: "Alliés",
    total: 5,
    entries: [
      {
        name: "Carte A",
        quantity: 3,
        card: { id: "a", name: "Carte A", mainType: "Allié" } as Card,
      },
      { name: "Carte B", quantity: 2, card: null },
      {
        name: "Carte C",
        quantity: 1,
        card: {
          id: "c",
          name: "Carte C",
          mainType: "Action",
          stats: { niveau: { value: 3, element: "Feu" } },
        } as Card,
      },
    ],
  },
];

describe("DeckCardGrid", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    // État d'interrupteur partagé (module) : repartir de « affiché ».
    useDeckOwnership().setShowOwned(true);
  });

  it("affiche les sections, totaux et badges ×N en grille par défaut", () => {
    const w = mount(DeckCardGrid, { props: { groups } });
    expect(
      w.get('[data-testid="deck-card-grid"]').attributes("data-view"),
    ).toBe("grid");
    expect(w.text()).toContain("Alliés");
    expect(w.text()).toContain("5");
    expect(w.text()).toContain("×3");
    expect(w.text()).toContain("Carte B");
  });

  it("bascule en liste", async () => {
    const w = mount(DeckCardGrid, { props: { groups } });
    await w.get('[data-testid="toggle-view"]').trigger("click");
    expect(
      w.get('[data-testid="deck-card-grid"]').attributes("data-view"),
    ).toBe("list");
  });

  it("déclenche le survol-zoom sur une carte résolue", async () => {
    show.mockClear();
    const w = mount(DeckCardGrid, { props: { groups } });
    await w.get('[data-testid="card-tile-a"]').trigger("mouseenter");
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("émet `select` au clic sur une carte résolue", async () => {
    const w = mount(DeckCardGrid, { props: { groups } });
    await w.get('[data-testid="card-tile-a"]').trigger("click");
    expect(w.emitted("select")?.[0]?.[0]).toMatchObject({ id: "a" });
  });

  it("affiche « PA · Élément » en vue liste pour une carte résolue, nom seul sinon", async () => {
    const w = mount(DeckCardGrid, { props: { groups } });
    await w.get('[data-testid="toggle-view"]').trigger("click");
    expect(w.text()).toContain("3 PA · Feu"); // Carte C (résolue)
    expect(w.text()).toContain("Carte B"); // non résolue : nom seul
    expect(w.text()).not.toContain("undefined PA");
  });

  describe("cartes possédées", () => {
    function loginWith(collection: Record<string, { normal: number; foil: number }>) {
      const cardStore = useCardStore();
      cardStore.setCards(groups[0].entries.flatMap((e) => (e.card ? [e.card] : [])));
      cardStore.collection = collection;
      useAuthStore().user = { id: "u1", email: "t@example.com" } as never;
    }

    it("n'affiche rien pour un visiteur non connecté", () => {
      const w = mount(DeckCardGrid, { props: { groups } });
      expect(w.find('[data-testid="deck-ownership"]').exists()).toBe(false);
      expect(w.find('[data-testid="owned-badge"]').exists()).toBe(false);
    });

    it("n'affiche rien si la collection est vide", () => {
      loginWith({});
      const w = mount(DeckCardGrid, { props: { groups } });
      expect(w.find('[data-testid="deck-ownership"]').exists()).toBe(false);
    });

    it("affiche le bilan et un badge par carte quand on possède des cartes", () => {
      loginWith({ a: { normal: 1, foil: 1 }, c: { normal: 1, foil: 0 } });
      const w = mount(DeckCardGrid, { props: { groups } });

      // A : 2/3, B (non résolue) : 0/2, C : 1/1 → 3 possédées sur 6.
      expect(w.get('[data-testid="deck-ownership-summary"]').text()).toMatch(
        /3\s*\/ 6 possédées.*3 à trouver/,
      );
      const badges = w.findAll('[data-testid="owned-badge"]');
      expect(badges.map((b) => b.attributes("data-status"))).toEqual([
        "partial",
        "none",
        "full",
      ]);
      expect(badges[0].text()).toBe("2/3");
      expect(badges[2].text()).toBe("✓ 1");
    });

    it("masque les badges quand on coupe l'interrupteur", async () => {
      loginWith({ a: { normal: 3, foil: 0 } });
      const w = mount(DeckCardGrid, { props: { groups } });
      await w.get('[data-testid="deck-ownership-toggle"]').setValue(false);
      expect(w.find('[data-testid="owned-badge"]').exists()).toBe(false);
      expect(w.find('[data-testid="deck-ownership-summary"]').exists()).toBe(false);
    });

    it("peut masquer l'interrupteur (2e grille) tout en gardant les badges", () => {
      loginWith({ a: { normal: 3, foil: 0 } });
      const w = mount(DeckCardGrid, {
        props: { groups, ownershipToggle: false },
      });
      expect(w.find('[data-testid="deck-ownership"]').exists()).toBe(false);
      expect(w.findAll('[data-testid="owned-badge"]').length).toBe(3);
    });
  });
});
