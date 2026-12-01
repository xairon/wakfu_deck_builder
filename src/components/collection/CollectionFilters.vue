<template>
  <div class="border border-base-content/15 bg-base-200 p-3 sm:p-4 space-y-3 sm:space-y-4">
    <!-- Recherche et actions rapides -->
    <div class="flex flex-wrap gap-2.5 sm:gap-4 items-center">
      <div class="flex-1 min-w-[180px]">
        <input
          type="text"
          v-model="searchQuery"
          placeholder="Rechercher une carte…"
          class="input input-bordered input-sm sm:input-md w-full"
          aria-label="Rechercher une carte"
          @input="emitSearchQuery"
        />
      </div>
      <label class="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          v-model="hideNotOwned"
          class="checkbox checkbox-sm checkbox-primary"
          @change="emitHideNotOwned"
        />
        <span class="eyebrow">Masquer les non possédées</span>
      </label>
      <button
        type="button"
        class="btn btn-sm btn-outline sm:hidden gap-1.5"
        :aria-expanded="mobileFiltersOpen"
        data-testid="mobile-filters-toggle"
        @click="mobileFiltersOpen = !mobileFiltersOpen"
      >
        <span>Filtres</span>
        <span v-if="activeFilterCount > 0" class="badge badge-primary badge-xs">
          {{ activeFilterCount }}
        </span>
        <span class="text-xs">{{ mobileFiltersOpen ? "▲" : "▼" }}</span>
      </button>
    </div>

    <div :class="mobileFiltersOpen ? 'block space-y-3 sm:space-y-4' : 'hidden sm:block sm:space-y-4'">

    <!-- Extensions (multi-sélection) -->
    <div class="space-y-1.5">
      <div class="flex items-center gap-2">
        <span class="eyebrow">Extensions</span>
        <button
          v-if="selectedExtension.length > 0"
          type="button"
          class="btn btn-xs btn-ghost text-error h-5 min-h-0 px-1.5"
          aria-label="Effacer le filtre d'extensions"
          @click="clearExtension"
        >
          ✕ ({{ selectedExtension.length }})
        </button>
      </div>
      <div class="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par extension">
        <button
          v-if="customExtension"
          type="button"
          class="btn btn-xs"
          :class="selectedExtension.includes(customExtension) ? 'btn-accent' : 'btn-ghost border border-base-content/20'"
          :aria-pressed="selectedExtension.includes(customExtension)"
          @click="toggleExtension(customExtension)"
        >
          ✨ {{ customExtension }}
        </button>
        <button
          v-for="extension in extensions"
          :key="extension"
          type="button"
          class="btn btn-xs"
          :class="selectedExtension.includes(extension) ? 'btn-primary' : 'btn-ghost border border-base-content/20'"
          :aria-pressed="selectedExtension.includes(extension)"
          @click="toggleExtension(extension)"
        >
          {{ extension }}
        </button>
      </div>
    </div>

    <!-- Filtres avancés -->
    <div class="flex flex-wrap gap-4">
      <!-- Tri -->
      <div class="flex flex-wrap items-center gap-4">
        <div class="join">
          <select
            v-model="selectedSortField"
            class="select select-bordered join-item"
            aria-label="Trier par"
            @change="emitSelectedSortField"
          >
            <option value="number">Numéro</option>
            <option value="rarity">Rareté</option>
            <option value="type">Type</option>
            <option value="element">Élément</option>
            <option value="force">Force</option>
          </select>
          <button
            class="btn join-item"
            :class="!isDescending ? 'btn-neutral' : 'btn-outline'"
            @click="toggleSortDirection(false)"
            aria-label="Tri croissant"
            :aria-pressed="!isDescending"
          >
            ↑
          </button>
          <button
            class="btn join-item"
            :class="isDescending ? 'btn-neutral' : 'btn-outline'"
            @click="toggleSortDirection(true)"
            aria-label="Tri décroissant"
            :aria-pressed="isDescending"
          >
            ↓
          </button>
        </div>
      </div>

      <!-- Type principal (multi-sélection) -->
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par type">
        <span class="eyebrow mr-1">Type</span>
        <button
          v-for="type in mainTypes"
          :key="type"
          type="button"
          class="btn btn-xs"
          :class="selectedMainType.includes(type) ? 'btn-primary' : 'btn-ghost border border-base-content/20'"
          :aria-pressed="selectedMainType.includes(type)"
          @click="toggleMainType(type)"
        >
          {{ type }}
        </button>
        <button
          v-if="selectedMainType.length > 0"
          type="button"
          class="btn btn-xs btn-ghost text-error px-1.5"
          aria-label="Effacer le filtre de type"
          @click="clearMainType"
        >
          ✕
        </button>
      </div>

      <!-- Sous-type (multi-sélection) -->
      <div class="flex flex-wrap items-center gap-1.5 max-h-28 overflow-y-auto sm:max-h-none" role="group" aria-label="Filtrer par sous-type">
        <span class="eyebrow mr-1">Sous-type</span>
        <button
          v-for="type in subTypes"
          :key="type"
          type="button"
          class="btn btn-xs"
          :class="selectedSubType.includes(type) ? 'btn-primary' : 'btn-ghost border border-base-content/20'"
          :aria-pressed="selectedSubType.includes(type)"
          @click="toggleSubType(type)"
        >
          {{ type }}
        </button>
        <button
          v-if="selectedSubType.length > 0"
          type="button"
          class="btn btn-xs btn-ghost text-error px-1.5"
          aria-label="Effacer le filtre de sous-type"
          @click="clearSubType"
        >
          ✕
        </button>
      </div>

      <!-- Rareté (multi-sélection) -->
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par rareté">
        <span class="eyebrow mr-1">Rareté</span>
        <button
          v-for="rarity in rarities"
          :key="rarity"
          type="button"
          class="btn btn-xs"
          :class="selectedRarity.includes(rarity) ? 'btn-primary' : 'btn-ghost border border-base-content/20'"
          :aria-pressed="selectedRarity.includes(rarity)"
          @click="toggleRarity(rarity)"
        >
          {{ rarity }}
        </button>
        <button
          v-if="selectedRarity.length > 0"
          type="button"
          class="btn btn-xs btn-ghost text-error px-1.5"
          aria-label="Effacer le filtre de rareté"
          @click="clearRarity"
        >
          ✕
        </button>
      </div>

      <!-- Élément (multi-sélection) -->
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrer par élément">
        <span class="eyebrow mr-1">Élément</span>
        <button
          v-for="element in elements"
          :key="element"
          type="button"
          class="btn btn-xs"
          :class="selectedElement.includes(element) ? 'btn-primary' : 'btn-ghost border border-base-content/20'"
          :aria-pressed="selectedElement.includes(element)"
          @click="toggleElement(element)"
        >
          {{ element }}
        </button>
        <button
          v-if="selectedElement.length > 0"
          type="button"
          class="btn btn-xs btn-ghost text-error px-1.5"
          aria-label="Effacer le filtre d'élément"
          @click="clearElement"
        >
          ✕
        </button>
      </div>

      <!-- Niveau -->
      <div class="flex items-center gap-2">
        <span class="eyebrow" id="lvl-label">Niveau</span>
        <input
          type="number"
          v-model.number="minLevel"
          placeholder="Min"
          class="input input-bordered w-16 font-mono tabular"
          min="0"
          aria-label="Niveau minimum"
          aria-describedby="lvl-label"
          @input="emitMinLevel"
        />
        <span class="font-mono text-sm" aria-hidden="true">–</span>
        <input
          type="number"
          v-model.number="maxLevel"
          placeholder="Max"
          class="input input-bordered w-16 font-mono tabular"
          min="0"
          aria-label="Niveau maximum"
          aria-describedby="lvl-label"
          @input="emitMaxLevel"
        />
      </div>

      <!-- Coût (PA) -->
      <div class="flex items-center gap-2">
        <span class="eyebrow" id="pa-label">PA</span>
        <input
          type="number"
          v-model.number="minCost"
          placeholder="Min"
          class="input input-bordered w-16 font-mono tabular"
          min="0"
          max="10"
          aria-label="Coût PA minimum"
          aria-describedby="pa-label"
          @input="emitMinCost"
        />
        <span class="font-mono text-sm" aria-hidden="true">–</span>
        <input
          type="number"
          v-model.number="maxCost"
          placeholder="Max"
          class="input input-bordered w-16 font-mono tabular"
          min="0"
          max="10"
          aria-label="Coût PA maximum"
          aria-describedby="pa-label"
          @input="emitMaxCost"
        />
      </div>

      <!-- Force -->
      <div class="flex items-center gap-2">
        <span class="eyebrow" id="force-label">Force</span>
        <input
          type="number"
          v-model.number="minForce"
          placeholder="Min"
          class="input input-bordered w-16 font-mono tabular"
          min="0"
          aria-label="Force minimum"
          aria-describedby="force-label"
          data-testid="filter-min-force"
          @input="emitMinForce"
        />
        <span class="font-mono text-sm" aria-hidden="true">–</span>
        <input
          type="number"
          v-model.number="maxForce"
          placeholder="Max"
          class="input input-bordered w-16 font-mono tabular"
          min="0"
          aria-label="Force maximum"
          aria-describedby="force-label"
          data-testid="filter-max-force"
          @input="emitMaxForce"
        />
      </div>
    </div>

    <!-- Recherche dans les effets -->
    <div class="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2">
      <span class="eyebrow" id="effect-label">Dans les effets</span>
      <input
        type="text"
        v-model="effectQuery"
        placeholder="Mot-clé d'effet…"
        class="input input-bordered input-sm sm:input-md flex-1"
        aria-label="Rechercher dans les effets"
        aria-describedby="effect-label"
        data-testid="filter-effect-query"
        @input="emitEffectQuery"
      />
    </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Composant de filtres pour la vue Collection
 * Permet de filtrer, trier et rechercher des cartes
 */
