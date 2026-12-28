<template>
  <CollectionFilters
    :extensions="filterExtensions"
    :custom-extension="CUSTOM_EXTENSION_NAME"
    :main-types="filterMainTypes"
    :sub-types="filterSubTypes"
    :rarities="filterRarities"
    :elements="filterElements"
    :search-query="filterQuery"
    :selected-extension="filterExtension"
    :hide-not-owned="filterHideNotOwned"
    :selected-sort-field="filterSortField"
    :is-descending="filterSortDesc"
    :selected-main-type="filterMainType"
    :selected-sub-type="filterSubType"
    :selected-rarity="filterRarity"
    :selected-element="filterElement"
    :min-level="filterMinLevel"
    :max-level="filterMaxLevel"
    :min-cost="filterMinCost"
    :max-cost="filterMaxCost"
    :min-force="filterMinForce"
    :max-force="filterMaxForce"
    :effect-query="filterEffectQuery"
    @update:search-query="filterQuery = $event"
    @update:selected-extension="filterExtension = $event"
    @update:hide-not-owned="filterHideNotOwned = $event"
    @update:selected-sort-field="filterSortField = $event"
    @update:is-descending="filterSortDesc = $event"
    @update:selected-main-type="filterMainType = $event"
    @update:selected-sub-type="filterSubType = $event"
    @update:selected-rarity="filterRarity = $event"
    @update:selected-element="filterElement = $event"
    @update:min-level="filterMinLevel = $event"
    @update:max-level="filterMaxLevel = $event"
    @update:min-cost="filterMinCost = $event"
    @update:max-cost="filterMaxCost = $event"
    @update:min-force="filterMinForce = $event"
    @update:max-force="filterMaxForce = $event"
    @update:effect-query="filterEffectQuery = $event"
    class="mb-4"
  />
  <div
    v-if="sharedCollectionUser"
    class="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs"
    data-testid="shared-collection-banner"
  >
    <span>
      📦 Filtré sur la collection publique de
      <strong>{{ sharedCollectionUser }}</strong>
      ({{ sharedCollectionIds.size }} carte{{ sharedCollectionIds.size > 1 ? "s" : "" }})
    </span>
    <button
      type="button"
      class="btn btn-xs btn-ghost text-error"
      @click="clearSharedCollection"
    >
      ✕ Quitter ce filtre
    </button>
  </div>
  <div class="mb-2 flex flex-wrap items-center justify-between gap-3">
    <div class="flex items-center gap-4">
      <label class="flex cursor-pointer items-center gap-2">
        <input
          v-model="dimUnowned"
          type="checkbox"
          class="checkbox checkbox-sm checkbox-primary"
          data-testid="dim-unowned-toggle"
        />
        <span class="eyebrow">Estomper les non possédées</span>
      </label>

      <label class="flex cursor-pointer items-center gap-2">
        <input
          v-model="cardStore.includeCustomCards"
          type="checkbox"
          class="checkbox checkbox-sm checkbox-accent"
          data-testid="include-custom-cards-toggle"
        />
        <span class="eyebrow flex items-center gap-1.5">
          <span class="inline-block w-2 h-2 rounded-full bg-accent"></span>
          Inclure les Custom Cards
        </span>
      </label>

      <button
        v-if="heroElementName"
        type="button"
        class="btn btn-xs"
        :class="isHeroFilterActive ? 'btn-primary' : 'btn-outline border-base-content/20'"
        title="Filtrer les cartes jouables avec l'élément du Héros + Neutre"
        data-testid="filter-hero-elements"
        @click="toggleHeroElementsFilter"
      >
        🛡️ Jouables ({{ heroElementName }} + Neutre)
      </button>
    </div>
    <span class="font-mono text-xs tabular text-base-content/55"
      >{{ pool.length }} carte{{ pool.length > 1 ? "s" : "" }}</span
    >
  </div>

  <!-- Erreur de chargement du catalogue -->
  <div v-if="loadError" class="py-16 text-center">
    <div class="mx-auto mb-4 h-1 w-16 bg-error"></div>
    <p class="eyebrow mb-2 text-error">Erreur de chargement</p>
    <p class="mb-6 text-sm text-base-content/70">
      Impossible de charger les cartes.
    </p>
    <button class="btn btn-neutral btn-sm" @click="$emit('retry-load')">
      Réessayer
    </button>
  </div>

  <!-- Chargement en cours -->
  <div
    v-else-if="cardStore.isInitializing && pool.length === 0"
    class="py-16 text-center text-base-content/60"
  >
    <span class="loading loading-spinner loading-md"></span>
    <p class="mt-3 text-sm">Chargement des cartes…</p>
  </div>

  <!-- Aucune carte (filtre vide) -->
  <div
    v-else-if="pool.length === 0"
    class="py-16 text-center text-sm text-base-content/60"
  >
    Aucune carte ne correspond à votre recherche.
  </div>

  <template v-else>
    <div
      class="grid grid-cols-2 gap-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 min-[1800px]:grid-cols-8 min-[2200px]:grid-cols-9"
    >
      <!-- Tuile de vivier : clic → zoom ; bouton + → ajout express -->
      <div
        v-for="card in visiblePool"
        :key="card.id"
        class="group relative"
        @contextmenu.prevent="canAddCard(card) && $emit('add', card)"
      >
        <!-- Corps de la tuile : ouvre le zoom -->
        <button
          class="relative block w-full text-left"
          :title="`Lire ${card.name}`"
          :aria-label="`Lire ${card.name} — agrandir`"
          data-testid="pool-tile"
          @click="$emit('open-zoom', card)"
          @mouseenter="preview.show(card)"
          @mouseleave="preview.hide()"
          @focus="preview.show(card)"
          @blur="preview.hide()"
        >
          <div class="plate-frame" :style="{ '--spine': elementColor(card) }">
            <img
              :src="cardImg(card)"
              :alt="card.name"
              loading="lazy"
              class="aspect-[7/10] object-cover"
              :class="{
                'opacity-40': dimUnowned && ownedQty(card.id) === 0,
              }"
              @error="onImgError"
            />
            <!-- Quantité dans le deck : étiquette braise carrée -->
            <span
              v-if="inDeckQty(card) > 0"
              class="absolute left-[5px] top-[5px] z-10 bg-primary px-1.5 py-0.5 font-mono text-[11px] font-bold tabular text-primary-content"
              >{{ inDeckQty(card) }}</span
            >
            <!-- Badge « Erraté » : signal visible sans ouvrir la fiche -->
            <ErrataBadge
              :card-id="card.id"
              class="absolute bottom-[28px] left-[5px] z-10"
            />
            <!-- Bandeau loupe au survol -->
            <span
              class="absolute inset-x-[5px] bottom-[5px] z-10 grid place-items-center bg-base-content py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-base-100 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
            >
              <svg
                viewBox="0 0 24 24"
                class="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path stroke-linecap="round" d="m20 20-3.5-3.5" />
              </svg>
            </span>
          </div>
        </button>
        <!-- Bouton ajout express -->
        <button
          class="absolute bottom-[5px] right-[5px] z-20 bg-base-content px-1.5 py-0.5 font-mono text-[11px] font-bold text-base-100 opacity-0 transition-opacity duration-150 group-hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
          :aria-label="`Ajouter ${card.name} au deck`"
          :disabled="!canAddCard(card)"
          :title="
            canAddCard(card) ? `Ajouter ${card.name}` : addBlockReason(card)
          "
          data-testid="pool-add"
          @click.stop="$emit('add', card)"
        >
          +
        </button>
      </div>
    </div>

    <div v-if="pool.length > visiblePool.length" class="mt-6 text-center">
      <button class="btn btn-outline btn-sm" @click="poolLimit += 60">
        Afficher plus ({{ pool.length - visiblePool.length }} restantes)
      </button>
    </div>
  </template>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getPublicCollectionByUsername } from "@/services/publicCollectionService";
