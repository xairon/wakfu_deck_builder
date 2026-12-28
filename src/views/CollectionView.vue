<template>
  <div class="collection-view w-full px-2">
    <div class="flex flex-col gap-6 max-w-screen-xl mx-auto">
      <!-- En-tête avec le titre et la progression -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <CollectionHeader class="flex-1" />
        <button
          v-if="isAuthenticated && shareUsername"
          type="button"
          class="btn btn-outline btn-sm gap-1.5"
          title="Copier le lien public de ma collection"
          data-testid="share-collection-btn"
          @click="copyShareCollectionUrl"
        >
          🔗 Partager ma collection
        </button>
      </div>

      <!-- Titre de section : filet à crans -->
      <p class="section-rule eyebrow">
        Collection · {{ filteredCollection.length }} /
        {{ cardStore.totalCards }}
      </p>

      <!-- Filtres de recherche et options -->
      <CollectionFilters
        v-model:search-query="searchQuery"
        v-model:selected-extension="selectedExtension"
        v-model:hide-not-owned="hideNotOwned"
        v-model:selected-sort-field="selectedSortField"
        v-model:is-descending="isDescending"
        v-model:selected-main-type="selectedMainType"
        v-model:selected-sub-type="selectedSubType"
        v-model:selected-rarity="selectedRarity"
        v-model:selected-element="selectedElement"
        v-model:min-level="minLevel"
        v-model:max-level="maxLevel"
        v-model:min-cost="minCost"
        v-model:max-cost="maxCost"
        v-model:min-force="minForce"
        v-model:max-force="maxForce"
        v-model:effect-query="effectQuery"
        :extensions="extensions"
        :main-types="mainTypes"
        :sub-types="subTypes"
        :rarities="rarities"
        :elements="elements"
      />

      <!-- Raccourci « extension entière » : marquer/vider en un clic toutes
           les cartes de l'extension filtrée (indépendamment des autres
           filtres actifs, pour viser TOUTE l'extension). -->
      <div
        v-if="isAuthenticated && selectedExtension.length === 1"
        class="flex flex-wrap items-center gap-3 border border-base-content/15 bg-base-200 px-4 py-3"
      >
        <p class="eyebrow min-w-[220px] flex-1">
          « {{ selectedExtension[0] }} » : {{ extensionOwnedCount }}/{{
            cardsInSelectedExtension.length
          }}
          possédées
        </p>
        <button
          class="btn btn-primary btn-sm"
          :disabled="bulkBusy"
          @click="confirmMarkExtensionOwned"
        >
          Marquer toute l'extension comme possédée
        </button>
        <button
          class="btn btn-outline btn-error btn-sm"
          :disabled="bulkBusy"
          @click="confirmClearExtension"
        >
          Vider cette extension
        </button>
      </div>
    </div>

    <!-- Option d'affichage -->
    <div
      v-if="isAuthenticated"
      class="mt-4 flex flex-wrap items-center justify-end gap-4 max-w-screen-xl mx-auto"
    >
      <button
        class="btn btn-primary btn-sm gap-1.5"
        @click="showQuickAdd = true"
      >
        <svg
          viewBox="0 0 24 24"
          class="h-4 w-4"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
        >
          <path stroke-linecap="round" d="M12 5v14M5 12h14" />
        </svg>
        Saisie rapide
      </button>
      <button
        class="btn btn-outline btn-sm"
        :class="{ 'btn-active': showProgress }"
        @click="toggleProgress"
      >
        Progression
      </button>
      <button
        class="btn btn-outline btn-sm"
        :class="{ 'btn-active': selectionMode }"
        @click="toggleSelectionMode"
      >
        Sélection multiple
      </button>
      <button
        class="btn btn-outline btn-sm gap-1.5"
        :class="{ 'btn-active': showQuantities }"
        @click="showQuantities = !showQuantities"
        :title="showQuantities ? 'Masquer les quantités possédées' : 'Afficher les quantités possédées sur chaque carte'"
      >
        <span>🔢</span>
        {{ showQuantities ? "Masquer quantités" : "Afficher quantités" }}
      </button>
      <select
        v-model="ownershipFilter"
        class="select select-bordered select-sm"
        aria-label="Filtre de possession"
      >
        <option value="all">Toutes</option>
        <option value="missing">Manquantes</option>
        <option value="dupes">Doubles à échanger</option>
      </select>
      <label class="flex cursor-pointer items-center gap-2.5">
        <input
          type="checkbox"
          v-model="dimUnowned"
          class="checkbox checkbox-sm checkbox-primary"
        />
        <span class="eyebrow">Griser les cartes non possédées</span>
      </label>
    </div>

    <!-- Tableau de complétion — héberge aussi la barre de sélection multiple
         quand ce panneau est ouvert (pratique pour sélectionner par
         extension). -->
    <CollectionCompletion
      v-if="isAuthenticated && showProgress"
      class="mt-6 max-w-screen-xl mx-auto"
      :selection-mode="selectionMode"
      :selected-count="selectedIds.size"
      :filtered-count="filteredCollection.length"
      :extensions="extensions"
      :busy="bulkBusy"
      @select-all-page="selectAllOnPage"
      @select-all-filtered="selectAllFiltered"
      @select-extension="addExtensionToSelection"
      @deselect-all="deselectAll"
      @mark-owned="confirmSelectionMarkOwned"
      @mark-missing="confirmSelectionMarkMissing"
      @adjust="handleSelectionAdjust"
      @exit="toggleSelectionMode"
    />

    <!-- Sinon (Progression fermée, cartes affichées une par une dans la
         grille) : même barre affichée seule, pour que la sélection multiple
         reste accessible sans avoir à ouvrir Progression. -->
    <CollectionSelectionToolbar
      v-if="isAuthenticated && selectionMode && !showProgress"
      class="mt-4 max-w-screen-xl mx-auto"
      :selected-count="selectedIds.size"
      :filtered-count="filteredCollection.length"
      :extensions="extensions"
      :busy="bulkBusy"
      @select-all-page="selectAllOnPage"
      @select-all-filtered="selectAllFiltered"
      @select-extension="addExtensionToSelection"
      @deselect-all="deselectAll"
      @mark-owned="confirmSelectionMarkOwned"
      @mark-missing="confirmSelectionMarkMissing"
      @adjust="handleSelectionAdjust"
      @exit="toggleSelectionMode"
    />

    <!-- Saisie rapide -->
    <QuickAddModal :open="showQuickAdd" @close="showQuickAdd = false" />

    <!-- Grille de cartes virtualisée - occupe toute la largeur disponible -->
    <div class="w-full">
      <CollectionGrid
        ref="gridRef"
        :filtered-cards="filteredCollection"
        :dim-unowned="dimUnowned && isAuthenticated"
        :selection-mode="isAuthenticated && selectionMode"
        :selected-ids="selectedIds"
        :show-quantities="showQuantities"
        @update-quantity="updateCardQuantity"
        @select-card="selectCard"
        @toggle-select="handleToggleSelect"
      />
    </div>

    <!-- Confirmation stylée (actions groupées difficiles à annuler) -->
    <ConfirmDialog
      :open="confirmState.open"
      :title="confirmState.title"
      :message="confirmState.message"
      :danger="confirmState.danger"
      @confirm="onConfirmOk"
      @cancel="onConfirmCancel"
    />

    <!-- Modal de détail de carte -->
    <dialog
      id="card_detail_modal"
      class="modal z-50"
      aria-modal="true"
      aria-labelledby="card-detail-title"
    >
      <div
        class="modal-box max-w-4xl relative border border-base-content/30 bg-base-100"
        @keydown.escape="closeModal"
      >
        <form method="dialog">
          <button
            class="btn btn-sm btn-ghost absolute right-2 top-2"
            aria-label="Fermer la fenêtre de détail"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              class="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </form>
        <div v-if="selectedCard" class="space-y-5">
          <!-- En-tête avec le nom et les onglets pour les héros -->
          <div class="flex justify-between items-baseline gap-4">
            <h2 id="card-detail-title" class="font-display text-3xl">
              {{ selectedCard.name }}
            </h2>
            <div v-if="isSelectedCardHero" class="join shrink-0">
              <button
                class="join-item btn btn-sm"
                :class="!showVerso ? 'btn-neutral' : 'btn-outline'"
                @click="showVerso = false"
              >
                Recto
              </button>
              <button
                class="join-item btn btn-sm"
                :class="showVerso ? 'btn-neutral' : 'btn-outline'"
                @click="showVerso = true"
              >
                Verso
              </button>
            </div>
          </div>

          <div class="grid md:grid-cols-2 gap-8">
            <!-- Image -->
            <div class="relative">
              <div class="plate-frame" :style="{ '--spine': '#98A1AF' }">
                <OptimizedImage
                  :src="getSelectedCardImage"
                  :alt="`Carte ${selectedCard.name} - ${selectedCard.mainType}`"
                  :width="480"
                  :height="660"
                  loading="eager"
                  fetchpriority="high"
                  class="aspect-[7/10] w-full object-cover"
                  @error="handleImageError"
                />
              </div>

              <!-- Message d'erreur si les deux faces ont échoué -->
              <div
                v-if="imageHasError && isSelectedCardHero && imageFallbackMode"
                class="absolute inset-0 flex flex-col items-center justify-center border border-base-content/30 bg-base-100/95 p-4"
              >
                <div class="text-center space-y-4">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    class="h-12 w-12 mx-auto text-warning"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                  <h3 class="font-display text-lg">Image non disponible</h3>
                  <p class="text-sm">
                    Impossible de charger le
                    {{ showVerso ? "verso" : "recto" }} de cette carte.
                  </p>
                  <p class="font-mono text-xs tabular text-base-content/70">
                    ID: {{ selectedCard.id }}_{{
                      showVerso ? "verso" : "recto"
                    }}
                  </p>

                  <!-- Boutons pour essayer les différentes faces -->
                  <div class="join mt-4">
                    <button
                      class="join-item btn btn-sm"
                      :class="showVerso ? 'btn-outline' : 'btn-neutral'"
                      @click="
                        showVerso = false;
                        imageHasError = false;
                        imageFallbackMode = null;
                      "
                    >
                      Essayer Recto
                    </button>
                    <button
                      class="join-item btn btn-sm"
                      :class="!showVerso ? 'btn-outline' : 'btn-neutral'"
                      @click="
                        showVerso = true;
                        imageHasError = false;
                        imageFallbackMode = null;
                      "
                    >
                      Essayer Verso
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Informations -->
            <div class="space-y-5">
              <!-- Type et sous-types -->
              <div class="flex flex-wrap gap-2">
                <span
                  class="border border-base-content/30 bg-base-200 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider"
                  >{{ selectedCard.mainType }}</span
                >
                <span
                  v-for="subType in selectedCard.subTypes"
                  :key="subType"
                  class="border border-base-content/20 px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-base-content/70"
                >
                  {{ subType }}
                </span>
                <span
                  v-if="
                    isSelectedCardHero &&
                    selectedCard &&
                    isHeroCard(selectedCard) &&
                    selectedCard.class &&
                    !selectedCard.subTypes?.includes(selectedCard.class)
                  "
                  class="border border-primary px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-primary"
                >
                  {{ selectedCard.class }}
                </span>
                <span
                  v-if="cardErrata.length"
                  class="border border-primary bg-primary px-2 py-0.5 font-mono text-[11px] font-bold uppercase tracking-wider text-primary-content"
                  >Errata</span
                >
              </div>

              <!-- Stats : lecture mono tabulaire, filets -->
              <div
                v-if="displayedStats"
                class="grid grid-cols-3 gap-x-6 gap-y-4 border-y border-base-content/80 py-4 sm:grid-cols-5"
              >
                <div v-if="displayedStats.niveau">
                  <p class="eyebrow">Niveau</p>
                  <p
                    class="mt-1 flex items-center gap-1.5 font-mono text-2xl tabular"
                  >
                    {{ displayedStats.niveau.value }}
                    <img
                      :src="`/images/elements/ressource-${displayedStats.niveau.element.toLowerCase()}.png`"
                      :alt="displayedStats.niveau.element"
                      :title="displayedStats.niveau.element"
                      class="inline-block h-6 w-6"
                    />
                  </p>
                </div>
                <div v-if="selectedCard?.element">
                  <p class="eyebrow">Élément</p>
                  <p
                    class="mt-1 flex items-center gap-1.5 font-mono text-2xl tabular"
                  >
                    <img
                      :src="`/images/elements/ressource-${selectedCard.element.toLowerCase()}.png`"
                      :alt="selectedCard.element"
                      :title="selectedCard.element"
                      class="inline-block h-6 w-6"
                    />
                  </p>
                </div>
                <div v-if="displayedStats.force">
                  <p class="eyebrow">Force</p>
                  <p
                    class="mt-1 flex items-center gap-1.5 font-mono text-2xl tabular"
                  >
                    {{ displayedStats.force.value }}
                    <img
                      :src="`/images/elements/ressource-${displayedStats.force.element.toLowerCase()}.png`"
                      :alt="displayedStats.force.element"
                      :title="displayedStats.force.element"
                      class="inline-block h-6 w-6"
                    />
                  </p>
                </div>
                <div v-if="displayedStats.pa">
                  <p class="eyebrow">
                    {{ isSelectedCardHero ? "PA" : "Bonus PA" }}
                  </p>
                  <p class="mt-1 font-mono text-2xl tabular">
                    {{ !isSelectedCardHero && displayedStats.pa > 0 ? `+${displayedStats.pa}` : displayedStats.pa }}
                  </p>
                </div>
                <div v-if="displayedStats.pm">
                  <p class="eyebrow">
                    {{ isSelectedCardHero ? "PM" : "Bonus PM" }}
                  </p>
                  <p class="mt-1 font-mono text-2xl tabular">
                    {{ !isSelectedCardHero && displayedStats.pm > 0 ? `+${displayedStats.pm}` : displayedStats.pm }}
                  </p>
                </div>
                <div v-if="displayedStats.pv">
                  <p class="eyebrow">
                    {{ isSelectedCardHero ? "PV" : "Bonus PV" }}
                  </p>
                  <p class="mt-1 font-mono text-2xl tabular">
                    {{ !isSelectedCardHero && displayedStats.pv > 0 ? `+${displayedStats.pv}` : displayedStats.pv }}
                  </p>
                </div>
              </div>

              <!-- Effets -->
              <p
                v-if="displayedRealEffects.length"
                class="section-rule eyebrow"
              >
                Effets
              </p>
              <div v-if="displayedRealEffects.length" class="space-y-3">
                <div
                  v-for="(effect, index) in displayedRealEffects"
                  :key="index"
                  class="border border-base-content/15 bg-base-200 p-4"
                >
                  <div>
                    <!-- eslint-disable-next-line vue/no-v-html -->
                    <p
                      class="text-sm leading-relaxed"
                      v-html="highlightEffectHtml(effect.description)"
                    ></p>
                    <div class="flex flex-wrap items-center gap-2 mt-2">
                      <div
                        v-if="effect.elements?.length"
                        class="flex items-center gap-1"
                      >
                        <span
                          v-for="element in effect.elements"
                          :key="element"
                          :class="getElementClass(element)"
                          class="text-lg"
                        >
                          <ElementIcon
                            :element="stringToElement(element)"
                            size="sm"
                          />
                        </span>
                      </div>
                      <span
                        v-if="effect.isOncePerTurn"
                        class="border border-base-content/20 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-base-content/70"
                      >
                        Une fois par tour
                      </span>
                      <span
                        v-if="effect.requiresIncline"
                        class="border border-base-content/20 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-base-content/70"
                      >
                        Nécessite d'incliner
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Notes (rulings / errata) : précisions rattachées à la carte,
                   PAS des effets de jeu — labellisées et regroupées à part. -->
              <p v-if="displayedNotes.length" class="section-rule eyebrow">
                Notes
              </p>
              <div v-if="displayedNotes.length" class="space-y-3">
                <div
                  v-for="(note, index) in displayedNotes"
                  :key="index"
                  class="border border-base-content/15 bg-base-200/60 p-4"
                >
                  <p
                    class="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-base-content/50"
                  >
                    {{ note.label }}
                  </p>
                  <!-- eslint-disable-next-line vue/no-v-html -->
                  <p
                    class="text-sm leading-relaxed text-base-content/70"
                    v-html="highlightEffectHtml(note.description)"
                  ></p>
                </div>
              </div>

              <!-- Mots-clés -->
              <p v-if="displayedKeywords?.length" class="section-rule eyebrow">
                Mots-clés
              </p>
              <div
                v-if="displayedKeywords?.length"
                class="flex flex-wrap gap-2"
              >
                <div
                  v-for="keyword in displayedKeywords"
                  :key="keyword.name"
                  class="tooltip tooltip-top flex items-center border border-base-content/30 px-2 py-1"
                  :data-tip="keyword.description"
                >
                  <span class="font-mono text-xs uppercase tracking-wider">{{
                    keyword.name
                  }}</span>
                  <span
                    v-if="keyword.elements?.length"
                    class="ml-2 flex items-center gap-1"
                  >
                    <span
                      v-for="element in keyword.elements"
                      :key="element"
                      :class="getElementClass(element)"
                      class="text-lg"
                    >
                      <ElementIcon
                        :element="stringToElement(element)"
                        size="sm"
                      />
                    </span>
                  </span>
                </div>
              </div>

              <!-- Errata officiels : composant partagé avec le zoom de carte. -->
              <ErrataPanel
                :errata="cardErrata"
                :card-id="selectedCard?.id"
                @saved="refreshCardErrata"
              />

              <!-- Collection -->
              <p class="section-rule eyebrow">Collection</p>
              <div
                v-if="selectedCard"
                class="flex flex-col gap-4 border border-base-content/15 bg-base-200 p-4"
              >
                <!-- Cartes normales -->
                <div class="flex items-center gap-4">
                  <div class="flex-1">
                    <p class="eyebrow">Quantité normale</p>
                    <p class="mt-1 font-mono text-3xl tabular">
                      {{ cardStore.getCardQuantity(selectedCard.id) }}
                    </p>
                  </div>
                  <div class="join">
                    <button
                      class="join-item btn btn-outline"
                      @click="
                        selectedCard && removeFromCollection(selectedCard)
                      "
                      aria-label="Retirer un exemplaire normal"
                    >
                      -
                    </button>
                    <button
                      class="join-item btn btn-primary"
                      @click="selectedCard && addToCollection(selectedCard)"
                      aria-label="Ajouter un exemplaire normal"
                    >
                      +
                    </button>
                  </div>
                </div>

                <!-- Cartes foil -->
                <div class="flex items-center gap-4">
                  <div class="flex-1">
                    <p class="eyebrow">Quantité foil</p>
                    <p class="mt-1 font-mono text-3xl tabular">
                      {{ cardStore.getFoilCardQuantity(selectedCard.id) }}
                    </p>
                  </div>
                  <div class="join">
                    <button
                      class="join-item btn btn-outline"
                      @click="
                        selectedCard &&
                        removeFromCollection(selectedCard, 1, true)
                      "
                      aria-label="Retirer un exemplaire foil"
                    >
                      -
                    </button>
                    <button
                      class="join-item btn btn-neutral"
                      @click="
                        selectedCard && addToCollection(selectedCard, 1, true)
                      "
                      aria-label="Ajouter un exemplaire foil"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <!-- Informations -->
              <p class="section-rule eyebrow">Informations</p>
              <div class="border border-base-content/15 bg-base-200 p-4">
                <div class="space-y-2">
                  <!-- Extension -->
                  <div class="flex items-center gap-2">
                    <span class="eyebrow">Extension</span>
                    <span class="font-mono text-sm tabular">
                      {{ selectedCard.extension.name }}
                      <span
                        v-if="selectedCard.extension.number"
                        class="ml-1 text-base-content/60"
                      >
                        #{{ selectedCard.extension.number }}
                      </span>
                    </span>
                  </div>

                  <!-- Artistes -->
                  <div
                    v-if="selectedCard.artists?.length"
                    class="flex items-center gap-2"
                  >
                    <span class="eyebrow">Artiste(s)</span>
                    <div class="flex flex-wrap gap-1">
                      <span
                        v-for="artist in selectedCard.artists"
                        :key="artist"
                        class="text-sm text-base-content/70"
                      >
                        {{ artist }}
                      </span>
                    </div>
                  </div>

                  <!-- Flavor -->
                  <div v-if="selectedCard.flavor" class="mt-4">
                    <blockquote
                      class="spine font-display italic text-base-content/70"
                      :style="{ '--spine': '#F04E22' }"
                    >
                      "{{ selectedCard.flavor.text }}"
                      <footer
                        v-if="selectedCard.flavor.attribution"
                        class="mt-1 text-right font-mono text-xs not-italic"
                      >
                        — {{ selectedCard.flavor.attribution }}
                      </footer>
                    </blockquote>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="modal-action">
          <form method="dialog">
            <button class="btn btn-neutral">Fermer</button>
          </form>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop">
        <button>Fermer</button>
      </form>
    </dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watch } from "vue";
