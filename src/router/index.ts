import { createRouter, createWebHistory } from "vue-router";

const HomeView = () => import("../views/HomeView.vue");
const CollectionView = () => import("@/views/CollectionView.vue");
const DeckBuilderView = () => import("@/views/DeckBuilderView.vue");
const DecksView = () => import("@/views/DecksView.vue");
const DeckDetailView = () => import("@/views/DeckDetailView.vue");
const SharedDeckView = () => import("@/views/SharedDeckView.vue");

let isSessionInitialized = false;

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: "/",
      name: "home",
      component: HomeView,
      // Landing pleine largeur : la HomeView gère ses propres marges/bandes
      // (hero 100vh, bandes sombres bord à bord) → on retire le conteneur.
      meta: { guest: true, fullBleed: true },
    },
    {
      path: "/auth",
      name: "auth",
      component: () => import("@/views/AuthView.vue"),
      meta: { guest: true },
    },
    {
      path: "/collection",
      name: "collection",
      component: CollectionView,
      // Public : parcours du catalogue de cartes. Le suivi de collection
      // (quantités possédées) ne s'active que pour un utilisateur connecté.
      meta: { guest: true },
    },
    {
      path: "/collection/publique/:username",
      name: "publicCollection",
      component: () => import("@/views/PublicCollectionView.vue"),
      // Public : collection d'un autre compte, visible seulement s'il a
      // activé le partage (collection_public) — la RLS protège les lectures.
      meta: { guest: true },
    },
    {
      path: "/decks",
      name: "decks",
      component: DecksView,
      meta: { requiresAuth: true },
    },
    {
      path: "/decks/official",
      name: "officialDecks",
      component: () => import("@/views/OfficialDecksView.vue"),
      // Public : vitrine de decks starter (donne envie de s'inscrire).
      meta: { guest: true },
    },
    {
      path: "/decks/official/:id",
      name: "officialDeckDetail",
      component: () => import("@/views/OfficialDeckDetailView.vue"),
      meta: { guest: true },
    },
    {
      path: "/decks/community",
      name: "communityDecks",
      component: () => import("@/views/CommunityDecksView.vue"),
      meta: { guest: true },
    },
    {
      path: "/communaute",
      name: "community",
      component: () => import("@/views/CommunityView.vue"),
      meta: { guest: true },
    },
    {
      path: "/custom-card-creator",
      name: "customCardCreator",
      component: () => import("@/views/CustomCardCreatorView.vue"),
      meta: { guest: true },
    },
    {
      path: "/profil",
      name: "profile",
      component: () => import("@/views/ProfileView.vue"),
      meta: { requiresAuth: true },
    },
    {
      path: "/regles",
      name: "rules",
      component: () => import("@/views/RulesView.vue"),
      meta: { guest: true },
    },
    {
      path: "/regles/apprendre",
      name: "firstSteps",
      component: () => import("@/views/FirstStepsView.vue"),
      meta: { guest: true },
    },
    {
      path: "/regles/officielles",
      name: "rulesOfficial",
      component: () => import("@/views/RulesOfficialView.vue"),
      meta: { guest: true },
    },
    {
      path: "/errata",
      name: "errata",
      component: () => import("@/views/ErrataView.vue"),
      meta: { guest: true },
    },
    {
      path: "/a-propos",
      name: "about",
      component: () => import("@/views/AboutView.vue"),
      meta: { guest: true },
    },
    {
      path: "/credits",
      name: "credits",
      component: () => import("@/views/CreditsView.vue"),
      meta: { guest: true },
    },
    {
      path: "/mentions-legales",
      name: "legalNotice",
      component: () => import("@/views/LegalNoticeView.vue"),
      meta: { guest: true },
    },
    {
      path: "/cgu",
      name: "terms",
      component: () => import("@/views/TermsView.vue"),
      meta: { guest: true },
    },
    {
      path: "/acces-refuse",
      name: "accessDenied",
      component: () => import("@/views/AccessDeniedView.vue"),
      meta: { guest: true },
    },
    {
      path: "/admin",
      name: "admin",
      component: () => import("@/views/admin/AdminHomeView.vue"),
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      path: "/admin/comptes",
      name: "adminAccounts",
      component: () => import("@/views/admin/AdminAccountsView.vue"),
      meta: { requiresAuth: true, requiresOwner: true },
    },
    {
      path: "/admin/errata",
      name: "adminErrata",
      component: () => import("@/views/admin/AdminErrataView.vue"),
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      path: "/admin/regles",
      name: "adminRules",
      component: () => import("@/views/admin/AdminRulesView.vue"),
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      path: "/admin/journal",
      name: "adminJournal",
      component: () => import("@/views/admin/AdminJournalView.vue"),
      meta: { requiresAuth: true, requiresAdmin: true },
    },
    {
      // « Partie » mène directement au module de jeu (lobby/table/tutoriel).
      // L'ancien compagnon de table (compteurs PV + chronomètre) a été retiré.
      // Redirection conservée pour les anciens liens /play.
      path: "/play",
      redirect: "/play/table",
    },
    {
      path: "/play/table/:code?",
      name: "playTable",
      component: () => import("@/views/PlayTableView.vue"),
      // Public : table locale + tutoriel jouables sans compte (essai « à la
      // Cockatrice »). Le jeu EN LIGNE reste protégé côté Edge Function (auth
      // serveur) ; le lobby invitera à se connecter pour créer/rejoindre.
      meta: { guest: true },
    },
    {
      path: "/deck/share",
      name: "sharedDeck",
      component: SharedDeckView,
      meta: { guest: true },
    },
    {
      path: "/deck/:id",
      name: "deckDetail",
      component: DeckDetailView,
      meta: { requiresAuth: true },
    },
    {
      path: "/deck-builder",
      name: "newDeck",
      component: DeckBuilderView,
      meta: { requiresAuth: true },
    },
    {
      path: "/deck-builder/:id",
      name: "editDeck",
      component: DeckBuilderView,
      meta: { requiresAuth: true },
    },
    // Fallback pour les routes non trouvees
    {
      path: "/:pathMatch(.*)*",
      redirect: "/",
    },
  ],
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) {
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(savedPosition);
        }, 200);
      });
    }
    return { top: 0, behavior: "smooth" };
  },
});