import { getThumbPath } from "@/utils/imagePaths";
import { elementColor as elementColorByEl } from "@/config/elementColors";
import { useDeckStore } from "@/stores/deckStore";
import { useCardStore } from "@/stores/cardStore";
import { useAuthStore } from "@/stores/authStore";
import { useCardPreview } from "@/composables/useCardPreview";
import {
  filterCards,
  sortCards,
  pruneFilterCaches,
} from "@/composables/useCardFilter";
import type { FilterCriteria } from "@/composables/useCardFilter";
import CollectionFilters from "@/components/collection/CollectionFilters.vue";
import { getCardCopies } from "@/validators/deck";
import { maxCopiesForCard } from "@/utils/cardRules";
import type { Card } from "@/types/cards";
import ErrataBadge from "@/components/card/ErrataBadge.vue";

const cardStore = useCardStore();
const deckStore = useDeckStore();
const authStore = useAuthStore();
const preview = useCardPreview();
const route = useRoute();
const router = useRouter();

const sharedCollectionUser = ref<string | null>(null);
const sharedCollectionIds = ref<Set<string>>(new Set());

watch(
  () => route?.query?.fromCollection,
  async (val) => {
    const username = typeof val === "string" ? val.trim() : "";
    if (!username) {
      sharedCollectionUser.value = null;
      sharedCollectionIds.value = new Set();
      return;
    }
    sharedCollectionUser.value = username;
    try {
      const res = await getPublicCollectionByUsername(username);
      const ids = new Set<string>();
      if (res.status === "ok") {
        for (const entry of res.entries) {
          if ((entry.normal ?? 0) + (entry.foil ?? 0) > 0) {
            ids.add(entry.cardId);
          }
        }
      }
      sharedCollectionIds.value = ids;
    } catch {
      sharedCollectionIds.value = new Set();
    }
  },
  { immediate: true },
);