import { useCardStore } from "@/stores/cardStore";
import { useAuthStore } from "@/stores/authStore";
import { useToast } from "@/composables/useToast";
import { isHeroCard } from "@/types/cards";
import type { Card } from "@/types/cards";
import {
  filterCards,
  sortCards,
  pruneFilterCaches,
  type FilterCriteria,
} from "@/composables/useCardFilter";
import ElementIcon from "@/components/elements/ElementIcon.vue";
import { ELEMENTS, type Element } from "@/services/elementService";
import CollectionHeader from "@/components/collection/CollectionHeader.vue";
import CollectionFilters from "@/components/collection/CollectionFilters.vue";
import CollectionGrid from "@/components/collection/CollectionGrid.vue";
import CollectionCompletion from "@/components/collection/CollectionCompletion.vue";
import CollectionSelectionToolbar from "@/components/collection/CollectionSelectionToolbar.vue";
import QuickAddModal from "@/components/collection/QuickAddModal.vue";
import ConfirmDialog from "@/components/common/ConfirmDialog.vue";
import { useBulkCollectionActions } from "@/composables/useBulkCollectionActions";
import { maxCopiesForCard } from "@/utils/cardRules";
import { highlightEffectHtml, splitEffectsAndNotes } from "@/utils/effectText";
import {
  fetchErrata,
  preloadErrata,
  type ErrataEntry,
} from "@/services/errataService";
import OptimizedImage from "@/components/common/OptimizedImage.vue";
import ErrataPanel from "@/components/card/ErrataPanel.vue";

