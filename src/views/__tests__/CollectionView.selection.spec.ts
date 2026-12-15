/**
 * Sélection multiple de la collection : activer « Sélection multiple » ne doit
 * PAS ouvrir le panneau « Progression » (liste des extensions + pourcentages).
 * La barre d'actions groupées s'affiche seule au-dessus de la grille, et les
 * deux options restent indépendantes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import { useAuthStore } from "@/stores/authStore";
import { useCardStore } from "@/stores/cardStore";
import CollectionView from "../CollectionView.vue";

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useRoute: () => ({ query: {}, params: {} }),
}));
vi.mock("@/services/supabase", () => ({ isSupabaseConfigured: () => false }));
vi.mock("@/services/cloudSync", () => ({}));
vi.mock("@/services/errataService", () => ({
  fetchErrata: async () => [],
  hasErrata: () => false,
  preloadErrata: async () => {},
}));

const stub = (name: string, props: string[] = []) => ({
  name,
  props,
  template: `<div data-testid="${name}" />`,
});

function mountView() {
  return mount(CollectionView, {
    global: {
      stubs: {
        CollectionHeader: stub("CollectionHeader"),
        CollectionFilters: stub("CollectionFilters"),
        CollectionGrid: stub("CollectionGrid", ["selectionMode"]),
        CollectionCompletion: stub("CollectionCompletion", ["selectionMode"]),
        CollectionSelectionToolbar: stub("CollectionSelectionToolbar"),
        QuickAddModal: true,
        ConfirmDialog: true,
        ErrataPanel: true,
        OptimizedImage: true,
      },
    },
  });
}

function findButton(w: ReturnType<typeof mountView>, label: string) {
  const btn = w.findAll("button").find((b) => b.text().trim() === label);
  if (!btn) throw new Error(`Bouton « ${label} » introuvable`);
  return btn;
}

describe("CollectionView — sélection multiple", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    const auth = useAuthStore();
    auth.user = { id: "u1", email: "test@example.com" } as never;
    useCardStore().isInitialized = true;
  });

  it("devrait afficher la barre de sélection sans ouvrir Progression", async () => {
    const w = mountView();
    await flushPromises();

    await findButton(w, "Sélection multiple").trigger("click");

    expect(w.find('[data-testid="CollectionCompletion"]').exists()).toBe(false);
    expect(
      w.find('[data-testid="CollectionSelectionToolbar"]').exists(),
    ).toBe(true);
    expect(
      w.findComponent({ name: "CollectionGrid" }).props("selectionMode"),
    ).toBe(true);
  });

  it("devrait garder la sélection active quand on ferme Progression", async () => {
    const w = mountView();
    await flushPromises();

    await findButton(w, "Progression").trigger("click");
    await findButton(w, "Sélection multiple").trigger("click");
    // Progression ouverte : la barre est nichée dedans, pas en double.
    expect(w.find('[data-testid="CollectionCompletion"]').exists()).toBe(true);
    expect(
      w.find('[data-testid="CollectionSelectionToolbar"]').exists(),
    ).toBe(false);

    await findButton(w, "Progression").trigger("click");

    expect(w.find('[data-testid="CollectionCompletion"]').exists()).toBe(false);
    expect(
      w.find('[data-testid="CollectionSelectionToolbar"]').exists(),
    ).toBe(true);
    expect(
      w.findComponent({ name: "CollectionGrid" }).props("selectionMode"),
    ).toBe(true);
  });
});