function clearSharedCollection() {
  sharedCollectionUser.value = null;
  sharedCollectionIds.value = new Set();
  if (route?.query?.fromCollection) {
    const rest = { ...route.query };
    delete rest.fromCollection;
    void router.replace({ query: rest });
  }
}

/** Nom d'extension des cartes custom (identique à buildCanonicalCardFromInput). */
const CUSTOM_EXTENSION_NAME = "Cartes Personnalisées";

const dimUnowned = ref(false);
const poolLimit = ref(60);

watch(
  () => cardStore.includeCustomCards,
  (active) => {
    if (active) {
      // Toujours recharger quand on active le toggle pour refléter les cartes
      // créées depuis le dernier chargement (ex: retour du CustomCardCreator).
      void cardStore.loadCustomCards(authStore.user?.id);
    }
    // Purger le cache mémoïsé et réinitialiser la pagination pour que le pool
    // reflète immédiatement le changement d'ensemble de cartes.
    poolLimit.value = 60;
    pruneFilterCaches();
  },
  { immediate: true },
);

defineProps<{
  loadError: boolean;
}>();

defineEmits<{
  "open-zoom": [card: Card];
  add: [card: Card];
  "retry-load": [];
}>();

// ── Filtres ───────────────────────────────────────────────────────────────────
const filterQuery = ref("");
const filterExtension = ref<string[]>([]);
const filterMainType = ref<string[]>([]);
const filterSubType = ref<string[]>([]);
const filterRarity = ref<string[]>([]);
const filterElement = ref<string[]>([]);
const filterMinLevel = ref<number | null>(null);
const filterMaxLevel = ref<number | null>(null);
const filterMinCost = ref<number | null>(null);
const filterMaxCost = ref<number | null>(null);
const filterMinForce = ref<number | null>(null);
const filterMaxForce = ref<number | null>(null);
const filterEffectQuery = ref("");
const filterHideNotOwned = ref(false);
const filterSortField = ref("number");
const filterSortDesc = ref(false);