import { useRouter, useRoute } from "vue-router";

const cardStore = useCardStore();
const authStore = useAuthStore();
const toast = useToast();
const router = useRouter();

const searchQuery = ref("");
const route = useRoute();
// Pré-remplit la recherche depuis ?q= (lien « voir la carte » depuis /errata).
if (typeof route.query.q === "string") searchQuery.value = route.query.q;
const selectedExtension = ref<string[]>([]);
const selectedMainType = ref<string[]>([]);
const selectedSubType = ref<string[]>([]);
const selectedRarity = ref<string[]>([]);
const selectedElement = ref<string[]>([]);
const minLevel = ref<number | null>(null);
const maxLevel = ref<number | null>(null);
const minCost = ref<number | null>(null);
const maxCost = ref<number | null>(null);
const minForce = ref<number | null>(null);
const maxForce = ref<number | null>(null);
const effectQuery = ref("");
const showVerso = ref(false);
const selectedCard = ref<Card | null>(null);

// Erratas officiels de la carte sélectionnée
const cardErrata = ref<ErrataEntry[]>([]);
async function refreshCardErrata() {
  cardErrata.value = selectedCard.value
    ? await fetchErrata(selectedCard.value.id)
    : [];
}
watch(selectedCard, refreshCardErrata, { immediate: true });
const selectedSortField = ref("number");
const isDescending = ref(false);
const hideNotOwned = ref(false);
// Filtre de possession : 'all' | 'missing' (own 0) | 'dupes' (surplus > playset)
const ownershipFilter = ref<"all" | "missing" | "dupes">("all");
// Option : griser les cartes non possédées (désactivé par défaut).
const dimUnowned = ref(false);
// Option : afficher les quantités possédées sur les cartes (désactivé par défaut).
const showQuantities = ref(false);
const showProgress = ref(false);
const showQuickAdd = ref(false);
const isModalOpen = ref(false);