// Optimisation de la navigation
let isNavigating = false;

router.beforeEach(async (to, from, next) => {
  // Eviter les doubles navigations
  if (isNavigating && to.path === from.path) {
    next(false);
    return;
  }

  // Forcer immédiatement le push cloud des modifications en attente lors d'un changement de vue
  if (from.path && from.path !== to.path) {
    try {
      const { useDeckStore } = await import("@/stores/deckStore");
      void useDeckStore().flushCloudPush();
    } catch {
      /* best-effort */
    }
  }

  // Initialiser l'auth une seule fois (restauration de session). Idempotent.
  if (!isSessionInitialized) {
    try {
      const { useAuthStore } = await import("@/stores/authStore");
      await useAuthStore().initialize();
    } catch {
      // L'échec d'init ne bloque pas la navigation ; les gardes ci-dessous gèrent.
    }
    isSessionInitialized = true;
  }

  const { useAuthStore } = await import("@/stores/authStore");
  const authStore = useAuthStore();
  const requiresAuth = to.matched.some((record) => record.meta.requiresAuth);

  // Route protégée + non connecté → vers la page de connexion (avec redirect).
  if (requiresAuth && !authStore.isAuthenticated) {
    next({ name: "auth", query: { redirect: to.fullPath } });
    return;
  }

  // Déjà connecté et on ouvre /auth → vers la collection.
  if (to.name === "auth" && authStore.isAuthenticated) {
    next({ name: "collection" });
    return;
  }

  // Rôles. `isAdmin`/`isOwner` ne servent qu'à l'aiguillage d'UI : la sécurité
  // réelle est la RLS, qui refuse l'écriture même si quelqu'un force la route.
  const requiresAdmin = to.matched.some((r) => r.meta.requiresAdmin);
  const requiresOwner = to.matched.some((r) => r.meta.requiresOwner);
  if (
    (requiresAdmin && !authStore.isAdmin) ||
    (requiresOwner && !authStore.isOwner)
  ) {
    next({ name: "accessDenied" });
    return;
  }

  isNavigating = true;
  next();
});

router.afterEach(() => {
  isNavigating = false;
});

export default router;
