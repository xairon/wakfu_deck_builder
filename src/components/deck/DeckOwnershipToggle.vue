<template>
  <div
    v-if="available"
    class="flex flex-wrap items-center gap-x-4 gap-y-1"
    data-testid="deck-ownership"
  >
    <label class="flex cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        class="toggle toggle-primary toggle-sm"
        :checked="showOwned"
        data-testid="deck-ownership-toggle"
        @change="setShowOwned(($event.target as HTMLInputElement).checked)"
      />
      <span class="eyebrow">Mes cartes possédées</span>
    </label>

    <p
      v-if="active && showSummary"
      class="font-mono text-[12px] tabular text-base-content/70"
      data-testid="deck-ownership-summary"
    >
      <span
        class="font-bold"
        :class="summary.missing === 0 ? 'text-success' : 'text-base-content'"
        >{{ summary.owned }}</span
      >
      / {{ summary.total }} possédées
      <template v-if="summary.missing > 0">
        · <span class="text-warning">{{ summary.missing }} à trouver</span>
      </template>
      <template v-else> · deck complet ✓</template>
    </p>
  </div>
</template>

<script setup lang="ts">
/**
 * Interrupteur « Mes cartes possédées » + bilan du deck (possédées / total).
 * Ne s'affiche que pour un utilisateur connecté qui possède au moins une
 * carte (cf. useDeckOwnership).
 */
import { computed } from "vue";
import {
  useDeckOwnership,
  type OwnershipEntry,
} from "@/composables/useDeckOwnership";

const props = withDefaults(
  defineProps<{
    entries: OwnershipEntry[];
    /** Afficher le bilan chiffré à côté de l'interrupteur. */
    showSummary?: boolean;
  }>(),
  { showSummary: true },
);

const { available, active, showOwned, setShowOwned, summarize } =
  useDeckOwnership();

const summary = computed(() => summarize(props.entries));
</script>