// ── Sélection multiple + actions groupées ─────────────────────────────────
const selectionMode = ref(false);
const selectedIds = ref<Set<string>>(new Set());
const bulkBusy = ref(false);
const gridRef = ref<InstanceType<typeof CollectionGrid> | null>(null);
const bulkActions = useBulkCollectionActions();

const isAuthenticated = computed(() => authStore.isAuthenticated);
const shareUsername = computed(
  () => authStore.user?.displayName || authStore.user?.email?.split("@")[0] || "",
);

async function copyShareCollectionUrl() {
  if (!shareUsername.value) return;
  const url = `${window.location.origin}/collection/publique/${encodeURIComponent(shareUsername.value)}`;
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Lien de partage de votre collection copié !");
  } catch {
    toast.info(url);
  }
}

// Ajout d'une référence pour suivre les erreurs d'image
const imageHasError = ref(false);
const imageFallbackMode = ref<"recto" | "verso" | null>(null);
const errorTriggeredChange = ref(false);

// Computed properties pour les filtres
const mainTypes = computed(() => {
  const types = new Set(cardStore.cards.map((card) => card.mainType));
  return Array.from(types).sort();
});

const subTypes = computed(() => {
  const types = new Set(cardStore.cards.flatMap((card) => card.subTypes || []));
  return Array.from(types).sort();
});

