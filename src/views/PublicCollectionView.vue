<template>
  <div class="mx-auto max-w-screen-xl space-y-8 p-4 md:p-6">
    <!-- ── EN-TÊTE ── -->
    <header class="min-w-0">
      <router-link
        to="/collection"
        class="eyebrow inline-flex items-center gap-1 text-base-content/55 hover:text-base-content"
      >
        <span aria-hidden="true">‹</span> Ma collection
      </router-link>
      <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
        <h1 class="truncate font-display text-4xl sm:text-5xl">
          Collection de {{ username }}
        </h1>
        <router-link
          v-if="!loading && !errorMessage"
          :to="`/deck-builder?fromCollection=${encodeURIComponent(username)}`"
          class="btn btn-primary btn-sm gap-1.5"
          data-testid="build-deck-from-public-collection"
        >
          🛠️ Créer un deck avec cette collection
        </router-link>
      </div>
      <p class="mt-2 text-base-content/70">
        Vue publique en lecture seule — les quantités affichées sont celles de
        {{ username }}, pas les tiennes.
      </p>
    </header>

    <div class="h-px w-full bg-base-content/80"></div>

    <!-- ── CHARGEMENT ── -->
    <div v-if="loading" class="flex justify-center py-20">
      <span class="loading loading-spinner loading-lg text-primary"></span>
    </div>

    <!-- ── ERREUR / INDISPONIBLE ── -->
    <div
      v-else-if="errorMessage"
      class="border border-base-content/15 p-8 text-center"
    >
      <p class="eyebrow text-error">{{ errorTitle }}</p>
      <p class="mt-3 text-sm text-base-content/70">{{ errorMessage }}</p>
      <router-link to="/collection" class="btn btn-ghost btn-sm mt-5">
        Retour à ma collection
      </router-link>
    </div>

    <!-- ── COLLECTION ── -->
    <template v-else>
      <!-- Registre -->
      <div class="border-y border-base-content/80 py-5">
        <div class="grid grid-cols-2 gap-6 sm:grid-cols-4">
          <div>
            <p class="eyebrow">Cartes possédées</p>
            <p class="mt-1 font-mono text-3xl tabular">{{ ownedCards.length }}</p>
          </div>
          <div>
            <p class="eyebrow">Exemplaires</p>
            <p class="mt-1 font-mono text-3xl tabular">{{ totalCopies }}</p>
          </div>
          <div>
            <p class="eyebrow">Au catalogue</p>
            <p class="mt-1 font-mono text-3xl tabular text-primary">
              {{ pct }}%
            </p>
          </div>
        </div>
      </div>

      <div
        v-if="!ownedCards.length"
        class="border border-base-content/30 bg-base-100 px-6 py-16 text-center"
      >
        <p class="eyebrow">Aucune carte</p>
        <h2 class="mt-2 font-display text-2xl">Collection vide pour l'instant</h2>
      </div>

      <div v-else class="contact-sheet mt-4">
        <figure
          v-for="item in pagedCards"
          :key="item.card.id"
          class="plate-frame relative"
        >
          <div class="relative">
            <img
              :src="getThumbPath(cardImagePath(item.card))"
              :alt="`Carte ${item.card.name}`"
              class="aspect-[7/10] w-full object-cover"
              loading="lazy"
            />
            <span
              v-if="item.foil > 0"
              class="absolute right-1 top-1 bg-base-100/90 px-1 py-0.5 font-mono text-[10px] font-bold uppercase text-base-content"
              style="letter-spacing: 0.06em"
            >
              F×{{ item.foil }}
            </span>
            <span
              class="absolute left-1 top-1 border border-base-content bg-base-100/90 px-1 py-0.5 font-mono text-[10px] font-bold tabular text-base-content"
            >
              {{ item.normal + item.foil }}
            </span>
          </div>
          <figcaption class="plate-caption">{{ item.card.name }}</figcaption>
        </figure>
      </div>

      <!-- Pagination -->
      <nav
        v-if="totalPages > 1"
        class="mt-8 flex flex-wrap items-center justify-center gap-2 border-t border-base-content/15 pt-6"
        aria-label="Pagination de la collection publique"
      >
        <button
          class="btn btn-ghost btn-sm px-2"
          :disabled="currentPage === 0"
          aria-label="Page précédente"
          @click="currentPage--"
        >
          ←
        </button>
        <span class="font-mono text-[12px] tabular text-base-content/60">
          page {{ currentPage + 1 }}/{{ totalPages }}
        </span>
        <button
          class="btn btn-ghost btn-sm px-2"
          :disabled="currentPage >= totalPages - 1"
          aria-label="Page suivante"
          @click="currentPage++"
        >
          →
        </button>
      </nav>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * Vue publique en LECTURE SEULE d'une collection partagée (opt-in,
 * cf. supabase/migrations/0022_collection_sharing.sql). Délibérément SANS
 * passer par CollectionGrid/CollectionCardItem : ceux-ci lisent les
 * quantités dans le store de L'UTILISATEUR CONNECTÉ (cardStore) et
 * affichent des contrôles d'édition dès que le visiteur est authentifié —
 * ici les quantités viennent des données PUBLIQUES d'un AUTRE compte, et ne
 * doivent jamais être modifiables depuis cette page.
 */