import { computed, ref, watch } from "vue";

// Props pour recevoir les options de filtre du parent
const props = defineProps<{
  extensions: string[];
  mainTypes: string[];
  subTypes: string[];
  rarities: string[];
  elements: string[];
  /** Extension custom à afficher en tête dans un groupe séparé (optionnel). */
  customExtension?: string;

  // État initial des filtres
  searchQuery: string;
  selectedExtension: string[];
  hideNotOwned: boolean;
  selectedSortField: string;
  isDescending: boolean;
  selectedMainType: string[];
  selectedSubType: string[];
  selectedRarity: string[];
  selectedElement: string[];
  minLevel: number | null;
  maxLevel: number | null;
  minCost: number | null;
  maxCost: number | null;
  minForce: number | null;
  maxForce: number | null;
  effectQuery: string;
}>();

const mobileFiltersOpen = ref(false);

const activeFilterCount = computed(() => {
  let count =
    selectedExtension.value.length +
    selectedMainType.value.length +
    selectedSubType.value.length +
    selectedRarity.value.length +
    selectedElement.value.length;
  if (minLevel.value !== null || maxLevel.value !== null) count++;
  if (minCost.value !== null || maxCost.value !== null) count++;
  if (minForce.value !== null || maxForce.value !== null) count++;
  if (effectQuery.value.trim()) count++;
  return count;
});