const rarities = computed(() => {
  const types = new Set(cardStore.cards.map((card) => card.rarity));
  return Array.from(types).sort();
});

const elements = computed(() => {
  const elementSet = new Set<string>();
  cardStore.cards.forEach((card) => {
    // Orbe imprimé `card.element` (Actions/Équipements/Zones/…) + Niveau + Force.
    if (card.element) elementSet.add(card.element);
    if (card.stats?.niveau?.element) elementSet.add(card.stats.niveau.element);
    if (card.stats?.force?.element) elementSet.add(card.stats.force.element);
  });
  return Array.from(elementSet).sort();
});

const extensions = computed(() => cardStore.extensions);

// Cartes correspondant à la sélection multiple (ids → objets Card).
const selectedCards = computed(() =>
  [...selectedIds.value]
    .map((id) => cardStore.cardIndex.get(id))
    .filter((c): c is Card => Boolean(c)),
);

// ── Confirmation générique (actions groupées difficiles à annuler) ────────
interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  danger: boolean;
  onConfirm: () => void;
}
const confirmState = ref<ConfirmState>({
  open: false,
  title: "",
  message: "",
  danger: false,
  onConfirm: () => {},
});
function openConfirm(opts: Omit<ConfirmState, "open">) {
  confirmState.value = { open: true, ...opts };
}
function onConfirmOk() {
  confirmState.value.onConfirm();
  confirmState.value = { ...confirmState.value, open: false };
}
function onConfirmCancel() {
  confirmState.value = { ...confirmState.value, open: false };
}

