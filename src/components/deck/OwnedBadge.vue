<template>
  <span
    class="inline-flex items-center px-1 font-mono text-[11px] font-bold tabular leading-tight"
    :class="classes"
    :title="title"
    :data-status="status"
    data-testid="owned-badge"
    >{{ label }}</span
  >
</template>

<script setup lang="ts">
/**
 * Pastille « possédées » d'une carte de deck : ✓ N (assez d'exemplaires),
 * N/M (en partie), 0/M (aucun). Le parent décide de l'afficher (mode actif).
 */
import { computed } from "vue";
import { ownershipStatus } from "@/composables/useDeckOwnership";

const props = defineProps<{ owned: number; needed: number }>();

const status = computed(() => ownershipStatus(props.owned, props.needed));

const label = computed(() =>
  status.value === "full"
    ? `✓ ${props.owned}`
    : `${props.owned}/${props.needed}`,
);

const classes = computed(() => {
  switch (status.value) {
    case "full":
      return "bg-success text-success-content";
    case "partial":
      return "bg-warning text-warning-content";
    default:
      return "bg-base-100/90 text-base-content/70";
  }
});

const title = computed(() => {
  const plural = props.owned > 1 ? "s" : "";
  if (status.value === "full")
    return `Tu possèdes ${props.owned} exemplaire${plural} (${props.needed} requis)`;
  if (status.value === "partial")
    return `Tu possèdes ${props.owned} exemplaire${plural} sur ${props.needed} requis`;
  return `Tu ne possèdes pas cette carte (${props.needed} requis)`;
});
</script>