// État local des filtres (synchronisé avec les props)
const searchQuery = ref(props.searchQuery);
const selectedExtension = ref(props.selectedExtension);
const hideNotOwned = ref(props.hideNotOwned);
const selectedSortField = ref(props.selectedSortField);
const isDescending = ref(props.isDescending);
const selectedMainType = ref(props.selectedMainType);
const selectedSubType = ref(props.selectedSubType);
const selectedRarity = ref(props.selectedRarity);
const selectedElement = ref(props.selectedElement);
const minLevel = ref(props.minLevel);
const maxLevel = ref(props.maxLevel);
const minCost = ref(props.minCost);
const maxCost = ref(props.maxCost);
const minForce = ref(props.minForce);
const maxForce = ref(props.maxForce);
const effectQuery = ref(props.effectQuery);

// Synchroniser les refs locales avec les props quand elles changent
watch(
  () => props.searchQuery,
  (newVal) => (searchQuery.value = newVal),
);
watch(
  () => props.selectedExtension,
  (newVal) => (selectedExtension.value = newVal),
);
watch(
  () => props.hideNotOwned,
  (newVal) => (hideNotOwned.value = newVal),
);
watch(
  () => props.selectedSortField,
  (newVal) => (selectedSortField.value = newVal),
);
watch(
  () => props.isDescending,
  (newVal) => (isDescending.value = newVal),
);
watch(
  () => props.selectedMainType,
  (newVal) => (selectedMainType.value = newVal),
);
watch(
  () => props.selectedSubType,
  (newVal) => (selectedSubType.value = newVal),
);
watch(
  () => props.selectedRarity,
  (newVal) => (selectedRarity.value = newVal),
);
watch(
  () => props.selectedElement,
  (newVal) => (selectedElement.value = newVal),
);
watch(
  () => props.minLevel,
  (newVal) => (minLevel.value = newVal),
);
watch(
  () => props.maxLevel,
  (newVal) => (maxLevel.value = newVal),
);
watch(
  () => props.minCost,
  (newVal) => (minCost.value = newVal),
);
watch(
  () => props.maxCost,
  (newVal) => (maxCost.value = newVal),
);
watch(
  () => props.minForce,
  (newVal) => (minForce.value = newVal),
);
watch(
  () => props.maxForce,
  (newVal) => (maxForce.value = newVal),
);
watch(
  () => props.effectQuery,
  (newVal) => (effectQuery.value = newVal),
);

