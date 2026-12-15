<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from "vue";
import {
  subscribeToHostedLobbies,
  fetchHostedLobbiesFromDb,
  type HostedLobbyInfo,
} from "@/services/lobbyDiscoveryService";

const emit = defineEmits<{
  (e: "join", lobby: HostedLobbyInfo): void;
  (e: "spectate", lobby: HostedLobbyInfo): void;
  (e: "host"): void;
}>();

const lobbies = ref<HostedLobbyInfo[]>([]);
const searchQuery = ref("");
const isRefreshing = ref(false);
let unsubscribe: (() => void) | null = null;

function formatElapsed(timestamp: number): string {
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 60) return "À l'instant";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  return `Il y a ${diffHours} h`;
}

async function refresh() {
  isRefreshing.value = true;
  try {
    const dbLobbies = await fetchHostedLobbiesFromDb();
    if (dbLobbies.length > 0) {
      // Fusionner avec les lobbies Realtime existants
      const map = new Map(lobbies.value.map((l) => [l.code, l]));
      for (const d of dbLobbies) {
        const existing = map.get(d.code);
        if (existing) {
          if (d.status === "started" && existing.status !== "started") {
            existing.status = "started";
            existing.currentPlayers = Math.max(existing.currentPlayers, 2);
          }
          if (d.gameId && !existing.gameId) {
            existing.gameId = d.gameId;
          }
        } else {
          lobbies.value.push(d);
          map.set(d.code, d);
        }
      }
    }
  } finally {
    setTimeout(() => {
      isRefreshing.value = false;
    }, 400);
  }
}

onMounted(() => {
  unsubscribe = subscribeToHostedLobbies((updated) => {
    // Préserver les parties en cours issues de la DB si absentes de la présence Realtime
    const dbStarted = lobbies.value.filter(
      (l) => l.status === "started" && !updated.some((u) => u.code === l.code),
    );
    lobbies.value = [...updated, ...dbStarted];
  });
  void refresh();
});

onUnmounted(() => {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }
});

const statusFilter = ref<"all" | "waiting" | "started">("all");

const filteredLobbies = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  return lobbies.value.filter((l) => {
    if (statusFilter.value !== "all" && l.status !== statusFilter.value) {
      return false;
    }
    if (!q) return true;
    return (
      l.code.toLowerCase().includes(q) ||
      l.hostName.toLowerCase().includes(q)
    );
  });
});
</script>

<template>
  <div class="space-y-4">
    <!-- Barre de recherche, filtres et statut en direct -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <div class="flex items-center gap-2">
          <span class="relative flex h-2.5 w-2.5">
            <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
            <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-success"></span>
          </span>
          <span class="text-xs font-semibold uppercase tracking-wider text-base-content/70">
            En direct · {{ filteredLobbies.length }} partie{{ filteredLobbies.length > 1 ? 's' : '' }}
          </span>
        </div>

        <!-- Filtre des statuts : Toutes / En attente / En cours (Spectateur) -->
        <div class="join">
          <button
            class="btn btn-xs join-item"
            :class="statusFilter === 'all' ? 'btn-neutral font-semibold' : 'btn-ghost'"
            @click="statusFilter = 'all'"
          >
            Toutes
          </button>
          <button
            class="btn btn-xs join-item"
            :class="statusFilter === 'waiting' ? 'btn-success font-semibold text-success-content' : 'btn-ghost'"
            @click="statusFilter = 'waiting'"
          >
            En attente
          </button>
          <button
            class="btn btn-xs join-item"
            :class="statusFilter === 'started' ? 'btn-info font-semibold text-info-content' : 'btn-ghost'"
            @click="statusFilter = 'started'"
          >
            👁️ En cours
          </button>
        </div>
      </div>

      <div class="flex items-center gap-2">
        <input
          v-model="searchQuery"
          placeholder="Filtrer par code ou joueur…"
          class="input input-bordered input-xs w-48 bg-base-200"
        />
        <button
          class="btn btn-ghost btn-xs"
          :class="{ 'loading loading-spinner': isRefreshing }"
          title="Actualiser la liste"
          @click="refresh"
        >
          🔄
        </button>
      </div>
    </div>

    <!-- Liste des salons -->
    <div v-if="filteredLobbies.length > 0" class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div
        v-for="lobby in filteredLobbies"
        :key="lobby.code"
        class="rounded-lg border border-base-content/15 bg-base-200/50 hover:bg-base-200/80 transition-all p-4 flex flex-col justify-between gap-3"
      >
        <div class="flex items-start justify-between gap-2">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="badge badge-sm" :class="lobby.mode === '1v1' ? 'badge-primary' : 'badge-info'">
                {{ lobby.mode === '1v1' ? 'Duel 1v1' : 'Équipe 2v2' }}
              </span>
              <span class="font-mono text-sm font-bold tracking-wider text-base-content">
                {{ lobby.code }}
              </span>
            </div>
            <p class="text-sm font-semibold text-base-content/90">
              Hôte : {{ lobby.hostName }}
            </p>
          </div>

          <div class="text-right">
            <span class="badge badge-sm font-mono" :class="lobby.currentPlayers >= lobby.maxPlayers ? 'badge-warning' : 'badge-ghost'">
              {{ lobby.currentPlayers }} / {{ lobby.maxPlayers }}
            </span>
            <p class="text-[11px] text-base-content/50 mt-1">
              {{ formatElapsed(lobby.createdAt) }}
            </p>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-base-content/10">
          <span v-if="lobby.status === 'started'" class="text-xs text-info flex items-center gap-1">
            <span class="h-1.5 w-1.5 rounded-full bg-info animate-pulse"></span>
            Partie en cours
          </span>
          <span v-else class="text-xs text-success flex items-center gap-1">
            <span class="h-1.5 w-1.5 rounded-full bg-success"></span>
            En attente d'adversaire
          </span>

          <div class="flex items-center gap-2">
            <button
              v-if="lobby.status === 'started'"
              class="btn btn-info btn-xs px-3 gap-1"
              @click="emit('spectate', lobby)"
            >
              <span>👁️</span>
              Observer
            </button>
            <button
              v-else
              class="btn btn-primary btn-xs px-4"
              @click="emit('join', lobby)"
            >
              Rejoindre
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- État vide -->
    <div
      v-else
      class="rounded-xl border border-dashed border-base-content/20 bg-base-200/30 p-8 text-center space-y-3"
    >
      <div class="text-3xl">⚔️</div>
      <h3 class="font-display text-base font-semibold text-base-content/80">
        {{
          statusFilter === 'started'
            ? 'Aucune partie en cours à observer'
            : statusFilter === 'waiting'
              ? 'Aucune partie en attente'
              : 'Aucune partie disponible'
        }}
      </h3>
      <p class="text-xs text-base-content/60 max-w-sm mx-auto">
        {{
          statusFilter === 'started'
            ? 'Toutes les parties sont actuellement en attente ou terminées. Reviens un peu plus tard pour encourager les combattants !'
            : "Il n'y a actuellement aucun salon ouvert. Sois le premier à héberger une partie et invite un ami !"
        }}
      </p>
      <button
        class="btn btn-outline btn-primary btn-sm mt-2"
        @click="emit('host')"
      >
        Héberger une partie
      </button>
    </div>
  </div>
</template>
