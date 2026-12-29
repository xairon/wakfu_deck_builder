/**
 * gameStore — partie guidée hot-seat « façon MTGA, sauce Wakfu TCG ».
 * Réf. docs/superpowers/specs/2026-06-09-table-jeu-mtga-design.md.
 *
 * Machine à états du match : lobby → mulligan → playing → finished.
 * Vue par PERSPECTIVE (joueur actif) : la main adverse est cachée (dos). Un
 * écran de passation couvre la bascule de perspective entre deux joueurs.
 * Table ASSISTÉE : pioche/mulligan/tours automatisés, effets joués à la main.
 */
import { defineStore } from "pinia";
import { computed, ref, shallowRef, watch } from "vue";
import type { Card, Deck } from "@/types/cards";
import type {
  DraftEvent,
  GameIntent,
  GameOverPayload,
  GameState,
  PersistedEvent,
  PlayerBoard,
  Position,
  RedactedEvent,
  RedactedGameState,
  Seat,
  TurnPhase,
  ZoneRef,
} from "@/game";
import {
  applyEvent,
  resolveIntent,
  attach,
  detach,
  flipLevel,
  setPhase,
  unrevealHand,
  createGame,
  deriveState,
  resetDeriveMemo,
  move,
  nextTurnEvents,
  turnEndDestroyEvents,
  otherSeat,
  redactStateFor,
  say,
  formatRoll,
  revealHand,
  lookCards,
  createToken as createTokenVerb,
  sequence,
  setCounter as setCounterVerb,
  incCounter as incCounterVerb,
  setController as setControllerVerb,
  shuffle as shuffleVerb,
  undo as undoVerb,
  type SaidPayload,
} from "@/game";
import { makeRng, permutationFromSeed } from "@/game/engine/rng";
import type { CombatTarget, RuleEvent, RulesCtx } from "@/game/rules";

import type { ForceStance } from "@/game/rules";
import {
  activeGlobalMods,
  attackPmBonus,
  cannotBlock,
  collectTriggeredEffects,
  resolveDestroyTarget,
  autoGeantAssign,
  effectiveKeywords,
  whyBadGeantAssign,
  effectiveForce,
  eligibleAttackers,
  eligibleBearers,
  canBearEquipment,
  eligibleBlockers,
  eligibleTargets,
  equalityRescueEvents,
  requiresBearer,
  forceValue,
  havreSacHasRoom,
  havreSacBonusAvailable,
  effectTargetIds,
  normElement,
  normWord,
  onceNameToken,
  planCost,
  recentPlayKindsOf,
  RECENT_PLAY_TOKENS,
  type RecentPlayKind,
  resolvedPlayDestination,
  playEffects,
  pmOf,
  printedEffects,
  resolveCombat,
  havreSacBanishEvents,
  resourceProducers,
  validatePayment,
  stateBasedDestroyEvents,
  handPowers,
  tapPowers,
  turnStartEffects,
  victoryFromState,
  whyCannotDeclareAttack,
  whyCannotMoveHero,
  whyCannotMoveCreature,
  blockerBlockedByAgilite,
  powerConditionReason,
  recetteOf,
  whyCannotCraft,
  whyCannotPlay,
} from "@/game/rules";
import { useCardStore } from "@/stores/cardStore";
import {
  createEffectEngine,
  matchesPickFilter,
} from "@/game/rules/effects/engine";
import type { EffectFrame } from "@/game/rules/effects/engine";
import {
  getTokenCard,
  ensureTokenCard,
  tokenCardId,
  isTokenCardId,
} from "@/game/rules/effects/tokens";

function rndSeed(): string {
  return Math.random().toString(36).slice(2);
}

export type MatchPhase = "lobby" | "mulligan" | "playing" | "finished";

/**
 * Phase de match DÉRIVÉE du journal (source de vérité en ligne, donc partagée
 * par les deux clients + reconstruite à la reconnexion) : pas de GAME_STARTED →
 * lobby ; les deux sièges ont un MULLIGAN_DONE → playing ; sinon → mulligan.
 */
function deriveMatchPhase(evs: PersistedEvent[]): MatchPhase {
  const started = evs.find((e) => e.type === "GAME_STARTED");
  if (!started) return "lobby";

  const done: Record<string, boolean> = {};
  for (const e of evs) {
    if (e.type === "MULLIGAN_DONE") {
      const seat = (e.payload as { seat: string })?.seat;
      if (seat) done[seat] = true;
    }
  }

  const seats = Object.keys((started.payload as any)?.state?.seats ?? {});
  const is2v2 =
    seats.includes("A1") ||
    seats.includes("B1") ||
    evs.some(
      (e) =>
        e.actor === "A1" ||
        e.actor === "B1" ||
        e.actor === "A2" ||
        e.actor === "B2" ||
        (e.payload as any)?.seat === "A1" ||
        (e.payload as any)?.seat === "B1",
    );

  if (is2v2) {
    return Boolean(done.A1 && done.B1 && done.A2 && done.B2)
      ? "playing"
      : "mulligan";
  }
  return Boolean(done.A && done.B) ? "playing" : "mulligan";
}

export interface ActivationBannerInfo {
  id: number;
  actor: Seat;
  actorName: string;
  cardId: string;
  cardName: string;
  effectText: string;
  instanceId: string;
  isSelf: boolean;
}

/**
 * Transport du jeu EN LIGNE (modèle « clients de confiance » : le serveur
 * diffuse l'état COMPLET, l'info cachée est respectée à l'affichage via
 * `redactStateFor`). Injecté (gameClient en prod, mock en test) pour découpler
 * le store de Supabase.
 */
export interface OnlineTransport {
  submit(gameId: string, draft: DraftEvent): Promise<{ seq: number }>;
  /**
   * Soumet une INTENTION de haut niveau (contrat server-authoritative P2) : le
   * serveur valide tour → légalité → coût et applique les events. En cas de
   * refus, la promesse rejette avec la raison française (→ ruleError). Optionnel
   * le temps du câblage (PlayTableView) ; sans lui, on retombe sur le chemin
   * legacy `submit` (toujours gardé en tour côté serveur).
   */
  submitIntent?(gameId: string, intent: GameIntent): Promise<void>;
  /**
   * S'abonne au flux redacté du siège. `onPresence` (optionnel) reflète la
   * présence de l'AUTRE siège (sync/join/leave), pour la fenêtre de grâce sur
   * déconnexion adverse.
   */
  subscribe(
    gameId: string,
    seat: Seat,
    onEvent: (e: RedactedEvent) => void,
    onPresence?: (present: boolean) => void,
    onOpponentTarget?: (targetId: string | null) => void,
    onPlayerName?: (seat: Seat, name: string) => void,
    onPriorityChoice?: (seat: Seat, choice: "1er" | "2e") => void,
    onSpectatorCount?: (count: number, names?: string[]) => void,
  ): () => void;
  pull(gameId: string, sinceSeq: number): Promise<RedactedEvent[]>;
  /**
   * Abandon : soumet l'intention CONCEDE ; le serveur écrit le GAME_OVER.
   * Optionnel le temps que le câblage `gameClient`/PlayTableView (T3/T6) le
   * fournisse — `concede()` route en `onlineTransport?.concede?.(…)`.
   */
  concede?(gameId: string): Promise<void>;
  /**
   * Réclamation de victoire sur déconnexion adverse : soumet l'intention
   * CLAIM_VICTORY ; le serveur écrit le GAME_OVER (raison `disconnect`). Le
   * client garde la fenêtre de grâce avant de l'autoriser.
   */
  claimVictory?(gameId: string): Promise<void>;
}

/** Fenêtre de grâce avant qu'une déconnexion adverse rende la victoire réclamable (30 secondes). */
export const DISCONNECT_GRACE_MS = 30 * 1000;

export interface LogLine {
  seq: number;
  actor: Seat | "system";
  text: string;
}

export interface OptimisticAction {
  id: string;
  drafts: DraftEvent[];
  ts: number;
}

function matchesOptimisticDraft(draft: DraftEvent, ev: RedactedEvent): boolean {
  if (draft.type !== ev.type) return false;
  if (draft.actor !== ev.actor) return false;
  const dp = draft.payload as Record<string, unknown> | undefined;
  const ep = ev.payload as Record<string, unknown> | undefined;
  if (!dp || !ep) return true;
  if (dp.instanceId !== undefined && dp.instanceId !== ep.instanceId) return false;
  if (dp.counter !== undefined && dp.counter !== ep.counter) return false;
  if (dp.orientation !== undefined && dp.orientation !== ep.orientation) return false;
  return true;
}

const PHASE_LABEL: Record<string, string> = {
  redressement: "Redressement",
  principale: "Principale",
  pioche: "Pioche",
  fin: "Fin",
};