// ── Mode sélection multiple ────────────────────────────────────────────────
// La barre d'actions groupées est accessible QUE « Progression » soit ouverte
// ou non (nichée dans CollectionCompletion si ouverte, sinon affichée seule
// juste au-dessus de la grille) — les deux options sont indépendantes.
function toggleSelectionMode() {
  selectionMode.value = !selectionMode.value;
  if (!selectionMode.value) selectedIds.value = new Set();
}

function toggleProgress() {
  showProgress.value = !showProgress.value;
}

function handleToggleSelect(cardId: string) {
  const next = new Set(selectedIds.value);
  if (next.has(cardId)) next.delete(cardId);
  else next.add(cardId);
  selectedIds.value = next;
}

function selectAllOnPage() {
  const ids = gridRef.value?.currentPageCardIds ?? [];
  const next = new Set(selectedIds.value);
  ids.forEach((id: string) => next.add(id));
  selectedIds.value = next;
}

function selectAllFiltered() {
  const next = new Set(selectedIds.value);
  filteredCollection.value.forEach((item) => next.add(item.card.id));
  selectedIds.value = next;
}

function deselectAll() {
  selectedIds.value = new Set();
}

/**
 * Ajoute toutes les cartes d'une extension à la sélection (activant le mode
 * sélection si besoin) — utilisé depuis « Progression » (par extension) et
 * depuis le sélecteur d'extension de la barre d'actions groupées.
 */
function addExtensionToSelection(extensionName: string) {
  if (!extensionName) return;
  const ids = cardStore.cards
    .filter((c) => c.extension?.name === extensionName)
    .map((c) => c.id);
  if (!ids.length) return;
  if (!selectionMode.value) selectionMode.value = true;
  const next = new Set(selectedIds.value);
  ids.forEach((id) => next.add(id));
  selectedIds.value = next;
  toast.info(
    `${ids.length} carte(s) de « ${extensionName} » ajoutées à la sélection.`,
    { duration: 2000 },
  );
}

function confirmSelectionMarkOwned() {
  const cardsToMark = selectedCards.value;
  if (!cardsToMark.length) return;
  openConfirm({
    title: "Marquer la sélection comme possédée",
    message: `${cardsToMark.length} carte(s) seront complétées au playset (3 exemplaires, 1 si Unique). Les exemplaires déjà possédés ne sont jamais retirés.`,
    danger: false,
    onConfirm: async () => {
      bulkBusy.value = true;
      try {
        const changed = await bulkActions.markAsOwned(cardsToMark);
        toast.success(
          changed > 0
            ? `${changed} carte(s) complétée(s).`
            : "Sélection déjà complète.",
        );
      } finally {
        bulkBusy.value = false;
      }
    },
  });
}

function confirmSelectionMarkMissing() {
  const cardsToMark = selectedCards.value;
  if (!cardsToMark.length) return;
  openConfirm({
    title: "Marquer la sélection comme non possédée",
    message: `${cardsToMark.length} carte(s) seront remises à 0 exemplaire (normal et foil). Action difficile à annuler.`,
    danger: true,
    onConfirm: async () => {
      bulkBusy.value = true;
      try {
        const changed = await bulkActions.markAsMissing(cardsToMark);
        toast.info(
          changed > 0
            ? `${changed} carte(s) retirée(s) de la collection.`
            : "Sélection déjà vide.",
        );
      } finally {
        bulkBusy.value = false;
      }
    },
  });
}

async function handleSelectionAdjust(delta: number, isFoil: boolean) {
  const cardsToAdjust = selectedCards.value;
  if (!cardsToAdjust.length) return;
  bulkBusy.value = true;
  try {
    await bulkActions.adjustQuantity(cardsToAdjust, delta, isFoil);
  } finally {
    bulkBusy.value = false;
  }
}

// ── Raccourci « extension entière » ────────────────────────────────────────
const cardsInSelectedExtension = computed(() =>
  selectedExtension.value.length === 1
    ? cardStore.cards.filter(
        (c) => c.extension?.name === selectedExtension.value[0],
      )
    : [],
);

const extensionOwnedCount = computed(
  () =>
    cardsInSelectedExtension.value.filter(
      (c) =>
        cardStore.getCardQuantity(c.id) + cardStore.getFoilCardQuantity(c.id) >
        0,
    ).length,
);

function confirmMarkExtensionOwned() {
  const cardsToMark = cardsInSelectedExtension.value;
  if (!cardsToMark.length) return;
  const extensionName = selectedExtension.value;
  openConfirm({
    title: `Marquer « ${extensionName} » comme possédée`,
    message: `${cardsToMark.length} carte(s) de cette extension seront complétées au playset (3 exemplaires, 1 si Unique). Les exemplaires déjà possédés ne sont jamais retirés.`,
    danger: false,
    onConfirm: async () => {
      bulkBusy.value = true;
      try {
        const changed = await bulkActions.markAsOwned(cardsToMark);
        toast.success(
          changed > 0
            ? `${changed} carte(s) complétée(s) pour « ${extensionName} ».`
            : `« ${extensionName} » déjà complète.`,
        );
      } finally {
        bulkBusy.value = false;
      }
    },
  });
}