import { ref, computed, onMounted, watch } from "vue";
import { useRoute } from "vue-router";
import { useCardStore } from "@/stores/cardStore";
import {
  getPublicCollectionByUsername,
  type PublicCollectionEntry,
} from "@/services/publicCollectionService";
import { getThumbPath } from "@/utils/imagePaths";
import type { Card } from "@/types/cards";

const route = useRoute();
const cardStore = useCardStore();

const loading = ref(true);
const errorTitle = ref("");
const errorMessage = ref("");
const username = ref("");
const entries = ref<PublicCollectionEntry[]>([]);
const currentPage = ref(0);
const pageSize = 60;

function cardImagePath(card: Card): string {
  if (card.imageUrl) return card.imageUrl;
  return card.mainType === "Héros"
    ? `/images/cards/${card.id}_recto.webp`
    : `/images/cards/${card.id}.webp`;
}

const ownedCards = computed(() => {
  const index = cardStore.cardIndex;
  return entries.value
    .filter((e) => e.normal + e.foil > 0)
    .map((e) => ({
      card: index.get(e.cardId),
      normal: e.normal,
      foil: e.foil,
    }))
    .filter(
      (e): e is { card: Card; normal: number; foil: number } => !!e.card,
    )
    .sort((a, b) => a.card.name.localeCompare(b.card.name));
});

const totalCopies = computed(() =>
  ownedCards.value.reduce((acc, e) => acc + e.normal + e.foil, 0),
);

const pct = computed(() =>
  cardStore.totalCards > 0
    ? Math.round((ownedCards.value.length / cardStore.totalCards) * 100)
    : 0,
);

const totalPages = computed(() =>
  Math.max(1, Math.ceil(ownedCards.value.length / pageSize)),
);
const pagedCards = computed(() => {
  const start = currentPage.value * pageSize;
  return ownedCards.value.slice(start, start + pageSize);
});

async function load() {
  loading.value = true;
  errorTitle.value = "";
  errorMessage.value = "";
  currentPage.value = 0;

  if (!cardStore.isInitialized) {
    try {
      await cardStore.initialize();
    } catch {
      // Dégradation silencieuse : on tente malgré tout de charger la
      // collection, cardIndex sera juste vide (0 carte résolue).
    }
  }

  const usernameParam = String(route.params.username ?? "");
  const result = await getPublicCollectionByUsername(usernameParam);

  if (result.status === "ok") {
    username.value = result.username;
    entries.value = result.entries;
  } else if (result.status === "not_found") {
    errorTitle.value = "Pseudo introuvable";
    errorMessage.value = `Aucun compte ne porte le pseudo « ${usernameParam} ».`;
  } else if (result.status === "private") {
    errorTitle.value = "Collection privée";
    errorMessage.value = `${usernameParam} n'a pas rendu sa collection publique.`;
  } else {
    errorTitle.value = "Erreur";
    errorMessage.value = "Impossible de charger cette collection pour le moment.";
  }

  loading.value = false;
}

onMounted(load);
watch(() => route.params.username, load);
</script>