export const useGameStore = defineStore("game", () => {
  // shallowRef : journal d'objets BRUTS (le reducer fait structuredClone, qui
  // échoue sur les proxies réactifs Vue). On réassigne toujours events.value.
  const events = shallowRef<PersistedEvent[]>([]);
  // Identités révélées progressivement (pioche/jeu) — monotone, survit à la
  // re-dérivation pure du journal redacté.
  const revealed = ref<Record<string, string>>({});
  const gameId = ref("local");
  // Siège piloté par l'IA en mode « jouer contre l'ordinateur » (null hors mode
  // bot). Lu par l'UI (masquer « passe l'appareil ») et le driver useBotOpponent.
  const botSeat = ref<Seat | null>(null);
  // L'IA déclare-t-elle des attaques ? Mis à false pendant la phase GUIDÉE du
  // tutoriel (bot « doux »), true en jeu libre (vrai adversaire). Lu par botPolicy.
  const botAggressive = ref(true);
  // ── Jeu en ligne (clients de confiance) ─────────────────────────────────
  const online = ref(false);
  const mySeat = ref<Seat>("A");
  let onlineTransport: OnlineTransport | null = null;
  let onlineUnsub: (() => void) | null = null;
  let submitChain: Promise<unknown> = Promise.resolve();
  // Actions en vol appliquées localement en avance de phase (Optimistic UI)
  const optimisticActions = shallowRef<OptimisticAction[]>([]);
  // Tampon des events reçus hors-ordre (en attente de seq contigus), + verrou
  // anti-pull-concurrent : le journal `events.value` reste STRICTEMENT contigu
  // depuis seq 1 pour que le fold pur `deriveState` reste correct.
  const pending = new Map<number, RedactedEvent>();
  let pulling = false;
  // Resync à RÉESSAI (backoff) : le broadcast Realtime n'est ni garanti livré ni
  // ordonné. Si un pull échoue/ne comble pas le trou, on reprogramme un resync
  // (sinon plateau figé jusqu'au prochain broadcast). Annulé dès le trou comblé.
  let resyncTimer: ReturnType<typeof setTimeout> | null = null;
  let resyncAttempts = 0;
  // ── Présence adverse + fenêtre de grâce sur déconnexion ──────────────────
  // `opponentPresent` reflète la présence Realtime de l'autre siège (true par
  // défaut : on ne pénalise pas avant d'avoir une info négative). Quand elle
  // tombe en pleine partie, on arme un minuteur ; à son terme la victoire
  // devient réclamable. Le retour de l'adversaire (présence true) annule tout.
  const opponentPresent = ref(true);
  const canClaimVictory = ref(false);
  const disconnectCountdown = ref<number | null>(null);
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let countdownInterval: ReturnType<typeof setInterval> | null = null;
  // Sécurité : n'armer la grâce QUE si la présence adverse a été observée
  // « vraie » au moins une fois. Sinon un canal de présence qui ne se connecte
  // jamais (mauvaise conf Realtime) ferait croire l'adversaire absent et
  // offrirait une victoire à réclamer à tort.
  let presenceSeen = false;
  // Combat-au-journal : a-t-on déjà vu un combat JOURNALISÉ (state.combat ≠ null) ?
  // Sert à `reconcileCombat` pour ne fermer le ref local QUE quand un vrai combat
  // se clôt (résolu/annulé) — et JAMAIS pendant l'assemblage local de l'attaquant
  // ou l'attente de confirmation de DECLARE_ATTACK (où state.combat est encore null).
  let hadJournaledCombat = false;

  function clearGraceTimer(): void {
    if (graceTimer) clearTimeout(graceTimer);
    graceTimer = null;
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = null;
    disconnectCountdown.value = null;
  }

  /** Annule un resync différé en attente (trou comblé / déconnexion). */
  function clearResyncTimer(): void {
    if (resyncTimer) clearTimeout(resyncTimer);
    resyncTimer = null;
    resyncAttempts = 0;
  }
  /** Reprogramme un resync avec backoff exponentiel (400ms→8s), une seule fois. */
  function scheduleResync(): void {
    if (resyncTimer || !online.value) return;
    const delay = Math.min(8000, 400 * 2 ** resyncAttempts);
    resyncAttempts++;
    resyncTimer = setTimeout(() => {
      resyncTimer = null;
      void resyncFrom(lastSeq());
    }, delay);
  }
  /** Au retour de l'onglet au premier plan : rattrape les events manqués. */
  function onVisibility(): void {
    if (document.visibilityState === "visible" && online.value)
      void resyncFrom(lastSeq());
  }

  // ── État du match ────────────────────────────────────────────────────────
  const matchPhase = ref<MatchPhase>("lobby");
  const mode = ref<"1v1" | "2v2">("1v1");
  const eliminatedSeats = ref<Seat[]>([]);
  const players = ref<Partial<Record<Seat, { name: string }>>>({
    A: { name: "Joueur 1" },
    B: { name: "Joueur 2" },
    A1: { name: "Joueur 1 (Équipe 1)" },
    B1: { name: "Joueur 2 (Équipe 2)" },
    A2: { name: "Joueur 3 (Équipe 1)" },
    B2: { name: "Joueur 4 (Équipe 2)" },
  });
  const firstPlayer = ref<Seat>("A");
  const priorityChosenFirst = ref<Seat | null>(null);
  const endTurnPending = ref(false);
  const remotePriorityChoice = ref<{ seat: Seat; choice: "1er" | "2e" } | null>(null);
  /** Siège dont on affiche la vue (joueur actif / joueur en mulligan). */
  const perspective = ref<Seat>("A");
  /** Écran de passation actif (cache le plateau pendant la bascule). */
  const passPending = ref(false);
  const mulliganSeat = ref<Seat | null>(null);
  const mulliganDone = ref<Partial<Record<Seat, boolean>>>({
    A: false,
    B: false,
    A1: false,
    B1: false,
    A2: false,
    B2: false,
  });
  const mulliganCounts = ref<Partial<Record<Seat, number>>>({
    A: 0,
    B: 0,
    A1: 0,
    B1: 0,
    A2: 0,
    B2: 0,
  });
  const winner = ref<Seat | null>(null);
  const continuedMatch = ref(false);
  const isSandbox = ref(false);
  const isSpectator = ref(false);
  const spectatorCount = ref(0);
  const spectatorNames = ref<string[]>([]);

  const teamXp = computed<{ team1: number; team2: number }>(() => {
    let t1 = 0;
    let t2 = 0;
    for (const inst of Object.values(state.value.instances)) {
      if (inst.counters?.xp && inst.counters.xp > 0) {
        if (inst.owner === "A" || inst.owner === "A1" || inst.owner === "A2") {
          t1 += inst.counters.xp;
        } else if (inst.owner === "B" || inst.owner === "B1" || inst.owner === "B2") {
          t2 += inst.counters.xp;
        }
      }
    }
    return { team1: t1, team2: t2 };
  });

  // ── Dérivés moteur ───────────────────────────────────────────────────────
  const state = computed<GameState>(() => {
    let base = deriveState(events.value);
    const ids = Object.keys(revealed.value);
    if (ids.length) {
      // `deriveState` est MÉMOÏSÉ : ne pas muter `base.instances[id]` (corromprait
      // le cache). On copie la map d'instances et on remplace les seules modifiées.
      const instances = { ...base.instances };
      for (const id of ids) {
        const inst = instances[id];
        if (inst && inst.cardId !== revealed.value[id]) {
          instances[id] = { ...inst, cardId: revealed.value[id] };
        }
      }
      base = { ...base, instances };
    }

    // Application optimiste des actions en vol (en mode en ligne uniquement)
    if (online.value && optimisticActions.value.length > 0) {
      for (const action of optimisticActions.value) {
        for (const draft of action.drafts) {
          try {
            base = applyEvent(base, {
              ...draft,
              gameId: gameId.value,
              seq: base.seq + 1,
              parentSeq: base.seq,
              ts: Date.now(),
            } as PersistedEvent);
          } catch {
            // Ignorer si un draft optimiste ne peut être appliqué
          }
        }
      }
    }

    if (priorityChosenFirst.value && base.turn) {
      base = {
        ...base,
        turn: {
          ...base.turn,
          firstPlayer: priorityChosenFirst.value,
          active:
            base.turn.number === 1
              ? priorityChosenFirst.value
              : base.turn.active,
        },
      };
    }

    return base;
  });
  const view = computed<RedactedGameState>(() =>
    redactStateFor(state.value, perspective.value),
  );
  const turn = computed(() => state.value.turn);
  // Libellé de la barre de tour : v1 replie les phases (redressement/pioche/fin
  // restent du ressort de J3 — fenêtre de réaction), mais on reflète les états
  // OBSERVABLES (mulligan, passation, fin) au lieu d'afficher toujours « Principale ».
  const phaseLabel = computed(() => {
    if (matchPhase.value === "mulligan") return "Mulligan";
    if (matchPhase.value === "finished") return "Partie terminée";
    if (passPending.value) return "Passation";
    return PHASE_LABEL[state.value.turn.phase] ?? state.value.turn.phase;
  });

  const opponent = computed<Seat>(() => otherSeat(perspective.value));
  const activeName = computed(() => players.value[turn.value.active]?.name ?? turn.value.active);

  // ── Moteur de règles (R1) ────────────────────────────────────────────────
  const cardStore = useCardStore();
  /** Règles assistées (coûts, légalité, combat) ; off = table 100 % libre. */
  const assist = ref(true);
  /**
   * Automatisation des EFFETS de cartes (file DSL : onArrive/onPlay/onTap/
   * onTurnStart + déclencheurs). Distincte des règles : la v1 « à la
   * Cockatrice » joue RÈGLES ON / effets résolus À LA MAIN (false). Par défaut
   * ON (compat tests + futur mode assisté).
   */
  const assistEffects = ref(true);
  /** TABLE LIBRE : partie EN LIGNE NON assistée = table manuelle « de confiance »
   *  (pool général, effets non couverts joués à la main). On y relâche les gardes
   *  de tour/phase côté client (gestes hors-tour, réactions), en miroir du serveur
   *  (resolveIntent `manual`). En local ou en ligne assisté, les gardes tiennent. */
  const manualTable = computed(() => online.value && !assist.value);
  /** Dernier refus de coup, à afficher en toast. */
  const ruleError = ref<string | null>(null);
  /** Tour où l'attaque du joueur actif a été déclarée (1 attaque/tour, jeu LOCAL). */
  const attackedOnTurn = ref<number | null>(null);
  /**
   * Tour de la dernière attaque du siège (règle 1 attaque/tour, 603). En ligne
   * c'est le journal qui fait foi (`state.lastAttackTurn`, posé par le serveur à
   * la résolution) ; en local on suit le ref `attackedOnTurn`.
   */
  function attackedThisTurn(seat: Seat): number | null {
    return online.value
      ? (state.value.lastAttackTurn?.[seat] ?? null)
      : attackedOnTurn.value;
  }

  const cardIndex = computed(() => {
    const m = new Map<string, Card>();
    for (const c of cardStore.cards) m.set(c.id, c);
    return m;
  });
  function getCard(cardId: string | null): Card | null {
    if (!cardId) return null;
    const found = cardIndex.value.get(cardId);
    if (found) return found;
    for (const card of instanceCardMap.values()) {
      if (String(card.id) === String(cardId)) return card;
    }
    return getTokenCard(cardId);
  }
  function rulesCtx(): RulesCtx {
    const st = state.value;
    const c = combat.value;
    const effectiveState: GameState = {
      ...st,
      mode: mode.value,
      eliminatedSeats: eliminatedSeats.value,
      teamXp: teamXp.value,
      ...(st.combat || !c || c.step === "attackers" || !c.target
        ? {}
        : {
            combat: {
              attackerSeat: st.turn.active,
              step: c.step === "blockers" ? "blockers" : "resolve",
              target: c.target,
              attackers: c.attackers,
              blocks: c.blocks,
              strikes: c.strikes,
              ripostes: c.ripostes,
              reactingSeat: c.reactingSeat,
            },
          }),
    };
    return {
      state: effectiveState,
      getCard,
    };
  }
  function rejectMove(reason: string): false {
    ruleError.value = reason;
    return false;
  }
  function clearRuleError(): void {
    ruleError.value = null;
  }

  /** Posture de combat courante (805.1) : bloqueurs déclarés, s'il y en a. */
  function currentStance(): ForceStance | undefined {
    const c = combat.value;
    if (!c) return undefined;
    const blockers = Object.keys(c.blocks).filter((b) =>
      c.attackers.includes(c.blocks[b]),
    );
    return blockers.length ? { blockers } : undefined;
  }

  /**
   * Fin de partie automatique d'après l'état (PV ≤ 0 / Niveau 3, 103.2).
   * S'applique MÊME en mode libre : la mort à 0 PV est fondamentale.
   * Égalité 103.3 : double 0 PV simultané → les deux Héros restent à 1 PV.
   */
  function checkVictory(): void {
    if (matchPhase.value !== "playing") return;
    // EN LIGNE : la victoire est LECTURE SEULE (deriveOnlineOutcome dérive l'issue
    // du journal partagé ; le serveur applique les destructions d'état / le
    // sauvetage d'égalité / l'auto-victoire). checkVictory ne doit RIEN dispatcher
    // ici — sinon il émettrait des drafts MOVE/INC_COUNTER refusés par l'autorité
    // (P4) et désynchroniserait. Garde-fou défensif (les appelants gardent déjà).
    if (online.value) return;
    // 1414 / 3019 — destructions d'état en point fixe (≤ 32 passes) AVANT
    // l'égalité et la victoire : Allié à Force effective 0 ou Dommages
    // létaux (la perte d'une aura peut tuer en cascade). Mode assisté
    // seulement : la table libre reste entièrement manuelle.
    if (assist.value) {
      for (let i = 0; i < 32; i++) {
        const sbd = stateBasedDestroyEvents(rulesCtx(), currentStance());
        if (!sbd.destroyed.length) break;
        // 804.7 — bus : « Quand [self] est détruit ». On collecte les frames AVANT
        // de défausser (l'instance détruite est encore lisible : controller /
        // cardName), puis on enfile APRÈS la destruction. `destroyed` n'est émis
        // que pour une DESTRUCTION (→ Défausse), jamais un bannissement/recyclage.
        const ctx = rulesCtx();
        const events: RuleEvent[] = sbd.destroyed.flatMap((id) => {
          const inst = ctx.state.instances[id];
          return inst
            ? [
                {
                  kind: "destroyed",
                  instanceId: id,
                  controller: inst.controller,
                },
              ]
            : [];
        });
        dispatch(...sbd.events, ...sbd.log.map((l) => say("system", l)));
        if (assistEffects.value && events.length)
          engine.enqueueTriggered(collectTriggeredEffects(ctx, events));
      }
      // 410.7 — Havre-Sac à 0 Résistance : banni, intérieur expulsé/détruit.
      const hsb = havreSacBanishEvents(rulesCtx());
      if (hsb.events.length)
        dispatch(...hsb.events, ...hsb.log.map((l) => say("system", l)));
    }
    const rescue = equalityRescueEvents(rulesCtx());
    if (rescue.length) {
      dispatch(
        ...rescue,
        say(
          "system",
          "Égalité (103.3) : les deux Héros restent en jeu avec 1 PV.",
        ),
      );
      return;
    }
    if (continuedMatch.value) return;

    // En 2v2 : Gestion de l'élimination des joueurs dont le Héros tombe à 0 PV
    if (mode.value === "2v2") {
      const all2v2Seats: Seat[] = ["A1", "B1", "A2", "B2"];
      for (const s of all2v2Seats) {
        if (!eliminatedSeats.value.includes(s)) {
          const hero = heroOf(s);
          if (hero && (hero.counters.hp ?? 1) <= 0) {
            eliminatedSeats.value.push(s);
            dispatch(say(s, `${players.value[s]?.name ?? s} a perdu tous ses PV et est éliminé !`));
            const removeDrafts: DraftEvent[] = [];
            for (const inst of Object.values(state.value.instances)) {
              if (inst.owner === s) {
                removeDrafts.push(
                  move(s, {
                    instanceId: inst.instanceId,
                    from: inst.location,
                    to: { zone: "exil", owner: s },
                    position: { at: "any" },
                    visibility: { faceDown: true, visibleTo: "none" },
                    preservesIdentity: false,
                  }),
                );
              }
            }
            if (removeDrafts.length > 0) dispatch(...removeDrafts);
          }
        }
      }
    }

    const w = victoryFromState(rulesCtx());
    if (w) {
      winner.value = w;
      matchPhase.value = "finished";
    }
  }

  const EMPTY_BOARD: PlayerBoard = {
    seat: "A",
    pioche: [],
    main: [],
    havreSac: [],
    defausse: [],
    reserve: [],
    exil: [],
    limbo: [],
  };

  function boardOf(seat: Seat): PlayerBoard {
    return state.value.seats[seat] ?? EMPTY_BOARD;
  }

  function playerName(seat: Seat): string {
    return players.value[seat]?.name ?? seat;
  }

  function heroOf(seat: Seat) {
    const s = state.value.seats[seat];
    const id = s?.heroInstanceId;
    return id ? (state.value.instances[id] ?? null) : null;
  }
  /** PA effectifs = compteur + modificateurs temporaires (paMod, fin de tour). */
  function paOf(seat: Seat): number {
    const hero = heroOf(seat);
    const base = hero?.counters.pa ?? 6;
    const mod = hero?.counters.tokens?.paMod ?? 0;
    return Math.max(0, base + mod);
  }

  // ── Journal lisible ──────────────────────────────────────────────────────
  /** Noms français des zones (journal). */
  const ZONE_FR: Record<string, string> = {
    main: "Main",
    monde: "Monde",
    havreSac: "Havre-Sac",
    defausse: "Défausse",
    pioche: "Pioche",
    exil: "Exil",
    fileAttente: "File d'Attente",
    reserve: "Réserve",
  };
  /** Nom de la carte d'une instance — pour les événements PUBLICS uniquement
   * (jamais sur une carte cachée : pioche, main). Null si inconnue (jeton
   * disparu, données absentes) → l'appelant retombe sur « une carte ». */
  function publicCardName(instanceId: unknown): string | null {
    const inst = state.value.instances[String(instanceId)];
    return getCard(inst?.cardId ?? null)?.name ?? null;
  }
  function describe(ev: PersistedEvent): string {
    const p = ev.payload as Record<string, unknown>;
    switch (ev.type) {
      case "GAME_STARTED":
        return "La partie commence.";
      case "SHUFFLE":
        return "mélange sa Pioche.";
      case "LOOK":
        return "cherche dans sa Pioche.";
      case "REVEAL":
        return "révèle des cartes.";
      case "MOVE": {
        const from = (p.from as ZoneRef)?.zone;
        const to = (p.to as ZoneRef)?.zone;
        // Nommer la carte UNIQUEMENT quand l'événement la rend PUBLIQUE
        // (visibleTo:"all", face visible) — jamais une pioche ni un retour
        // face cachée : le journal est partagé (hot-seat / en ligne).
        const vis = p.visibility as
          | { faceDown?: boolean; visibleTo?: unknown }
          | undefined;
        const isPublic = !!vis && !vis.faceDown && vis.visibleTo === "all";
        const nm = (isPublic ? publicCardName(p.instanceId) : null) ?? null;
        const le = nm ?? "une carte";
        if (from === "pioche" && to === "main") return "pioche une carte.";
        if (from === "main" && to === "monde") return `joue ${le}.`;
        if (from === "main" && to === "havreSac")
          return `joue ${le} dans son Havre-Sac.`;
        // Monde ↔ Havre-Sac : les verbes de l'UI (« Sortir » / « Rentrer »).
        if (from === "monde" && to === "havreSac")
          return `rentre ${le} dans son Havre-Sac.`;
        if (from === "havreSac" && to === "monde")
          return `sort ${le} dans le Monde.`;
        if (to === "monde" || to === "havreSac") return `met ${le} en jeu.`;
        if (to === "defausse") return `défausse ${le}.`;
        if (to === "pioche") return "renvoie une carte dans la Pioche.";
        if (to === "exil") return `bannit ${le}.`;
        return `déplace une carte (${ZONE_FR[from] ?? from} → ${ZONE_FR[to] ?? to}).`;
      }
      case "SET_ORIENTATION": {
        // La carte est EN JEU (publique) : la nommer rend le journal lisible
        // (« incline Piou Rouge » plutôt que « incline une carte »).
        const nm = publicCardName(p.instanceId) ?? "une carte";
        return (p.orientation as string) === "tapped"
          ? `incline ${nm}.`
          : `redresse ${nm}.`;
      }
      case "SET_COUNTER":
      case "INC_COUNTER":
        return `ajuste « ${String(p.counter)} ».`;
      case "SET_PHASE":
        return `entame le tour ${String(p.number ?? "")}.`;
      case "UNDONE":
        return "annule un coup.";
      default:
        return ev.type;
    }
  }
  /** Événements techniques invisibles dans le journal. */
  function isInternalEvent(e: PersistedEvent): boolean {
    if (e.type !== "SET_COUNTER" && e.type !== "INC_COUNTER") return false;
    const counter = (e.payload as { counter?: string }).counter ?? "";
    // Comptabilité INTERNE du moteur (marqueurs de récence, verrous par tour,
    // jetons de bonus consommé) : posée à CHAQUE jeu/entrée/déclaration — du
    // bruit pur pour le joueur (« ajuste « recentPlayAllie » » ×5 par carte).
    // Les événements PARLANTS (buffs, Dommages, XP…) ont leurs propres lignes
    // say() ; les ajustements MANUELS des joueurs (PV/compteurs via +/-)
    // portent d'autres noms et restent visibles.
    return (
      counter === "arrivedTurn" ||
      counter === "justAppeared" ||
      counter === "justAppearedFromDefausse" ||
      counter === "justInclined" ||
      counter === "recentQuestParch" ||
      counter === "sacBonusUsed" ||
      counter.startsWith("recentPlay") ||
      counter.startsWith("oncePlayed_") ||
      counter.startsWith("powerUses")
    );
  }
  const log = computed<LogLine[]>(() =>
    events.value
      .filter((e) => !isInternalEvent(e))
      .map((e) =>
        e.type === "SAID"
          ? {
              seq: e.seq,
              actor: e.actor,
              text: String((e.payload as { text?: string }).text ?? ""),
            }
          : {
              seq: e.seq,
              actor: e.actor,
              text: `${labelOf(e.actor)} ${describe(e)}`,
            },
      ),
  );
  function labelOf(actor: Seat | "system"): string {
    return actor === "system" ? "Table" : (players.value[actor]?.name ?? String(actor));
  }

  // ── Dispatch bas niveau (local : on est l'autorité) ──────────────────────
  function dispatch(...drafts: DraftEvent[]): void {
    if (!drafts.length) return;
    // En ligne : on applique optimiquement pour un ressenti immédiat (0 ms),
    // puis on soumet au serveur sur submitChain.
    if (online.value && onlineTransport) {
      const actionId = `opt_disp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      optimisticActions.value = [
        ...optimisticActions.value,
        { id: actionId, drafts, ts: Date.now() },
      ];
      const t = onlineTransport;
      const id = gameId.value;
      for (const d of drafts) {
        submitChain = submitChain
          .then(async () => {
            try {
              await t.submit(id, d);
            } catch (e) {
              const msg = (e as Error)?.message ?? String(e);
              if (msg.includes("OUT_OF_ORDER")) {
                pulling = false;
                await resyncFrom(lastSeq());
                await t.submit(id, d);
                return;
              }
              throw e;
            }
          })
          .catch((e) => {
            ruleError.value = `Réseau : ${(e as Error)?.message ?? String(e)}`;
            pulling = false;
            void resyncFrom(lastSeq());
          })
          .finally(() => {
            optimisticActions.value = optimisticActions.value.filter(
              (a) => a.id !== actionId,
            );
          });
      }
      return;
    }
    events.value = [
      ...events.value,
      ...sequence(drafts, gameId.value, state.value.seq + 1),
    ];
  }

  /**
   * Soumet une INTENTION au serveur (autorité). Sérialisé sur `submitChain` ;
   * un refus revient en français → `ruleError`. Renvoie `true` si soumis
   * (l'appelant s'arrête là), `false` hors-ligne / sans transport d'intentions.
   * Sans garde de combat → utilisé aussi par les intentions de COMBAT (P3).
   */
  function pushIntent(intent: GameIntent): boolean {
    if (!online.value || !onlineTransport?.submitIntent) return false;
    ruleError.value = null;

    let actionId: string | null = null;
    try {
      const seat = (mySeat.value ?? perspective.value) as Seat;
      const res = resolveIntent(state.value, getCard, intent, seat, {
        manual: manualTable.value,
      });
      if (!("error" in res) && res.events && res.events.length > 0) {
        actionId = `opt_intent_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        optimisticActions.value = [
          ...optimisticActions.value,
          { id: actionId, drafts: res.events, ts: Date.now() },
        ];
      }
    } catch {
      // Si la résolution locale échoue, la soumission serveur tranchera
    }

    const t = onlineTransport;
    const id = gameId.value;
    submitChain = submitChain
      .then(() => t.submitIntent!(id, intent))
      .catch(async (e) => {
        const msg = (e as Error)?.message ?? String(e);
        // CONFLIT D'ORDRE (OUT_OF_ORDER) : notre journal était en retard — un
        // event est arrivé entre-temps. L'intention n'a PAS été appliquée
        // (append refusé) → resynchroniser PUIS rejouer UNE fois le même geste
        // (sans risque de double-application). Tout autre échec : resync +
        // erreur affichée (le joueur rejoue s'il y tient).
        if (msg.includes("OUT_OF_ORDER")) {
          try {
            pulling = false; // Réinitialise l'état de tirage si bloqué
            await resyncFrom(lastSeq());
            await t.submitIntent!(id, intent);
            return;
          } catch (e2) {
            const m2 = (e2 as Error)?.message ?? String(e2);
            ruleError.value = m2.includes("OUT_OF_ORDER")
              ? "Action resynchronisée suite à une action simultanée."
              : m2;
            pulling = false;
            void resyncFrom(lastSeq());
            return;
          }
        }
        if (intent.kind === "END_TURN" && msg.includes("Ce n'est pas votre tour.")) {
          // Le tour a déjà avancé sur le serveur (ex: double-clic ou requête concurrente résolue).
          // Ne pas afficher d'erreur déroutante au joueur, resynchroniser immédiatement l'état.
          endTurnPending.value = false;
          void resyncFrom(lastSeq());
          return;
        }
        ruleError.value = msg;
        // Le refus peut être un échec partiel : on resynchronise sur l'état
        // autoritaire plutôt que de rester divergent.
        void resyncFrom(lastSeq());
      })
      .finally(() => {
        if (intent.kind === "END_TURN") {
          endTurnPending.value = false;
        }
        if (actionId) {
          optimisticActions.value = optimisticActions.value.filter(
            (a) => a.id !== actionId,
          );
        }
      });
    return true;
  }

  /**
   * Route une action de JEU (non-combat) en ligne via une intention (P2). Comme
   * `pushIntent` mais NE soumet PAS pendant un combat : les manipulations de
   * plateau hors-combat passent par là ; le combat a ses propres intentions
   * (DECLARE_ATTACK/BLOCK/RESOLVE) soumises via `pushIntent`.
   */
  function tryIntent(intent: GameIntent): boolean {
    if (combat.value) return false;
    return pushIntent(intent);
  }

  function lastSeq(): number {
    return events.value.length ? events.value[events.value.length - 1].seq : 0;
  }

  /**
   * Issue du match EN LIGNE, dérivée du flux PARTAGÉ (donc identique sur les deux
   * clients + reconstruite à la reconnexion). Tant que la partie n'est pas finie,
   * la phase suit le journal (deriveMatchPhase) ; puis la mort d'un Héros
   * (PV ≤ 0 / Niveau 3, 103.2) bascule en « finished ».
   *
   * Lecture SEULE : contrairement au checkVictory local (assisté), on ne dispatch
   * RIEN — destructions d'état (1414/3019) et sauvetage d'égalité (103.3) restent
   * manuels en ligne (« façon Cockatrice »), et auto-soumettre ferait soumettre
   * les MÊMES events par les deux clients. On déduit donc le vainqueur du seul
   * état partagé : pas de fausse fin tant que les PV ne sont pas tombés à 0.
   *
   * « finished » est TERMINAL : une fois atteint (victoire OU abandon, cf.
   * `concede`) on ne re-dérive plus, pour ne pas « dé-finir » la partie sur un
   * echo ultérieur (un SAID, etc. ramènerait sinon deriveMatchPhase à « playing »).
   */
  function deriveOnlineOutcome(): void {
    // Premier joueur = tirage serveur (coin flip dans join_game), porté par
    // l'état initial GAME_STARTED. On le synchronise sur le ref, sinon il reste
    // à "A" en ligne et fausse la règle « 1re activation au tour 2 ».
    const started = events.value.find((e) => e.type === "GAME_STARTED");
    if (started) {
      const t = (
        started.payload as {
          state?: { turn?: { active?: Seat; firstPlayer?: Seat } };
        }
      ).state?.turn;
      const fp = priorityChosenFirst.value ?? t?.firstPlayer ?? t?.active;
      if (fp) {
        firstPlayer.value = fp;
        if (online.value && !priorityChosenFirst.value) {
          priorityChosenFirst.value = fp;
        }
      }
      if (priorityChosenFirst.value && state.value?.turn) {
        state.value.turn.firstPlayer = priorityChosenFirst.value;
        if (state.value.turn.number === 1 && state.value.turn.phase === "principale") {
          state.value.turn.active = priorityChosenFirst.value;
        }
      }
    }
    if (continuedMatch.value) {
      matchPhase.value = "playing";
      return;
    }
    if (matchPhase.value === "finished") return;
    // Fin AUTORITATIVE serveur : un GAME_OVER (concession/déconnexion/défaite,
    // émis par submit_event) prime sur la dérivation d'état. Il porte le
    // vainqueur (« draw » → match nul, on ne désigne personne) et fige la
    // partie sur les DEUX clients, y compris à la reconnexion.
    const over = events.value.find((e) => e.type === "GAME_OVER");
    if (over) {
      matchPhase.value = "finished";
      const w = (over.payload as GameOverPayload).winner;
      if (w !== "draw") winner.value = w;
      // Partie finie → la fenêtre de réclamation de victoire n'a plus lieu d'être
      // (évite qu'un minuteur de grâce armé déclenche un canClaimVictory tardif).
      clearGraceTimer();
      canClaimVictory.value = false;
      return;
    }
    matchPhase.value = deriveMatchPhase(events.value);
    if (matchPhase.value !== "playing") return;
    const w = victoryFromState(rulesCtx());
    if (w) {
      winner.value = w;
      matchPhase.value = "finished";
      clearGraceTimer();
      canClaimVictory.value = false;
    }
  }

  /** Applique un event diffusé/pullé : contigu par seq, hors-ordre mis en tampon. */
  function applyServerEvent(ev: RedactedEvent): void {
    if (ev.reveals) revealed.value = { ...revealed.value, ...ev.reveals }; // monotone
    if (ev.seq <= lastSeq()) return; // doublon / déjà appliqué
    pending.set(ev.seq, ev);
    let next = lastSeq() + 1;
    const toAppend: RedactedEvent[] = [];
    while (pending.has(next)) {
      toAppend.push(pending.get(next)!);
      pending.delete(next);
      next++;
    }
    if (toAppend.length) {
      // Réconcilier les actions optimistes avec les événements officiels du serveur
      if (online.value && optimisticActions.value.length > 0) {
        let acts = [...optimisticActions.value];
        for (const ev of toAppend) {
          const actIdx = acts.findIndex((a) =>
            a.drafts.some((d) => matchesOptimisticDraft(d, ev)),
          );
          if (actIdx !== -1) {
            const act = acts[actIdx];
            const dIdx = act.drafts.findIndex((d) =>
              matchesOptimisticDraft(d, ev),
            );
            const newDrafts = [...act.drafts];
            newDrafts.splice(dIdx, 1);
            if (newDrafts.length === 0) {
              acts = acts.filter((_, i) => i !== actIdx);
            } else {
              acts[actIdx] = { ...act, drafts: newDrafts };
            }
          }
        }
        optimisticActions.value = acts;
      }
      events.value = [...events.value, ...toAppend];
      for (const e of toAppend) {
        if (e.type === "GAME_STARTED") {
          const p = e.payload as { state?: { turn?: { firstPlayer?: Seat; active?: Seat } } };
          const fp = p?.state?.turn?.firstPlayer;
          if (fp) {
            firstPlayer.value = fp;
            priorityChosenFirst.value = fp;
          }
        } else if (e.type === "MULLIGAN_DONE") {
          const seat = (e.payload as { seat: Seat })?.seat;
          if (seat) {
            mulliganDone.value = { ...mulliganDone.value, [seat]: true };
          }
        } else if (
          e.type === "SHUFFLE" &&
          (e.payload as { zone?: { zone?: string } })?.zone?.zone === "pioche" &&
          (e.actor === "A" ||
            e.actor === "B" ||
            e.actor === "A1" ||
            e.actor === "B1" ||
            e.actor === "A2" ||
            e.actor === "B2")
        ) {
          const s = e.actor as Seat;
          const current = mulliganCounts.value[s] ?? 0;
          mulliganCounts.value = { ...mulliganCounts.value, [s]: current + 1 };
        } else if (e.type === "SET_PHASE") {
          endTurnPending.value = false;
          const p = e.payload as { firstPlayer?: Seat; active?: Seat };
          if (p?.firstPlayer) {
            firstPlayer.value = p.firstPlayer;
            priorityChosenFirst.value = p.firstPlayer;
          }
        } else if (e.type === "SAID") {
          const p = e.payload as SaidPayload;
          if (p?.kind === "activate_effect") {
            const currentSeat = (online.value ? mySeat.value : perspective.value) as Seat;
            if (e.actor !== currentSeat || !activeActivationBanner.value) {
              triggerActivationBanner({
                actor: e.actor as Seat,
                cardId: p.cardId ?? "",
                cardName: p.cardName ?? "",
                effectText: p.effectText,
                instanceId: p.instanceId,
              });
            }
          }
        }
      }
    }
    // En ligne, phase ET fin de partie suivent le journal (main de départ →
    // mulligan → jeu → fin) : les deux clients les dérivent du même flux.
    if (online.value) {
      if (state.value.turn && state.value.turn.active !== mySeat.value) {
        endTurnPending.value = false;
      }
      deriveOnlineOutcome();
      reconcileCombat();
      if (
        matchPhase.value === "playing" &&
        mySeat.value &&
        Array.isArray(state.value.seats?.[mySeat.value]?.main) &&
        state.value.seats[mySeat.value]!.main.length > paOf(mySeat.value)
      ) {
        engine.enforceHandLimit(mySeat.value);
      }
    }
    if (pending.size && !pulling) void resyncFrom(lastSeq()); // trou → combler
  }

  /**
   * Combat-au-journal (P3) : aligne le ref de combat LOCAL sur `state.combat`
   * diffusé. Chaque siège conserve ses sélections EN COURS d'assemblage (curseurs
   * UI), et prend du serveur ce que l'AUTRE joueur contrôle : l'attaquant reçoit
   * les blocages/ripostes (du défenseur), le défenseur reçoit attaquants/cible.
   * Combat clos côté serveur (`null`) → on ferme le ref local.
   */
  function reconcileCombat(): void {
    if (!online.value) return;
    const sc = state.value.combat ?? null;
    if (!sc) {
      // On ne ferme le ref local QUE si un combat avait été JOURNALISÉ (donc
      // résolu/annulé côté serveur). Pendant l'assemblage local de l'attaquant OU
      // l'attente de confirmation de DECLARE_ATTACK (state.combat encore null), on
      // préserve la sélection : un echo sans rapport (SAID/présence) ou une course
      // ne doit pas l'effacer (sinon perte de la déclaration en cours).
      if (hadJournaledCombat) {
        combat.value = null;
        hadJournaledCombat = false;
      }
      return;
    }
    hadJournaledCombat = true;
    const me = mySeat.value;
    const local = combat.value;
    if (!local) {
      // Combat ouvert pour ce client (typiquement le défenseur) : pose la base.
      combat.value = {
        step: "blockers",
        target: sc.target,
        attackers: [...sc.attackers],
        blocks: { ...sc.blocks },
        strikes: { ...(sc.strikes ?? {}) },
        strikeFor: null,
        geantAssign: {},
        geantFor: null,
        geantConfirmed: [],
        ripostes: { ...(sc.ripostes ?? {}) },
        riposteFrom: null,
        riposteCandidates: [],
        pendingBlocker: null,
        reactingSeat: sc.reactingSeat,
      };
      return;
    }
    if (me === sc.attackerSeat) {
      // Attaquant : autorité serveur sur blocages/ripostes (choix du défenseur).
      // `pendingBlocker` (curseur du défenseur) n'a aucun sens ici → réinitialisé.
      combat.value = {
        ...local,
        blocks: { ...sc.blocks },
        ripostes: { ...(sc.ripostes ?? {}) },
        pendingBlocker: null,
      };
    } else {
      // Défenseur : autorité serveur sur attaquants/cible (choix de l'attaquant).
      // On ne réinitialise `pendingBlocker` que si l'ensemble des attaquants a
      // RÉELLEMENT changé (curseur devenu caduc) — sinon on préserve l'assemblage
      // en cours du défenseur (un echo sans rapport ne doit pas le vider).
      const attackersChanged =
        local.attackers.length !== sc.attackers.length ||
        local.attackers.some((a, i) => a !== sc.attackers[i]);
      combat.value = {
        ...local,
        target: sc.target,
        attackers: [...sc.attackers],
        reactingSeat: sc.reactingSeat,
        pendingBlocker: attackersChanged ? null : local.pendingBlocker,
      };
    }
  }

  /** Retire le journal redacté depuis `sinceSeq` et l'applique (combler trous / connexion). */
  async function resyncFrom(sinceSeq: number): Promise<void> {
    if (!onlineTransport?.pull || pulling) return;
    pulling = true;
    try {
      const evs = await onlineTransport.pull(gameId.value, sinceSeq);
      for (const e of evs) applyServerEvent(e);
    } catch (e) {
      // Rattrapage BEST-EFFORT : un échec n'est pas fatal et ne doit PAS alarmer
      // l'utilisateur. Cas normal côté joueur qui rejoint : le pull de connexion
      // part AVANT que join_game l'enregistre dans game_players → 403 « pas encore
      // joueur ». La diffusion temps réel + les re-pulls sur trou couvrent. On
      // loggue sans toucher `ruleError` (réservé aux refus de coup réels).
      console.warn("[resync] pull échoué (non bloquant) :", e);
    } finally {
      pulling = false;
      // Trou non comblé (pull échoué/partiel) → on REPROGRAMME (backoff) au lieu
      // d'attendre un hypothétique prochain broadcast. Comblé → on réinitialise.
      if (pending.size > 0) scheduleResync();
      else clearResyncTimer();
    }
  }

  /**
   * Connecte la table à une partie en ligne, au siège `seat`. CADRE (spec
   * 2026-07-17) : le 1v1 online est TOUJOURS la table manuelle encadrée —
   * structure de tour + combat serveur + anti-triche imposés par le serveur,
   * tout le reste (coûts, conditions, effets, compteurs) à la main. Le mode
   * 100 % assisté reste réservé au solo/tutoriel/vs bot. `assistEffects` reste
   * OFF en ligne (automatisation séparée, risque de double-soumission).
   */
  function connectOnline(
    id: string,
    seat: Seat,
    transport: OnlineTransport,
    myDeck?: Deck | null,
    myName?: string,
    initialFirstPlayer?: Seat,
  ): void {
    disconnectOnline();
    online.value = true;
    assist.value = false; // CADRE : jamais de règles assistées en ligne
    gameId.value = id;
    mySeat.value = seat;
    perspective.value = seat;
    if (initialFirstPlayer) {
      firstPlayer.value = initialFirstPlayer;
      priorityChosenFirst.value = initialFirstPlayer;
    }
    if (seat === "A1" || seat === "A2" || seat === "B1" || seat === "B2") {
      mode.value = "2v2";
      if (!players.value.A1) {
        players.value = {
          ...players.value,
          A1: { name: "Joueur 1 (Équipe 1)" },
          B1: { name: "Joueur 2 (Équipe 2)" },
          A2: { name: "Joueur 3 (Équipe 1)" },
          B2: { name: "Joueur 4 (Équipe 2)" },
        };
      }
    } else {
      mode.value = "1v1";
    }
    if (myName) {
      players.value = { ...players.value, [seat]: { name: myName } };
    }
    if (myDeck) {
      activeDecks.value[seat] = myDeck;
    }
    events.value = [];
    revealed.value = {};
    optimisticActions.value = [];
    mulliganCounts.value = { A: 0, B: 0 };
    mulliganDone.value = { A: false, B: false, A1: false, B1: false, A2: false, B2: false };
    // Dérivée du journal (vide ici → "lobby") ; le pull de connexion la fera
    // évoluer vers mulligan/playing via applyServerEvent.
    matchPhase.value = deriveMatchPhase(events.value);
    onlineTransport = transport;
    submitChain = Promise.resolve();
    pending.clear();
    pulling = false;
    clearResyncTimer();
    document.addEventListener("visibilitychange", onVisibility);
    ruleError.value = null; // repartir sans message d'erreur résiduel
    // Présence : on repart d'un adversaire supposé présent, grâce désarmée.
    clearGraceTimer();
    opponentPresent.value = true;
    canClaimVictory.value = false;
    presenceSeen = false;
    hadJournaledCombat = false;
    combat.value = null;
    remotePriorityChoice.value = null;
    priorityChosenFirst.value = null;
    onlineUnsub = transport.subscribe(
      id,
      seat,
      applyServerEvent,
      onOpponentPresence,
      (targetId) => {
        opponentTargetedCardId.value = targetId;
      },
      (remoteSeat, remoteName) => {
        if (remoteName) {
          players.value = {
            ...players.value,
            [remoteSeat]: { name: remoteName },
          };
        }
      },
      (remoteSeat, choice) => {
        remotePriorityChoice.value = { seat: remoteSeat, choice };
      },
      (count, names) => {
        spectatorCount.value = count;
        spectatorNames.value = names ?? [];
      },
    );
    void resyncFrom(0); // rattrape tout event émis avant que l'abonnement soit vivant
  }

  let spectatorPollTimer: ReturnType<typeof setInterval> | null = null;
  watch(
    [online, isSpectator],
    ([isOn, isSpec]) => {
      if (spectatorPollTimer) {
        clearInterval(spectatorPollTimer);
        spectatorPollTimer = null;
      }
      if (isOn && isSpec) {
        spectatorPollTimer = setInterval(() => {
          if (!online.value || !isSpectator.value) return;
          const last = events.value[events.value.length - 1] as
            | { seq?: number }
            | undefined;
          void resyncFrom(last?.seq ?? 0);
        }, 350);
      }
    },
    { immediate: true },
  );

  const opponentTargetedCardId = ref<string | null>(null);

  function setTargetedCard(instanceId: string | null): void {
    if (online.value && gameId.value && mySeat.value) {
      import("@/services/gameClient").then(({ broadcastTargetCard }) => {
        if (gameId.value && mySeat.value) {
          broadcastTargetCard(gameId.value, mySeat.value, instanceId);
        }
      });
    }
  }

  function disconnectOnline(): void {
    if (spectatorPollTimer) {
      clearInterval(spectatorPollTimer);
      spectatorPollTimer = null;
    }
    onlineUnsub?.();
    onlineUnsub = null;
    onlineTransport = null;
    online.value = false;
    assist.value = true;
    events.value = [];
    optimisticActions.value = [];
    mulliganCounts.value = { A: 0, B: 0 };
    mulliganDone.value = { A: false, B: false, A1: false, B1: false, A2: false, B2: false };
    pending.clear();
    pulling = false;
    clearResyncTimer();
    isSpectator.value = false;
    spectatorCount.value = 0;
    spectatorNames.value = [];
    document.removeEventListener("visibilitychange", onVisibility);
    revealed.value = {};
    gameId.value = "local";
    matchPhase.value = "lobby";
    mode.value = "1v1";
    perspective.value = "A";
    mySeat.value = "A";
    continuedMatch.value = false;
    activeDecks.value = { A: null, B: null };
    instanceCardMap.clear();
    dismissActivationBanner();
    activatedCardInstanceId.value = null;
    // Présence/grâce : minuteur coupé (test-safe) + état réinitialisé.
    clearGraceTimer();
    opponentPresent.value = true;
    canClaimVictory.value = false;
    presenceSeen = false;
    hadJournaledCombat = false;
    combat.value = null;
  }

  const instanceCardMap = new Map<string, Card>();
  const activeDecks = ref<Partial<Record<Seat, Deck | null>>>({
    A: null,
    B: null,
  });

  function populateInstanceCardMap(
    deckA: Deck | null,
    deckB: Deck | null,
    currentState: GameState | null,
    deckA2: Deck | null = null,
    deckB2: Deck | null = null,
  ): void {
    if (!currentState) return;
    const processSeat = (seat: Seat, deck: Deck | null) => {
      if (!deck || !currentState?.seats?.[seat]) return;
      const board = currentState.seats[seat]!;

      if (board.heroInstanceId && deck.hero) {
        instanceCardMap.set(board.heroInstanceId, deck.hero);
      }
      if (board.havreSacInstanceId && deck.havreSac) {
        instanceCardMap.set(board.havreSacInstanceId, deck.havreSac);
      }

      const deckCardList: Card[] = [];
      for (const dc of deck.cards ?? []) {
        if (!dc?.card) continue;
        for (let q = 0; q < dc.quantity; q++) {
          deckCardList.push(dc.card);
        }
      }

      for (const instId of Object.keys(currentState.instances)) {
        const inst = currentState.instances[instId];
        if (inst && inst.owner === seat) {
          if (inst.cardId) {
            const foundCard =
              deckCardList.find(
                (c) =>
                  String(c.id) === String(inst.cardId) ||
                  String((c as any).code) === String(inst.cardId),
              ) ??
              cardStore.cards.find(
                (c) =>
                  String(c.id) === String(inst.cardId) ||
                  String((c as any).code) === String(inst.cardId),
              );
            if (foundCard) {
              instanceCardMap.set(instId, foundCard);
            }
          }
        }
      }

      const seatInstances = Object.values(currentState.instances).filter(
        (inst) =>
          inst.owner === seat &&
          inst.instanceId !== board.heroInstanceId &&
          inst.instanceId !== board.havreSacInstanceId,
      );

      let deckIdx = 0;
      for (const inst of seatInstances) {
        if (
          !instanceCardMap.has(inst.instanceId) &&
          deckIdx < deckCardList.length
        ) {
          instanceCardMap.set(inst.instanceId, deckCardList[deckIdx]);
          deckIdx++;
        }
      }
    };

    if (deckA) processSeat("A", deckA);
    if (deckB) processSeat("B", deckB);
    if (deckA) processSeat("A1", deckA);
    if (deckB) processSeat("B1", deckB);
    if (deckA2) processSeat("A2", deckA2);
    if (deckB2) processSeat("B2", deckB2);
  }

  function resolveInstanceCard(
    instanceId: string | null | undefined,
  ): Card | null {
    if (!instanceId) return null;
    if (instanceCardMap.has(instanceId)) {
      return instanceCardMap.get(instanceId)!;
    }
    if ((activeDecks.value.A || activeDecks.value.B) && state.value) {
      populateInstanceCardMap(
        activeDecks.value.A ?? null,
        activeDecks.value.B ?? null,
        state.value,
      );
      if (instanceCardMap.has(instanceId)) {
        return instanceCardMap.get(instanceId)!;
      }
    }
    const inst = state.value?.instances?.[instanceId];
    const cardId = inst?.cardId ?? (isTokenCardId(instanceId) ? instanceId : null);
    if (cardId) {
      const found = cardStore.cards.find(
        (c) =>
          String(c.id) === String(cardId) ||
          String((c as any).code) === String(cardId),
      );
      if (found) return found;
      return getTokenCard(cardId);
    }
    return isTokenCardId(instanceId) ? getTokenCard(instanceId) : null;
  }

  // ── Cycle de match ───────────────────────────────────────────────────────
  function initEngine(deckA: Deck, deckB: Deck, first: Seat): void {
    gameId.value = "local";
    winner.value = null;
    instanceCardMap.clear();
    revealed.value = {};
    activeDecks.value = { A: deckA, B: deckB };

    const { events: evs, state: initialState } = createGame(
      "local",
      { A: deckA, B: deckB },
      { firstPlayer: first, seedA: rndSeed(), seedB: rndSeed() },
    );
    events.value = evs;
    optimisticActions.value = [];
    populateInstanceCardMap(deckA, deckB, initialState);
  }

  /** Démarre une partie complète (lobby → mulligan). Premier joueur = pile/face. */
  function startMatch(
    deckA: Deck,
    deckB: Deck,
    opts: {
      nameA?: string;
      nameB?: string;
      first?: Seat;
      isSandbox?: boolean;
      mode?: "1v1" | "2v2";
      deckA2?: Deck;
      deckB2?: Deck;
      nameA2?: string;
      nameB2?: string;
      decks?: Partial<Record<Seat, Deck>>;
      names?: Partial<Record<Seat, string>>;
    } = {},
  ): void {
    const is2v2 = opts.mode === "2v2";
    mode.value = is2v2 ? "2v2" : "1v1";
    eliminatedSeats.value = [];
    const first = opts.first ?? (is2v2 ? "A1" : Math.random() < 0.5 ? "A" : "B");
    firstPlayer.value = first;
    isSandbox.value = !!opts.isSandbox;

    if (is2v2) {
      const dA1 = opts.decks?.A1 ?? deckA;
      const dB1 = opts.decks?.B1 ?? deckB;
      const dA2 = opts.decks?.A2 ?? opts.deckA2 ?? deckA;
      const dB2 = opts.decks?.B2 ?? opts.deckB2 ?? deckB;

      players.value = {
        A1: { name: opts.names?.A1 ?? (opts.nameA?.trim() || "Joueur 1 (Équipe 1)") },
        B1: { name: opts.names?.B1 ?? (opts.nameB?.trim() || "Joueur 2 (Équipe 2)") },
        A2: { name: opts.names?.A2 ?? (opts.nameA2?.trim() || "Joueur 3 (Équipe 1)") },
        B2: { name: opts.names?.B2 ?? (opts.nameB2?.trim() || "Joueur 4 (Équipe 2)") },
      };

      activeDecks.value = { A1: dA1, B1: dB1, A2: dA2, B2: dB2 };
      gameId.value = "local";
      winner.value = null;
      instanceCardMap.clear();
      revealed.value = {};

      const { events: evs, state: initialState } = createGame(
        "local",
        { A1: dA1, B1: dB1, A2: dA2, B2: dB2 },
        { firstPlayer: first, seedA: rndSeed(), seedB: rndSeed() },
      );
      events.value = evs;
      populateInstanceCardMap(dA1, dB1, initialState, dA2, dB2);

      draw("A1", paOf("A1"));
      draw("B1", paOf("B1"));
      draw("A2", paOf("A2"));
      draw("B2", paOf("B2"));

      mulliganDone.value = { A1: false, B1: false, A2: false, B2: false };
      mulliganCounts.value = { A1: 0, B1: 0, A2: 0, B2: 0 };
    } else {
      players.value = {
        A: { name: opts.nameA?.trim() || "Joueur 1" },
        B: { name: opts.nameB?.trim() || "Joueur 2" },
      };
      initEngine(deckA, deckB, first);
      draw("A", paOf("A"));
      draw("B", paOf("B"));
      mulliganDone.value = { A: false, B: false };
      mulliganCounts.value = { A: 0, B: 0 };
    }

    mulliganSeat.value = first;
    perspective.value = first;
    matchPhase.value = "mulligan";
    continuedMatch.value = false;
    passPending.value = !isSandbox.value;
    combat.value = null;
    attackedOnTurn.value = null;
    ruleError.value = null;
    engine.reset();
    turnStartFiredOn.value = null;
    clearEffectSpotlight();
  }

  /**
   * Modifie le premier joueur après le tirage au sort d'initiative et le choix
   * de priorité ("Jouer 1er" ou "Jouer 2e"), avant le mulligan.
   */
  function setFirstPlayer(seat: Seat): void {
    firstPlayer.value = seat;
    priorityChosenFirst.value = seat;
    mulliganSeat.value = seat;
    if (online.value && mySeat.value) {
      perspective.value = mySeat.value;
    } else if (mode.value === "2v2") {
      perspective.value = seat;
    } else if (!botSeat.value || seat !== botSeat.value) {
      perspective.value = seat;
    } else {
      perspective.value = "A";
    }
    resetDeriveMemo();
    if (state.value?.turn) {
      state.value.turn.firstPlayer = seat;
      state.value.turn.active = seat;
    }
    const gc = events.value.find((e) => e.type === "GAME_STARTED");
    if (gc && gc.payload) {
      if ((gc.payload as any).firstPlayer) {
        (gc.payload as any).firstPlayer = seat;
      }
      if ((gc.payload as any).state?.turn) {
        (gc.payload as any).state.turn.firstPlayer = seat;
        (gc.payload as any).state.turn.active = seat;
      }
    }
  }

  /**
   * Enregistre le choix du premier joueur et soumet l'intention au serveur en ligne
   * pour que le serveur mette à jour autoritairement state.turn.firstPlayer et active.
   */
  function chooseFirstPlayer(seat: Seat): void {
    if (online.value && gameId.value) {
      void pushIntent({ kind: "CHOOSE_FIRST_PLAYER", firstPlayer: seat });
    }
    setFirstPlayer(seat);
  }

  /**
   * Démarrage direct en partie (tests / bac à sable rapide / vs-bot). Saute le
   * mulligan. `opts.openingHand` : distribue la main de départ (= PA) aux deux
   * joueurs — INDISPENSABLE pour une vraie partie (sinon on démarre main vide).
   * Le tutoriel place ses cartes à la main → laisse `openingHand` à false.
   */
  function startSandbox(
    deckA: Deck,
    deckB: Deck,
    first: Seat = "A",
    opts: { openingHand?: boolean } = {},
  ): void {
    firstPlayer.value = first;
    players.value = { A: { name: "Joueur 1" }, B: { name: "Joueur 2" } };
    initEngine(deckA, deckB, first);
    mulliganSeat.value = null;
    mulliganDone.value = { A: true, B: true };
    mulliganCounts.value = { A: 0, B: 0 };
    perspective.value = first;
    matchPhase.value = "playing";
    continuedMatch.value = false;
    passPending.value = false;
    if (opts.openingHand) {
      // Main de départ = PA de chaque joueur (comme startMatch après le mulligan).
      draw("A", paOf("A"));
      draw("B", paOf("B"));
    }
    // Hygiène d'état : repartir d'un combat/effets/victoire vierges, sinon une
    // partie précédente fuit (ex. `attackedOnTurn` bloquant « 1 attaque/tour »).
    winner.value = null;
    combat.value = null;
    attackedOnTurn.value = null;
    ruleError.value = null;
    engine.reset();
    turnStartFiredOn.value = null;
    // Fenêtres d'interaction locales (Échec Critique / Kanigrou Chi-Fu-Mi) : purge
    // défensive pour qu'une partie abandonnée en pleine fenêtre ne fuie pas dans la
    // suivante.
    pendingResolution.value = null;
    pendingChifumi.value = null;
    chifumiDeclined.value = new Set();
    chifumiDoomed.value = new Set();
    pendingBearer.value = null;
    botSeat.value = null;
    clearEffectSpotlight();
  }

  /** Nombre de mulligans déjà effectués par un siège. */
  function mulliganCount(seat: Seat): number {
    const fromEvents = events.value.filter(
      (e) =>
        e.actor === seat &&
        e.type === "SHUFFLE" &&
        (e.payload as { zone?: { zone?: string } })?.zone?.zone === "pioche",
    ).length;
    return Math.max(mulliganCounts.value[seat] ?? 0, fromEvents);
  }

  /** Recycle toute la main du joueur, re-mélange, re-pioche (1er mulligan gratuit → même nombre, puis -1). */
  function mulligan(seat: Seat): void {
    if (!online.value) {
      perspective.value = seat;
      mulliganSeat.value = seat;
    }
    const count = mulliganCounts.value[seat] ?? 0;
    const hand = [...boardOf(seat).main];
    const target =
      count === 0 ? Math.max(6, hand.length) : Math.max(0, hand.length - 1);
    mulliganCounts.value[seat] = count + 1;

    // 1. Remettre toutes les cartes de la main dans la pioche
    for (const id of hand) {
      moveTo(id, { zone: "pioche", owner: seat }, { at: "top" });
    }

    // 2. Calculer le pool complet et mélanger avec une graine aléatoire
    const piocheRest = boardOf(seat).pioche.filter(
      (id) => !hand.includes(id),
    );
    const pool = [...hand, ...piocheRest];
    const totalSize = pool.length;
    const seed = rndSeed();
    const perm = permutationFromSeed(totalSize, seed);

    dispatch(
      shuffleVerb(seat, { zone: "pioche", owner: seat }, totalSize, seed),
    );

    // 3. Piocher les nouvelles cartes selon la permutation aléatoire
    if (target > 0) {
      for (let i = 0; i < target && i < perm.length; i++) {
        const drawId = pool[perm[i]];
        if (drawId) {
          moveTo(drawId, { zone: "main", owner: seat });
        }
      }
    }
  }

  /** Le joueur garde sa main → joueur suivant, ou début de partie. */
  function keepHand(): void {
    const seat = online.value ? mySeat.value : (mulliganSeat.value ?? perspective.value);
    if (!seat) return;
    mulliganDone.value = { ...mulliganDone.value, [seat]: true };

    if (online.value) {
      dispatch({
        actor: seat,
        type: "MULLIGAN_DONE",
        payload: { seat },
      } as any);
      const seatList: Seat[] =
        mode.value === "2v2" ? ["A1", "B1", "A2", "B2"] : ["A", "B"];
      if (seatList.every((s) => mulliganDone.value[s])) {
        mulliganSeat.value = null;
        matchPhase.value = "playing";
      }
      return;
    }

    const seatList: Seat[] =
      mode.value === "2v2" ? ["A1", "B1", "A2", "B2"] : ["A", "B"];
    const nextUnmulliganed = seatList.find((s) => !mulliganDone.value[s]);

    if (nextUnmulliganed) {
      mulliganSeat.value = nextUnmulliganed;
      perspective.value = nextUnmulliganed;
      passPending.value = !isSandbox.value && !botSeat.value;
    } else {
      mulliganSeat.value = null;
      matchPhase.value = "playing";
      perspective.value = firstPlayer.value;
      passPending.value = !isSandbox.value && !botSeat.value;
      if (isSandbox.value) fireTurnStartEffects();
    }
  }

  /** Bascule manuellement la vue / perspective entre Joueur 1 (A) et Joueur 2 (B). */
  function togglePerspective(): void {
    if (online.value && !isSpectator.value) return;
    perspective.value = otherSeat(perspective.value);
  }

  /** Révèle le plateau après l'écran de passation. */
  /** Dernier tour dont les effets « Au début de votre tour » ont tiré. */
  const turnStartFiredOn = ref<number | null>(null);

  function reveal(): void {
    passPending.value = false;
    // En réaction, le hand-off est dans le MÊME tour : fireTurnStartEffects
    // no-ope déjà (assistEffects off en v1, et garde turnStartFiredOn).
    fireTurnStartEffects();
  }

  /** Déclenche les effets onTurnStart des cartes en jeu du joueur actif (602). */
  function fireTurnStartEffects(): void {
    if (!assistEffects.value || matchPhase.value !== "playing") return;
    const turnNo = state.value.turn.number;
    if (turnStartFiredOn.value === turnNo) return;
    turnStartFiredOn.value = turnNo;
    const seat = state.value.turn.active;
    for (const inst of Object.values(state.value.instances)) {
      if (inst.controller !== seat) continue;
      const zone = inst.location.zone;
      if (zone !== "monde" && zone !== "havreSac") continue;
      const card = getCard(inst.cardId);
      if (!card) continue;
      for (const atom of turnStartEffects(card)) {
        if (atom.optional || atom.orElse) {
          // 804.8 : un coût d'entretien IMPAYABLE ne laisse pas le choix —
          // la branche « ou détruisez » s'applique d'office (ex. officiel :
          // Chacha Noir sans carte [Feu] dans la Défausse).
          const first = atom.ops[0];
          if (
            atom.orElse === "destroySelf" &&
            first?.op === "recycleFromDiscard" &&
            !boardOf(seat).defausse.some((id) =>
              matchesPickFilter(
                getCard(state.value.instances[id]?.cardId ?? null),
                first.element ? { element: first.element } : undefined,
              ),
            )
          ) {
            dispatch(
              say(
                seat,
                `${card.name} : entretien impayable (rien à recycler${first.element ? ` en ${first.element}` : ""}) — détruit (804.8).`,
              ),
            );
            engine.enqueueEffect({
              seat,
              cardName: card.name,
              ops: [{ op: "destroySelf" }],
              sourceId: inst.instanceId,
              powerSourceId: inst.instanceId,
            });
            continue;
          }
          engine.effectChoices.value = [
            ...engine.effectChoices.value,
            {
              seat,
              cardName: card.name,
              text: atom.text,
              ops: atom.ops,
              declineOps:
                atom.orElse === "destroySelf"
                  ? [{ op: "destroySelf" }]
                  : undefined,
              declineDestroysSelf: atom.orElse === "destroySelf",
              sourceId: inst.instanceId,
              // provenance de POUVOIR : la carte au déclenché de début de tour (W54).
              powerSourceId: inst.instanceId,
            },
          ];
          continue;
        }
        dispatch(
          say(seat, `Effet de début de tour — ${card.name} : « ${atom.text} »`),
        );
        engine.enqueueEffect({
          seat,
          cardName: card.name,
          ops: atom.ops,
          sourceId: inst.instanceId,
          // provenance de POUVOIR : la carte au déclenché de début de tour (W54).
          powerSourceId: inst.instanceId,
        });
      }
    }
  }

  /** Finit le tour : pioche jusqu'aux PA (règle Wakfu) puis passe la main. */
  function endTurn(): void {
    if (endTurnPending.value) return;
    const active = state.value.turn.active;
    // Une fenêtre d'interaction locale OUVERTE (Kanigrou Chi-Fu-Mi / Échec Critique)
    // doit être résolue AVANT de finir le tour — sinon on abandonnerait le combat en
    // cours en laissant un état orphelin (jeton chifumiShield/pendingChifumi) qui
    // fuirait dans les tours suivants. NB : pour un Kanigrou ATTAQUANT sous le feu,
    // la perspective du mini-jeu = le joueur actif, donc le bouton « Fin du tour »
    // pourrait apparaître ; on refuse ici (et l'UI le masque aussi).
    if (pendingChifumi.value || pendingResolution.value) {
      rejectMove(
        "Résous d'abord la fenêtre en cours (Chi-Fu-Mi / Échec Critique).",
      );
      return;
    }
    // Un EFFET EN COURS de résolution (ciblage / pioche-choix / choix / Porteur)
    // doit être clos AVANT de finir le tour : sinon l'état d'interaction du moteur
    // fuit dans le tour suivant (on pourrait appliquer un buff « jusqu'à la fin du
    // tour » APRÈS la purge des jetons de tour, ou résoudre au mauvais tour).
    if (
      engine.effectTargeting.value ||
      engine.effectPicking.value ||
      engine.effectChoices.value.length > 0 ||
      pendingBearer.value
    ) {
      rejectMove("Résous d'abord l'effet en cours avant de finir le tour.");
      return;
    }
    // En ligne, seul le joueur DONT c'est le tour peut le finir (en local
    // hot-seat, la perspective suit le joueur actif, donc la garde est neutre).
    if (online.value && active !== mySeat.value) {
      rejectMove("Ce n'est pas ton tour.");
      return;
    }
    // Un COMBAT déclaré non résolu bloque la fin de tour : le supprimer en
    // silence abandonnait l'attaque (attaquants laissés inclinés, aucune
    // résolution) et, en ligne, laissait `state.combat` orphelin. Il faut
    // résoudre ou annuler (combatCancel redresse les attaquants, A6).
    if (combat.value) {
      rejectMove(
        "Termine le combat en cours (résous ou annule) avant de finir le tour.",
      );
      return;
    }
    // 4873 : on ne passe pas la main avec un excédent — défausse d'abord
    if ((assist.value || online.value) && boardOf(active).main.length > paOf(active)) {
      engine.enforceHandLimit(active);
      rejectMove("Main pleine : défausse l'excédent avant de finir le tour.");
      return;
    }
    // Purge des déclarations et états de combat résiduels (attaquant, bloqueur, cible)
    for (const [id, inst] of Object.entries(state.value.instances)) {
      if (inst.counters?.combatState || inst.counters?.combatTargetId) {
        setCardCombatState(id, null, null);
      }
    }

    // EN LIGNE (P2) : une seule intention END_TURN — le serveur pioche jusqu'aux
    // PA, passe la main, redresse/efface les dégâts du joueur entrant et purge
    // les jetons de tour (resolveIntent → nextTurnEvents). On n'avance RIEN
    // localement : l'état suit les echos diffusés.
    if (online.value) {
      endTurnPending.value = true;
    }
    if (tryIntent({ kind: "END_TURN" })) return;
    endTurnPending.value = false;
    const need = paOf(active) - boardOf(active).main.length;
    if (need > 0) draw(active, need);
    nextTurn();
    // En LOCAL (hot-seat) : on bascule la perspective vers le nouveau joueur
    // actif + écran de passation. En ligne (repli sans transport d'intentions),
    // le tour avance via l'echo SET_PHASE — pas de bascule de perspective.
    if (!online.value) {
      const next = state.value.turn.active;
      if (botSeat.value) {
        // SOLO (vs bot) : la vue reste TOUJOURS côté humain — le joueur REGARDE le
        // bot jouer sur son propre plateau, sans aucun rideau « Tour adverse » (le
        // driver bascule perspective sur le bot le temps d'agir, puis la rend).
        perspective.value = otherSeat(botSeat.value);
        passPending.value = false;
      } else if (isSandbox.value) {
        // Mode Entraînement / Sandbox : fluidité maximale, bascule automatique sur le joueur actif sans rideau.
        perspective.value = next;
        passPending.value = false;
        fireTurnStartEffects();
      } else {
        // Hot-seat 2 joueurs : passation d'écran classique à chaque tour.
        perspective.value = next;
        passPending.value = true;
      }
    }
  }

  function concede(seat: Seat): void {
    // En ligne : on soumet l'intention CONCEDE ; le serveur force le perdant =
    // siège authentifié, écrit le GAME_OVER terminal et le diffuse → la fin
    // arrive par echo (deriveOnlineOutcome) sur les DEUX clients.
    if (online.value) {
      void onlineTransport?.concede?.(gameId.value);
      return;
    }
    dispatch(say(seat, `${playerName(seat)} abandonne la partie.`));
    winner.value = otherSeat(seat);
    matchPhase.value = "finished";
  }

  /**
   * Réception d'un changement de présence adverse (transport Realtime). En
   * pleine partie, la disparition de l'adversaire arme la fenêtre de grâce :
   * au terme du minuteur, `canClaimVictory` passe à true. Son retour annule
   * tout (minuteur + drapeau). Hors « playing », on garde juste l'état brut.
   */
  function onOpponentPresence(present: boolean): void {
    opponentPresent.value = present;
    if (present) {
      presenceSeen = true;
      clearGraceTimer();
      canClaimVictory.value = false;
      // L'adversaire (re)apparaît : on rattrape les events qu'on aurait manqués
      // pendant son absence (broadcast non garanti livré).
      void resyncFrom(lastSeq());
      return;
    }
    if (matchPhase.value !== "playing") return;
    if (!presenceSeen) return; // jamais vu connecté → ne pas armer (fail-safe)
    if (graceTimer) return; // minuteur déjà armé
    disconnectCountdown.value = Math.round(DISCONNECT_GRACE_MS / 1000);
    if (countdownInterval) clearInterval(countdownInterval);
    countdownInterval = setInterval(() => {
      if (disconnectCountdown.value !== null && disconnectCountdown.value > 0) {
        disconnectCountdown.value--;
      } else {
        if (countdownInterval) clearInterval(countdownInterval);
        countdownInterval = null;
      }
    }, 1000);
    graceTimer = setTimeout(() => {
      graceTimer = null;
      if (countdownInterval) clearInterval(countdownInterval);
      countdownInterval = null;
      disconnectCountdown.value = 0;
      // Toujours valable : l'adversaire est resté absent et la partie n'est
      // pas finie entre-temps (concession/déco déjà résolue ailleurs).
      if (!opponentPresent.value && matchPhase.value === "playing") {
        canClaimVictory.value = true;
      }
    }, DISCONNECT_GRACE_MS);
  }

  /**
   * Réclame la victoire après expiration de la grâce (déconnexion adverse) :
   * soumet l'intention CLAIM_VICTORY ; le serveur écrit le GAME_OVER terminal
   * (raison `disconnect`) qui revient par echo et fige la partie.
   */
  function claimVictory(): void {
    // Garde matchPhase : ne jamais réclamer sur une partie déjà finie (course
    // entre l'expiration de la grâce et un GAME_OVER reçu juste après).
    if (!online.value || !canClaimVictory.value) return;
    if (matchPhase.value !== "playing") return;
    void onlineTransport?.claimVictory?.(gameId.value);
  }

  function continueMatch(): void {
    continuedMatch.value = true;
    matchPhase.value = "playing";
    winner.value = null;
    if (online.value && onlineTransport?.submitIntent) {
      void submitIntentWithRetry({ kind: "CONTINUE_GAME" });
    } else if (!online.value) {
      dispatch(say("system", "La partie continue en jeu libre."));
    }
  }

  function quitMatch(): void {
    // En ligne : si joueur, quitter = abandonner (forfait) puis se déconnecter proprement.
    // Si spectateur : simple déconnexion sans abandonner la partie des autres.
    if (online.value) {
      if (!isSpectator.value) {
        concede(mySeat.value);
      }
      disconnectOnline();
    }
    events.value = [];
    matchPhase.value = "lobby";
    mode.value = "1v1";
    perspective.value = "A";
    mySeat.value = "A";
    continuedMatch.value = false;
    passPending.value = false;
    mulliganSeat.value = null;
    mulliganDone.value = { A: false, B: false, A1: false, B1: false, A2: false, B2: false };
    mulliganCounts.value = { A: 0, B: 0, A1: 0, B1: 0, A2: 0, B2: 0 };
    winner.value = null;
    combat.value = null;
    attackedOnTurn.value = null;
    ruleError.value = null;
    engine.reset();
    turnStartFiredOn.value = null;
    // Purge défensive des fenêtres d'interaction locales (comme startSandbox) :
    // quitter en pleine fenêtre ne doit rien laisser fuir vers la partie suivante.
    pendingResolution.value = null;
    pendingChifumi.value = null;
    chifumiDeclined.value = new Set();
    chifumiDoomed.value = new Set();
    pendingBearer.value = null;
    dismissActivationBanner();
    activatedCardInstanceId.value = null;
    botSeat.value = null;
    tutorOpenSeats.value = { A: false, B: false };
    clearEffectSpotlight();
  }

  const tutorOpenSeats = ref<Partial<Record<Seat, boolean>>>({
    A: false,
    B: false,
  });
  function setTutorOpen(seat: Seat, open: boolean): void {
    tutorOpenSeats.value[seat] = open;
  }

  // ── Verbes exposés au plateau ─────────────────────────────────────────────
  /** 507.5 — Pioche vide : la Défausse est remélangée pour former une nouvelle Pioche. */
  function reshuffleDiscardIntoDeck(seat: Seat): void {
    const discard = [...boardOf(seat).defausse];
    if (!discard.length) return;
    for (const id of discard)
      moveTo(id, { zone: "pioche", owner: seat }, { at: "top" });
    shufflePioche(seat);
    dispatch(
      say(
        seat,
        `Pioche vide : la Défausse (${discard.length}) est remélangée (507.5).`,
      ),
    );
  }

  function draw(seat: Seat = perspective.value, n = 1): void {
    if (
      !boardOf(seat).pioche.length &&
      boardOf(seat).defausse.length
    ) {
      reshuffleDiscardIntoDeck(seat);
    }
    const pioche = [...boardOf(seat).pioche];
    for (let i = 0; i < n && i < pioche.length; i++) {
      const topId = pioche[i];
      if (topId) moveTo(topId, { zone: "main", owner: seat });
    }
    engine.enforceHandLimit(seat);
  }

  /**
   * Mouvement du Héros entre son Havre-Sac et le Monde (414.1). Légalité via
   * `whyCannotMoveHero` (à son tour, Phase Principale, pas de sortie dans le Monde
   * au tout premier tour) ; on déplace l'instance en conservant son orientation.
   * Sortir = s'exposer (ciblable) ; Rentrer = se protéger.
   */
  function moveHero(seat: Seat, to: "monde" | "havreSac"): void {
    const heroId = state.value.seats[seat]?.heroInstanceId;
    if (heroId) {
      if (
        tryIntent({
          kind: "MOVE_CARD",
          instanceId: heroId,
          to:
            to === "monde"
              ? { zone: "monde" }
              : { zone: "havreSac", owner: seat },
        })
      )
        return;
    }
    const reason = whyCannotMoveHero(rulesCtx(), seat, to);
    if (reason) {
      rejectMove(reason);
      return;
    }
    const inst = heroId ? state.value.instances[heroId] : null;
    if (!heroId || !inst) return;
    dispatch(
      move(seat, {
        instanceId: heroId,
        from: inst.location,
        to:
          to === "monde"
            ? { zone: "monde" }
            : { zone: "havreSac", owner: seat },
        position: { at: "any" },
        visibility: { faceDown: false, visibleTo: "all" },
        preservesIdentity: true,
        orientationOnArrival: inst.orientation,
      }),
    );
  }

  /**
   * Option de mouvement du Héros pour le joueur AFFICHÉ (perspective), ou `null`
   * si le Héros n'est ni au Monde ni au Havre-Sac. `to` = zone OPPOSÉE à sa
   * position actuelle ; `reason` = pourquoi le déplacement est interdit MAINTENANT
   * (null = autorisé, 414.1). Alimente le bouton « Sortir dans le Monde » /
   * « Rentrer au Havre-Sac » de la barre d'action (réactif : suit tour/phase).
   */
  const heroMoveOption = computed(() => {
    const seat = perspective.value;
    const heroId = state.value.seats[seat]?.heroInstanceId;
    const cur = heroId
      ? state.value.instances[heroId]?.location.zone
      : undefined;
    if (cur !== "monde" && cur !== "havreSac") return null;
    const to: "monde" | "havreSac" = cur === "monde" ? "havreSac" : "monde";
    return {
      to,
      reason: manualTable.value ? null : whyCannotMoveHero(rulesCtx(), seat, to),
      heroInstanceId: heroId!,
    };
  });

  /**
   * Mouvement d'une CRÉATURE (Héros ou Allié) entre le Havre-Sac et le Monde
   * (414.1) — généralise `moveHero` aux Alliés. Légalité via `whyCannotMoveCreature`
   * (à son tour, Phase Principale, DRESSÉE 414.2, Taille 414.3, pas de sortie au
   * 1er tour). On déplace l'instance en conservant ses compteurs (échange 501.5).
   */
  function moveCreature(instanceId: string, to: "monde" | "havreSac"): void {
    const seat = (mySeat.value ?? perspective.value) as Seat;
    if (
      tryIntent({
        kind: "MOVE_CARD",
        instanceId,
        to:
          to === "monde"
            ? { zone: "monde" }
            : { zone: "havreSac", owner: seat },
      })
    )
      return;
    const reason = whyCannotMoveCreature(rulesCtx(), seat, instanceId, to);
    if (reason) {
      rejectMove(reason);
      return;
    }
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    dispatch(
      move(seat, {
        instanceId,
        from: inst.location,
        to:
          to === "monde"
            ? { zone: "monde" }
            : { zone: "havreSac", owner: seat },
        position: { at: "any" },
        visibility: { faceDown: false, visibleTo: "all" },
        preservesIdentity: true, // 501.5 : conserve orientation/compteurs
        orientationOnArrival: inst.orientation,
      }),
    );
  }

  /**
   * Option de déplacement (Sortir/Rentrer, 414.1) pour la CRÉATURE `instanceId`
   * du joueur affiché, ou `null` si ce n'est pas une créature en jeu qu'il
   * contrôle. `to` = zone opposée à la position actuelle ; `reason` = motif de
   * refus MAINTENANT (null = permis). Alimente un bouton par créature sélectionnée.
   */
  function creatureMoveOption(instanceId: string): {
    to: "monde" | "havreSac";
    reason: string | null;
  } | null {
    const seat = perspective.value;
    const inst = state.value.instances[instanceId];
    if (!inst || inst.controller !== seat) return null;
    const cur = inst.location.zone;
    if (cur !== "monde" && cur !== "havreSac") return null;
    const card = getCard(inst.cardId);
    if (
      !card ||
      (card.mainType !== "Héros" &&
        card.mainType !== "Allié" &&
        card.mainType !== "Allié Élémentaire")
    )
      return null;
    const to: "monde" | "havreSac" = cur === "monde" ? "havreSac" : "monde";
    return {
      to,
      reason: manualTable.value
        ? null
        : whyCannotMoveCreature(rulesCtx(), seat, instanceId, to),
    };
  }

  /**
   * RÉCENCE D'APPARITION (W74) — drafts du marqueur `justAppeared` : posé sur
   * le PERMANENT `instanceId` qui entre en jeu (une Action ne fait jamais
   * qu'ÊTRE RÉSOLUE — elle n'« apparaît » pas → aucun draft), et RÉINITIALISÉ
   * sur toutes les autres instances (seule la PLUS RÉCENTE apparition le
   * porte, comme `justInclined` W71 ne marque que la dernière déclaration).
   * Jeton turn-scoped (purgé en fin de tour, cf. limits.ts). Lu par le filtre
   * de ciblage `recentlyAppeared` (Homar Chérif, Potion d'Agression).
   */
  function justAppearedDrafts(
    actor: Seat,
    instanceId: string,
    // PROVENANCE (W78 — Échappé des Glaces) : l'entrée en jeu vient-elle de la
    // DÉFAUSSE ? Second jeton `justAppearedFromDefausse` à côté du marqueur.
    fromDefausse = false,
  ): DraftEvent[] {
    const card = getCard(state.value.instances[instanceId]?.cardId ?? null);
    if (!card || card.mainType === "Action") return [];
    const drafts: DraftEvent[] = [];
    for (const inst of Object.values(state.value.instances)) {
      if (inst.instanceId === instanceId) continue;
      if (inst.counters.tokens?.justAppeared)
        drafts.push(
          setCounterVerb(actor, inst.instanceId, "justAppeared", 0, true),
        );
      if (inst.counters.tokens?.justAppearedFromDefausse)
        drafts.push(
          setCounterVerb(
            actor,
            inst.instanceId,
            "justAppearedFromDefausse",
            0,
            true,
          ),
        );
    }
    drafts.push(setCounterVerb(actor, instanceId, "justAppeared", 1, true));
    if (fromDefausse)
      drafts.push(
        setCounterVerb(actor, instanceId, "justAppearedFromDefausse", 1, true),
      );
    return drafts;
  }

  function moveTo(
    instanceId: string,
    to: ZoneRef,
    position?: Position,
  ): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;

    // Restrictions strictes pour cartes sous contrôle adverse :
    let dest = to;
    if (inst.controller !== inst.owner) {
      const staysInControllerPlay =
        dest.zone === "monde" ||
        (dest.zone === "havreSac" &&
          "owner" in dest &&
          dest.owner === inst.controller);
      if (!staysInControllerPlay && "owner" in dest) {
        dest = { ...dest, owner: inst.owner };
      }
    }

    const effectivePosition: Position =
      position ??
      (dest.zone === "defausse" || dest.zone === "exil" || dest.zone === "pioche"
        ? { at: "top" }
        : { at: "any" });
    // EN LIGNE (P2) : intention MOVE_CARD — le serveur impose le contrôle de tour
    // et applique le déplacement (échange Monde↔Havre-Sac préservé, jeton
    // d'arrivée à l'entrée en jeu). Hors combat uniquement (tryIntent l'exclut).
    if (
      tryIntent({
        kind: "MOVE_CARD",
        instanceId,
        to: dest,
        position: effectivePosition,
      })
    )
      return;
    // Règles assistées : pendant la phase de jeu, seul le joueur ACTIF manipule
    // le plateau (sauf fenêtre de réaction en combat). Sans ça, n'importe quel
    // MOVE hors « main → Monde » (ex. Havre-Sac ↔ Monde) contournait le contrôle
    // de tour que `playFromHand` applique déjà. (Le mode manuel = table libre ; en sandbox = manipulation libre).
    if (assist.value && !isSandbox.value && matchPhase.value === "playing") {
      const actor = perspective.value;
      const reacting = combat.value?.reactingSeat === actor;
      if (!reacting && state.value.turn.active !== actor) {
        rejectMove("Ce n'est pas votre tour.");
        return;
      }
    }
    // 4806 : un déplacement vers un Havre-Sac plein « n'a pas lieu »
    if (
      assist.value &&
      dest.zone === "havreSac" &&
      inst.location.zone !== "havreSac"
    ) {
      const card = getCard(inst.cardId);
      const counted =
        card &&
        (card.mainType === "Héros" ||
          card.mainType === "Allié" ||
          card.mainType === "Salle");
      if (counted && !havreSacHasRoom(rulesCtx(), dest.owner)) {
        rejectMove("Le Havre-Sac est plein (Taille atteinte).");
        return;
      }
    }
    const toHidden = dest.zone === "pioche";
    const toPublic =
      dest.zone === "monde" ||
      dest.zone === "havreSac" ||
      dest.zone === "defausse" ||
      dest.zone === "fileAttente" ||
      dest.zone === "exil";
    const sameInPlay =
      inst.location.zone === dest.zone &&
      (dest.zone === "monde" || dest.zone === "havreSac");
    const swap =
      (inst.location.zone === "monde" && dest.zone === "havreSac") ||
      (inst.location.zone === "havreSac" && dest.zone === "monde");
    const isHero = state.value.seats[inst.owner]?.heroInstanceId === instanceId;
    const preservesIdentity = swap || sameInPlay || isHero;
    const drafts: DraftEvent[] = [
      move(inst.controller, {
        instanceId,
        from: inst.location,
        to: dest,
        position: effectivePosition,
        visibility: toHidden
          ? { faceDown: true, visibleTo: "none" }
          : toPublic
            ? { faceDown: false, visibleTo: "all" }
            : { faceDown: false, visibleTo: [inst.owner] },
        preservesIdentity,
        orientationOnArrival:
          dest.zone === "monde" || dest.zone === "havreSac"
            ? swap || sameInPlay
              ? inst.orientation // 501.5 échange Monde↔Havre-Sac ou même zone : conserve l'orientation
              : "upright"
            : null,
      }),
    ];
    // entrée en jeu (hors échange Monde↔Havre-Sac ou même zone) : tour d'arrivée, pour le
    // mal d'invocation (1821). Préservé par l'échange qui garde les compteurs.
    const entersPlay =
      (dest.zone === "monde" || dest.zone === "havreSac") &&
      !swap &&
      !sameInPlay;
    if (entersPlay) {
      drafts.push(
        setCounterVerb(
          inst.controller,
          instanceId,
          "arrivedTurn",
          state.value.turn.number,
          true,
        ),
      );
      // RÉCENCE D'APPARITION (W74, « … qui vient d'apparaître ») : marqueur
      // `justAppeared` sur le PERMANENT qui entre en jeu (jamais une Action —
      // elle se résout, elle n'« apparaît » pas), RÉINITIALISÉ sur les autres
      // instances (seule la PLUS RÉCENTE apparition le porte — miroir du
      // patron `justInclined` W71). Jeton turn-scoped (purgé en fin de tour).
      // PROVENANCE (W78) : `inst.location` est encore la zone de DÉPART ici.
      drafts.push(
        ...justAppearedDrafts(
          inst.controller,
          instanceId,
          inst.location.zone === "defausse",
        ),
      );
    }
    dispatch(...drafts);
    // un déplacement peut casser une aura / vider une main (Vrombyx) :
    // destructions d'état + fin de partie re-vérifiées (1414/3019)
    checkVictory();
  }

  /**
   * 305.x — CIBLAGE DE PORTEUR en attente : on joue un Équipement / une Monture
   * à bonus de Porteur et l'on attend que le joueur clique la créature qui le
   * portera (`eligible` = sièges-cibles pré-calculés). `null` hors prompt. La
   * mise en jeu réelle (avec attachement) part dans `attachToBearer`.
   */
  const pendingBearer = ref<{
    equipmentId: string;
    eligible: string[];
    /** A19 — l'Équipement est FABRIQUÉ (coût de Recette déjà payé) : le jeu
     * final via attachToBearer→playFromHand ne refacture pas le lancement. */
    free?: boolean;
    /** TL3 — GESTE MANUEL d'équipement (table libre) : la résolution émet
     * l'intent autoritatif `ATTACH` directement (l'équipement est déjà placé,
     * ou attaché depuis la main sans re-jouer/refacturer), au lieu du chemin
     * PLAY_CARD de `playFromHand`. */
    manual?: boolean;
  } | null>(null);

  // ── PAIEMENT AU CHOIX DU JOUEUR (local assisté) ────────────────────────────
  // Le joueur désigne LES cartes qui s'inclinent pour produire (clics sur le
  // plateau), ou prend le plan automatique (« Auto »), ou annule (rien n'est
  // consommé). Confirmé automatiquement quand le compte y est ; le paiement
  // est REVALIDÉ (validatePayment) au jeu final — 418.5b compris.
  const pendingPayment = ref<{
    instanceId: string;
    bearerId?: string;
    destination?: "monde" | "havreSac";
    cost: number;
    eligible: string[];
    /** 2342 — id → nombre de Ressources produites par UNE inclinaison (le
     * Havre-Sac doublé du 2e joueur vaut 2 au tour 2). */
    weights: Record<string, number>;
    /** Liste EFFECTIVE (un id peut y figurer 2 fois — sac doublé). */
    chosen: string[];
  } | null>(null);
  function payPick(producerId: string): boolean {
    const p = pendingPayment.value;
    if (!p) return false;
    if (p.chosen.includes(producerId)) {
      // re-clic = désélection (toutes les occurrences de la carte)
      p.chosen = p.chosen.filter((x) => x !== producerId);
      return true;
    }
    const weight = p.weights[producerId] ?? 0;
    if (!weight)
      return rejectMove("Cette carte ne peut pas produire de Ressource.");
    if (p.chosen.length >= p.cost) return false;
    // 2342 : une inclinaison du sac doublé compte pour 2 (plafonné au besoin).
    const add = Math.min(weight, p.cost - p.chosen.length);
    for (let k = 0; k < add; k++) p.chosen.push(producerId);
    if (p.chosen.length === p.cost) {
      // Compte atteint → tentative de jeu (validatePayment revalide 418.5b ;
      // un refus GARDE l'invite ouverte, le joueur ajuste sa sélection).
      const snapshot = { ...p, chosen: [...p.chosen] };
      pendingPayment.value = null;
      const ok = playFromHand(
        snapshot.instanceId,
        snapshot.bearerId,
        snapshot.destination,
        false,
        snapshot.chosen,
      );
      if (!ok) pendingPayment.value = snapshot;
      return ok;
    }
    return true;
  }
  /** Paiement AUTOMATIQUE (plan planCost — l'ancien comportement, en un clic). */
  function payAuto(): boolean {
    const p = pendingPayment.value;
    if (!p) return false;
    const inst = state.value.instances[p.instanceId];
    const card = getCard(inst?.cardId ?? null);
    if (!card) return false;
    const auto = planCost(rulesCtx(), perspective.value, card);
    if (!auto.ok) return rejectMove(auto.reason);
    pendingPayment.value = null;
    return playFromHand(
      p.instanceId,
      p.bearerId,
      p.destination,
      false,
      auto.producers,
    );
  }
  function payCancel(): void {
    pendingPayment.value = null;
  }

  // ── ÉCHEC CRITIQUE (W74) — FENÊTRE D'ANNULATION (pile de résolution profondeur 1).
  // Quand un joueur joue une Action/Sort/pouvoir À EFFETS et que l'adversaire tient
  // Échec Critique (LOCAL uniquement), les effets sont mis EN ATTENTE (frames) au lieu
  // d'être résolus ; la perspective bascule vers l'adversaire, qui peut jouer Échec
  // Critique (annule → frames jamais enfilées) ou passer (frames résolues). Borné :
  // la fenêtre ne s'ouvre QUE si l'adversaire tient réellement Échec Critique → les
  // ~1850 tests existants (sans Échec en main adverse) gardent la résolution immédiate.
  const pendingResolution = ref<{
    seat: Seat; // le lanceur (dont les effets sont en attente)
    reactor: Seat; // l'adversaire (qui peut annuler)
    cardName: string;
    frames: EffectFrame[]; // effets en attente, enfilés tels quels si « passer »
  } | null>(null);

  // ── PILE D'EFFETS (« spotlight ») ────────────────────────────────────────
  // Quand une carte À EFFET est jouée (Action résolue, ou Allié/Zone… qui arrive
  // avec un effet d'apparition), on la pousse dans une petite PILE flottante
  // affichée sur le plateau : miniature + texte d'effet, pour que le joueur voie
  // « ce qui se joue » — y compris les effets AUTO-résolus (sans overlay). Chaque
  // entrée s'efface toute seule après quelques secondes. Purement cosmétique
  // (aucune incidence sur l'état de jeu) ; désactivée en ligne (bruit inutile).
  interface EffectSpotlightEntry {
    id: number;
    cardId: string;
    name: string;
    description: string;
    seat: Seat;
  }
  const effectSpotlight = ref<EffectSpotlightEntry[]>([]);
  let spotlightSeq = 0;
  const spotlightTimers = new Map<number, ReturnType<typeof setTimeout>>();
  function pushEffectSpotlight(seat: Seat, card: Card): void {
    if (online.value) return;
    const effs = printedEffects(card);
    if (!effs.length) return;
    const id = ++spotlightSeq;
    const description = effs
      .map((e) => e.description.trim())
      .filter(Boolean)
      .join(" ");
    effectSpotlight.value = [
      { id, cardId: card.id, name: card.name, description, seat },
      ...effectSpotlight.value,
    ].slice(0, 3);
    const t = setTimeout(() => {
      effectSpotlight.value = effectSpotlight.value.filter((e) => e.id !== id);
      spotlightTimers.delete(id);
    }, 11000);
    spotlightTimers.set(id, t);
  }
  function clearEffectSpotlight(): void {
    for (const t of spotlightTimers.values()) clearTimeout(t);
    spotlightTimers.clear();
    effectSpotlight.value = [];
  }

  // ── Activation d'effet de carte (animation & notification adversaire) ─────
  const activeActivationBanner = ref<ActivationBannerInfo | null>(null);
  const activatedCardInstanceId = ref<string | null>(null);
  let activationTimer: ReturnType<typeof setTimeout> | null = null;
  let activationCardTimer: ReturnType<typeof setTimeout> | null = null;

  function triggerActivationBanner(info: {
    actor: Seat;
    cardId: string;
    cardName: string;
    effectText?: string;
    instanceId?: string;
  }): void {
    const currentSeat = (online.value ? mySeat.value : perspective.value) as Seat;
    const isSelf = info.actor === currentSeat;
    const actorName = players.value[info.actor]?.name ?? `Joueur ${info.actor}`;
    const id = Date.now();

    if (activationTimer) clearTimeout(activationTimer);
    if (activationCardTimer) clearTimeout(activationCardTimer);

    activeActivationBanner.value = {
      id,
      actor: info.actor,
      actorName,
      cardId: info.cardId,
      cardName: info.cardName,
      effectText: info.effectText ?? "",
      instanceId: info.instanceId ?? "",
      isSelf,
    };

    if (info.instanceId) {
      activatedCardInstanceId.value = info.instanceId;
      activationCardTimer = setTimeout(() => {
        if (activatedCardInstanceId.value === info.instanceId) {
          activatedCardInstanceId.value = null;
        }
      }, 7500);
    }

    activationTimer = setTimeout(() => {
      if (activeActivationBanner.value?.id === id) {
        activeActivationBanner.value = null;
      }
    }, 8000);
  }

  function dismissActivationBanner(): void {
    if (activationTimer) clearTimeout(activationTimer);
    activeActivationBanner.value = null;
  }

  function activateCardEffect(instanceId: string): boolean {
    if (assistEffects.value && !online.value && hasTapPower(instanceId)) {
      return activateTapPower(instanceId);
    }
    const inst = state.value.instances[instanceId];
    if (!inst) return false;
    const card = getCard(inst.cardId);
    const cardName = card?.name ?? "Carte";
    const effs = card ? printedEffects(card) : [];
    const effectText = effs
      .map((e) => e.description.trim())
      .filter(Boolean)
      .join(" ");

    const seat = (online.value ? mySeat.value : perspective.value) as Seat;
    const logText = `⚡ active l'effet de ${cardName}${effectText ? ` : « ${effectText} »` : "."}`;

    triggerActivationBanner({
      actor: seat,
      cardId: card?.id ?? "",
      cardName,
      effectText,
      instanceId,
    });

    dispatch(
      say(seat, logText, {
        kind: "activate_effect",
        instanceId,
        cardId: card?.id ?? "",
        cardName,
        effectText,
      }),
    );

    return true;
  }


  /** La carte porte-t-elle un effet d'annulation (Échec Critique) ? */
  function isCancelCard(
    card: { effects?: { compiled?: { ops?: { op: string }[] } }[] } | null,
  ): boolean {
    return !!card?.effects?.some((e) =>
      e.compiled?.ops?.some((o) => o.op === "cancelLastPlayed"),
    );
  }

  /** Id d'un Échec Critique JOUABLE dans la main de l'adversaire de `seat` (local). */
  function opponentCancelCardId(seat: Seat): string | null {
    if (online.value || !assistEffects.value) return null;
    if (combat.value?.reactingSeat || pendingResolution.value) return null; // pas d'imbrication
    const opp = otherSeat(seat);
    for (const id of boardOf(opp).main) {
      if (isCancelCard(getCard(state.value.instances[id]?.cardId ?? null)))
        return id;
    }
    return null;
  }

  /**
   * Enfile les effets d'une carte ACTIVEMENT jouée (Action/pouvoir), SAUF si
   * l'adversaire peut l'annuler (Échec Critique en main) : les frames sont alors
   * mises en attente et l'adversaire reçoit la main (fenêtre d'annulation). Les
   * effets DÉCLENCHÉS (apparition, bus « Quand … ») n'appellent PAS ce chemin —
   * ils ne sont pas « joués » et ne sont donc pas annulables (ruling Échec Critique).
   */
  function enqueuePlayed(
    seat: Seat,
    frames: EffectFrame[],
    cardName: string,
    // Journal « effet résolu / pouvoir activé » : émis UNIQUEMENT si l'effet se
    // résout vraiment maintenant (pas mis en attente pour une fenêtre d'annulation
    // Échec Critique) — sinon le log affirmerait à tort qu'un effet annulé a eu lieu.
    activatedLog?: string,
  ): void {
    if (opponentCancelCardId(seat)) {
      pendingResolution.value = {
        seat,
        reactor: otherSeat(seat),
        cardName,
        frames,
      };
      perspective.value = otherSeat(seat);
      dispatch(
        say(
          seat,
          `${cardName} : ${playerName(otherSeat(seat))} peut jouer Échec Critique pour en annuler les effets (ou passer).`,
        ),
      );
      return;
    }
    if (activatedLog) dispatch(say(seat, activatedLog));
    for (const f of frames) engine.enqueueEffect(f);
  }

  /** « Passer » : l'adversaire renonce à annuler → les effets en attente se résolvent. */
  function passPendingResolution(): boolean {
    const p = pendingResolution.value;
    if (!p) return false;
    perspective.value = p.seat; // les effets se résolvent du point de vue du lanceur
    pendingResolution.value = null;
    for (const f of p.frames) engine.enqueueEffect(f);
    return true;
  }

  /**
   * L'adversaire joue Échec Critique dans la fenêtre : paie son coût, la carte va
   * en Défausse, et les effets EN ATTENTE sont ANNULÉS (jamais enfilés).
   */
  function resolveEchecCancel(instanceId: string): boolean {
    const p = pendingResolution.value;
    if (!p) return rejectMove("Aucune carte à annuler.");
    const seat = p.reactor;
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    if (!inst || !card) return rejectMove("Carte inconnue.");
    if (inst.location.zone !== "main" || inst.controller !== seat)
      return rejectMove("Échec Critique doit être dans votre main.");
    const plan = planCost(rulesCtx(), seat, card);
    if (!plan.ok) return rejectMove(plan.reason);
    const drafts: DraftEvent[] = plan.producers.map((id) => ({
      actor: seat,
      type: "SET_ORIENTATION" as const,
      payload: { instanceId: id, orientation: "tapped" },
    }));
    drafts.push(
      move(seat, {
        instanceId,
        from: inst.location,
        to: { zone: "defausse", owner: seat },
        position: { at: "top" },
        visibility: { faceDown: false, visibleTo: "all" },
        preservesIdentity: false,
      }),
      say(
        seat,
        `${card.name} annule les effets de ${p.cardName} (qui vient d'être joué).`,
      ),
    );
    dispatch(...drafts);
    perspective.value = p.seat;
    pendingResolution.value = null; // frames en attente ABANDONNÉES (annulées)
    return true;
  }

  // ── KANIGROU (W75) — CHI-FU-MI + PRÉVENTION PRÉ-DÉGÂTS (mini-jeu déterministe).
  // « Quand le Kanigrou est sur le point de recevoir des Dommages, vous pouvez jouer
  // à Chi-Fu-Mi ; si vous gagnez, réduisez-les à 0, sinon détruisez le Kanigrou. »
  // Intercepté à la résolution du COMBAT (doResolveCombat, dry-run pur) : avant de
  // dispatcher, si un Kanigrou EN COMBAT prendrait des Dommages, on ouvre le mini-jeu.
  // BORNÉ : sans Kanigrou concerné, le flux de combat est inchangé (0 régression).
  type ChifumiChoice = "pierre" | "feuille" | "ciseaux";
  const pendingChifumi = ref<{
    kanigrouId: string;
    controller: Seat; // contrôleur du Kanigrou (choisit ; « vous »)
    opponent: Seat; // l'adversaire (l'autre main du Chi-Fu-Mi)
    phase: "offer" | "reveal"; // offer = jouer/subir ; reveal = pierre-feuille-ciseaux
    oppChoice: ChifumiChoice | null; // engagement caché de l'adversaire
  } | null>(null);
  // Kanigrous ayant DÉCLINÉ le Chi-Fu-Mi ce combat (ne pas re-proposer) — transitoire.
  const chifumiDeclined = ref<Set<string>>(new Set());
  // Kanigrous ayant PERDU leur Chi-Fu-Mi : détruits APRÈS la résolution du combat
  // (le blocage reste valide → l'attaquant n'est PAS redirigé vers le Héros ; ils
  // sont blindés pour ne pas subir les Dommages de combat, puis détruits par leur
  // propre pouvoir, sans XP adverse). Transitoire (purgé en fin de combat).
  const chifumiDoomed = ref<Set<string>>(new Set());

  /** La carte porte-t-elle le pouvoir de prévention Chi-Fu-Mi (Kanigrou) ? */
  function hasChifumiPower(
    card: { effects?: { compiled?: { ops?: { op: string }[] } }[] } | null,
  ): boolean {
    return !!card?.effects?.some((e) =>
      e.compiled?.ops?.some((o) => o.op === "chifumiPrevention"),
    );
  }

  /**
   * Kanigrous (en jeu, pouvoir présent, sans bouclier ni déclin) qui SUBIRAIENT des
   * Dommages dans le combat courant — dry-run PUR de resolveCombat (aucun dispatch).
   */
  function kanigrouUnderFire(c: NonNullable<typeof combat.value>): string[] {
    let result;
    try {
      result = resolveCombat(
        rulesCtx(),
        {
          attackerSeat: turn.value.active,
          target: c.target!,
          attackers: c.attackers,
          blocks: c.blocks,
          strikes: c.strikes,
          ripostes: c.ripostes,
          geantAssign: c.geantAssign,
        },
        activeGlobalMods(rulesCtx()),
      );
    } catch {
      return [];
    }
    const out: string[] = [];
    for (const ev of result.events) {
      if (ev.type !== "INC_COUNTER") continue;
      const p = ev.payload as {
        instanceId: string;
        counter: string;
        delta: number;
      };
      if (p.counter !== "damage" || p.delta <= 0) continue;
      const inst = state.value.instances[p.instanceId];
      if (!inst) continue;
      if ((inst.counters.tokens?.chifumiShield ?? 0) > 0) continue;
      if (chifumiDeclined.value.has(p.instanceId)) continue;
      if (hasChifumiPower(getCard(inst.cardId)) && !out.includes(p.instanceId))
        out.push(p.instanceId);
    }
    return out;
  }

  /** Vainqueur d'un Chi-Fu-Mi (déterministe) du point de vue du CONTRÔLEUR. */
  function chifumiWinner(
    ctrl: ChifumiChoice,
    opp: ChifumiChoice,
  ): "controller" | "opponent" | "tie" {
    if (ctrl === opp) return "tie";
    const beats: Record<ChifumiChoice, ChifumiChoice> = {
      pierre: "ciseaux",
      ciseaux: "feuille",
      feuille: "pierre",
    };
    return beats[ctrl] === opp ? "controller" : "opponent";
  }

  /** Ouvre le mini-jeu pour le Kanigrou `kid` (offre au contrôleur : jouer ou subir). */
  /** Passe la vue au siège qui doit agir au Chi-Fu-Mi — SAUF si c'est le BOT
   *  (solo mono-écran : la vue reste humaine, le driver useBotOpponent répond
   *  pour lui — sinon l'écran basculait côté bot et dévoilait sa main). */
  function chifumiShow(s: Seat): void {
    perspective.value = botSeat.value === s ? otherSeat(s) : s;
  }

  function openChifumi(kid: string): void {
    const inst = state.value.instances[kid];
    const controller = inst.controller;
    pendingChifumi.value = {
      kanigrouId: kid,
      controller,
      opponent: otherSeat(controller),
      phase: "offer",
      oppChoice: null,
    };
    chifumiShow(controller); // le contrôleur décide d'abord (« vous pouvez »)
  }

  /** Le contrôleur accepte de jouer à Chi-Fu-Mi → phase pierre-feuille-ciseaux. */
  function chifumiAccept(): void {
    const p = pendingChifumi.value;
    if (!p || p.phase !== "offer") return;
    p.phase = "reveal";
    p.oppChoice = null;
    chifumiShow(p.opponent); // l'adversaire engage son choix en premier (caché)
  }

  /** Le contrôleur renonce (subit les Dommages) → le Kanigrou ne sera plus proposé. */
  function chifumiDecline(): void {
    const p = pendingChifumi.value;
    if (!p) return;
    chifumiDeclined.value = new Set(chifumiDeclined.value).add(p.kanigrouId);
    pendingChifumi.value = null;
    perspective.value = turn.value.active;
    doResolveCombat(); // relance : ce Kanigrou est désormais exclu (subit)
  }

  /** Un joueur choisit pierre/feuille/ciseaux (adversaire puis contrôleur ; égalité → rejeu). */
  function chifumiChoose(choice: ChifumiChoice): void {
    const p = pendingChifumi.value;
    if (!p || p.phase !== "reveal") return;
    if (p.oppChoice === null) {
      // engagement de l'adversaire → au tour du contrôleur de choisir.
      p.oppChoice = choice;
      chifumiShow(p.controller);
      return;
    }
    const w = chifumiWinner(choice, p.oppChoice);
    if (w === "tie") {
      // égalité → on rejoue (nouvel engagement de l'adversaire).
      p.oppChoice = null;
      chifumiShow(p.opponent);
      return;
    }
    const kid = p.kanigrouId;
    const controller = p.controller;
    pendingChifumi.value = null;
    perspective.value = turn.value.active;
    const kaniName =
      getCard(state.value.instances[kid]?.cardId ?? null)?.name ??
      "le Kanigrou";
    // Dans les DEUX cas, on pose le bouclier one-shot (reduceDamage → 0) : le paquet
    // de combat ne s'applique pas ET le blocage reste valide (l'attaquant n'est pas
    // redirigé). En cas de défaite, le Kanigrou est en plus MARQUÉ pour destruction
    // APRÈS la résolution (par son propre pouvoir, sans XP adverse — ruling).
    dispatch(setCounterVerb(controller, kid, "chifumiShield", 1, true));
    if (w === "controller") {
      dispatch(
        say(
          controller,
          `Chi-Fu-Mi gagné : les Dommages sur ${kaniName} sont réduits à 0.`,
        ),
      );
    } else {
      chifumiDoomed.value = new Set(chifumiDoomed.value).add(kid);
      dispatch(
        say(
          controller,
          `Chi-Fu-Mi perdu : ${kaniName} sera détruit après le combat.`,
        ),
      );
    }
    doResolveCombat(); // relance : le Kanigrou est blindé (0 dmg) → plus sous le feu.
  }

  /** Annule le prompt de Porteur (clic ailleurs, passation). L'équipement reste en main. */
  function cancelBearerTargeting(): void {
    pendingBearer.value = null;
  }

  /**
   * Résout le prompt de Porteur : joue l'équipement en attente ATTACHÉ à
   * `bearerId`. Rejette (sans consommer le prompt) si la cible n'est pas
   * éligible. À la réussite, le prompt est fermé.
   */
  /**
   * Attache un équipement (de la main ou déjà en jeu) à un porteur.
   * En ligne : émet l'intention autoritative `ATTACH` (reconnue par resolveIntent).
   * En local / sandbox : dispatche l'événement `attach` directement.
   */
  function attachCard(equipmentId: string, bearerId: string): boolean {
    if (tryIntent({ kind: "ATTACH", equipmentId, bearerId })) return true;
    const seat = (mySeat.value ?? perspective.value) as Seat;
    const eqInst = state.value.instances[equipmentId];
    const bearerInst = state.value.instances[bearerId];
    const eqCard = getCard(eqInst?.cardId ?? null);
    const bearerCard = getCard(bearerInst?.cardId ?? null);
    dispatch(
      attach(seat, equipmentId, bearerId),
      say(
        seat,
        `${eqCard?.name ?? "L'équipement"} est équipé sur ${bearerCard?.name ?? "la créature"}.`,
      ),
    );
    return true;
  }

  function attachToBearer(bearerId: string): boolean {
    const pend = pendingBearer.value;
    if (!pend) return false;
    if (!pend.eligible.includes(bearerId))
      return rejectMove("Cible de Porteur invalide.");
    const equipmentId = pend.equipmentId;
    const manual = pend.manual ?? false;
    pendingBearer.value = null;
    // TL3 — geste manuel (table libre) : intent ATTACH autoritatif si disponible,
    // sinon dispatch local / peer broadcast direct de l'événement ATTACH.
    if (manual) {
      return attachCard(equipmentId, bearerId);
    }
    return playFromHand(equipmentId, bearerId, undefined, pend.free ?? false);
  }

  /**
   * TL3 — TABLE LIBRE : ouvre le ciblage de Porteur pour un Équipement (de MA
   * main ou déjà posé) que je veux attacher À LA MAIN. La résolution
   * (attachToBearer) émet l'intent `ATTACH` ou dispatch direct.
   */
  function attachSelected(equipmentId: string): boolean {
    const seat = perspective.value;
    const inst = state.value.instances[equipmentId];
    if (!inst) return rejectMove("Carte introuvable.");
    let eligible = eligibleBearers(rulesCtx(), seat, equipmentId);
    if (!eligible.length || isSandbox.value || mode.value === "2v2") {
      eligible = Object.values(state.value.instances)
        .filter((i) => {
          if (i.instanceId === equipmentId) return false;
          if (i.location.zone !== "monde" && i.location.zone !== "havreSac") return false;
          if (isSandbox.value) return true;
          if (mode.value === "2v2") {
            const isTeamA = seat.startsWith("A");
            const isTargetTeamA = i.controller.startsWith("A");
            return isTeamA === isTargetTeamA;
          }
          return i.controller === seat;
        })
        .map((i) => i.instanceId);
    }
    if (!eligible.length)
      return rejectMove("Aucune créature en jeu à qui attacher cette carte.");
    pendingBearer.value = { equipmentId, eligible, manual: true };
    return true;
  }

  /**
   * TL5 — MONTRER SA MAIN à l'adversaire (Filouterie / geste manuel). Émet un
   * `REVEAL` de toutes mes cartes en main vers l'autre siège : le serveur
   * recalcule le delta `reveals` pour l'adversaire (redactEventForSeat) et son
   * client affiche mes cartes. Monotone/one-shot (cf. verbe revealHand) : les
   * cartes piochées ensuite ne sont pas révélées. Sans effet en local hot-seat
   * (les deux mains sont déjà visibles), mais inoffensif.
   */
  function revealMyHand(): boolean {
    const seat = perspective.value;
    const ids = state.value.seats[seat]?.main ?? [];
    if (!ids.length) return rejectMove("Ta main est vide.");
    dispatch(revealHand(seat, [...ids], [otherSeat(seat)]));
    return true;
  }

  /** Montrer UNE carte de sa main à l'adversaire (« révélez une carte »). */
  function revealCardToOpponent(instanceId: string): boolean {
    const seat = perspective.value;
    const inst = state.value.instances[instanceId];
    if (!inst || inst.owner !== seat || inst.location.zone !== "main")
      return rejectMove("Seule une carte de TA main peut être montrée.");
    dispatch(revealHand(seat, [instanceId], [otherSeat(seat)]));
    return true;
  }

  /** CADRE — recherche dans SA Pioche (tuteurs « Cherchez… ») : marque toutes
   *  mes cartes de Pioche comme vues par MOI (LOOK — l'adversaire ne voit
   *  rien), et l'annonce au journal (transparence, comme au physique). La
   *  fermeture du browser DOIT mélanger (shuffleMyDeck) : l'ordre a été vu. */
  function searchMyDeck(): boolean {
    const seat = perspective.value;
    const ids = state.value.seats[seat]?.pioche ?? [];
    if (!ids.length) return rejectMove("Ta Pioche est vide.");
    dispatch(lookCards(seat, [...ids], [seat]));
    return true;
  }

  /** Regard : consulter une carte de sa pioche (révélée pour son siège uniquement). */
  function regardCard(instanceId: string): boolean {
    const seat = online.value && mySeat.value ? mySeat.value : perspective.value;
    const inst = state.value.instances[instanceId];
    if (!inst || inst.owner !== seat) return false;
    dispatch(lookCards(seat, [instanceId], [seat]));
    return true;
  }

  /** Mélange de SA Pioche (fin de recherche — 507.4). En ligne, la permutation
   *  cliente est IGNORÉE et re-dérivée de la graine serveur (resolveDraft). */
  function shuffleMyDeck(): void {
    const seat = perspective.value;
    const pioche = state.value.seats[seat]?.pioche;
    if (!pioche || pioche.length < 2) return;

    // Mélange local immédiat pour garantie instantanée sur l'UI (que ce soit son tour ou non)
    const rng = makeRng(rndSeed());
    for (let i = pioche.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pioche[i];
      pioche[i] = pioche[j];
      pioche[j] = tmp;
    }

    dispatch(
      shuffleVerb(
        seat,
        { zone: "pioche", owner: seat },
        pioche.length,
        rndSeed(),
      ),
    );
  }

  /** CADRE — « Mettez en jeu un jeton "Monstre - X" de Force N [Élément] »
   *  joué à la main. En ligne : intent CREATE_TOKEN (le serveur dérive le
   *  cardId synthétique). En local libre : mint direct (mêmes règles). */
  function createManualToken(spec: {
    name: string;
    force: number;
    element?: string;
    sub?: string;
  }): boolean {
    const name = spec.name.trim();
    if (!name) return rejectMove("Nomme le jeton (ex. « Monstre - Arakne »).");
    if (!Number.isFinite(spec.force) || spec.force < 0)
      return rejectMove("Force de jeton invalide.");
    const clean = { ...spec, name };
    if (tryIntent({ kind: "CREATE_TOKEN", ...clean })) return true;
    const seat = perspective.value;
    ensureTokenCard(clean);
    let n = 1;
    while (state.value.instances[`tok_${seat}_${n}`]) n += 1;
    dispatch(
      createTokenVerb(seat, {
        instanceId: `tok_${seat}_${n}`,
        cardId: tokenCardId(clean),
        controller: seat,
      }),
    );
    return true;
  }

  /** Chat de table (SAID) — journalisé, visible des deux joueurs. */
  function sendChat(text: string): void {
    const t = text.trim().slice(0, 300);
    const seat = online.value ? mySeat.value : perspective.value;
    if (t) dispatch(say(seat, t, "chat"));
  }

  /** CADRE — DÉ PARTAGÉ journalisé : en ligne le tirage est fait PAR LE
   *  SERVEUR (incontestable) via le méta-brouillon ROLL_DIE ; en local, tirage
   *  direct au journal. `sides` 3 = Chi-Fu-Mi (✊✋✌), sinon d6/dN. */
  function rollDie(sides = 6): void {
    if (online.value && onlineTransport) {
      const t = onlineTransport;
      const id = gameId.value;
      submitChain = submitChain
        .then(() => t.submit(id, { type: "ROLL_DIE", sides } as never))
        .catch((e) => {
          ruleError.value = (e as Error)?.message ?? String(e);
        });
      return;
    }
    const v = 1 + Math.floor(Math.random() * Math.max(2, Math.floor(sides)));
    const actor =
      (state.value.seats[perspective.value] as { playerName?: string } | undefined)?.playerName ?? perspective.value;
    dispatch(say(perspective.value, `${actor} : ${formatRoll(sides, v)}`));
  }

  /**
   * 706.5 — ce siège peut-il RÉAGIR (jouer une Action / activer un pouvoir hors
   * de son tour) dans le combat EN COURS ? En LOCAL, le DÉFENSEUR d'un combat
   * DÉCLARÉ (attaquants confirmés, step ≠ "attackers") réagit AUTOMATIQUEMENT
   * tout au long de la fenêtre — plus besoin d'ouvrir la réaction à la main
   * (ergonomie « priorité » façon MTGA ; règle « lorsqu'il attaque »). La fenêtre
   * explicite `reactingSeat` (passation hot-seat) reste honorée. En ligne, la
   * réaction passe par le protocole serveur : jamais ce raccourci local.
   */
  function canReactInCombat(seat: Seat): boolean {
    const c = combat.value;
    if (!c) return false;
    // EN LIGNE (P1-9) : la réaction en combat n'est pas encore supportée côté
    // serveur (moteur d'effets OFF, PLAY_CARD/TAP restent TURN_BOUND). Le garde
    // doit passer AVANT le raccourci `reactingSeat` : sinon la main du défenseur
    // s'allumait comme jouable puis chaque coup était rejeté (« Réseau : … » +
    // resync). On désactive donc proprement toute affordance de réaction en
    // ligne — pas de faux positif. (Support online = feature différée.)
    if (online.value) return false;
    if (c.reactingSeat === seat) return true;
    return c.step !== "attackers" && seat === otherSeat(turn.value.active);
  }

  /**
   * Jouer une carte de sa main (mode assisté) : légalité, inclinaison
   * automatique des producteurs de Ressources, arrivée dans la bonne zone.
   * Un Équipement / une Monture à bonus de Porteur (305.x) ouvre un ciblage de
   * Porteur (cf. pendingBearer / attachToBearer) plutôt que d'arriver standalone.
   * Retourne `false` (avec `ruleError`) si le coup est refusé.
   */
  function playFromHand(
    instanceId: string,
    bearerId?: string,
    destination?: "monde" | "havreSac",
    // A19 — FABRICATION : jeu SANS coût de lancement (le coût de Recette vient
    // d'être payé par la frame de fabrication). Local uniquement (W-craft-4
    // apportera la parité online) ; propagé au prompt de Porteur.
    free = false,
    // PAIEMENT MANUEL : producteurs CHOISIS par le joueur (pendingPayment) —
    // validés par validatePayment (compte exact, dressés, 418.5b).
    producersOverride?: string[],
  ): boolean {
    const seat = perspective.value;
    if (free && online.value)
      return rejectMove("La fabrication n'est pas encore disponible en ligne.");
    // EN LIGNE (P2) : intention PLAY_CARD — le serveur valide tour/zone/coût et
    // résout la destination (303.1), incline les producteurs, pose le jeton
    // d'arrivée. Un refus revient en français via ruleError. NB CADRE : le 1v1
    // online est toujours manuel (assist=false) → GameBoard route les poses par
    // moveTo/MOVE_CARD ; ce chemin ne sert plus qu'en défensif (l'équipement
    // manuel passe par attachSelected → intent ATTACH).
    if (tryIntent({ kind: "PLAY_CARD", instanceId, destination, bearerId }))
      return true;
    if (!assist.value) {
      moveTo(instanceId, { zone: "monde" });
      return true;
    }
    const ctx = rulesCtx();
    // ÉCHEC CRITIQUE (W74) — RÉACTION d'annulation : jouable UNIQUEMENT dans la
    // fenêtre pendingResolution, par le réacteur (l'adversaire du lanceur). Traité
    // AVANT whyCannotPlay/coût (le réacteur joue hors de son tour ; resolveEchecCancel
    // paie le coût lui-même). Hors fenêtre → refus (reactionOnly).
    {
      const c0 = getCard(state.value.instances[instanceId]?.cardId ?? null);
      if (isCancelCard(c0)) {
        if (pendingResolution.value && seat === pendingResolution.value.reactor)
          return resolveEchecCancel(instanceId);
        return rejectMove(
          "Échec Critique ne peut être joué qu'en réaction à une Action, un Sort ou un pouvoir tout juste joué.",
        );
      }
    }
    // 706.5 — le défenseur d'un combat déclaré joue hors de son tour (réaction).
    // TABLE LIBRE : en ligne non assisté, on joue aussi HORS de son tour (à la
    // main), sans la restriction « Actions seules » — cf. whyCannotPlay(manual).
    const reaction = canReactInCombat(seat);
    const reason = whyCannotPlay(
      ctx,
      seat,
      instanceId,
      reaction,
      destination,
      free,
      manualTable.value,
    );
    if (reason) return rejectMove(reason);
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    if (!inst || !card) return rejectMove("Carte inconnue.");
    // Fabrication : AUCUN producteur incliné (coût de Recette déjà payé).
    // Paiement MANUEL (producersOverride, choisi via pendingPayment) : validé
    // à l'identique du plan auto (compte exact, dressés, 418.5b élémentaire).
    let plan: { ok: true; producers: string[] };
    if (free) {
      plan = { ok: true, producers: [] };
    } else if (producersOverride) {
      const payErr = validatePayment(ctx, seat, card, producersOverride);
      if (payErr) return rejectMove(payErr);
      plan = { ok: true, producers: [...producersOverride] };
    } else {
      const auto = planCost(ctx, seat, card);
      if (!auto.ok) return rejectMove(auto.reason);
      plan = { ok: true, producers: auto.producers };
    }

    // 305.x — TOUT ÉQUIPEMENT se joue ATTACHÉ à une créature contrôlée (Allié
    // non-Monstre / Héros en jeu), jamais « tout seul » sur le plateau. Si aucun
    // bearerId n'est fourni, on ouvre un prompt de ciblage (clic du Porteur) ;
    // sans cible éligible, le jeu est ILLÉGAL (rien à équiper). NB : `requiresBearer`
    // couvre TOUS les Équipements (y compris ceux dont le bonus n'est pas encore
    // modélisé, ex. armure +PV) — ils ne se posent plus en standalone.
    if (requiresBearer(card)) {
      let eligible = eligibleBearers(ctx, seat, instanceId);
      if (mode.value === "2v2") {
        const isTeamA = seat.startsWith("A");
        eligible = Object.values(ctx.state.instances)
          .filter((i) => {
            if (i.instanceId === instanceId) return false;
            const z = i.location.zone;
            if (z !== "monde" && z !== "havreSac") return false;
            const targetTeamA = i.controller.startsWith("A");
            if (isTeamA !== targetTeamA) return false;
            return canBearEquipment(ctx.getCard(i.cardId));
          })
          .map((i) => i.instanceId);
      } else if (isSandbox.value) {
        eligible = Object.values(ctx.state.instances)
          .filter((i) => {
            if (i.instanceId === instanceId) return false;
            const z = i.location.zone;
            if (z !== "monde" && z !== "havreSac") return false;
            return canBearEquipment(ctx.getCard(i.cardId));
          })
          .map((i) => i.instanceId);
      }
      if (bearerId === undefined) {
        if (!eligible.length)
          return rejectMove(
            `Aucune créature en jeu ne peut porter ${card.name}.`,
          );
        // `free` mémorisé : l'attachement (attachToBearer) rejoue par
        // playFromHand et ne doit pas re-facturer un coût déjà payé (Recette).
        pendingBearer.value = { equipmentId: instanceId, eligible, free };
        return true; // en attente du clic sur le Porteur (attachToBearer)
      }
      if (!eligible.includes(bearerId))
        return rejectMove("Cible de Porteur invalide.");
    }

    // ── PAIEMENT AU CHOIX DU JOUEUR (retour utilisateur : « le mana est
    // choisi automatiquement, on n'a pas le choix ») : en LOCAL assisté, un
    // coût > 0 ouvre l'invite pendingPayment — le joueur clique SES
    // producteurs (ou « Auto » = le plan automatique, ou annule). Le bot et
    // le mode en ligne gardent le plan automatique (le serveur incline).
    if (
      !free &&
      !producersOverride &&
      !online.value &&
      plan.producers.length > 0 &&
      seat !== botSeat.value
    ) {
      const pool = resourceProducers(ctx, seat);
      const weights: Record<string, number> = {};
      for (const p of pool)
        weights[p.instanceId] = (weights[p.instanceId] ?? 0) + 1;
      pendingPayment.value = {
        instanceId,
        bearerId,
        destination,
        cost: plan.producers.length,
        eligible: [...new Set(pool.map((p) => p.instanceId))],
        weights,
        chosen: [],
      };
      return true; // en attente des clics producteurs (payPick / payAuto)
    }

    const drafts: DraftEvent[] = plan.producers.map((id) => ({
      actor: seat,
      type: "SET_ORIENTATION" as const,
      payload: { instanceId: id, orientation: "tapped" },
    }));
    // Action dont TOUS les effets sont compilés : elle se résout puis va en
    // défausse (302.1). Un seul effet incompris (ex. restriction de jeu
    // « Ne jouez cette carte que… ») → la carte reste jouée manuellement.
    // On accepte deux formes d'atome jouable :
    //  - `playEffects` : effets `onPlay` (résolution immédiate d'Action) ;
    //  - un pouvoir à COÛT PAYÉ « Inclinez un de vos X : … » compilé `onTap`
    //    (paidOps — Agression). Le « Inclinez … : » est le COÛT de mise en jeu
    //    de l'Action (pas le pouvoir d'une permanente) : on le fait passer par
    //    le flux paidOps (donc AVEC la protection de ciblage 508.x), puis la
    //    carte part en Défausse. On EXCLUT les autres coûts onTap
    //    (`sacrificeSelf` — Cawotte « Mettez en jeu … » + « Détruisez ceci : … »
    //    a d'autres effets et reste, à raison, une permanente).
    const effectsCount = printedEffects(card).length;
    const playAtoms =
      assistEffects.value && card.mainType === "Action"
        ? [
            ...playEffects(card),
            ...tapPowers(card).filter((a) => a.cost === "paidOps"),
          ]
        : [];
    const actionAtoms = playAtoms.length === effectsCount ? playAtoms : [];
    const dest: ZoneRef = actionAtoms.length
      ? { zone: "defausse", owner: seat }
      : // 303.1 : un Allié arrive dans le Monde OU le Havre-Sac au choix du
        // contrôleur (forcé Havre-Sac au 1er tour, 506.3 ; préférence ignorée
        // en combat — Défense/Renfort arrivent dans le Monde).
        resolvedPlayDestination(ctx, seat, card, destination);
    drafts.push(
      move(seat, {
        instanceId,
        from: inst.location,
        to: dest,
        position: actionAtoms.length ? { at: "top" } : { at: "any" },
        visibility: { faceDown: false, visibleTo: "all" },
        preservesIdentity: false,
        orientationOnArrival: actionAtoms.length ? null : "upright",
      }),
    );
    if (!actionAtoms.length) {
      drafts.push(
        setCounterVerb(
          seat,
          instanceId,
          "arrivedTurn",
          state.value.turn.number,
          true,
        ),
      );
      // Récence d'apparition (W74) — miroir du site moveTo.
      drafts.push(...justAppearedDrafts(seat, instanceId));
    }
    if (plan.producers.length) {
      // 2342 : le Havre-Sac doublé apparaît deux fois dans plan.producers (même
      // instanceId, tap idempotent) → compter les cartes RÉELLEMENT inclinées.
      const tappedCount = new Set(plan.producers).size;
      drafts.push(
        say(
          seat,
          `${playerName(seat)} incline ${tappedCount} carte(s) pour payer ${card.name}.`,
        ),
      );
    }
    // 2342 : le bonus de doublement du Havre-Sac est à USAGE UNIQUE par tour —
    // dès qu'il est incliné pour payer, on pose un jeton pour qu'il ne se
    // redouble pas s'il est redressé à la main ensuite (RES-1).
    const sacId = boardOf(seat).havreSacInstanceId;
    if (
      sacId &&
      seat !== firstPlayer.value &&
      state.value.turn.number === 2 &&
      plan.producers.includes(sacId)
    ) {
      drafts.push(setCounterVerb(seat, sacId, "sacBonusUsed", 1, true));
    }
    // 305.x — ATTACHEMENT au Porteur choisi : après la mise en jeu (la carte est
    // alors une instance en jeu), on l'attache (reducer ATTACH : co-localisation
    // + push dans bearer.attachments). Le bonus de Porteur devient vivant.
    if (bearerId !== undefined) {
      drafts.push(attach(seat, instanceId, bearerId));
      const bearerName =
        getCard(state.value.instances[bearerId]?.cardId ?? null)?.name ??
        "une créature";
      drafts.push(say(seat, `${card.name} est équipé(e) sur ${bearerName}.`));
    }
    // RÉCENCE DE JEU (Fécaline : « … que lorsque vous venez de jouer une carte
    // Quête ou Parchemin ») : jeton TURN-scoped `recentQuestParch` sur le Héros,
    // ÉCRASÉ à CHAQUE jeu (1 si la carte jouée est Quête/Parchemin, 0 sinon →
    // stricte récence), purgé en début de tour. Lu par le gate d'activation
    // (recentlyPlayedQuestParch).
    const recentHeroId = boardOf(seat).heroInstanceId;
    if (recentHeroId) {
      const isQuestParch = (card.subTypes ?? []).some((s) => {
        const n = normWord(s);
        return n === "quete" || n === "parchemin";
      });
      drafts.push(
        setCounterVerb(
          seat,
          recentHeroId,
          "recentQuestParch",
          isQuestParch ? 1 : 0,
          true,
        ),
      );
      // GÉNÉRALISATION PAR CATÉGORIE (recentPlay<Kind>) : un jeton par
      // catégorie, TOUS écrasés à chaque jeu (stricte récence) — lus par la
      // restriction recentlyPlayedKind (Bébé Crocodaille, Buveur, Tolot…).
      const kinds = new Set(recentPlayKindsOf(card));
      for (const [kind, token] of Object.entries(RECENT_PLAY_TOKENS)) {
        drafts.push(
          setCounterVerb(
            seat,
            recentHeroId,
            token,
            kinds.has(kind as RecentPlayKind) ? 1 : 0,
            true,
          ),
        );
      }
      // « Une seule <Nom> par tour » (onceNamePerTurn — Puissance d'Ogrest) :
      // marque le NOM joué sur le Héros (jeton purgé au tour), lu par
      // whyCannotPlay pour refuser une 2e copie du même nom.
      if ((card.effects ?? []).some((e) => e.compiled?.onceNamePerTurn)) {
        drafts.push(
          setCounterVerb(seat, recentHeroId, onceNameToken(card.name), 1, true),
        );
      }
    }
    dispatch(...drafts);
    if (actionAtoms.length) {
      // actionAtoms n'est rempli que si TOUS les effets imprimés se compilent
      // (playAtoms.length === effectsCount) : il n'y a donc aucun effet manuel
      // à signaler ici. Une Action partielle/non couverte tombe dans le `else`
      // → queueArrivalEffects, qui pousse les rappels.
      const frames: EffectFrame[] = actionAtoms.map((atom) => ({
        seat,
        cardName: card.name,
        ops: atom.ops,
        // ACTOR-BINDING : le moteur réécrit sourceId vers la créature choisie…
        //  - "target"     : par un op de ciblage régulier (« … de votre choix. Il … ») ;
        //  - "costTarget" : au paiement du coût « Inclinez un de vos X : il … »
        //    (Agression — le sujet du corps est la créature inclinée).
        ...(atom.actor === "target"
          ? { actorBind: "target" as const }
          : atom.actor === "costTarget"
            ? { actorBind: "costTarget" as const }
            : {}),
      }));
      // Log « Action résolue » seulement si elle se résout vraiment maintenant (pas
      // mise en attente pour une fenêtre d'annulation Échec Critique).
      if (!opponentCancelCardId(seat)) {
        for (const atom of actionAtoms)
          dispatch(
            say(seat, `Action résolue — ${card.name} : « ${atom.text} »`),
          );
      }
      enqueuePlayed(seat, frames, card.name);
    } else {
      engine.queueArrivalEffects(seat, card, instanceId);
    }
    // Met en avant l'effet de la carte jouée (pile flottante cosmétique).
    pushEffectSpotlight(seat, card);
    return true;
  }

  /**
   * Moteur de résolution d'effets : possède la file et le modèle d'interaction
   * (ciblage / pile / choix). Les dépendances couplées au store sont injectées
   * ici ; le reste vit dans `src/game/rules/effects/engine.ts`.
   */
  const engine = createEffectEngine({
    getState: () => state.value,
    rulesCtx,
    getCard,
    isAssist: () => assist.value,
    isAssistEffects: () => assistEffects.value,
    isOnline: () => online.value,
    getMatchPhase: () => matchPhase.value,
    playerName: (s) => playerName(s),
    paOf,
    dispatch,
    moveTo,
    shufflePioche,
    checkVictory,
    draw,
    adjustCounter,
    onMatchWon: (s) => {
      winner.value = s;
      matchPhase.value = "finished";
    },
    removeFromCombat,
    grantBonusBlock,
    // A19 — FABRICATION : jeu franc de la source (craftPlaySelf), coût de
    // Recette déjà payé par les ops précédentes de la frame.
    playCostFree: (id: string) => playFromHand(id, undefined, undefined, true),
  });

  /**
   * RETRAIT DU COMBAT (op removeFromCombatTarget — Exclusion) : la cible cesse
   * d'être attaquant ou bloqueur du combat EN COURS (ruling in-data). Mutation
   * du ref LOCAL `combat.value` (jamais journalisée — même niveau d'autorité
   * que les blocks/strikes locaux) ; l'inclinaison, elle, est journalisée par
   * l'op. Sémantique (intention tranchée, revue W52) : attaquant retiré → ses
   * blocks déclarés RESTENT — le bloqueur orphelin n'échange aucun coup (le
   * duel de resolveCombat ignore les blocks dont l'attaquant a disparu) mais
   * S'INCLINE en fin de combat (708.3 : il s'est engagé en déclarant le
   * blocage, comme face à un attaquant mort en combat — le retrait ne
   * « dé-déclare » pas le blocage) ; bloqueur retiré → son block est levé
   * (l'attaquant redevient libre et frappe la cible). On purge
   * strikes/ripostes/curseurs le référençant. EN LIGNE : no-op (l'automation
   * d'effets est OFF en ligne ; le
   * jour venu, le retrait devra passer par un intent serveur émettant
   * SET_COMBAT — ne jamais muter le combat côté client en ligne).
   */
  function removeFromCombat(instanceId: string): void {
    const c = combat.value;
    if (!c || online.value) return;
    c.attackers = c.attackers.filter((id) => id !== instanceId);
    delete c.blocks[instanceId];
    delete c.strikes[instanceId];
    for (const [k, v] of Object.entries(c.strikes))
      if (v === instanceId) delete c.strikes[k];
    for (const [k, v] of Object.entries(c.ripostes))
      if (k === instanceId || v === instanceId) delete c.ripostes[k];
    if (c.strikeFor === instanceId) c.strikeFor = null;
    if (c.riposteFrom === instanceId) c.riposteFrom = null;
    c.riposteCandidates = c.riposteCandidates.filter((id) => id !== instanceId);
    if (c.pendingBlocker === instanceId) c.pendingBlocker = null;
    // 6135 — répartitions Géant : purge de l'attaquant retiré ET des parts qui
    // le visaient (une répartition amputée redevient à confirmer).
    if (c.geantAssign[instanceId] || c.geantFor === instanceId) {
      const rest = { ...c.geantAssign };
      delete rest[instanceId];
      c.geantAssign = rest;
      if (c.geantFor === instanceId) c.geantFor = null;
    }
    for (const [atk, assign] of Object.entries(c.geantAssign)) {
      if (!(instanceId in assign)) continue;
      const rest = { ...assign };
      delete rest[instanceId];
      c.geantAssign = { ...c.geantAssign, [atk]: rest };
      c.geantConfirmed = c.geantConfirmed.filter((id) => id !== atk);
    }
    c.geantConfirmed = c.geantConfirmed.filter((id) => id !== instanceId);
  }

  /**
   * BLOQUEUR BONUS (op grantBonusBlock — Bond) : relève de N la limite de
   * bloqueurs du combat en cours (combatToggleBlock lit `pm + bonusBlocks`).
   * Local uniquement (en ligne, le combat est serveur-autoritatif → no-op).
   */
  function grantBonusBlock(n: number): void {
    const c = combat.value;
    if (!c || online.value) return;
    c.bonusBlocks = (c.bonusBlocks ?? 0) + n;
  }

  /**
   * Active un pouvoir à inclinaison compilé : incline la carte puis exécute
   * ses ops. Retourne `false` (avec raison) si l'activation est illégale.
   */
  function activateTapPower(instanceId: string): boolean {
    if (!assistEffects.value) return false;
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    if (!inst || !card) return rejectMove("Carte inconnue.");
    if (inst.controller !== perspective.value)
      return rejectMove("Vous ne contrôlez pas cette carte.");
    const seat = perspective.value;
    // POUVOIR ACTIVÉ DEPUIS LA MAIN (Polter Tofu : « Détruisez un de vos Tofus :
    // Mettez en jeu le Polter Tofu … de votre main ») : la source, EN MAIN, se met
    // elle-même en jeu (putSelfInPlay). Timing = « quand on pourrait jouer une
    // Action » : même garde tour / fenêtre de réaction que playFromHand. Le coût
    // payé (détruire un Tofu, 1re op) s'abandonne SANS cible → la carte reste en
    // main (aucune pré-consommation à protéger).
    if (inst.location.zone === "main") {
      const hand = handPowers(card);
      if (!hand.length)
        return rejectMove("Pas de pouvoir activable depuis la main.");
      const reaction = canReactInCombat(seat) || manualTable.value;
      if (!reaction && state.value.turn.active !== perspective.value)
        return rejectMove("Ce n'est pas votre tour.");
      // Cohérence avec whyCannotPlay : hors fenêtre de réaction, on ne joue
      // qu'en Phase Principale (les autres phases sont vestigiales aujourd'hui,
      // mais on garde la garde alignée sur playFromHand).
      if (!reaction && state.value.turn.phase !== "principale")
        return rejectMove("On ne joue des cartes qu'en Phase Principale.");
      const atom = hand[0];
      enqueuePlayed(
        seat,
        [
          {
            seat,
            cardName: card.name,
            ops: atom.ops,
            sourceId: instanceId,
            powerSourceId: instanceId,
          },
        ],
        card.name,
        `Pouvoir activé (depuis la main) — ${card.name} : « ${atom.text} »`,
      );
      return true;
    }
    // FACE ACTIVE d'un Héros (W56) : le pouvoir-tap du verso (niveau 2) n'est
    // activable que face verso, et réciproquement.
    const atoms = tapPowers(card, inst.face === "verso" ? "verso" : "recto");
    if (!atoms.length)
      return rejectMove("Pas de pouvoir à inclinaison automatisé.");
    // SÉLECTION MULTI-POUVOIRS (Guy Yomtella : pwr0 « [Incliner],[Air] : … »
    // vs pwr1 « [Air][Air] : Redressez … ») : une carte peut porter plusieurs
    // pouvoirs onTap. On active le PREMIER compatible avec l'orientation courante
    // — un pouvoir qui INCLINE la source (incline par défaut, ou tapsSource W53)
    // exige d'être dressé ; un pouvoir payé qui n'incline pas (ex. Redressez soi)
    // reste activable une fois inclinée. Repli sur atoms[0] (aucune régression :
    // mono-pouvoir dressé = comportement historique).
    const inclinesSource = (a: (typeof atoms)[number]) =>
      a.cost === "paidOps" ? !!a.tapsSource : a.cost == null;
    const atom =
      atoms.find((a) => !inclinesSource(a) || inst.orientation === "upright") ??
      atoms[0];
    // VERROU « N'utilisez ce pouvoir qu'une seule fois par tour » (pouvoir dont
    // l'activation n'incline PAS la source — ex. Bwork Mage, coût de défausse) :
    // un jeton `powerUses0` > 0 sur la source rend le pouvoir inactivable ce
    // tour. Le jeton est posé à l'activation et purgé en fin de tour
    // (isTurnToken, préfixe "powerUses").
    if (atom.oncePerTurn && (inst.counters.tokens?.powerUses0 ?? 0) > 0)
      return rejectMove("Pouvoir déjà utilisé ce tour.");
    // COÛT « Bannissez [cette carte] depuis votre Défausse : … » — la SOURCE
    // doit être dans la DÉFAUSSE (pas en jeu) ; elle est BANNIE (déplacée vers
    // l'Exil de son propriétaire), AUCUN XP, AUCUNE destruction. Traité AVANT le
    // garde « en jeu » (la source est précisément hors-jeu).
    if (atom.cost === "banishSelfFromDiscard") {
      if (inst.location.zone !== "defausse")
        return rejectMove("La carte doit être dans votre Défausse.");
      if (!manualTable.value && state.value.turn.active !== perspective.value)
        return rejectMove("Ce n'est pas votre tour.");
      dispatch(
        move(seat, {
          instanceId,
          from: inst.location,
          to: { zone: "exil", owner: inst.owner },
          position: { at: "top" },
          visibility: { faceDown: false, visibleTo: "all" },
          preservesIdentity: false,
        }),
      );
      enqueuePlayed(
        seat,
        [
          {
            seat,
            cardName: card.name,
            ops: atom.ops,
            sourceId: instanceId,
            // provenance de POUVOIR : la source du pouvoir activé (W54).
            powerSourceId: instanceId,
          },
        ],
        card.name,
        `Pouvoir activé (bannissement depuis la Défausse) — ${card.name} : « ${atom.text} »`,
      );
      return true;
    }
    if (inst.location.zone !== "monde" && inst.location.zone !== "havreSac")
      return rejectMove("La carte doit être en jeu.");
    // RESTRICTION DE POUVOIR « Ne jouez ce pouvoir que lorsque … » (Fécaline :
    // récence Quête/Parchemin) : vérifiée AVANT toute consommation (inclinaison,
    // verrou, coût). Réutilise l'évaluateur des restrictions de jeu (playCondition).
    if (atom.playCondition) {
      const pcReason = powerConditionReason(
        rulesCtx(),
        seat,
        atom.playCondition,
        // Source du pouvoir : exclue du référent des conds « un AUTRE … »
        // (allyJustAppeared{other}, W79).
        instanceId,
      );
      if (pcReason) return rejectMove(pcReason);
    }
    // CONDITION D'ACTIVATION « N'utilisez ce pouvoir que si le Porteur de
    // <self> est attaquant ou bloqueur » (Dora) : vérifiée AVANT toute
    // consommation (inclinaison, verrou, coût). Porteur = l'instance dont
    // `attachments` contient la source ; le combat doit être DÉCLARÉ
    // (step ≠ "attackers" — une sélection encore annulable n'est pas un combat,
    // 703) et le Porteur y être attaquant ou bloqueur (clé de blocks).
    if (atom.requiresBearerInCombat) {
      const bearer = Object.values(state.value.instances).find((i) =>
        (i.attachments ?? []).includes(instanceId),
      );
      if (!bearer) return rejectMove(`${card.name} n'a pas de Porteur.`);
      const c = combat.value;
      const declared = !!c && c.step !== "attackers" && !!c.target;
      if (
        !declared ||
        !(
          c.attackers.includes(bearer.instanceId) ||
          c.blocks[bearer.instanceId] !== undefined
        )
      )
        return rejectMove(
          `Le Porteur de ${card.name} doit être attaquant ou bloqueur.`,
        );
    }
    // COÛT PAYÉ (« Inclinez/Détruisez un de vos X : … ») : la SOURCE n'est NI
    // inclinée NI sacrifiée automatiquement, et n'a PAS à être dressée — le coût
    // est la première op (ciblage), qui met l'effet en pause pour le choix du
    // joueur. On enfile directement les ops (cost + corps).
    if (atom.cost === "paidOps") {
      // 706.5 — RÉACTION : le défenseur d'un combat déclaré peut activer un
      // pouvoir HORS de son tour (même idiome que playFromHand). Dora côté bloqueur.
      if (
        !canReactInCombat(seat) &&
        !manualTable.value &&
        state.value.turn.active !== perspective.value
      )
        return rejectMove("Ce n'est pas votre tour.");
      // COÛT DE DÉFAUSSE IMPOSÉ impayable (main insuffisante) : refuser AVANT
      // de consommer l'inclinaison (tapsSource) ou le verrou once-per-turn —
      // sinon l'activation brûlerait le coût sans que le corps ne tourne.
      // (La variante « jusqu'à N » (max) est toujours payable : 0 est licite.)
      const firstOp = atom.ops[0];
      if (
        firstOp?.op === "costDiscard" &&
        !firstOp.max &&
        boardOf(seat).main.length < (firstOp.n ?? 1)
      )
        return rejectMove(
           "Pas assez de cartes en main pour payer le coût de défausse.",
         );
       // COÛT DE MILL impayable (Pioche insuffisante) : refuser AVANT de consommer
       // le verrou once-per-turn — même garde que le coût de défausse imposé.
       if (
         firstOp?.op === "costMillTop" &&
         boardOf(seat).pioche.length < firstOp.n
       )
        return rejectMove(
           "Pas assez de cartes dans la Pioche pour payer le coût.",
         );
      // COÛT DE RESSOURCE impayable (Guy Yomtella pwr0 « [Incliner], [Air] : … » ;
      // pwr1 « [Air][Air] : … » = DEUX coûts en tête) : refuser AVANT de consommer
      // l'inclinaison (tapsSource). On compte les costTapResource EN TÊTE (séquence)
      // par Élément et on exige autant de producteurs DISTINCTS que de paiements —
      // sinon un paiement partiel brûlerait une Ressource sans que le corps tourne.
      // Producteurs SANS la source si tapsSource (elle ne s'incline qu'une fois).
      const leadResourceCosts: { element?: string }[] = [];
      for (const o of atom.ops) {
        if (o.op === "costTapResource") leadResourceCosts.push(o);
        else break;
      }
      if (leadResourceCosts.length) {
        const producers = resourceProducers(rulesCtx(), seat).filter(
          (p) => !(atom.tapsSource && p.instanceId === instanceId),
        );
        // besoin par Élément (les coûts génériques comptent dans « * ») ; on garde
        // le libellé D'ORIGINE de l'Élément (« Air ») pour le message de refus.
        const needByEl = new Map<string, { n: number; label: string }>();
        for (const lc of leadResourceCosts) {
          const k = lc.element ? normElement(lc.element) : "*";
          const prev = needByEl.get(k);
          needByEl.set(k, {
            n: (prev?.n ?? 0) + 1,
            label: lc.element ?? "",
          });
        }
        for (const [el, { n: need, label }] of needByEl) {
          const avail = producers.filter(
            (p) => el === "*" || normElement(p.element) === el,
          ).length;
          if (avail < need)
            return rejectMove(
              el === "*"
                ? "Pas assez de Ressources disponibles pour payer le coût."
                : `Pas assez de Ressources ${label} disponibles pour payer le coût.`,
            );
        }
      }
      // COÛT COMPOSÉ (`tapsSource` — Amulette Akwadala : requiresIncline + coût
      // de défausse) : l'activation incline AUSSI la source → elle doit être
      // dressée, et l'inclinaison est dispatchée AVANT l'enfilage du coût.
      if (atom.tapsSource) {
        if (inst.orientation !== "upright")
          return rejectMove("La carte est déjà inclinée.");
        dispatch({
          actor: seat,
          type: "SET_ORIENTATION",
          payload: { instanceId, orientation: "tapped" },
        });
      }
      // Verrou once-per-turn (émis uniquement sur les coûts de défausse paidOps,
      // cf. compileDiscardCountCost) : pose le jeton powerUses0 sur la source.
      if (atom.oncePerTurn)
        dispatch(incCounterVerb(seat, instanceId, "powerUses0", 1, true));
      enqueuePlayed(
        seat,
        [
          {
            seat,
            cardName: card.name,
            ops: atom.ops,
            sourceId: instanceId,
            // provenance de POUVOIR : la source du pouvoir activé (W54) — jamais
            // réécrite, contrairement à sourceId (actor-binding ci-dessous).
            powerSourceId: instanceId,
            // ACTOR-BINDING « Inclinez un de vos X : il/elle … » : le moteur réécrira
            // sourceId vers la créature choisie au paiement du coût (sujet du corps).
            ...(atom.actor === "costTarget"
              ? { actorBind: "costTarget" as const }
              : {}),
          },
        ],
        card.name,
        `Pouvoir activé — ${card.name} : « ${atom.text} »`,
      );
      return true;
    }
    // Un coût sacrificeSelf/banishSelf REMPLACE l'inclinaison (la source quitte le
    // jeu) : il n'exige donc pas une source dressée. Le garde « déjà inclinée » ne
    // vaut que pour un pouvoir à inclinaison (E4).
    const sacrifices =
      atom.cost === "sacrificeSelf" || atom.cost === "banishSelf";
    if (!sacrifices && inst.orientation !== "upright")
      return rejectMove("La carte est déjà inclinée.");
    // 706.5 — RÉACTION : idem chemin paidOps (Dora côté bloqueur). TABLE LIBRE :
    // pouvoir activable hors-tour en ligne non assisté.
    if (
      !canReactInCombat(seat) &&
      !manualTable.value &&
      state.value.turn.active !== perspective.value
    )
      return rejectMove("Ce n'est pas votre tour.");
    if (sacrifices) {
      // « Détruisez [cette carte] : … » (sacrifice → Défausse) OU « Bannissez
      // [cette carte] : … » (banishSelf → Exil, retiré de la partie) : le coût
      // remplace l'inclinaison. Le bannissement n'est PAS une destruction : la
      // source part en Exil de son propriétaire, sans XP.
      const isBanish = atom.cost === "banishSelf";
      dispatch(
        move(seat, {
          instanceId,
          from: inst.location,
          to: {
            zone: isBanish ? "exil" : "defausse",
            owner: inst.owner,
          },
          position: { at: "top" },
          visibility: { faceDown: false, visibleTo: "all" },
          preservesIdentity: false,
        }),
      );
    } else {
      dispatch({
        actor: seat,
        type: "SET_ORIENTATION",
        payload: { instanceId, orientation: "tapped" },
      });
    }
    // Journal du pouvoir activé — émis seulement s'il se résout (pas mis en attente
    // pour une fenêtre d'annulation Échec Critique), via enqueuePlayed.
    const activatedLog =
      atom.cost === "sacrificeSelf" || atom.cost === "banishSelf"
        ? `Pouvoir activé (${atom.cost === "banishSelf" ? "bannissement" : "sacrifice"}) — ${card.name} : « ${atom.text} »`
        : `Pouvoir activé — ${card.name} : « ${atom.text} »`;
    enqueuePlayed(
      seat,
      [
        {
          seat,
          cardName: card.name,
          ops: atom.ops,
          sourceId: instanceId,
          // provenance de POUVOIR : la source du pouvoir activé (W54).
          powerSourceId: instanceId,
        },
      ],
      card.name,
      activatedLog,
    );
    return true;
  }

  /** La carte sélectionnée a-t-elle un pouvoir à inclinaison activable ? */
  function hasTapPower(instanceId: string): boolean {
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    return (
      !!card &&
      tapPowers(card, inst?.face === "verso" ? "verso" : "recto").length > 0
    );
  }

  // Ops de ciblage NUISIBLES / de COÛT (pour juger si un pouvoir « purement
  // offensif » pourrait frapper quelqu'un). Sert au BOT (voir ci-dessous).
  const OFFENSIVE_TARGET_OPS = new Set([
    "damageTarget",
    "damageTargetByForce",
    "destroyTarget",
    "tapTarget",
    "banishTarget",
    "damageMultiTarget",
    "distributeDamage",
    "removeFromCombatTarget",
  ]);
  const POWER_COST_OPS = new Set([
    "costTapControlled",
    "costTapResource",
    "costPayX",
    "costDiscard",
    "costMillTop",
    "costDestroyControlled",
  ]);

  /**
   * POUR LE BOT — le pouvoir à inclinaison de `instanceId` est-il PUREMENT
   * OFFENSIF (coûts + ciblage nuisible, aucun rider bénéfique) et SANS aucune
   * cible ADVERSE légale ? Alors l'activer gaspillerait l'inclinaison (Tirlangue
   * « inflige 2 Dommages à l'Allié ou Héros » face à un Héros adverse embagé et
   * sans Allié exposé — hors de portée, 508.1b). Sonde les candidats via
   * `effectTargetIds` SANS rien incliner. `false` (le bot tente) pour tout
   * pouvoir non offensif ou portant un effet bénéfique.
   */
  function tapPowerLacksAdverseTarget(instanceId: string): boolean {
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    if (!inst || !card) return false;
    const atom = tapPowers(card, inst.face === "verso" ? "verso" : "recto")[0];
    if (!atom) return false;
    const offensive = atom.ops.filter((o) => OFFENSIVE_TARGET_OPS.has(o.op));
    if (!offensive.length) return false; // pas offensif → le bot tente
    // Purement offensif : chaque op est un coût ou un ciblage nuisible (pas de
    // pioche/soin/buff en rider qui vaudrait quand même l'inclinaison).
    const pureOffense = atom.ops.every(
      (o) => OFFENSIVE_TARGET_OPS.has(o.op) || POWER_COST_OPS.has(o.op),
    );
    if (!pureOffense) return false;
    const ctx = rulesCtx();
    const seat = inst.controller;
    // Fizzle si AUCUN op nuisible n'a de cible ADVERSE légale.
    return offensive.every((op) => {
      const ids = effectTargetIds(
        ctx,
        op as Parameters<typeof effectTargetIds>[1],
        seat,
      );
      return !ids.some((id) => state.value.instances[id]?.controller !== seat);
    });
  }

  /** Cette carte porte-t-elle un pouvoir ACTIVABLE DEPUIS LA MAIN (Polter Tofu) ?
   * Sert à l'UI : proposer le bouton « activer » sur une carte en main. */
  function hasHandPower(instanceId: string): boolean {
    const card = getCard(state.value.instances[instanceId]?.cardId ?? null);
    return !!card && handPowers(card).length > 0;
  }

  /** Le pouvoir-tap de cette carte exige-t-il un Porteur EN COMBAT (Dora) ?
   * Sert à l'UI : autoriser le bouton d'activation PENDANT un combat pour ce
   * seul cas (la légalité fine — tour/réaction/rôle du Porteur — reste jugée
   * par activateTapPower, refus expliqué en toast). */
  function tapPowerNeedsCombat(instanceId: string): boolean {
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    return (
      !!card &&
      !!tapPowers(card, inst?.face === "verso" ? "verso" : "recto")[0]
        ?.requiresBearerInCombat
    );
  }

  function toggleTap(instanceId: string): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    const tapped = inst.orientation === "tapped";
    // EN LIGNE (P2) : intention TAP/UNTAP (autorité serveur, gardée en tour).
    if (
      tryIntent(
        tapped ? { kind: "UNTAP", instanceId } : { kind: "TAP", instanceId },
      )
    )
      return;
    dispatch({
      actor: inst.controller,
      type: "SET_ORIENTATION",
      payload: { instanceId, orientation: tapped ? "upright" : "tapped" },
    });
  }

  /** Poser ou effacer un état de combat explicite (overlay attaquant / bloquant / cible / neutre + cible de la flèche) */
  function setCardCombatState(
    instanceId: string,
    combatState: "attacking" | "blocking" | "targeted" | null,
    combatTargetId?: string | null,
  ): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    const targetVal = combatState === null ? null : (combatTargetId ?? null);

    if (
      pushIntent({
        kind: "SET_COUNTER",
        instanceId,
        counter: "combatState",
        value: combatState,
      })
    ) {
      pushIntent({
        kind: "SET_COUNTER",
        instanceId,
        counter: "combatTargetId",
        value: targetVal,
      });
      return;
    }

    dispatch({
      actor: inst.controller,
      type: "SET_COUNTER",
      payload: { instanceId, counter: "combatState", value: combatState },
    });
    dispatch({
      actor: inst.controller,
      type: "SET_COUNTER",
      payload: { instanceId, counter: "combatTargetId", value: targetVal },
    });
  }

  /** Transfère le contrôle d'une carte d'un joueur vers un autre (ex: prise de contrôle adverse). */
  function transferControl(instanceId: string, targetSeat?: Seat): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    const inPlay =
      inst.location.zone === "monde" || inst.location.zone === "havreSac";
    if (!inPlay) return;

    const target = (targetSeat ?? otherSeat(inst.controller)) as Seat;
    const card = resolveInstanceCard(inst.cardId) ?? getCard(inst.cardId);
    const name = card?.name ?? "Carte";
    const targetName = players.value[target]?.name ?? target;

    if (online.value && onlineTransport?.submitIntent) {
      void pushIntent({
        kind: "SET_CONTROLLER",
        instanceId,
        controller: target,
      });
      return;
    }

    dispatch(
      setControllerVerb(perspective.value, instanceId, target),
      say(
        perspective.value,
        `🔄 Transfère le contrôle de ${name} à ${targetName}.`,
      ),
    );
  }

  /** Trouve la racine d'un porteur (si cardId est un équipement rattaché à une autre carte). */
  function findRootBearerId(id: string): string {
    for (const inst of Object.values(state.value.instances)) {
      if (inst.attachments?.includes(id)) {
        return findRootBearerId(inst.instanceId);
      }
    }
    return id;
  }

  /** Incliner toutes les cartes en jeu contrôlées par le joueur (Monde + Havre-Sac) */
  function tapAllOnBoard(seat?: Seat | unknown): void {
    const filterSeat =
      typeof seat === "string" ? (seat as Seat) : perspective.value;
    for (const inst of Object.values(state.value.instances)) {
      if (inst.location.zone === "monde" || inst.location.zone === "havreSac") {
        if (inst.controller === filterSeat) {
          if (inst.orientation !== "tapped") {
            if (tryIntent({ kind: "TAP", instanceId: inst.instanceId })) {
              continue;
            }
            dispatch({
              actor: inst.controller,
              type: "SET_ORIENTATION",
              payload: { instanceId: inst.instanceId, orientation: "tapped" },
            });
          }
        }
      }
    }
  }

  /** Redresser toutes les cartes en jeu contrôlées par le joueur (Monde + Havre-Sac) */
  function untapAllOnBoard(seat?: Seat | unknown): void {
    const filterSeat =
      typeof seat === "string" ? (seat as Seat) : perspective.value;
    for (const inst of Object.values(state.value.instances)) {
      if (inst.location.zone === "monde" || inst.location.zone === "havreSac") {
        if (inst.controller === filterSeat) {
          if (inst.orientation === "tapped") {
            if (tryIntent({ kind: "UNTAP", instanceId: inst.instanceId })) {
              continue;
            }
            dispatch({
              actor: inst.controller,
              type: "SET_ORIENTATION",
              payload: { instanceId: inst.instanceId, orientation: "upright" },
            });
          }
        }
      }
    }
  }

  /** Incliner toute la pile (le Porteur + tous ses Équipements attachés) */
  function tapStack(cardIdOrBearerId: string): void {
    const rootId = findRootBearerId(cardIdOrBearerId);
    const inst = state.value.instances[rootId];
    if (!inst) return;
    const ids = [rootId, ...(inst.attachments ?? [])];
    for (const id of ids) {
      const target = state.value.instances[id];
      if (target && target.orientation !== "tapped") {
        if (tryIntent({ kind: "TAP", instanceId: id })) {
          continue;
        }
        dispatch({
          actor: target.controller,
          type: "SET_ORIENTATION",
          payload: { instanceId: id, orientation: "tapped" },
        });
      }
    }
  }

  /** Redresser toute la pile (le Porteur + tous ses Équipements attachés) */
  function untapStack(cardIdOrBearerId: string): void {
    const rootId = findRootBearerId(cardIdOrBearerId);
    const inst = state.value.instances[rootId];
    if (!inst) return;
    const ids = [rootId, ...(inst.attachments ?? [])];
    for (const id of ids) {
      const target = state.value.instances[id];
      if (target && target.orientation === "tapped") {
        if (tryIntent({ kind: "UNTAP", instanceId: id })) {
          continue;
        }
        dispatch({
          actor: target.controller,
          type: "SET_ORIENTATION",
          payload: { instanceId: id, orientation: "upright" },
        });
      }
    }
  }

  function toggleFlip(instanceId: string): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    const nextFace = inst.face === "verso" ? "recto" : "verso";
    if (tryIntent({ kind: "SET_LEVEL", instanceId, face: nextFace })) return;
    dispatch(flipLevel(inst.controller, instanceId, nextFace));
  }

  /** Envoyer la carte du dessus de la Pioche vers la Défausse (Mill) */
  function millTopDeck(seat?: Seat): void {
    const targetSeat = (
      typeof seat === "string" ? seat : perspective.value
    ) as Seat;
    const topId = state.value.seats[targetSeat]?.pioche[0];
    if (!topId) return;
    moveTo(topId, { zone: "defausse", owner: targetSeat });
  }

  function detachCard(
    instanceId: string,
    toZone: "monde" | "havreSac" = "monde",
  ): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    const dest: ZoneRef =
      toZone === "monde"
        ? { zone: "monde" }
        : { zone: "havreSac", owner: inst.owner };
    if (
      tryIntent({
        kind: "DETACH",
        equipmentId: instanceId,
        to: dest,
        position: { at: "any" },
      })
    )
      return;
    dispatch(
      detach(
        inst.controller,
        instanceId,
        dest,
      ),
    );
  }

  function resetCounter(instanceId: string, counter: string): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    if (tryIntent({ kind: "SET_COUNTER", instanceId, counter, value: 0 })) return;
    dispatch(setCounterVerb(inst.controller, instanceId, counter, 0));
  }

  async function submitIntentWithRetry(intent: GameIntent): Promise<void> {
    if (!onlineTransport?.submitIntent) return;
    const gid = gameId.value;
    try {
      await onlineTransport.submitIntent(gid, intent);
    } catch (e) {
      const msg = (e as Error)?.message ?? String(e);
      if (msg.includes("OUT_OF_ORDER")) {
        pulling = false;
        await resyncFrom(lastSeq());
        await onlineTransport.submitIntent(gid, intent);
        return;
      }
      throw e;
    }
  }

  function getHeroBaseHp(card: unknown): number {
    if (!card) return 20;
    const h = card as {
      recto?: { stats?: Record<string, unknown> };
      stats?: Record<string, unknown>;
    };
    const s = h?.recto?.stats ?? h?.stats;
    const pv = (s?.pv ?? s?.hp ?? s?.vie ?? s?.heroHp) as unknown;
    return typeof pv === "number" && !Number.isNaN(pv) && pv > 0 ? pv : 20;
  }

  function getHavreSacMaxResistance(card: unknown): number {
    if (!card) return 0;
    const h = card as {
      recto?: { stats?: Record<string, unknown> };
      stats?: Record<string, unknown>;
    };
    const s = h?.recto?.stats ?? h?.stats;
    const res = (s?.resistance ?? s?.res) as unknown;
    return typeof res === "number" && !Number.isNaN(res) && res > 0 ? res : 0;
  }

  /** Réinitialiser la table d'un joueur : renvoie main, terrain, havre-sac, défausse et bannie au deck (hors Réserve), réinitialise le Héros et le Havre-Sac, et mélange. */
  async function resetTableAndDeck(seat?: Seat): Promise<void> {
    const s = (typeof seat === "string" ? seat : (mySeat.value ?? perspective.value)) as Seat;
    const heroId = state.value.seats[s]?.heroInstanceId;
    const havreSacId = state.value.seats[s]?.havreSacInstanceId;

    const heroInst = heroId ? state.value.instances[heroId] : null;
    const heroCard =
      (heroId ? instanceCardMap.get(heroId) : null) ??
      (heroInst?.cardId ? cardStore.cards.find((c) => c.id === heroInst.cardId) : null) ??
      activeDecks.value[s]?.hero;
    const baseHp = getHeroBaseHp(heroCard);

    const havreSacInst = havreSacId ? state.value.instances[havreSacId] : null;
    const havreSacCard =
      (havreSacId ? instanceCardMap.get(havreSacId) : null) ??
      (havreSacInst?.cardId ? cardStore.cards.find((c) => c.id === havreSacInst.cardId) : null) ??
      activeDecks.value[s]?.havreSac;
    const baseResistance = getHavreSacMaxResistance(havreSacCard);

    // Exclusion explicite de la zone Réserve : les cartes de Réserve restent immobiles.
    const targetInstances = Object.values(state.value.instances).filter(
      (inst) =>
        (inst.controller === s || inst.owner === s) &&
        inst.location.zone !== "reserve",
    );

    if (online.value && onlineTransport?.submitIntent) {
      const gid = gameId.value;

      try {
        for (const inst of targetInstances) {
          const id = inst.instanceId;

          if (id === heroId) {
            if (state.value.instances[id]?.location.zone !== "havreSac") {
              await submitIntentWithRetry({
                kind: "MOVE_CARD",
                instanceId: id,
                to: { zone: "havreSac", owner: s },
              });
            }
            if (state.value.instances[id]?.orientation === "tapped") {
              await submitIntentWithRetry({ kind: "UNTAP", instanceId: id });
            }
            if (state.value.instances[id]?.counters.hp !== baseHp) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "hp",
                value: baseHp,
              });
            }
            if (state.value.instances[id]?.counters.xp) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "xp",
                value: 0,
              });
            }
            if (state.value.instances[id]?.counters.combatState) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "combatState",
                value: null,
              });
            }
          } else if (id === havreSacId) {
            // Emplacement Socle = zone "monde".
            // Si pas dans le Socle : déplacer vers le Socle. Si déjà dans le Socle : ne pas déplacer.
            if (state.value.instances[id]?.location.zone !== "monde") {
              await submitIntentWithRetry({
                kind: "MOVE_CARD",
                instanceId: id,
                to: { zone: "monde" },
              });
            }
            if (state.value.instances[id]?.orientation === "tapped") {
              await submitIntentWithRetry({ kind: "UNTAP", instanceId: id });
            }
            if (state.value.instances[id]?.counters.resistance !== baseResistance) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "resistance",
                value: baseResistance,
              });
            }
            if (state.value.instances[id]?.counters.combatState) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "combatState",
                value: null,
              });
            }
          } else {
            if (state.value.instances[id]?.location.zone !== "pioche") {
              await submitIntentWithRetry({
                kind: "MOVE_CARD",
                instanceId: id,
                to: { zone: "pioche", owner: s },
                position: { at: "top" },
              });
            }
            if (state.value.instances[id]?.orientation === "tapped") {
              await submitIntentWithRetry({ kind: "UNTAP", instanceId: id });
            }
            if (state.value.instances[id]?.counters.damage) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "damage",
                value: 0,
              });
            }
            if (state.value.instances[id]?.counters.combatState) {
              await submitIntentWithRetry({
                kind: "SET_COUNTER",
                instanceId: id,
                counter: "combatState",
                value: null,
              });
            }
          }
        }

        await onlineTransport.submit(gid, {
          actor: s,
          type: "SHUFFLE",
          payload: { zone: { zone: "pioche", owner: s }, permutation: [] },
        });

        await onlineTransport.submit(gid, say(s, `🔄 ${playerName(s)} a réinitialisé sa table et son deck.`));
      } catch (e) {
        ruleError.value = `Erreur réinitialisation : ${String(e)}`;
      }
      return;
    }

    const drafts: DraftEvent[] = [];
    for (const inst of targetInstances) {
      const id = inst.instanceId;
      if (id === heroId) {
        if (inst.location.zone !== "havreSac") {
          drafts.push({
            actor: s,
            type: "MOVE",
            payload: {
              instanceId: id,
              from: inst.location,
              to: { zone: "havreSac", owner: s },
              position: { at: "bottom" },
              visibility: { faceDown: false, visibleTo: "all" },
              preservesIdentity: true,
            },
          });
        }
        if (inst.orientation === "tapped") {
          drafts.push({ actor: s, type: "SET_ORIENTATION", payload: { instanceId: id, orientation: "upright" } });
        }
        drafts.push(setCounterVerb(s, id, "hp", baseHp));
        drafts.push(setCounterVerb(s, id, "xp", 0));
        drafts.push(setCounterVerb(s, id, "combatState", null as never));
        drafts.push(setCounterVerb(s, id, "combatTargetId", null as never));
      } else if (id === havreSacId) {
        // Emplacement Socle = zone "monde".
        // Si pas dans le Socle : déplacer vers le Socle. Si déjà dans le Socle : ne pas déplacer.
        if (inst.location.zone !== "monde") {
          drafts.push({
            actor: s,
            type: "MOVE",
            payload: {
              instanceId: id,
              from: inst.location,
              to: { zone: "monde" },
              position: { at: "bottom" },
              visibility: { faceDown: false, visibleTo: "all" },
              preservesIdentity: true,
            },
          });
        }
        if (inst.orientation === "tapped") {
          drafts.push({ actor: s, type: "SET_ORIENTATION", payload: { instanceId: id, orientation: "upright" } });
        }
        drafts.push(setCounterVerb(s, id, "resistance", baseResistance));
        drafts.push(setCounterVerb(s, id, "combatState", null as never));
        drafts.push(setCounterVerb(s, id, "combatTargetId", null as never));
      } else {
        if (inst.location.zone !== "pioche") {
          drafts.push({
            actor: s,
            type: "MOVE",
            payload: {
              instanceId: id,
              from: inst.location,
              to: { zone: "pioche", owner: s },
              position: { at: "top" },
              visibility: { faceDown: true, visibleTo: "none" },
              preservesIdentity: false,
            },
          });
        }
        if (inst.orientation === "tapped") {
          drafts.push({ actor: s, type: "SET_ORIENTATION", payload: { instanceId: id, orientation: "upright" } });
        }
        drafts.push(setCounterVerb(s, id, "combatState", null as never));
        drafts.push(setCounterVerb(s, id, "combatTargetId", null as never));
        drafts.push(setCounterVerb(s, id, "damage", 0));
      }
    }

    drafts.push({
      actor: s,
      type: "SHUFFLE",
      payload: { zone: { zone: "pioche", owner: s }, permutation: [] },
    });

    drafts.push(say("system", `🔄 ${playerName(s)} a réinitialisé sa table et son deck.`));

    dispatch(...drafts);
  }

  function setTurnPhase(phase: TurnPhase): void {
    if (matchPhase.value !== "playing") return;
    if (phase === "fin") {
      for (const [id, inst] of Object.entries(state.value.instances)) {
        if (inst.counters?.combatState || inst.counters?.combatTargetId) {
          setCardCombatState(id, null, null);
        }
      }
    }
    dispatch(
      setPhase(perspective.value, {
        active: state.value.turn.active,
        number: state.value.turn.number,
        phase,
      }),
    );
  }

  function hideMyHand(): void {
    const seat = perspective.value;
    const ids = state.value.seats[seat]?.main ?? [];
    if (!ids.length) return;
    dispatch(unrevealHand(seat, [...ids], [otherSeat(seat)]));
  }

  const isMyHandRevealed = computed(() => {
    const seat = perspective.value;
    const oppSeat = otherSeat(seat);
    const ids = state.value.seats[seat]?.main ?? [];
    if (!ids.length) return false;
    return ids.every((id) =>
      state.value.instances[id]?.revealedTo?.includes(oppSeat),
    );
  });

  function revealMyDeck(): boolean {
    const seat = (online.value ? mySeat.value : perspective.value) as Seat;
    const ids = state.value.seats[seat]?.pioche ?? [];
    if (!ids.length) return rejectMove("Ta Pioche est vide.");
    const oppSeat = otherSeat(seat);
    dispatch(
      revealHand(seat, [...ids], [oppSeat]),
      say(seat, "👁 révèle son Deck à l'adversaire."),
    );
    return true;
  }

  function hideMyDeck(): void {
    const seat = (online.value ? mySeat.value : perspective.value) as Seat;
    const ids = state.value.seats[seat]?.pioche ?? [];
    if (!ids.length) return;
    const oppSeat = otherSeat(seat);
    dispatch(
      unrevealHand(seat, [...ids], [oppSeat]),
      say(seat, "🙈 masque son Deck à l'adversaire."),
    );
  }

  function toggleRevealMyDeck(): void {
    if (isMyDeckRevealed.value) {
      hideMyDeck();
    } else {
      revealMyDeck();
    }
  }

  const isMyDeckRevealed = computed(() => {
    const seat = (online.value ? mySeat.value : perspective.value) as Seat;
    const oppSeat = otherSeat(seat);
    const ids = state.value.seats[seat]?.pioche ?? [];
    if (!ids.length) return false;
    return ids.some((id) =>
      state.value.instances[id]?.revealedTo?.includes(oppSeat),
    );
  });

  const isOpponentDeckRevealed = computed(() => {
    const seat = (online.value ? mySeat.value : perspective.value) as Seat;
    const oppSeat = otherSeat(seat);
    const ids = state.value.seats[oppSeat]?.pioche ?? [];
    if (!ids.length) return false;
    return ids.some((id) =>
      state.value.instances[id]?.revealedTo?.includes(seat),
    );
  });

  function adjustCounter(
    instanceId: string,
    counter: string,
    delta: number,
  ): void {
    const inst = state.value.instances[instanceId];
    if (!inst) return;
    if (counter === "level") {
      const currentLvl = inst.counters.level || (inst.face === "verso" ? 2 : 1);
      const nextLvl = Math.max(1, currentLvl + delta);
      const nextFace = nextLvl >= 2 ? "verso" : "recto";
      if (
        tryIntent({
          kind: "SET_LEVEL",
          instanceId,
          level: nextLvl,
          face: nextFace,
        })
      )
        return;
      dispatch(flipLevel(inst.controller, instanceId, nextFace, nextLvl));
      checkVictory();
      return;
    }
    if (counter === "xp") {
      const currentXp = inst.counters.xp || 0;
      const nextXp = Math.max(0, currentXp + delta);
      const isLevel2 = nextXp >= 6;
      const nextFace: "recto" | "verso" = isLevel2 ? "verso" : "recto";
      const nextLvl =
        (inst.counters.level ?? 1) >= 3 ? inst.counters.level : isLevel2 ? 2 : 1;
      if (
        tryIntent({
          kind: "SET_LEVEL",
          instanceId,
          face: nextFace,
          level: nextLvl,
          xp: nextXp,
        })
      )
        return;
      dispatch(
        flipLevel(
          inst.controller,
          instanceId,
          nextFace,
          nextLvl,
          nextXp,
        ),
      );
      checkVictory();
      return;
    }
    // EN LIGNE (P2) : intention INC_COUNTER (autorité serveur, gardée en tour).
    if (tryIntent({ kind: "INC_COUNTER", instanceId, counter, delta })) return;
    dispatch(incCounterVerb(inst.controller, instanceId, counter, delta));
    checkVictory();
  }

  // ── Combat assisté (702–708) ─────────────────────────────────────────────
  const combat = ref<{
    step: "attackers" | "blockers" | "strikes" | "geant" | "riposte";
    target: CombatTarget | null;
    attackers: string[];
    blocks: Record<string, string>;
    /** 6105 : attackerId → bloqueur choisi pour encaisser sa Force. */
    strikes: Record<string, string>;
    /** Attaquant dont on choisit actuellement le bloqueur frappé. */
    strikeFor: string | null;
    /** 6135 : attackerId Géant → répartition { bloqueur|cible → n } (préremplie auto). */
    geantAssign: Record<string, Record<string, number>>;
    /** Géant dont on répartit actuellement la Force (étape « geant »). */
    geantFor: string | null;
    /** Géants dont la répartition a été CONFIRMÉE (ne repassent pas en étape). */
    geantConfirmed: string[];
    /** 707.1 : targetId → attaquant frappé par la riposte de la Cible. */
    ripostes: Record<string, string>;
    /** Cible en train de choisir sa riposte (étape riposte). */
    riposteFrom: string | null;
    /** Attaquants candidats à la riposte (≥2 → choix demandé). */
    riposteCandidates: string[];
    /** Bloqueur en attente d'assignation à un attaquant (≥2 attaquants). */
    pendingBlocker: string | null;
    /** 706.5 : siège qui réagit HORS de son tour (fenêtre de réaction). */
    reactingSeat: Seat | null;
    /**
     * Bloqueurs BONUS accordés ce combat AU-DELÀ de la limite de PM (Bond,
     * ruling : « peut amener le nombre de bloqueurs à dépasser les PM »). La
     * limite effective de combatToggleBlock devient `pm + bonusBlocks`. Portée
     * combat (l'objet est recréé à chaque combat, remis à null en fin).
     */
    bonusBlocks?: number;
  } | null>(null);

  /** Attaquants à duel multi-bloqueurs (sans Géant) sans frappe choisie. */
  function pendingStrikes(c: NonNullable<typeof combat.value>): string[] {
    const byAttacker = new Map<string, number>();
    for (const atk of Object.values(c.blocks))
      byAttacker.set(atk, (byAttacker.get(atk) ?? 0) + 1);
    const ctx = rulesCtx();
    return c.attackers.filter((a) => {
      if ((byAttacker.get(a) ?? 0) < 2) return false;
      if (c.strikes[a]) return false;
      // Géant EFFECTIF (imprimé OU conféré par jeton/Porteur) : il répartit sa
      // Force (étape « geant », 6135) — pas de choix de frappe 6105 en plus.
      return !effectiveKeywords(ctx, a).geant;
    });
  }

  /** Bloqueurs candidats à la frappe de l'attaquant courant. */
  const combatStrikeIds = computed(() => {
    const c = combat.value;
    if (!c || c.step !== "strikes" || !c.strikeFor) return [];
    return Object.entries(c.blocks)
      .filter(([, atk]) => atk === c.strikeFor)
      .map(([blocker]) => blocker);
  });

  /** Bloqueurs assignés à un attaquant donné (ordre stable des blocks). */
  function blockersOfAttacker(
    c: NonNullable<typeof combat.value>,
    attackerId: string,
  ): string[] {
    return Object.entries(c.blocks)
      .filter(([, atk]) => atk === attackerId)
      .map(([blocker]) => blocker);
  }

  /** Posture du combat en cours (rôles/Force pour les helpers 6135). */
  function stanceOfLocal(c: NonNullable<typeof combat.value>) {
    return {
      attackers: c.attackers,
      blocks: c.blocks,
      targetId:
        c.target && c.target.kind !== "havreSac" ? c.target.instanceId : null,
    };
  }

  /**
   * 6135 — Géants BLOQUÉS dont la répartition de Force reste à confirmer.
   * Un Géant à bloqueur unique SANS débordement possible (la politique auto ne
   * sert rien à la Cible) n'a qu'une seule répartition légale → pas d'étape.
   * Mot-clé lu via effectiveKeywords (Géant conféré par jeton/Porteur compris).
   */
  function pendingGeants(c: NonNullable<typeof combat.value>): string[] {
    if (!c.target) return [];
    const ctx = rulesCtx();
    return c.attackers.filter((a) => {
      const blockers = blockersOfAttacker(c, a);
      if (!blockers.length) return false;
      if (c.geantConfirmed.includes(a)) return false;
      if (!effectiveKeywords(ctx, a).geant) return false;
      if (blockers.length === 1) {
        const auto = autoGeantAssign(
          ctx,
          stanceOfLocal(c),
          a,
          blockers,
          c.target!.instanceId,
        );
        // Tout part sur l'unique bloqueur → aucune alternative légale.
        if ((auto[c.target!.instanceId] ?? 0) === 0) return false;
      }
      return true;
    });
  }

  /**
   * Enchaîne les CHOIX d'attaquant restants (frappe 6105 → répartition Géant
   * 6135), puis la riposte (707.1, local) et la résolution — chemin commun aux
   * confirmations d'étape (combatResolve / combatChooseStrike / combatGeantConfirm).
   */
  function combatContinue(): void {
    const c = combat.value;
    if (!c || !c.target) return;
    const strikes = pendingStrikes(c);
    if (strikes.length) {
      c.step = "strikes";
      c.strikeFor = strikes[0];
      return;
    }
    const geants = pendingGeants(c);
    if (geants.length) {
      const a = geants[0];
      c.step = "geant";
      c.geantFor = a;
      // Préremplissage : politique automatique (létal le moins cher d'abord),
      // que le joueur ajuste ensuite (façon MTGA).
      if (!c.geantAssign[a])
        c.geantAssign = {
          ...c.geantAssign,
          [a]: autoGeantAssign(
            rulesCtx(),
            stanceOfLocal(c),
            a,
            blockersOfAttacker(c, a),
            c.target.instanceId,
          ),
        };
      return;
    }
    // EN LIGNE : tous les choix d'attaquant faits → soumettre la résolution
    // (la riposte est portée par le blocage du défenseur, DECLARE_BLOCK).
    if (online.value) {
      c.step = "blockers";
      pushIntent({
        kind: "RESOLVE_COMBAT",
        strikes: c.strikes,
        geantAssign: c.geantAssign,
      });
      return;
    }
    // 707.1 — riposte : si ≥2 attaquants libres et pas encore choisi, demander.
    const cands = riposteCandidatesOf(c);
    if (cands.length >= 2 && !c.ripostes[c.target.instanceId]) {
      c.step = "riposte";
      c.riposteFrom = c.target.instanceId;
      c.riposteCandidates = cands;
      return;
    }
    doResolveCombat();
  }

  /** Candidats de répartition du Géant courant : ses bloqueurs + la Cible. */
  const combatGeantIds = computed(() => {
    const c = combat.value;
    if (!c || c.step !== "geant" || !c.geantFor || !c.target) return [];
    return [...blockersOfAttacker(c, c.geantFor), c.target.instanceId];
  });

  /** Motif d'invalidité de la répartition courante (null = confirmable). */
  const combatGeantReason = computed(() => {
    const c = combat.value;
    if (!c || c.step !== "geant" || !c.geantFor || !c.target) return null;
    return whyBadGeantAssign(
      rulesCtx(),
      stanceOfLocal(c),
      c.geantFor,
      blockersOfAttacker(c, c.geantFor),
      c.target.instanceId,
      c.geantAssign[c.geantFor] ?? {},
    );
  });

  /** Ajuste la part de Dommages du Géant courant vers `id` (bloqueur ou Cible). */
  function combatGeantAdjust(id: string, delta: number): void {
    const c = combat.value;
    if (!c || c.step !== "geant" || !c.geantFor) return;
    if (!combatGeantIds.value.includes(id)) return;
    const entry = { ...(c.geantAssign[c.geantFor] ?? {}) };
    const next = Math.max(0, (entry[id] ?? 0) + delta);
    // Plafond : la somme ne dépasse jamais la Force du Géant (le bouton + de
    // l'UI est désactivé à 0 restant ; garde symétrique ici).
    const sum =
      Object.entries(entry).reduce((s, [k, n]) => s + (k === id ? 0 : n), 0) +
      next;
    const force = effectiveForce(rulesCtx(), c.geantFor, stanceOfLocal(c));
    if (sum > force) return;
    if (next === 0) delete entry[id];
    else entry[id] = next;
    c.geantAssign = { ...c.geantAssign, [c.geantFor]: entry };
  }

  /** Confirme la répartition du Géant courant (6135) ; refus expliqué sinon. */
  function combatGeantConfirm(): boolean {
    const c = combat.value;
    if (!c || c.step !== "geant" || !c.geantFor) return false;
    const reason = combatGeantReason.value;
    if (reason) return rejectMove(reason);
    c.geantConfirmed = [...c.geantConfirmed, c.geantFor];
    c.geantFor = null;
    combatContinue();
    return true;
  }

  /** 707.1 — attaquants libres l'ayant frappée si la Cible est Allié/Héros. */
  function riposteCandidatesOf(c: NonNullable<typeof combat.value>): string[] {
    if (!c.target || c.target.kind === "havreSac") return [];
    const blocked = new Set(Object.values(c.blocks));
    return c.attackers.filter((a) => !blocked.has(a));
  }

  /** Attaquants ciblables par la riposte de la Cible (étape riposte). */
  const combatRiposteIds = computed(() =>
    combat.value?.step === "riposte" ? combat.value.riposteCandidates : [],
  );

  /**
   * ERGONOMIE DE RÉACTION (façon MTGA) : le siège REGARDÉ (perspective) est-il un
   * défenseur qui a AU MOINS une réaction légale MAINTENANT (une Action jouable en
   * réaction OU un pouvoir activable avec une cible utile) ? Pilote la bannière
   * « tu peux réagir » — qui NE s'affiche PAS s'il n'y a rien à faire (auto-skip).
   */
  const defenderCanReact = computed(() => {
    const seat = perspective.value;
    if (!canReactInCombat(seat)) return false;
    const ctx = rulesCtx();
    // une Action de la main jouable en réaction (légalité de tour relâchée) ?
    for (const id of boardOf(seat).main)
      if (whyCannotPlay(ctx, seat, id, true) === null) return true;
    // …ou un pouvoir à inclinaison activable et NON gaspillé (cible utile) ?
    for (const inst of Object.values(state.value.instances)) {
      if (inst.controller !== seat) continue;
      const zone = inst.location.zone;
      if (zone !== "monde" && zone !== "havreSac") continue;
      if (inst.orientation !== "upright") continue;
      if (
        hasTapPower(inst.instanceId) &&
        !tapPowerLacksAdverseTarget(inst.instanceId)
      )
        return true;
    }
    return false;
  });

  /** Choisit le bloqueur frappé par l'attaquant courant (6105). */
  function combatChooseStrike(blockerId: string): void {
    const c = combat.value;
    if (!c || c.step !== "strikes" || !c.strikeFor) return;
    if (!combatStrikeIds.value.includes(blockerId)) return;
    c.strikes = { ...c.strikes, [c.strikeFor]: blockerId };
    const next = pendingStrikes(c);
    if (next.length) {
      c.strikeFor = next[0];
      return;
    }
    // Toutes les frappes choisies → chaîne commune (Géant 6135, riposte,
    // résolution locale ou soumission en ligne).
    c.strikeFor = null;
    combatContinue();
  }

  const combatAttackerIds = computed(() =>
    combat.value?.step === "attackers"
      ? eligibleAttackers(rulesCtx(), turn.value.active)
      : [],
  );
  const combatTargetIds = computed(() =>
    combat.value?.step === "attackers"
      ? eligibleTargets(rulesCtx(), turn.value.active).map((t) => t.instanceId)
      : [],
  );
  const combatBlockerIds = computed(() => {
    const c = combat.value;
    if (c?.step !== "blockers" || !c.target) return [];
    const def = otherSeat(turn.value.active);
    // Agilité (glossaire) : un bloqueur est sélectionnable s'il peut bloquer AU
    // MOINS un attaquant déclaré. L'union sur les attaquants garde un bloqueur
    // sans Agilité éligible tant qu'un attaquant sans Agilité existe ; il n'est
    // exclu que si TOUS les attaquants possèdent Agilité.
    const ctx = rulesCtx();
    const attackers = c.attackers.length ? c.attackers : [null];
    const union = new Set<string>();
    for (const a of attackers)
      for (const id of eligibleBlockers(ctx, def, c.target, a)) union.add(id);
    return [...union];
  });
  /** Attaquants légaux du joueur actif HORS combat — gate du bouton « Attaquer ». */
  const eligibleAttackerIds = computed(() => {
    const ctx = rulesCtx();
    ctx.state.options = { ...ctx.state.options, bypassSummoningSickness: true };
    return eligibleAttackers(ctx, turn.value.active);
  });
  /** Une attaque peut-elle être déclarée maintenant ? (tour, phase, 1/tour, premier tour) */
  const canDeclareAttack = computed(
    () =>
      whyCannotDeclareAttack(
        rulesCtx(),
        turn.value.active,
        attackedThisTurn(turn.value.active),
      ) === null,
  );

  // ── Coordination du combat EN LIGNE (P3) — dérivée du journal `state.combat`.
  /** L'attaquant peut résoudre : le défenseur a déclaré ses blocages (« resolve »). */
  const combatCanResolve = computed(() => {
    if (!combat.value) return false;
    if (!online.value) return combat.value.step === "blockers"; // local : l'attaquant pilote
    const sc = state.value.combat;
    return !!sc && sc.step === "resolve" && sc.attackerSeat === mySeat.value;
  });
  /** Je suis le défenseur, à qui de déclarer ses blocages (fenêtre de réaction). */
  const combatCanConfirmBlocks = computed(() => {
    if (!online.value) return false;
    const sc = state.value.combat;
    return !!sc && sc.step === "blockers" && sc.attackerSeat !== mySeat.value;
  });
  /** Je suis l'attaquant, en attente des blocages adverses. */
  const combatWaitingForBlocks = computed(() => {
    if (!online.value) return false;
    const sc = state.value.combat;
    return !!sc && sc.step === "blockers" && sc.attackerSeat === mySeat.value;
  });

  /**
   * Aperçu du combat AVANT résolution : simule `resolveCombat` en LECTURE (pure,
   * aucun dispatch) pour projeter qui meurt (`lethal`) et les PV/Résistance des
   * Héros/Havre-Sac APRÈS (`hpAfter`). Réactif aux déclarations en cours (le
   * défenseur voit l'effet de ses blocages, l'attaquant celui de sa déclaration).
   * `null` hors combat ou si non calculable.
   */
  const combatPreview = computed<{
    lethal: string[];
    hpAfter: Record<string, number>;
  } | null>(() => {
    const c = combat.value;
    if (!c || !c.target || !c.attackers.length) return null;
    let result;
    try {
      result = resolveCombat(
        rulesCtx(),
        {
          attackerSeat: turn.value.active, // l'attaquant = le joueur actif
          target: c.target,
          attackers: c.attackers,
          blocks: c.blocks,
          strikes: c.strikes,
          ripostes: c.ripostes,
          geantAssign: c.geantAssign,
        },
        activeGlobalMods(rulesCtx()),
      );
    } catch (e) {
      // Le dry-run ne doit jamais casser l'UI, mais une exception ici cache un
      // vrai bug de résolution : on la trace (sans la propager).
      console.warn("[combatPreview] résolution à blanc échouée :", e);
      return null;
    }
    const hpAfter: Record<string, number> = {};
    for (const ev of result.events) {
      if (ev.type !== "INC_COUNTER") continue;
      const p = ev.payload as {
        instanceId: string;
        counter: string;
        delta: number;
      };
      if (p.counter !== "hp" && p.counter !== "resistance") continue;
      const cur =
        (
          state.value.instances[p.instanceId]?.counters as Record<
            string,
            number
          >
        )?.[p.counter] ?? 0;
      hpAfter[p.instanceId] = (hpAfter[p.instanceId] ?? cur) + p.delta;
    }
    const lethal = new Set(result.destroyed);
    // Un Héros tombé à ≤ 0 PV n'est pas "détruit" (winner) mais on le marque ☠.
    for (const [id, hp] of Object.entries(hpAfter)) {
      const inst = state.value.instances[id];
      if (
        inst &&
        state.value.seats[inst.controller]?.heroInstanceId === id &&
        hp <= 0
      )
        lethal.add(id);
    }
    return { lethal: [...lethal], hpAfter };
  });

  /** « Mana » disponible par Élément : producteurs redressés du siège (4261). */
  function resourcesOf(seat: Seat): Record<string, number> {
    const out: Record<string, number> = {};
    for (const p of resourceProducers(rulesCtx(), seat))
      out[p.element] = (out[p.element] ?? 0) + 1;
    return out;
  }

  /** Ouvre la déclaration d'attaque (1/tour, jamais au premier tour). */
  function beginCombat(firstAttacker?: string): boolean {
    const err = whyCannotDeclareAttack(
      rulesCtx(),
      perspective.value,
      attackedThisTurn(perspective.value),
    );
    if (err) return rejectMove(err);
    combat.value = {
      step: "attackers",
      target: null,
      attackers: [],
      blocks: {},
      strikes: {},
      strikeFor: null,
      geantAssign: {},
      geantFor: null,
      geantConfirmed: [],
      ripostes: {},
      riposteFrom: null,
      riposteCandidates: [],
      pendingBlocker: null,
      reactingSeat: null,
    };
    if (firstAttacker) combatToggleAttacker(firstAttacker);
    return true;
  }

  function combatToggleAttacker(instanceId: string): void {
    const c = combat.value;
    if (!c || c.step !== "attackers") return;
    if (c.attackers.includes(instanceId)) {
      c.attackers = c.attackers.filter((a) => a !== instanceId);
      return;
    }
    // Siège de la DÉCLARATION = le joueur ACTIF (703), PAS la perspective : en
    // solo mono-écran, la vue reste côté humain pendant le combat du BOT —
    // juger par `perspective` rendait le bot incapable d'ajouter un attaquant
    // (retour silencieux) et figeait la partie (stall détecté au playtest).
    const atkSeat = turn.value.active;
    if (!eligibleAttackers(rulesCtx(), atkSeat).includes(instanceId)) {
      const inst = state.value.instances[instanceId];
      if (inst && inst.controller === atkSeat) {
        ruleError.value =
          "Cette carte ne peut pas attaquer (inclinée, arrivée ce tour, ou type non combattant).";
      }
      return;
    }
    // 703 + ruling Bruss : le +1 PM d'un « Quand il attaque » s'applique AVANT
    // la vérification de légalité de la déclaration (jetons pas encore posés).
    const ctxNow = rulesCtx();
    const cap =
      pmOf(ctxNow, atkSeat) +
      attackPmBonus(ctxNow, [...c.attackers, instanceId]);
    if (c.attackers.length >= cap) {
      ruleError.value = `Maximum ${cap} attaquant(s) — limite de PM (703).`;
      return;
    }
    c.attackers = [...c.attackers, instanceId];
  }

  function combatChooseTarget(instanceId: string): void {
    const c = combat.value;
    if (!c || c.step !== "attackers") return;
    // Re-cliquer la cible déjà désignée la désélectionne (même logique de bascule
    // que pour les attaquants).
    if (c.target?.instanceId === instanceId) {
      c.target = null;
      return;
    }
    // Même règle que combatToggleAttacker : la cible est jugée pour le joueur
    // ACTIF (l'attaquant, 702.2) — pas pour la perspective (vue humaine
    // pendant le combat du bot → le bot ne pouvait JAMAIS viser : stall).
    const t = eligibleTargets(rulesCtx(), turn.value.active).find(
      (x) => x.instanceId === instanceId,
    );
    // refus EXPLIQUÉ (jamais silencieux), comme l'attaque et le blocage (702.2).
    if (t) c.target = t;
    else
      ruleError.value =
        "Cible illégale : vise le Héros, un Allié du Monde ou le Havre-Sac adverse (702.2).";
  }

  function combatConfirmAttackers(): boolean {
    const c = combat.value;
    if (!c) return false;
    if (!c.target)
      return rejectMove(
        "Choisis une cible : Héros, Allié ou Havre-Sac adverse (702.2).",
      );
    if (!c.attackers.length)
      return rejectMove("Déclare au moins un attaquant redressé.");
    // EN LIGNE (P3) : on soumet l'intention DECLARE_ATTACK — le serveur valide,
    // incline les attaquants et ouvre le combat (SET_COMBAT diffusé aux deux).
    // On passe optimistement en « blockers » (attente des blocages adverses) ;
    // l'echo réaligne via reconcileCombat.
    if (online.value) {
      const ok = pushIntent({
        kind: "DECLARE_ATTACK",
        attackers: c.attackers,
        target: c.target,
      });
      if (ok) {
        c.step = "blockers";
        return true;
      }
    }
    const seat = turn.value.active;
    // 703 / A6 — l'inclinaison des attaquants part de la DÉCLARATION (et non
    // de la résolution) : les jetons posés par « Quand [self] attaque »
    // (Bruss) doivent l'être AVANT les frappes.
    // Attaquants qui s'inclinent RÉELLEMENT à cette déclaration (dressés AVANT le
    // dispatch des inclinaisons). Un attaquant déjà incliné (tapé par un effet
    // tiers avant la confirmation) « attaque » mais ne « s'incline » pas — la
    // distinction sert à Glyphe (glypheFrames ne vise que les nouveaux inclinés).
    const newlyInclined = new Set(
      c.attackers.filter(
        (id) => state.value.instances[id]?.orientation !== "tapped",
      ),
    );
    // « … qui vient de s'incliner » (Flèche d'Immolation) : marque les attaquants
    // qui s'inclinent MAINTENANT avec `justInclined` (réinitialisé : on efface les
    // marques d'une déclaration précédente, puis on pose sur les nouveaux). Purgé
    // en fin de tour (TURN_TOKENS) ; la Réaction ne se joue qu'en fenêtre de
    // réaction, juste après cette déclaration.
    const justInc: DraftEvent[] = [];
    for (const inst of Object.values(state.value.instances))
      if (inst.counters.tokens?.justInclined)
        justInc.push(
          setCounterVerb(seat, inst.instanceId, "justInclined", 0, true),
        );
    for (const id of newlyInclined)
      justInc.push(setCounterVerb(seat, id, "justInclined", 1, true));
    if (justInc.length) dispatch(...justInc);
    c.step = "blockers";
    // 804.5 — bus de déclenchement : « Quand [self] attaque ».
    const declared: RuleEvent[] = c.attackers.map((id) => ({
      kind: "attackerDeclared",
      seat,
      instanceId: id,
      inclined: newlyInclined.has(id),
    }));
    if (assistEffects.value)
      engine.enqueueTriggered(collectTriggeredEffects(rulesCtx(), declared));
    return true;
  }

  /**
   * Le défenseur (même écran) déclare un bloqueur. 1 seul attaquant → assigné
   * d'office ; ≥2 attaquants → met le bloqueur « en attente » (pendingBlocker),
   * le défenseur choisit ensuite l'attaquant via combatChooseBlockTarget (704).
   */
  function combatToggleBlock(blockerId: string): void {
    const c = combat.value;
    if (!c || c.step !== "blockers" || !c.target) return;
    // EN LIGNE : seul le DÉFENSEUR (≠ joueur actif) assemble les blocages. Sans
    // cette garde, l'attaquant (qui voit aussi l'étape « blockers ») pourrait
    // muter ses blocages localement → désync (le serveur les rejetterait).
    if (online.value && otherSeat(turn.value.active) !== mySeat.value) return;
    if (c.blocks[blockerId]) {
      const rest = { ...c.blocks };
      delete rest[blockerId];
      c.blocks = rest;
      if (c.pendingBlocker === blockerId) c.pendingBlocker = null;
      return;
    }
    const def = otherSeat(turn.value.active);
    if (!eligibleBlockers(rulesCtx(), def, c.target).includes(blockerId)) {
      // refus EXPLIQUÉ (jamais silencieux) : pouvoir continu ou état
      const inst = state.value.instances[blockerId];
      if (inst && inst.controller === def) {
        const card = getCard(inst.cardId);
        ruleError.value = cannotBlock(rulesCtx(), blockerId)
          ? `${card?.name ?? "Cette carte"} ne peut pas bloquer.`
          : "Cette carte ne peut pas bloquer (inclinée, cible de l'attaque, ou type non combattant).";
      }
      return;
    }
    // Limite de PM (704) + bloqueurs BONUS accordés ce combat (Bond, 706.5).
    const limit = pmOf(rulesCtx(), def) + (c.bonusBlocks ?? 0);
    if (Object.keys(c.blocks).length >= limit) {
      ruleError.value = `Maximum ${limit} bloqueur(s) — limite de PM (704).`;
      return;
    }
    // 704 — assignation : 1 seul attaquant → auto ; sinon le défenseur choisit
    // (clic du bloqueur puis clic de l'attaquant via combatChooseBlockTarget).
    if (c.attackers.length === 1) {
      c.blocks = { ...c.blocks, [blockerId]: c.attackers[0] };
    } else {
      c.pendingBlocker = blockerId;
    }
  }

  /** Le défenseur assigne le bloqueur en attente à un attaquant (704). */
  function combatChooseBlockTarget(attackerId: string): void {
    const c = combat.value;
    if (!c || c.step !== "blockers" || !c.pendingBlocker) return;
    if (online.value && otherSeat(turn.value.active) !== mySeat.value) return;
    if (!c.attackers.includes(attackerId)) return;
    // 704/Agilité — la validation à la mise en attente (combatToggleBlock) ne teste
    // que la cible (c.target), pas l'attaquant choisi ici. On revérifie donc que ce
    // bloqueur peut LÉGALEMENT bloquer CET attaquant : un attaquant avec Agilité ne
    // peut être bloqué que par un bloqueur possédant Agilité (sinon l'assignation
    // multi-attaquants contournerait le mot-clé).
    if (blockerBlockedByAgilite(rulesCtx(), c.pendingBlocker, attackerId)) {
      const atkName = getCard(
        state.value.instances[attackerId]?.cardId ?? null,
      )?.name;
      ruleError.value = `${atkName ?? "Cet attaquant"} a Agilité : seul un bloqueur avec Agilité peut le bloquer (704).`;
      return;
    }
    c.blocks = { ...c.blocks, [c.pendingBlocker]: attackerId };
    c.pendingBlocker = null;
  }

  /**
   * Demande de résolution : si des duels multi-bloqueurs attendent le choix
   * du bloqueur frappé (6105), ouvre l'étape « strikes » ; sinon résout.
   */
  function combatResolve(): void {
    const c = combat.value;
    if (!c || !c.target) return;
    // EN LIGNE (P3) : l'attaquant soumet RESOLVE_COMBAT (le défenseur a déjà
    // déclaré ses blocages → state.combat.step === "resolve"). Le serveur
    // applique resolveCombat et clôt le combat (echo). La riposte (707.1) est
    // portée par le blocage du défenseur (DECLARE_BLOCK).
    // Sécurité (local) : si une réaction traînait, on la clôt et on rend la
    // main à l'attaquant avant de résoudre.
    if (!online.value && c.reactingSeat) {
      c.reactingSeat = null;
      perspective.value = turn.value.active;
    }
    // Chaîne commune des choix d'attaquant (frappes 6105 → Géant 6135) puis
    // riposte (707.1, local) / soumission RESOLVE_COMBAT (en ligne).
    combatContinue();
  }

  /**
   * EN LIGNE (P3) : le DÉFENSEUR confirme ses blocages (même vides = « laisser
   * passer ») → intention DECLARE_BLOCK. Le serveur passe le combat en
   * « resolve » : l'attaquant pourra alors résoudre. Inopérant hors-ligne (en
   * hot-seat l'attaquant pilote tout).
   */
  function combatConfirmBlocks(): void {
    const c = combat.value;
    if (!c || !online.value) return;
    // 707.1 : si ≥2 attaquants libres frappent une Cible Allié/Héros et qu'aucune
    // riposte n'est encore choisie, le défenseur choisit LOCALEMENT l'attaquant
    // riposté avant de soumettre (sinon défaut serveur = premier attaquant).
    const cands = riposteCandidatesOf(c);
    if (c.target && cands.length >= 2 && !c.ripostes[c.target.instanceId]) {
      c.step = "riposte";
      c.riposteFrom = c.target.instanceId;
      c.riposteCandidates = cands;
      return;
    }
    pushIntent({
      kind: "DECLARE_BLOCK",
      blocks: c.blocks,
      ripostes: c.ripostes,
    });
  }

  /** 706.5 — l'attaquant cède la main au défenseur pour réagir avant résolution. */
  function combatOfferReaction(): void {
    // EN LIGNE, aucune passation : le défenseur agit sur SON client (le combat
    // est au journal). La fenêtre de réaction hot-seat ne s'applique qu'en local.
    if (online.value) return;
    const c = combat.value;
    if (!c || c.step !== "blockers") return;
    const def = otherSeat(turn.value.active);
    c.reactingSeat = def;
    perspective.value = def;
    // SOLO (vs bot) : pas de passation d'appareil pour l'humain — sa fenêtre de
    // réaction s'ouvre direct sur son écran. Seul le tour du BOT garde l'overlay
    // « Tour adverse » (masque sa main ; le driver la clôt). En hot-seat : toujours.
    passPending.value = botSeat.value ? def === botSeat.value : true;
  }

  /** Fin de la réaction du défenseur : retour à l'attaquant pour résoudre. */
  function combatEndReaction(): void {
    const c = combat.value;
    if (!c) return;
    c.reactingSeat = null;
    perspective.value = turn.value.active;
    passPending.value = false;
  }

  /** Le défenseur choisit l'attaquant frappé par la riposte de la Cible (707.1). */
  function combatChooseRiposte(attackerId: string): void {
    const c = combat.value;
    if (!c || c.step !== "riposte" || !c.riposteFrom) return;
    if (!c.riposteCandidates.includes(attackerId)) return;
    c.ripostes = { ...c.ripostes, [c.riposteFrom]: attackerId };
    // EN LIGNE : la riposte choisie, on revient à l'état partagé et on soumet le
    // blocage (avec la riposte). En local, on enchaîne sur la résolution.
    if (online.value) {
      c.step = "blockers";
      pushIntent({
        kind: "DECLARE_BLOCK",
        blocks: c.blocks,
        ripostes: c.ripostes,
      });
      return;
    }
    doResolveCombat();
  }

  function doResolveCombat(): void {
    const c = combat.value;
    if (!c || !c.target) return;
    // KANIGROU (W75) : avant de résoudre, si un Kanigrou EN COMBAT prendrait des
    // Dommages (dry-run pur), on ouvre le mini-jeu Chi-Fu-Mi pour LE PREMIER — sa
    // résolution (bouclier / destruction / déclin) relance doResolveCombat, jusqu'à
    // ce qu'aucun ne soit plus « sur le point de recevoir des Dommages ».
    // EN LIGNE, jamais le mini-jeu : le combat est résolu par le serveur
    // (RESOLVE_COMBAT) et le Chi-Fu-Mi est un état LOCAL hot-seat sans intent
    // cross-client — s'il s'ouvrait ici (chemin local résiduel en ligne),
    // `pendingChifumi` ne pourrait jamais se résoudre et bloquerait `endTurn`
    // à vie (#6). Le bouclier Kanigrou est alors un effet non couvert en ligne.
    if (assistEffects.value && !online.value) {
      const under = kanigrouUnderFire(c);
      if (under.length) {
        openChifumi(under[0]);
        return;
      }
    }
    const result = resolveCombat(
      rulesCtx(),
      {
        attackerSeat: turn.value.active,
        target: c.target,
        attackers: c.attackers,
        blocks: c.blocks,
        strikes: c.strikes,
        ripostes: c.ripostes,
        geantAssign: c.geantAssign,
      },
      activeGlobalMods(rulesCtx()),
    );
    dispatch(
      ...result.events,
      ...result.log.map((l) => say(turn.value.active, l)),
    );
    // 804.7 — déclenchés des Dommages infligés (après la résolution complète).
    if (assistEffects.value)
      engine.enqueueTriggered(
        collectTriggeredEffects(rulesCtx(), result.ruleEvents),
      );
    attackedOnTurn.value = turn.value.number;
    combat.value = null;
    // KANIGROU : les boucliers Chi-Fu-Mi sont ONE-SHOT (« ces Dommages / le prochain
    // paquet ») → on les retire après la résolution, et on purge les déclins.
    const shielded = Object.values(state.value.instances).filter(
      (i) => (i.counters.tokens?.chifumiShield ?? 0) > 0,
    );
    if (shielded.length)
      dispatch(
        ...shielded.map((i) =>
          setCounterVerb(i.controller, i.instanceId, "chifumiShield", 0, true),
        ),
      );
    // KANIGROU : destruction APRÈS combat des Kanigrous ayant PERDU (blocage resté
    // valide) — par leur propre pouvoir → aucun XP adverse (noXpFor = adversaire).
    for (const kid of chifumiDoomed.value) {
      const inst = state.value.instances[kid];
      if (
        inst &&
        (inst.location.zone === "monde" || inst.location.zone === "havreSac")
      ) {
        const res = resolveDestroyTarget(
          rulesCtx(),
          inst.controller,
          kid,
          otherSeat(inst.controller),
        );
        dispatch(...res.events, ...res.log.map((l) => say(inst.controller, l)));
      }
    }
    chifumiDeclined.value = new Set();
    chifumiDoomed.value = new Set();
    // Fin de partie : on délègue TOUJOURS à checkVictory (sauvetage d'égalité
    // 103.3 + victoryFromState), JAMAIS à result.winner. Sur un double-KO
    // simultané (Héros↔Héros mutuellement létal, ex. riposte 707.1), result.winner
    // désignait un vainqueur arbitraire (ordre de Map) au lieu d'appliquer
    // l'égalité — divergence avec le serveur, qui n'utilise que victoryFromState.
    checkVictory();
  }

  /**
   * KANIGROU : purge TOTALE de l'état Chi-Fu-Mi (fenêtre ouverte + boucliers déjà
   * posés + marques de destruction/déclin). Appelée quand un combat est annulé en
   * plein mini-jeu — sinon un `chifumiShield` orphelin annulerait un paquet d'un
   * combat FUTUR, ou un Kanigrou `chifumiDoomed` serait détruit plus tard.
   */
  function resetChifumiState(): void {
    const shielded = Object.values(state.value.instances).filter(
      (i) => (i.counters.tokens?.chifumiShield ?? 0) > 0,
    );
    if (shielded.length)
      dispatch(
        ...shielded.map((i) =>
          setCounterVerb(i.controller, i.instanceId, "chifumiShield", 0, true),
        ),
      );
    pendingChifumi.value = null;
    chifumiDeclined.value = new Set();
    chifumiDoomed.value = new Set();
  }

  function combatCancel(): void {
    const c = combat.value;
    // KANIGROU : un combat annulé en plein Chi-Fu-Mi doit purger l'état du mini-jeu
    // (fenêtre + boucliers/marques déjà posés) — sinon fuite sur un combat futur.
    if (pendingChifumi.value) resetChifumiState();
    // EN LIGNE (P3) : si le combat est DÉJÀ déclaré côté serveur, on soumet
    // CANCEL_COMBAT (le serveur redresse les attaquants + clôt). S'il n'est
    // qu'en assemblage local (pas encore déclaré), on ferme juste le ref local.
    if (online.value) {
      if (state.value.combat) pushIntent({ kind: "CANCEL_COMBAT" });
      else combat.value = null;
      return;
    }
    // NB : l'anti-scouting « pas d'annulation après les blocages » est appliqué
    // par l'AUTORITÉ SERVEUR (resolveIntent CANCEL_COMBAT, step "resolve") — c'est
    // là qu'un adversaire pourrait sonder puis annuler. En LOCAL (hot-seat / solo
    // vs bot), le ref de combat suit un autre modèle d'étapes et l'annulation
    // reste une commodité ; on n'y duplique pas la garde.
    // Annuler APRÈS la déclaration : les attaquants ont été inclinés à la
    // déclaration (A6). On les redresse pour ne pas laisser le joueur avec des
    // cartes tapées « pour rien » s'il renonce au combat.
    if (c && c.step !== "attackers") {
      const seat = turn.value.active;
      const untaps: DraftEvent[] = c.attackers
        .filter((id) => state.value.instances[id]?.orientation === "tapped")
        .map(
          (id): DraftEvent => ({
            actor: seat,
            type: "SET_ORIENTATION",
            payload: { instanceId: id, orientation: "upright" },
          }),
        );
      if (untaps.length) dispatch(...untaps);
    }
    combat.value = null;
  }

  /**
   * Force EFFECTIVE d'une instance en jeu pour l'UI (812.2/805) :
   * base|taille de main + auras + « tant qu'il bloque » + jetons. `delta` =
   * écart à la Force imprimée (pastille verte si > 0, rouge si < 0).
   * `null` hors du jeu ou pour les cartes sans Force (Zones, Havre-Sac…).
   */
  function effectiveForceOf(
    instanceId: string,
  ): { value: number; delta: number } | null {
    const inst = state.value.instances[instanceId];
    if (!inst) return null;
    const zone = inst.location.zone;
    if (zone !== "monde" && zone !== "havreSac") return null;
    const card = getCard(inst.cardId);
    if (!card || (card.mainType !== "Allié" && card.mainType !== "Héros"))
      return null;
    const value = effectiveForce(rulesCtx(), instanceId, currentStance());
    const printed = forceValue(card, inst.face === "verso" ? "verso" : "recto");
    return { value, delta: value - printed };
  }

  /**
   * Affordance « la carte de MA main est-elle jouable MAINTENANT ? » (comme MTGA) :
   * `null` = jouable ; sinon la raison (tour/phase/coût/1er tour…). Basé sur la
   * MÊME légalité que le vrai jeu (whyCannotPlay), du point de vue du siège affiché.
   * Ne se prononce que pour une carte de la main du joueur en cours de partie.
   */
  function cannotPlayReason(instanceId: string): string | null {
    if (matchPhase.value !== "playing") return "Partie non en cours.";
    const seat = perspective.value;
    const inst = state.value.instances[instanceId];
    if (!inst || inst.location.zone !== "main" || inst.controller !== seat)
      return "Pas dans ta main.";
    // En réaction (défenseur d'un combat déclaré, 706.5), on joue hors de son tour.
    const reaction = canReactInCombat(seat);
    return whyCannotPlay(rulesCtx(), seat, instanceId, reaction);
  }

  /**
   * A19 — FABRICATION (Recette, 418.6) : cette carte de MA main est-elle
   * fabricable maintenant ? `null` = oui ; sinon la raison (pas de Recette /
   * pas d'Artisan du Métier dressé / Défausse insuffisante / tour-phase).
   * Miroir store de rules/legality.whyCannotCraft, du point de vue du siège
   * affiché — sert l'UI (bouton « Fabriquer ») et la vague W-craft-2.
   */
  function whyCannotCraftFromHand(instanceId: string): string | null {
    if (matchPhase.value !== "playing") return "Partie non en cours.";
    if (online.value)
      return "La fabrication n'est pas encore disponible en ligne.";
    return whyCannotCraft(rulesCtx(), perspective.value, instanceId);
  }

  /**
   * A19 — FABRIQUER la carte (305.4/418.6) : enfile la séquence de coût de
   * Recette [incliner l'Artisan du Métier (choix), recycler N cartes de
   * l'Élément depuis la Défausse (choix), jouer la carte SANS coût]. Chaque
   * étape est interactive et ANNULABLE tant que rien n'est consommé (les ops
   * de coût abandonnent la frame sans exécuter la suite — l'Équipement reste
   * en main). Le jeu final passe par playFromHand mode franc : choix du
   * Porteur (Équipement), zone d'arrivée (Salle → Havre-Sac), effets
   * d'apparition.
   */
  function craftFromHand(instanceId: string): boolean {
    const reason = whyCannotCraftFromHand(instanceId);
    if (reason) return rejectMove(reason);
    const inst = state.value.instances[instanceId];
    const card = getCard(inst?.cardId ?? null);
    const recette = recetteOf(card);
    if (!card || !recette) return rejectMove("Cette carte n'a pas de Recette.");
    dispatch(
      say(
        perspective.value,
        `${playerName(perspective.value)} fabrique ${card.name} — Recette : ${recette.metier}, ${recette.n} carte(s) ${recette.element} (418.6).`,
      ),
    );
    engine.enqueueEffect({
      seat: perspective.value,
      cardName: card.name,
      sourceId: instanceId,
      ops: [
        {
          op: "costTapControlled",
          metier: recette.metier,
          zones: ["monde", "havreSac"],
        },
        {
          op: "costRecycle",
          from: "defausse",
          n: recette.n,
          element: recette.element,
        },
        { op: "craftPlaySelf" },
      ],
    });
    return true;
  }

  function shufflePioche(seat: Seat = perspective.value): void {
    const size = boardOf(seat).pioche.length;
    if (size < 2) return;
    dispatch(
      shuffleVerb(seat, { zone: "pioche", owner: seat }, size, rndSeed()),
    );
  }

  /** Passe au joueur suivant : redresse ses cartes + retire les Dommages. */
  function nextTurn(): void {
    // DESTRUCTIONS DE FIN DE TOUR (Katsou : « détruisez … à la fin du tour ») :
    // AVANT la transition (donc avant la purge des jetons), on détruit fidèlement
    // (Défausse + XP) les créatures flaggées `destroyAtTurnEnd`. Miroir online :
    // resolveIntent END_TURN. Leurs déclenchés de mort (A10 : « Quand détruit »,
    // hand-watchers) sont collectés sur le contexte AVANT dispatch (l'instance
    // détruite doit rester lisible) puis résolus immédiatement.
    const sweepCtx = rulesCtx();
    const sweep = turnEndDestroyEvents(sweepCtx);
    dispatch(...sweep.events);
    if (assistEffects.value && sweep.ruleEvents.length)
      engine.enqueueTriggered(
        collectTriggeredEffects(sweepCtx, sweep.ruleEvents),
      );
    dispatch(
      ...nextTurnEvents({
        ...state.value,
        mode: mode.value,
        eliminatedSeats: eliminatedSeats.value,
      }),
    );
  }

  function undoLast(): void {
    // L'annulation est une commodité LOCALE (hot-seat). En ligne, annuler un
    // event du journal partagé est non-standard (et l'event ciblé peut être
    // l'adversaire) → on la désactive ; le jeu passe par les intentions.
    if (online.value) {
      rejectMove("L'annulation n'est pas disponible en ligne.");
      return;
    }
    for (let i = events.value.length - 1; i >= 0; i--) {
      const e = events.value[i];
      if (
        e.type === "UNDONE" ||
        e.type === "GAME_STARTED" ||
        e.actor === "system"
      )
        continue;
      const already = events.value.some(
        (u) =>
          u.type === "UNDONE" &&
          (u.payload as { targetSeq: number }).targetSeq === e.seq,
      );
      if (already) continue;
      dispatch(undoVerb(e.actor as Seat, e.seq));
      return;
    }
  }

  const started = computed(() => matchPhase.value !== "lobby");

  /** 2342 — le bonus « Havre-Sac ×2 » du 2ᵉ joueur (badge « +1 ») est-il encore
   *  disponible pour `seat` ? Faux dès qu'il est consommé (Havre-Sac incliné ou
   *  jeton `sacBonusUsed` posé) — pour que le badge disparaisse à l'usage. */
  function sacBonusAvailable(seat: Seat): boolean {
    return havreSacBonusAvailable(rulesCtx(), seat);
  }

  return {
    // état
    events,
    state,
    view,
    turn,
    phaseLabel,
    log,
    started,
    matchPhase,
    continuedMatch,
    players,
    firstPlayer,
    priorityChosenFirst,
    remotePriorityChoice,
    perspective,
    opponent,
    passPending,
    isSandbox,
    togglePerspective,
    mulliganSeat,
    winner,
    activeName,
    paOf,
    // cycle
    startMatch,
    setFirstPlayer,
    chooseFirstPlayer,
    startSandbox,
    continueMatch,
    mulligan,
    mulliganCount,
    mulliganCounts,
    mulliganDone,
    keepHand,
    reveal,
    endTurn,
    endTurnPending,
    concede,
    quitMatch,
    activeDecks,
    // présence adverse + fenêtre de grâce (déconnexion)
    opponentPresent,
    canClaimVictory,
    disconnectCountdown,
    onOpponentPresence,
    claimVictory,
    // verbes
    draw,
    moveTo,
    moveHero,
    moveCreature,
    creatureMoveOption,
    toggleTap,
    adjustCounter,
    shufflePioche,
    nextTurn,
    tutorOpenSeats,
    setTutorOpen,
    resolveInstanceCard,
    undoLast,
    // moteur de règles (R1)
    assist,
    assistEffects,
    online,
    manualTable,
    mySeat,
    isSpectator,
    spectatorCount,
    spectatorNames,
    botSeat,
    botAggressive,
    gameId: () => gameId.value,
    lastSeq,
    connectOnline,
    disconnectOnline,
    applyServerEvent,
    /** Force un rattrapage du journal (pull depuis lastSeq). À appeler quand on
     *  SAIT que des events viennent d'être créés serveur (ex. juste après
     *  joinGame) : le pull de connexion a pu tourner sur un journal encore vide. */
    resyncOnline: () => resyncFrom(lastSeq()),
    onlineJournalSeqs: () => events.value.map((e) => e.seq),
    /** Sièges ayant validé leur décision de mulligan (dérivé du journal). */
    mulliganDoneOnline: (): Record<"A" | "B", boolean> => {
      const done: Record<"A" | "B", boolean> = { A: false, B: false };
      for (const e of events.value)
        if (e.type === "MULLIGAN_DONE")
          done[(e.payload as { seat: "A" | "B" }).seat] = true;
      return done;
    },
    revealedCardId: (id: string) => revealed.value[id] ?? null,
    ruleError,
    clearRuleError,
    playFromHand,
    rulesCtx,
    pendingBearer,
    attachCard,
    attachToBearer,
    attachSelected,
    detachCard,
    tryIntent,
    revealMyHand,
    revealCardToOpponent,
    searchMyDeck,
    shuffleMyDeck,
    createManualToken,
    sendChat,
    rollDie,
    cancelBearerTargeting,
    // Paiement au choix du joueur (local assisté).
    pendingPayment,
    payPick,
    payAuto,
    payCancel,
    pendingResolution,
    effectSpotlight,
    activeActivationBanner,
    activatedCardInstanceId,
    activateCardEffect,
    dismissActivationBanner,
    passPendingResolution,
    pendingChifumi,
    chifumiAccept,
    chifumiDecline,
    chifumiChoose,
    attackedOnTurn,
    combat,
    combatAttackerIds,
    combatTargetIds,
    combatBlockerIds,
    eligibleAttackerIds,
    canDeclareAttack,
    heroMoveOption,
    combatCanResolve,
    combatCanConfirmBlocks,
    combatWaitingForBlocks,
    combatPreview,
    resourcesOf,
    beginCombat,
    combatToggleAttacker,
    combatChooseTarget,
    combatConfirmAttackers,
    combatToggleBlock,
    combatChooseBlockTarget,
    combatConfirmBlocks,
    combatResolve,
    combatOfferReaction,
    combatEndReaction,
    combatStrikeIds,
    combatChooseStrike,
    combatGeantIds,
    combatGeantReason,
    combatGeantAdjust,
    combatGeantConfirm,
    combatRiposteIds,
    combatChooseRiposte,
    combatCancel,
    effectiveForceOf,
    setCardCombatState,
    transferControl,
    tapAllOnBoard,
    untapAllOnBoard,
    tapStack,
    untapStack,
    toggleFlip,
    millTopDeck,
    resetTableAndDeck,
    say: (actor: Seat | "system", text: string) => dispatch(say(actor, text)),
    resetCounter,
    setTurnPhase,
    hideMyHand,
    isMyHandRevealed,
    revealMyDeck,
    hideMyDeck,
    toggleRevealMyDeck,
    isMyDeckRevealed,
    isOpponentDeckRevealed,
    regardCard,
    cannotPlayReason,
    // A19 — légalité de FABRICATION (Recette) du point de vue du siège affiché.
    whyCannotCraft: whyCannotCraftFromHand,
    craftFromHand,
    effectChoice: engine.effectChoice,
    effectChoiceResolve: engine.effectChoiceResolve,
    effectChoiceSelect: engine.effectChoiceSelect,
    effectTargeting: engine.effectTargeting,
    effectTargetIdsList: engine.effectTargetIdsList,
    effectTargetChoose: engine.effectTargetChoose,
    effectTargetSkip: engine.effectTargetSkip,
    activateTapPower,
    hasTapPower,
    tapPowerLacksAdverseTarget,
    defenderCanReact,
    sacBonusAvailable,
    hasHandPower,
    tapPowerNeedsCombat,
    effectPicking: engine.effectPicking,
    effectPickIds: engine.effectPickIds,
    effectPick: engine.effectPick,
    effectPickSkip: engine.effectPickSkip,
    enqueueEffect: engine.enqueueEffect,
    opponentTargetedCardId,
    setTargetedCard,
    manualReminders: engine.manualReminders,
    dismissManualReminder: engine.dismissManualReminder,
    dispatch,
    optimisticActions,
    // 2v2
    mode,
    teamXp,
    eliminatedSeats,
  };
});