function confirmClearExtension() {
  const cardsToMark = cardsInSelectedExtension.value;
  if (!cardsToMark.length) return;
  const extensionName = selectedExtension.value;
  openConfirm({
    title: `Vider « ${extensionName} »`,
    message: `${cardsToMark.length} carte(s) de cette extension seront remises à 0 exemplaire. Action difficile à annuler.`,
    danger: true,
    onConfirm: async () => {
      bulkBusy.value = true;
      try {
        const changed = await bulkActions.markAsMissing(cardsToMark);
        toast.info(
          changed > 0
            ? `${changed} carte(s) retirée(s) pour « ${extensionName} ».`
            : `« ${extensionName} » déjà vide.`,
        );
      } finally {
        bulkBusy.value = false;
      }
    },
  });
}

// Computed properties pour les cartes sélectionnées
const isSelectedCardHero = computed(() => {
  if (!selectedCard.value) return false;
  // Vérifier si c'est un héros en utilisant le mainType ou en vérifiant la présence des propriétés recto/verso
  return (
    selectedCard.value.mainType === "Héros" || isHeroCard(selectedCard.value)
  );
});

const displayedStats = computed(() => {
  if (!selectedCard.value) return null;
  if (isSelectedCardHero.value && isHeroCard(selectedCard.value)) {
    return showVerso.value
      ? selectedCard.value.verso?.stats
      : selectedCard.value.recto.stats;
  }
  return selectedCard.value.stats;
});

const displayedEffects = computed(() => {
  if (!selectedCard.value) return null;
  if (isSelectedCardHero.value && isHeroCard(selectedCard.value)) {
    return showVerso.value
      ? selectedCard.value.verso?.effects
      : selectedCard.value.recto.effects;
  }
  return selectedCard.value.effects;
});

// Sépare les vrais effets des annotations (rulings/errata) : ces dernières ne
// sont pas des effets et s'affichent à part sous « Notes » (cf. splitEffectsAndNotes).
const displayedRealEffects = computed(
  () => splitEffectsAndNotes(displayedEffects.value).effects,
);
const displayedNotes = computed(
  () => splitEffectsAndNotes(displayedEffects.value).notes,
);

const displayedKeywords = computed(() => {
  if (!selectedCard.value) return null;
  if (isSelectedCardHero.value && isHeroCard(selectedCard.value)) {
    return showVerso.value
      ? selectedCard.value.verso?.keywords
      : selectedCard.value.recto.keywords;
  }
  return selectedCard.value.keywords;
});

const getSelectedCardImage = computed(() => {
  if (!selectedCard.value) return "/images/card-back.webp";

  // Si on est en mode fallback après une erreur, forcer le mode opposé
  if (imageHasError.value && imageFallbackMode.value) {
    if (isSelectedCardHero.value) {
      return `/images/cards/${selectedCard.value.id}_${imageFallbackMode.value}.webp`;
    } else {
      return "/images/card-back.webp";
    }
  }

  // Chemin normal
  let imagePath = "";

  if (selectedCard.value.imageUrl) {
    imagePath = selectedCard.value.imageUrl;
  } else if (isSelectedCardHero.value) {
    imagePath = showVerso.value
      ? `/images/cards/${selectedCard.value.id}_verso.webp`
      : `/images/cards/${selectedCard.value.id}_recto.webp`;
  } else {
    imagePath = `/images/cards/${selectedCard.value.id}.webp`;
  }

  return imagePath;
});

function getElementClass(element: string): string {
  switch (element.toLowerCase()) {
    case "feu":
      return "text-error";
    case "eau":
      return "text-primary";
    case "air":
      return "text-info";
    case "terre":
      return "text-success";
    default:
      return "text-base-content";
  }
}

// Fonction utilitaire pour convertir une chaîne en Element
function stringToElement(elementStr: string): Element {
  const elementMap: Record<string, Element> = {
    eau: ELEMENTS.EAU,
    feu: ELEMENTS.FEU,
    terre: ELEMENTS.TERRE,
    air: ELEMENTS.AIR,
    neutre: ELEMENTS.NEUTRE,
  };
  return elementMap[elementStr.toLowerCase()] || ELEMENTS.NEUTRE;
}

// Purge les caches de mémoïsation quand les critères changent
// (side-effect placé dans un watch pour éviter l'invalidation réactive dans un computed).
watch(
  [
    searchQuery,
    selectedExtension,
    selectedMainType,
    selectedSubType,
    selectedRarity,
    selectedElement,
    minLevel,
    maxLevel,
    minCost,
    maxCost,
    minForce,
    maxForce,
    effectQuery,
    hideNotOwned,
    ownershipFilter,
    selectedSortField,
    isDescending,
  ],
  () => {
    pruneFilterCaches();
  },
);

// Filtrage des cartes avec optimisation
const filteredCollection = computed(() => {

  // Construire l'ensemble des IDs possédés (normal + foil) pour hideNotOwned
  const ownedIds = new Set<string>(
    cardStore.cards
      .filter(
        (card) =>
          cardStore.getCardQuantity(card.id) > 0 ||
          cardStore.getFoilCardQuantity(card.id) > 0,
      )
      .map((card) => card.id),
  );

  const criteria: FilterCriteria = {
    query: searchQuery.value,
    extension: selectedExtension.value,
    mainType: selectedMainType.value,
    subType: selectedSubType.value,
    rarity: selectedRarity.value,
    // éléments stockés en minuscules — normaliser comme dans l'atelier de deck
    element: selectedElement.value.map((e) => e.toLowerCase()),
    minLevel: minLevel.value,
    maxLevel: maxLevel.value,
    minCost: minCost.value,
    maxCost: maxCost.value,
    minForce: minForce.value,
    maxForce: maxForce.value,
    effectQuery: effectQuery.value,
    hideNotOwned: hideNotOwned.value,
    ownedIds,
  };

  // 1. Filtrage avec mémoisation
  const filteredCards = filterCards(cardStore.cards, criteria);

  // 2. Tri avec mémoisation
  const sortedCards = sortCards(
    filteredCards,
    selectedSortField.value,
    isDescending.value,
  );

  // 3. Construction du résultat final
  let result = sortedCards.map((card) => ({
    card,
    quantity: cardStore.getCardQuantity(card.id),
    foilQuantity: cardStore.getFoilCardQuantity(card.id),
  }));

  // 4. Filtre de possession (manquantes / doubles)
  if (ownershipFilter.value === "missing") {
    result = result.filter((r) => r.quantity + r.foilQuantity === 0);
  } else if (ownershipFilter.value === "dupes") {
    result = result.filter((r) => r.quantity > maxCopiesForCard(r.card));
  }

  return result;
});

