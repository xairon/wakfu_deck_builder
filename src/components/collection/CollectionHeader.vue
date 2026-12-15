<template>
  <div class="flex flex-col gap-6">
    <div>
      <h1 class="font-display text-4xl leading-[1.04] sm:text-5xl">
        <template v-if="isAuthenticated">Ma collection</template>
        <template v-else>Catalogue des cartes</template>
      </h1>
      <p class="mt-3 max-w-md text-base-content/70">
        <template v-if="isAuthenticated"
          >Suivez votre collection de cartes Wakfu TCG.</template
        >
        <template v-else>
          Parcourez toutes les cartes.
          <router-link to="/auth" class="text-primary hover:underline"
            >Connectez-vous</router-link
          >
          pour suivre votre collection.
        </template>
      </p>
    </div>

    <!-- Registre : lecture mono tabulaire, séparée par filets -->
    <div class="border-y border-base-content/80 py-5">
      <div class="grid grid-cols-2 gap-6 sm:grid-cols-4">
        <div>
          <p class="eyebrow">Au catalogue</p>
          <p class="mt-1 font-mono text-3xl tabular">{{ totalCards }}</p>
        </div>
        <template v-if="isAuthenticated">
          <div>
            <p class="eyebrow">Possédées</p>
            <p class="mt-1 font-mono text-3xl tabular text-primary">
              {{ collectionProgress }}%
            </p>
          </div>
          <div>
            <p class="eyebrow">Exemplaires</p>
            <p class="mt-1 font-mono text-3xl tabular">
              {{ totalCollection }}
            </p>
          </div>
          <div>
            <p class="eyebrow">Synchronisation</p>
            <p
              class="mt-1 flex items-center gap-2 font-mono text-sm tabular text-base-content/70"
            >
              <span
                class="inline-block h-2 w-2"
                :class="
                  isSyncing
                    ? 'bg-primary'
                    : lastSync
                      ? 'bg-base-content'
                      : 'bg-base-content/30'
                "
              ></span>
              <span>{{ syncStatusLabel }}</span>
            </p>
          </div>
        </template>
      </div>
    </div>

    <!-- Partage public (opt-in) : voir sa collection n'est qu'une étape, la
         rendre publique en est une autre — un lien en lecture seule pour la
         montrer à quelqu'un sans lui donner accès à ton compte. -->
    <div
      v-if="isAuthenticated"
      class="border border-base-content/15 bg-base-200 p-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p class="eyebrow text-primary">Partage</p>
          <p class="mt-1 text-sm text-base-content/70">
            Rends ta collection consultable publiquement, en lecture seule.
          </p>
        </div>
        <label
          v-if="username"
          class="flex cursor-pointer items-center gap-2.5"
        >
          <input
            type="checkbox"
            :checked="isCollectionPublic"
            :disabled="togglingShare"
            class="toggle toggle-primary toggle-sm"
            aria-label="Rendre ma collection publique"
            @change="toggleCollectionPublic"
          />
          <span class="eyebrow">{{
            isCollectionPublic ? "Publique" : "Privée"
          }}</span>
        </label>
      </div>

      <p
        v-if="!loadingShareState && !username"
        class="mt-3 text-sm text-base-content/70"
      >
        Définis d'abord un
        <router-link to="/profil" class="text-primary hover:underline"
          >pseudo public</router-link
        >
        pour pouvoir partager ta collection.
      </p>

      <div
        v-else-if="isCollectionPublic"
        class="mt-3 flex flex-wrap items-center gap-2"
      >
        <code
          class="min-w-0 flex-1 truncate border border-base-content/20 bg-base-100 px-2 py-1 font-mono text-[12px]"
          >{{ shareUrl }}</code
        >
        <button class="btn btn-outline btn-xs" @click="copyLink">
          {{ copied ? "Copié !" : "Copier le lien" }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * Composant d'en-tête pour la vue Collection
 * Affiche le titre et les statistiques de collection
 */
import { ref, computed, onMounted, watch } from "vue";
import { useCardStore } from "@/stores/cardStore";
import { useAuthStore } from "@/stores/authStore";
import {
  getMyProfile,
  getMyCollectionPublic,
  setCollectionPublic,
} from "@/services/profileService";
import { useToast } from "@/composables/useToast";

const cardStore = useCardStore();
const authStore = useAuthStore();
const toast = useToast();

// Propriétés calculées directement depuis le store
const totalCards = computed(() => cardStore.totalCards);
const totalCollection = computed(() => cardStore.totalCollection);
const collectionProgress = computed(() => cardStore.collectionProgress);

const isAuthenticated = computed(() => authStore.isAuthenticated);
const isSyncing = computed(() => cardStore.isSyncing);
const lastSync = computed(() => cardStore.lastSync);
const formatLastSync = computed(() => cardStore.formatLastSync);

const syncStatusLabel = computed(() => {
  if (isSyncing.value) return "En cours…";
  if (lastSync.value) return formatLastSync.value;
  return "Non synchronisée";
});

// ── Partage public de la collection (opt-in) ────────────────────────────────
const username = ref<string | null>(null);
const loadingShareState = ref(true);
const isCollectionPublic = ref(false);
const togglingShare = ref(false);
const copied = ref(false);

const shareUrl = computed(() =>
  username.value && typeof window !== "undefined"
    ? `${window.location.origin}/collection/publique/${encodeURIComponent(username.value)}`
    : "",
);

async function loadShareState() {
  if (!authStore.isAuthenticated) {
    loadingShareState.value = false;
    return;
  }
  loadingShareState.value = true;
  const [profile, isPublic] = await Promise.all([
    getMyProfile(),
    getMyCollectionPublic(),
  ]);
  username.value = profile?.username ?? null;
  isCollectionPublic.value = isPublic;
  loadingShareState.value = false;
}

onMounted(loadShareState);
// Réinitialise si l'utilisateur se connecte/déconnecte sans recharger la page.
watch(isAuthenticated, loadShareState);

async function toggleCollectionPublic(event: Event) {
  const target = event.target as HTMLInputElement;
  const next = target.checked;
  togglingShare.value = true;
  const res = await setCollectionPublic(next);
  togglingShare.value = false;
  if (res.ok) {
    isCollectionPublic.value = next;
    toast.success(
      next ? "Collection rendue publique." : "Collection remise en privé.",
    );
  } else {
    target.checked = isCollectionPublic.value; // annule visuellement le bascule
    toast.error(res.error ?? "Action impossible.");
  }
}

async function copyLink() {
  if (!shareUrl.value) return;
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch {
    toast.error("Impossible de copier le lien.");
  }
}
</script>