const heroElementName = computed(() => {
  const hero = deckStore.currentDeck?.hero;
  if (!hero) return null;
  const el =
    hero.element ||
    hero.stats?.force?.element ||
    hero.stats?.niveau?.element ||
    null;
  if (!el) return null;
  const s = el.toString();
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
});

const isHeroFilterActive = computed(() => {
  if (!heroElementName.value) return false;
  const target = [heroElementName.value, "Neutre"];
  return (
    filterElement.value.length === target.length &&
    target.every((t) =>
      filterElement.value.some((f) => f.toLowerCase() === t.toLowerCase()),
    )
  );
});

function toggleHeroElementsFilter() {
  if (!heroElementName.value) return;
  if (isHeroFilterActive.value) {
    filterElement.value = [];
  } else {
    filterElement.value = [heroElementName.value, "Neutre"];
  }
}

// Quand l'utilisateur sélectionne l'extension "Cartes Personnalisées" via le
// filtre, activer automatiquement le toggle custom cards et charger les cartes.
// Quand il la désélectionne, couper le toggle si c'était le seul déclencheur.
watch(filterExtension, (ext, prev) => {
  const hasCustom = ext.includes(CUSTOM_EXTENSION_NAME);
  const hadCustom = prev?.includes(CUSTOM_EXTENSION_NAME) ?? false;
  if (hasCustom) {
    if (!cardStore.includeCustomCards) {
      cardStore.includeCustomCards = true;
      // Le watch sur includeCustomCards se chargera du loadCustomCards.
    } else if (!hadCustom) {
      // Toggle déjà actif : recharger quand même pour fraîcheur.
      void cardStore.loadCustomCards(authStore.user?.id);
    }
  } else if (hadCustom && cardStore.includeCustomCards) {
    // On quitte l'extension custom : désactiver le toggle pour ne pas
    // encombrer le pool par défaut (l'utilisateur peut le réactiver).
    cardStore.includeCustomCards = false;
  }
});

// ── Filter option lists ───────────────────────────────────────────────────────
const filterExtensions = computed(() => {
  // "Cartes Personnalisées" est gérée séparément via la prop customExtension
  // de CollectionFilters (affichée dans un optgroup dédié ✨ Créations).
  const set = new Set(
    cardStore.allCards
      .map((c) => c.extension.name)
      .filter((n) => n !== CUSTOM_EXTENSION_NAME),
  );
  return Array.from(set).sort((a, b) => a.localeCompare(b, "fr"));
});
const filterMainTypes = computed(() => {
  const set = new Set(cardStore.allCards.map((c) => c.mainType));
  return Array.from(set).sort((a, b) => a.localeCompare(b, "fr"));
});
const filterSubTypes = computed(() => {
  const set = new Set(cardStore.allCards.flatMap((c) => c.subTypes ?? []));
  return Array.from(set).sort((a, b) => a.localeCompare(b, "fr"));
});
const filterRarities = computed(() => {
  const set = new Set(cardStore.allCards.map((c) => c.rarity));
  return Array.from(set).sort((a, b) => a.localeCompare(b, "fr"));
});
const filterElements = computed(() => {
  // Valeurs telles que stockées dans les données ("Feu", "Eau"…) ; le filtre
  // est insensible à la casse (cf. filterCards), l'affichage reste capitalisé.
  const set = new Set(
    cardStore.allCards
      .map(
        (c) =>
          c.element ||
          c.stats?.force?.element ||
          c.stats?.niveau?.element ||
          "",
      )
      .filter(Boolean),
  );
  return Array.from(set).sort((a, b) => a.localeCompare(b, "fr"));
});

// ── Pool computation ──────────────────────────────────────────────────────────
function ownedQty(id: string): number {
  return cardStore.getCardQuantity(id) + cardStore.getFoilCardQuantity(id);
}