// Définition des émissions
const emit = defineEmits<{
  "update:search-query": [value: string];
  "update:selected-extension": [value: string[]];
  "update:hide-not-owned": [value: boolean];
  "update:selected-sort-field": [value: string];
  "update:is-descending": [value: boolean];
  "update:selected-main-type": [value: string[]];
  "update:selected-sub-type": [value: string[]];
  "update:selected-rarity": [value: string[]];
  "update:selected-element": [value: string[]];
  "update:min-level": [value: number | null];
  "update:max-level": [value: number | null];
  "update:min-cost": [value: number | null];
  "update:max-cost": [value: number | null];
  "update:min-force": [value: number | null];
  "update:max-force": [value: number | null];
  "update:effect-query": [value: string];
}>();

function toggleOption(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

// Fonctions pour émettre les changements de filtres
function emitSearchQuery() {
  emit("update:search-query", searchQuery.value);
}

function toggleExtension(value: string) {
  selectedExtension.value = toggleOption(selectedExtension.value, value);
  emit("update:selected-extension", selectedExtension.value);
}

function clearExtension() {
  selectedExtension.value = [];
  emit("update:selected-extension", []);
}

function emitHideNotOwned() {
  emit("update:hide-not-owned", hideNotOwned.value);
}

function emitSelectedSortField() {
  emit("update:selected-sort-field", selectedSortField.value);
}

function toggleMainType(value: string) {
  selectedMainType.value = toggleOption(selectedMainType.value, value);
  emit("update:selected-main-type", selectedMainType.value);
}

function clearMainType() {
  selectedMainType.value = [];
  emit("update:selected-main-type", []);
}

function toggleSubType(value: string) {
  selectedSubType.value = toggleOption(selectedSubType.value, value);
  emit("update:selected-sub-type", selectedSubType.value);
}

function clearSubType() {
  selectedSubType.value = [];
  emit("update:selected-sub-type", []);
}

function toggleRarity(value: string) {
  selectedRarity.value = toggleOption(selectedRarity.value, value);
  emit("update:selected-rarity", selectedRarity.value);
}

function clearRarity() {
  selectedRarity.value = [];
  emit("update:selected-rarity", []);
}

function toggleElement(value: string) {
  selectedElement.value = toggleOption(selectedElement.value, value);
  emit("update:selected-element", selectedElement.value);
}

function clearElement() {
  selectedElement.value = [];
  emit("update:selected-element", []);
}

function emitMinCost() {
  emit("update:min-cost", minCost.value);
}

function emitMaxCost() {
  emit("update:max-cost", maxCost.value);
}

function emitMinLevel() {
  emit("update:min-level", minLevel.value);
}

function emitMaxLevel() {
  emit("update:max-level", maxLevel.value);
}

/** Normalise la valeur d'un input .number : NaN ou chaîne vide (champ vide) → null */
function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === "" || val === undefined) return null;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

function emitMinForce() {
  emit("update:min-force", toNumberOrNull(minForce.value));
}

function emitMaxForce() {
  emit("update:max-force", toNumberOrNull(maxForce.value));
}

function emitEffectQuery() {
  emit("update:effect-query", effectQuery.value);
}

// Helper pour changer la direction de tri
function toggleSortDirection(descending: boolean) {
  isDescending.value = descending;
  emit("update:is-descending", descending);
}
</script>
