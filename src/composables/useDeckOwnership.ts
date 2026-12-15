/**
 * « Cartes possédées » sur un deck consulté : combien d'exemplaires de chaque
 * carte du deck l'utilisateur connecté possède déjà dans sa collection.
 *
 * - Disponible seulement si l'utilisateur est connecté ET possède au moins une
 *   carte (sans collection, l'information n'apprend rien).
 * - Les exemplaires sont comptés par carte CANONIQUE (toutes éditions, normal
 *   + foil) : posséder une réimpression suffit pour jouer la carte, comme pour
 *   la limite de copies (cf. src/utils/cardIdentity.ts).
 * - L'interrupteur d'affichage est partagé entre toutes les vues (état de
 *   module) et mémorisé dans localStorage.
 */
import { ref, computed } from "vue";
import type { Card } from "@/types/cards";
import { useCardStore } from "@/stores/cardStore";
import { useAuthStore } from "@/stores/authStore";
import { canonicalKey } from "@/utils/cardIdentity";

export const SHOW_OWNED_STORAGE_KEY = "wakfu-deck-show-owned";

function readPreference(): boolean {
  try {
    // Activé par défaut : l'information n'apparaît que pour un utilisateur
    // qui a une collection, donc elle est pertinente d'emblée.
    return localStorage.getItem(SHOW_OWNED_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

const showOwned = ref(readPreference());

export type OwnershipStatus = "full" | "partial" | "none";

export interface OwnershipEntry {
  card: Card | null;
  quantity: number;
}

export interface OwnershipSummary {
  /** Exemplaires du deck couverts par la collection. */
  owned: number;
  /** Exemplaires demandés par le deck. */
  total: number;
  /** Exemplaires manquants (total − owned). */
  missing: number;
}

export function ownershipStatus(owned: number, needed: number): OwnershipStatus {
  if (owned >= needed) return "full";
  return owned > 0 ? "partial" : "none";
}

export function useDeckOwnership() {
  const cardStore = useCardStore();
  const authStore = useAuthStore();

  /** L'utilisateur peut afficher ses cartes possédées sur ce deck. */
  const available = computed(
    () => authStore.isAuthenticated && cardStore.totalCollection > 0,
  );
  /** Les indicateurs sont effectivement affichés. */
  const active = computed(() => available.value && showOwned.value);

  function setShowOwned(value: boolean) {
    showOwned.value = value;
    try {
      localStorage.setItem(SHOW_OWNED_STORAGE_KEY, value ? "1" : "0");
    } catch {
      /* stockage indisponible : préférence non mémorisée */
    }
  }

  /** Exemplaires possédés de `card`, toutes éditions confondues. */
  function ownedCopies(card: Card): number {
    return cardStore
      .printingsOf(card)
      .reduce((sum, c) => sum + cardStore.getTotalCardQuantity(c.id), 0);
  }

  /**
   * Bilan d'un ensemble d'entrées. Les besoins sont agrégés par carte
   * canonique : deux éditions d'une même carte dans le deck puisent dans les
   * mêmes exemplaires possédés. Une entrée non résolue compte comme manquante.
   */
  function summarize(entries: OwnershipEntry[]): OwnershipSummary {
    const need = new Map<string, { card: Card; qty: number }>();
    let total = 0;
    for (const e of entries) {
      total += e.quantity;
      if (!e.card) continue;
      const key = canonicalKey(e.card);
      const cur = need.get(key);
      if (cur) cur.qty += e.quantity;
      else need.set(key, { card: e.card, qty: e.quantity });
    }
    let owned = 0;
    for (const { card, qty } of need.values()) {
      owned += Math.min(ownedCopies(card), qty);
    }
    return { owned, total, missing: total - owned };
  }

  return {
    available,
    active,
    showOwned: computed(() => showOwned.value),
    setShowOwned,
    ownedCopies,
    summarize,
  };
}