const ownedIds = computed(() => {
  const ids = new Set<string>();
  for (const c of cardStore.cards) {
    if (ownedQty(c.id) > 0) ids.add(c.id);
  }
  return ids;
});

// Réinitialise la pagination et purge le cache de mémoïsation quand les critères
// changent — pruneFilterCaches() est un side-effect ; l'appeler dans un watch
// (pas dans un computed) évite une double-évaluation causée par la réactivité du
// cache useMemoize lors du clear.
watch(
  [
    filterQuery,
    filterExtension,
    filterMainType,
    filterSubType,
    filterRarity,
    filterElement,
    filterMinLevel,
    filterMaxLevel,
    filterMinCost,
    filterMaxCost,
    filterMinForce,
    filterMaxForce,
    filterEffectQuery,
    filterHideNotOwned,
    filterSortField,
    filterSortDesc,
    // Invalider le cache quand l'ensemble de cartes change (custom cards chargées)
    () => cardStore.customCards.length,
  ],
  () => {
    poolLimit.value = 60; // repart du début quand le filtre change
    pruneFilterCaches();
  },
);

const pool = computed(() => {
  const criteria: FilterCriteria = {
    query: filterQuery.value,
    extension: filterExtension.value,
    mainType: filterMainType.value,
    subType: filterSubType.value,
    rarity: filterRarity.value,
    element: filterElement.value.map((e) => e.toLowerCase()),
    minLevel: filterMinLevel.value,
    maxLevel: filterMaxLevel.value,
    minCost: filterMinCost.value,
    maxCost: filterMaxCost.value,
    minForce: filterMinForce.value,
    maxForce: filterMaxForce.value,
    effectQuery: filterEffectQuery.value,
    hideNotOwned: sharedCollectionUser.value
      ? true
      : filterHideNotOwned.value,
    ownedIds: sharedCollectionUser.value
      ? sharedCollectionIds.value
      : ownedIds.value,
  };
  const filtered = filterCards(cardStore.allCards, criteria);
  return sortCards(filtered, filterSortField.value, filterSortDesc.value);
});

const visiblePool = computed(() => pool.value.slice(0, poolLimit.value));

// ── Helpers ───────────────────────────────────────────────────────────────────
function inDeckQty(card: Card): number {
  const deck = deckStore.currentDeck;
  if (!deck) return 0;
  return getCardCopies(deck, card);
}

function canAddCard(card: Card): boolean {
  if (!deckStore.currentDeck) return false;
  if (card.mainType === "Héros" || card.mainType === "Havre-Sac") return true;
  if (inDeckQty(card) >= maxCopiesForCard(card)) return false;
  return deckStore.cardCount < 48;
}

function addBlockReason(card: Card): string {
  if (!deckStore.currentDeck) return "Aucun deck actif";
  if (card.mainType === "Héros" || card.mainType === "Havre-Sac") return "";
  const max = maxCopiesForCard(card);
  if (inDeckQty(card) >= max)
    return max === 1
      ? `${card.name} est unique (1 exemplaire max)`
      : `Maximum ${max} exemplaires de ${card.name}`;
  return "Le deck contient déjà 48 cartes";
}

function elementColor(card: Card): string {
  const el =
    card.element ||
    card.stats?.force?.element ||
    card.stats?.niveau?.element ||
    null;
  return elementColorByEl(el?.toString());
}

function cardImg(card: Card): string {
  if (card.imageUrl) return card.imageUrl;
  const full =
    card.mainType === "Héros"
      ? `/images/cards/${card.id}_recto.webp`
      : `/images/cards/${card.id}.webp`;
  return getThumbPath(full);
}

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement;
  if (img.src.includes("/thumbs/")) {
    img.src = img.src.replace("/thumbs/", "/");
    return;
  }
  img.src = "/images/card-back.webp";
}
</script>