// Gestion des actions
function updateCardQuantity(
  cardId: string,
  quantityChange: number,
  isFoil: boolean,
) {
  // Le suivi de collection nécessite un compte.
  if (!isAuthenticated.value) {
    toast.info("Connectez-vous pour suivre votre collection", {
      duration: 3000,
    });
    router.push({ name: "auth", query: { redirect: "/collection" } });
    return;
  }
  try {
    // Trouver la carte correspondante
    const card = cardStore.cards.find((c) => c.id === cardId);
    if (!card) {
      toast.error(`Carte non trouvée: ${cardId}`);
      return;
    }

    const currentQuantity = isFoil
      ? cardStore.getFoilCardQuantity(cardId)
      : cardStore.getCardQuantity(cardId);
    const newQuantity = Math.max(0, currentQuantity + quantityChange);

    if (quantityChange > 0) {
      cardStore.addToCollection(card, quantityChange, isFoil);
      toast.success(`${card.name} ajoutée à la collection`);
    } else if (quantityChange < 0) {
      cardStore.removeFromCollection(card, Math.abs(quantityChange), isFoil);
      if (newQuantity === 0) {
        const totalRemaining =
          cardStore.getCardQuantity(cardId) +
          cardStore.getFoilCardQuantity(cardId);
        if (totalRemaining === 0) {
          toast.info(`${card.name} retirée de la collection`);
        }
      }
    }
  } catch (error) {
    console.error("Erreur lors de la mise à jour de la carte:", error);
    toast.error(`Erreur lors de la mise à jour`);
  }
}

function addToCollection(card: Card, quantity = 1, isFoil = false) {
  updateCardQuantity(card.id, quantity, isFoil);
}

function removeFromCollection(card: Card, quantity = 1, isFoil = false) {
  updateCardQuantity(card.id, -quantity, isFoil);
}

// Fonctions de gestion des cartes
function selectCard(card: Card) {
  if (!card) {
    return;
  }

  // Réinitialiser les états d'erreur
  imageHasError.value = false;
  imageFallbackMode.value = null;
  showVerso.value = false;

  // Définir la carte sélectionnée
  selectedCard.value = card;

  // Ouvrir le modal en utilisant l'API Dialog native
  const modal = document.getElementById(
    "card_detail_modal",
  ) as HTMLDialogElement;
  if (modal) {
    modal.showModal();
    isModalOpen.value = true;
  }
}

function closeModal() {
  // Fermer le modal en utilisant l'API Dialog native
  const modal = document.getElementById(
    "card_detail_modal",
  ) as HTMLDialogElement;
  if (modal) {
    modal.close();
    isModalOpen.value = false;
  }

  // Réinitialiser les états après une courte animation
  setTimeout(() => {
    selectedCard.value = null;
    showVerso.value = false;
    imageHasError.value = false;
    imageFallbackMode.value = null;
  }, 300);
}

// Initialisation
onMounted(async () => {
  // Précharge l'index d'erratas tôt (badge « Erraté » sur les tuiles) — en
  // parallèle du chargement des cartes, dégradation silencieuse en cas
  // d'échec (cf. errataService.ts).
  void preloadErrata();

  try {
    if (!cardStore.isInitialized) {
      await cardStore.initialize();
    }

    // La synchronisation cloud est gérée par le authStore à la connexion.
  } catch (error) {
    console.error("❌ Erreur lors du chargement des cartes:", error);
    toast.error("Erreur lors du chargement des cartes. Veuillez réessayer.", {
      duration: 5000,
    });
  }
});

// Fonction pour gérer les erreurs d'image
function handleImageError() {
  if (isSelectedCardHero.value) {
    // If we already tried a fallback and it also failed, give up
    if (imageFallbackMode.value !== null) {
      imageHasError.value = true;
      return;
    }

    // First failure: try the other side
    errorTriggeredChange.value = true;
    if (showVerso.value) {
      imageFallbackMode.value = "recto";
      showVerso.value = false;
    } else {
      imageFallbackMode.value = "verso";
      showVerso.value = true;
    }
  } else {
    imageHasError.value = true;
  }
}

// Réinitialiser l'état d'erreur d'image quand on change de carte sélectionnée
watch(selectedCard, () => {
  imageHasError.value = false;
  imageFallbackMode.value = null;
});

// Réinitialiser l'état d'erreur quand on bascule manuellement entre recto et verso
// (skip reset when the change was triggered by handleImageError)
watch(showVerso, () => {
  if (errorTriggeredChange.value) {
    errorTriggeredChange.value = false;
    return;
  }
  imageHasError.value = false;
  imageFallbackMode.value = null;
});
</script>

<style scoped>
.collection-view {
  max-width: 100vw;
  overflow-x: hidden;
}
</style>
