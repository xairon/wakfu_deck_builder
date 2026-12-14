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
        v-if="hasAnyFilter"
        type="button"
        class="btn btn-sm btn-ghost text-error gap-1"
        title="Réinitialiser tous les filtres"
        data-testid="reset-all-filters"
        @click="resetAllFilters"
      >
        ✕ Réinitialiser
      </button>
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
      <!-- Filtres avancés (tri + listes déroulantes au survol + plages numériques) -->
      <div class="flex flex-wrap items-center gap-2 sm:gap-3">
        <!-- Tri -->
        <div class="join">
          <select
            v-model="selectedSortField"
            class="select select-bordered select-sm join-item"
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
            class="btn btn-sm join-item"
            :class="!isDescending ? 'btn-neutral' : 'btn-outline'"
            @click="toggleSortDirection(false)"
            aria-label="Tri croissant"
            :aria-pressed="!isDescending"
          >
            ↑
          </button>
          <button
            class="btn btn-sm join-item"
            :class="isDescending ? 'btn-neutral' : 'btn-outline'"
            @click="toggleSortDirection(true)"
            aria-label="Tri décroissant"
            :aria-pressed="isDescending"
          >
            ↓
          </button>
        </div>

        <!-- Extensions (liste déroulante au survol) -->
        <div class="dropdown dropdown-hover">
          <div
            tabindex="0"
            role="button"
            class="btn btn-sm gap-1.5"
            :class="selectedExtension.length > 0 ? 'btn-primary' : 'btn-outline border-base-content/20'"
            aria-label="Filtrer par extension"
          >
            <span>Extensions</span>
            <span v-if="selectedExtension.length > 0" class="badge badge-xs badge-neutral">
              {{ selectedExtension.length }}
            </span>
            <span class="text-[10px] opacity-70">▾</span>
          </div>
          <div
            tabindex="0"
            class="dropdown-content z-30 mt-1 w-60 max-h-64 overflow-y-auto rounded-box border border-base-content/20 bg-base-100 p-2 shadow-xl space-y-1"
            role="group"
            aria-label="Filtrer par extension"
          >
            <button
              v-if="selectedExtension.length > 0"
              type="button"
              class="btn btn-xs btn-ghost text-error w-full justify-start"
              aria-label="Effacer le filtre d'extensions"
              @click="clearExtension"
            >
              ✕ Tout effacer
            </button>
            <label
              v-if="customExtension"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200 text-xs"
            >
              <input
                type="checkbox"
                class="checkbox checkbox-xs checkbox-accent"
                :checked="selectedExtension.includes(customExtension)"
                @change="toggleExtension(customExtension)"
              />
              <span>✨ {{ customExtension }}</span>
            </label>
            <label
              v-for="extension in extensions"
              :key="extension"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200 text-xs"
            >
              <input
                type="checkbox"
                class="checkbox checkbox-xs checkbox-primary"
                :checked="selectedExtension.includes(extension)"
                @change="toggleExtension(extension)"
              />
              <span>{{ extension }}</span>
            </label>
          </div>
        </div>

        <!-- Type principal (liste déroulante au survol) -->
        <div class="dropdown dropdown-hover">
          <div
            tabindex="0"
            role="button"
            class="btn btn-sm gap-1.5"
            :class="selectedMainType.length > 0 ? 'btn-primary' : 'btn-outline border-base-content/20'"
            aria-label="Filtrer par type"
          >
            <span>Type</span>
            <span v-if="selectedMainType.length > 0" class="badge badge-xs badge-neutral">
              {{ selectedMainType.length }}
            </span>
            <span class="text-[10px] opacity-70">▾</span>
          </div>
          <div
            tabindex="0"
            class="dropdown-content z-30 mt-1 w-52 max-h-64 overflow-y-auto rounded-box border border-base-content/20 bg-base-100 p-2 shadow-xl space-y-1"
            role="group"
            aria-label="Filtrer par type"
          >
            <button
              v-if="selectedMainType.length > 0"
              type="button"
              class="btn btn-xs btn-ghost text-error w-full justify-start"
              aria-label="Effacer le filtre de type"
              @click="clearMainType"
            >
              ✕ Tout effacer
            </button>
            <label
              v-for="type in mainTypes"
              :key="type"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200 text-xs"
            >
              <input
                type="checkbox"
                class="checkbox checkbox-xs checkbox-primary"
                :checked="selectedMainType.includes(type)"
                @change="toggleMainType(type)"
              />
              <span>{{ type }}</span>
            </label>
          </div>
        </div>

        <!-- Sous-type (liste déroulante au survol) -->
        <div class="dropdown dropdown-hover">
          <div
            tabindex="0"
            role="button"
            class="btn btn-sm gap-1.5"
            :class="selectedSubType.length > 0 ? 'btn-primary' : 'btn-outline border-base-content/20'"
            aria-label="Filtrer par sous-type"
          >
            <span>Sous-type</span>
            <span v-if="selectedSubType.length > 0" class="badge badge-xs badge-neutral">
              {{ selectedSubType.length }}
            </span>
            <span class="text-[10px] opacity-70">▾</span>
          </div>
          <div
            tabindex="0"
            class="dropdown-content z-30 mt-1 w-56 max-h-64 overflow-y-auto rounded-box border border-base-content/20 bg-base-100 p-2 shadow-xl space-y-1"
            role="group"
            aria-label="Filtrer par sous-type"
          >
            <button
              v-if="selectedSubType.length > 0"
              type="button"
              class="btn btn-xs btn-ghost text-error w-full justify-start"
              aria-label="Effacer le filtre de sous-type"
              @click="clearSubType"
            >
              ✕ Tout effacer
            </button>
            <label
              v-for="type in subTypes"
              :key="type"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200 text-xs"
            >
              <input
                type="checkbox"
                class="checkbox checkbox-xs checkbox-primary"
                :checked="selectedSubType.includes(type)"
                @change="toggleSubType(type)"
              />
              <span>{{ type }}</span>
            </label>
          </div>
        </div>

        <!-- Rareté (liste déroulante au survol) -->
        <div class="dropdown dropdown-hover">
          <div
            tabindex="0"
            role="button"
            class="btn btn-sm gap-1.5"
            :class="selectedRarity.length > 0 ? 'btn-primary' : 'btn-outline border-base-content/20'"
            aria-label="Filtrer par rareté"
          >
            <span>Rareté</span>
            <span v-if="selectedRarity.length > 0" class="badge badge-xs badge-neutral">
              {{ selectedRarity.length }}
            </span>
            <span class="text-[10px] opacity-70">▾</span>
          </div>
          <div
            tabindex="0"
            class="dropdown-content z-30 mt-1 w-48 max-h-64 overflow-y-auto rounded-box border border-base-content/20 bg-base-100 p-2 shadow-xl space-y-1"
            role="group"
            aria-label="Filtrer par rareté"
          >
            <button
              v-if="selectedRarity.length > 0"
              type="button"
              class="btn btn-xs btn-ghost text-error w-full justify-start"
              aria-label="Effacer le filtre de rareté"
              @click="clearRarity"
            >
              ✕ Tout effacer
            </button>
            <label
              v-for="rarity in rarities"
              :key="rarity"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200 text-xs"
            >
              <input
                type="checkbox"
                class="checkbox checkbox-xs checkbox-primary"
                :checked="selectedRarity.includes(rarity)"
                @change="toggleRarity(rarity)"
              />
              <span>{{ rarity }}</span>
            </label>
          </div>
        </div>

        <!-- Élément (liste déroulante au survol) -->
        <div class="dropdown dropdown-hover">
          <div
            tabindex="0"
            role="button"
            class="btn btn-sm gap-1.5"
            :class="selectedElement.length > 0 ? 'btn-primary' : 'btn-outline border-base-content/20'"
            aria-label="Filtrer par élément"
          >
            <span>Élément</span>
            <span v-if="selectedElement.length > 0" class="badge badge-xs badge-neutral">
              {{ selectedElement.length }}
            </span>
            <span class="text-[10px] opacity-70">▾</span>
          </div>
          <div
            tabindex="0"
            class="dropdown-content z-30 mt-1 w-44 max-h-64 overflow-y-auto rounded-box border border-base-content/20 bg-base-100 p-2 shadow-xl space-y-1"
            role="group"
            aria-label="Filtrer par élément"
          >
            <button
              v-if="selectedElement.length > 0"
              type="button"
              class="btn btn-xs btn-ghost text-error w-full justify-start"
              aria-label="Effacer le filtre d'élément"
              @click="clearElement"
            >
              ✕ Tout effacer
            </button>
            <label
              v-for="element in elements"
              :key="element"
              class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-base-200 text-xs"
            >
              <input
                type="checkbox"
                class="checkbox checkbox-xs checkbox-primary"
                :checked="selectedElement.includes(element)"
                @change="toggleElement(element)"
              />
              <span>{{ element }}</span>
            </label>
          </div>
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

const hasAnyFilter = computed(
  () =>
    activeFilterCount.value > 0 ||
    searchQuery.value.trim().length > 0 ||
    hideNotOwned.value,
);

function resetAllFilters() {
  searchQuery.value = "";
  selectedExtension.value = [];
  hideNotOwned.value = false;
  selectedMainType.value = [];
  selectedSubType.value = [];
  selectedRarity.value = [];
  selectedElement.value = [];
  minLevel.value = null;
  maxLevel.value = null;
  minCost.value = null;
  maxCost.value = null;
  minForce.value = null;
  maxForce.value = null;
  effectQuery.value = "";
  emit("update:search-query", "");
  emit("update:selected-extension", []);
  emit("update:hide-not-owned", false);
  emit("update:selected-main-type", []);
  emit("update:selected-sub-type", []);
  emit("update:selected-rarity", []);
  emit("update:selected-element", []);
  emit("update:min-level", null);
  emit("update:max-level", null);
  emit("update:min-cost", null);
  emit("update:max-cost", null);
  emit("update:min-force", null);
  emit("update:max-force", null);
  emit("update:effect-query", "");
}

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
