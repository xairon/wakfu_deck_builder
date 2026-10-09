import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import PublicCollectionView from "../PublicCollectionView.vue";
import { createMockAllyCard } from "tests/factories/card";

let routeParams: Record<string, string> = { username: "KareyDass62" };
vi.mock("vue-router", () => ({
  useRoute: () => ({ params: routeParams }),
}));

const cardA = createMockAllyCard({ id: "a1", name: "Bombite" });
const cardB = createMockAllyCard({ id: "a2", name: "Abraknyde Dorèe" });

vi.mock("@/stores/cardStore", () => ({
  useCardStore: () => ({
    isInitialized: true,
    initialize: vi.fn(),
    totalCards: 2,
    cardIndex: new Map([
      [cardA.id, cardA],
      [cardB.id, cardB],
    ]),
  }),
}));

const { getPublicCollectionByUsername } = vi.hoisted(() => ({
  getPublicCollectionByUsername: vi.fn(),
}));
vi.mock("@/services/publicCollectionService", () => ({
  getPublicCollectionByUsername,
}));

describe("PublicCollectionView", () => {
  beforeEach(() => {
    routeParams = { username: "KareyDass62" };
    getPublicCollectionByUsername.mockReset();
  });

  it("affiche les cartes possédées quand le partage est actif", async () => {
    getPublicCollectionByUsername.mockResolvedValue({
      status: "ok",
      username: "KareyDass62",
      entries: [
        { cardId: "a1", normal: 2, foil: 1 },
        { cardId: "a2", normal: 0, foil: 0 }, // non possédée : filtrée
      ],
    });

    const w = mount(PublicCollectionView, {
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();

    expect(w.text()).toContain("Collection de KareyDass62");
    expect(w.text()).toContain("Bombite");
    expect(w.text()).not.toContain("Abraknyde Dorèe");
    expect(w.text()).toContain("F×1");
  });

  it("affiche un message dédié pour un pseudo introuvable", async () => {
    getPublicCollectionByUsername.mockResolvedValue({ status: "not_found" });
    const w = mount(PublicCollectionView, {
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();
    expect(w.text()).toContain("Pseudo introuvable");
  });

  it("affiche un message dédié pour une collection privée", async () => {
    getPublicCollectionByUsername.mockResolvedValue({ status: "private" });
    const w = mount(PublicCollectionView, {
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();
    expect(w.text()).toContain("Collection privée");
  });

  it("recharge quand le pseudo de la route change", async () => {
    getPublicCollectionByUsername.mockResolvedValue({
      status: "ok",
      username: "KareyDass62",
      entries: [],
    });
    mount(PublicCollectionView, {
      global: { stubs: { RouterLink: true } },
    });
    await flushPromises();
    expect(getPublicCollectionByUsername).toHaveBeenCalledWith(
      "KareyDass62",
    );
  });
});
