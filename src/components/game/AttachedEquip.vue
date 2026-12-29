<script setup lang="ts">
/**
 * Équipements ATTACHÉS à un Porteur (Allié/Héros) — rendus en petites cartes
 * tuilées au bas du porteur. Sans ça, un Équipement joué sur un Allié disparaît
 * du plateau : l'ATTACH le retire de la zone `monde` et ne le range que dans
 * `bearer.attachments` (une simple liste d'ids), qu'AUCUN composant n'affichait.
 *
 * Les ids sont résolus via `store.state.instances` (plein en jeu LOCAL — le cas
 * concerné : tutoriel / bac à sable / vs IA). Chaque carte reste sélectionnable
 * (→ la barre d'action propose « ⚡ Activer » pour un pouvoir à inclinaison comme
 * la Dora) et survolable (zoom pour lire l'effet). Les bonus de stats éventuels
 * (`bearerBonus`) apparaissent déjà sur le Porteur via le badge de Force effective.
 */
import { computed } from "vue";
import type { Card } from "@/types/cards";
import type { RedactedInstance } from "@/game";
import { useGameStore } from "@/stores/gameStore";
import { useCardStore } from "@/stores/cardStore";
import GameCard from "./GameCard.vue";

const props = withDefaults(
  defineProps<{
    bearer: RedactedInstance;
    selectedId: string | null;
    variant?: "overlay" | "rail";
  }>(),
  {
    variant: "overlay",
  },
);
const emit = defineEmits<{
  (e: "select", instanceId: string): void;
  (e: "zoom", instanceId: string): void;
  (e: "ctrlClick", instanceId: string): void;
}>();

const store = useGameStore();
const cardStore = useCardStore();

const items = computed<{ inst: RedactedInstance; card: Card | null }[]>(() => {
  const out: { inst: RedactedInstance; card: Card | null }[] = [];
  for (const id of props.bearer.attachments ?? []) {
    const full = store.state.instances[id];
    if (!full) continue;
    out.push({
      inst: {
        instanceId: full.instanceId,
        cardId: full.cardId,
        owner: full.owner,
        controller: full.controller,
        face: full.face,
        orientation: full.orientation,
        counters: full.counters,
        attachments: full.attachments,
      },
      card: cardStore.cards.find((c) => c.id === full.cardId) ?? null,
    });
  }
  return out;
});
</script>

<template>
  <div
    v-if="items.length && props.variant === 'rail'"
    class="attach-rail"
    aria-label="Équipements du Héros"
    data-testid="hero-equip-rail"
  >
    <span class="attach-rail__label">Équip. Héros ({{ items.length }})</span>
    <div class="attach-rail__cards">
      <div
        v-for="a in items"
        :key="a.inst.instanceId"
        class="attach-rail__card"
      >
        <GameCard
          :instance="a.inst"
          :card="a.card"
          draggable
          :selected="a.inst.instanceId === selectedId"
          @select="emit('select', a.inst.instanceId)"
          @zoom="emit('zoom', a.inst.instanceId)"
          @ctrl-click="emit('ctrlClick', a.inst.instanceId)"
        />
      </div>
    </div>
  </div>
  <div
    v-else-if="items.length"
    class="attach"
    aria-label="Équipements attachés"
    data-testid="attached-equip"
  >
    <div
      v-for="(a, idx) in items"
      :key="a.inst.instanceId"
      class="attach__card"
      :style="{
        zIndex: 6 + idx,
        transform: `translate(${idx * 4}px, ${idx * -3}px)`,
      }"
    >
      <GameCard
        :instance="a.inst"
        :card="a.card"
        draggable
        :selected="a.inst.instanceId === selectedId"
        @select="emit('select', a.inst.instanceId)"
        @zoom="emit('zoom', a.inst.instanceId)"
        @ctrl-click="emit('ctrlClick', a.inst.instanceId)"
      />
    </div>
  </div>
</template>

<style scoped>
.attach {
  position: absolute;
  left: 50%;
  bottom: 3%;
  transform: translateX(-50%);
  z-index: 6;
  width: 88%;
  display: flex;
  justify-content: center;
  /* le conteneur laisse passer les clics ; seules les cartes captent (le Porteur
     dessous reste cliquable / draggable hors de la zone des équipements). */
  pointer-events: none;
}
.attach__card {
  width: 46%;
  pointer-events: auto;
  border-radius: 4px;
  box-shadow: 0 2px 7px rgba(0, 0, 0, 0.65);
}
.attach__card + .attach__card {
  margin-left: -18%;
}
.attach-rail {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px 8px;
  border-radius: 8px;
  background: rgba(16, 13, 10, 0.72);
  border: 1px solid rgba(240, 166, 43, 0.35);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
  flex-shrink: 0;
}
.attach-rail__label {
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(240, 166, 43, 0.9);
  white-space: nowrap;
}
.attach-rail__cards {
  display: flex;
  align-items: center;
  gap: 6px;
}
.attach-rail__card {
  width: 56px;
  border-radius: 4px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.6);
}
@media (min-width: 1440px) {
  .attach-rail__card {
    width: 66px;
  }
}
</style>
