<template>
  <div class="gtable" :class="{ 'gtable--dragging': dnd.isDragging.value }">
    <!-- Bandeau de ciblage combat (Attaquants sélectionnés - Joueur du tour) -->
    <div
      v-if="store.turn.phase !== 'fin' && pendingAttackerIds.length"
      class="gcombat-banner gcombat-banner--targeting"
      data-testid="combat-targeting-banner"
    >
      <span>
        ⚔️
        <strong>{{ pendingAttackerIds.length }} attaquant(s) sélectionné(s)</strong> :
        Ctrl+clic sur d'autres attaquants ou sur la cible adverse (Héros, Allié ou Havre-Sac)
      </span>
      <button
        class="gbtn gbtn--sm gbtn--ghost"
        @click="
          pendingAttackerIds.forEach((id) => store.setCardCombatState(id, null, null));
          pendingAttackerIds = [];
        "
      >
        ✕ Annuler
      </button>
    </div>

    <!-- Bandeau de ciblage combat (Bloqueur sélectionné - Défenseur) -->
    <div
      v-if="store.turn.phase !== 'fin' && pendingBlockerId"
      class="gcombat-banner gcombat-banner--targeting"
      data-testid="combat-targeting-banner"
    >
      <span>
        🛡️
        <strong>Bloqueur sélectionné</strong> :
        Ctrl+clic (ou clic) sur l'attaquant adverse à bloquer
      </span>
      <button
        class="gbtn gbtn--sm gbtn--ghost"
        @click="
          store.setCardCombatState(pendingBlockerId, null, null);
          pendingBlockerId = null;
        "
      >
        ✕ Annuler
      </button>
    </div>

    <!-- Bandeau de Résolution d'Effet (ciblage) -->

    <!-- Panneau de combat : liste les affrontements + aperçu de dégâts (remplace
         les anciennes flèches CombatLinks — les contours gslot--* suffisent au
         « qui frappe qui », le tray donne le détail lisible). -->
    <CombatTray />

    <!-- ════════ ADVERSAIRE : bande (HUD · socle · main · piles) puis champ ════════ -->
    <section class="gseat gseat--opp">
      <div class="gseat__strip">
        <SeatHud
          :name="store.players[opp]?.name ?? String(opp)"
          :active="store.turn.active === opp"
          :portrait="heroPortrait(opp)"
          :hero-name="heroName(opp)"
          :accent="heroAccent(opp)"
          :counters="heroCounters(opp)"
          :resources="store.resourcesOf(opp)"
          :bonus="manaBonus(opp)"
          @bump="(c, d) => bumpHero(opp, c, d)"
        />
        <div class="ghavre" aria-label="Havre-Sac adverse et son intérieur">
          <div class="gzone ghavre__bag">
            <div class="ghavre__head">
              <span class="gzone__label">Havre-Sac</span>
              <div v-if="havreCard(opp).length" class="ghavre__res-row">
                <span class="ghavre__pm">
                  <button
                    class="ghavre__btn"
                    :aria-label="`+ Résistance ${store.players[opp]?.name ?? ''}`"
                    title="+1 Résistance"
                    @click.stop="bumpResistance(havreCard(opp)[0]?.instanceId, 1)"
                  >
                    +
                  </button>
                  <button
                    class="ghavre__btn"
                    :aria-label="`− Résistance ${store.players[opp]?.name ?? ''}`"
                    title="−1 Résistance"
                    @click.stop="bumpResistance(havreCard(opp)[0]?.instanceId, -1)"
                  >
                    −
                  </button>
                </span>
              </div>
            </div>
            <div
              v-for="inst in havreCard(opp)"
              :key="inst.instanceId"
              class="gslot gslot--wide"
              :class="slotCls(inst.instanceId)"
              :data-iid="inst.instanceId"
            >
              <GameCard
                :instance="inst"
                :card="resolveCard(inst.cardId)"
                :draggable="store.isSandbox"
                :selected="inst.instanceId === selectedId"
                @select="select(inst.instanceId)"
                @zoom="zoomInst(inst.instanceId)"
                @ctrl-click="onCardCtrlClick(inst.instanceId)"
              />
            </div>
          </div>
          <div
            class="gzone ghavre__inside"
            :class="zoneCls('socle-opp')"
            aria-label="Intérieur du Havre-Sac adverse"
            :ref="
              (el) =>
                registerZone(
                  'socle-opp',
                  el,
                  { zone: 'havreSac', owner: opp },
                  'Intérieur du Havre-Sac adverse',
                )
            "
          >
            <span class="gzone__label"
              >Intérieur · {{ interiorCards(opp).length }}/{{
                havreTaille(opp)
              }}</span
            >
            <TransitionGroup tag="div" name="zone" class="gzone__cards">
              <div
                v-for="inst in interiorCards(opp)"
                :key="inst.instanceId"
                class="gslot gslot--small"
                :class="slotCls(inst.instanceId)"
                :data-iid="inst.instanceId"
              >
                <GameCard
                  :instance="inst"
                  :card="resolveCard(inst.cardId)"
                  :draggable="store.isSandbox"
                  :selected="inst.instanceId === selectedId"
                  @select="select(inst.instanceId)"
                  @zoom="zoomInst(inst.instanceId)"
                  @ctrl-click="onCardCtrlClick(inst.instanceId)"
                />
                <AttachedEquip
                  v-if="!isHeroInstance(inst)"
                  :bearer="inst"
                  :selected-id="selectedId"
                  @select="select"
                  @zoom="zoomInst"
                  @ctrl-click="onCardCtrlClick"
                />
              </div>
              <div
                v-for="n in emptyInteriorSlots(opp)"
                :key="`ghost-opp-${n}`"
                class="gslot gslot--small gslot--ghost"
                aria-hidden="true"
              />
            </TransitionGroup>
            <AttachedEquip
              v-if="heroInst(opp)"
              :bearer="heroInst(opp)!"
              :selected-id="selectedId"
              variant="rail"
              @select="select"
              @zoom="zoomInst"
              @ctrl-click="onCardCtrlClick"
            />
          </div>
        </div>
        <div
          class="gseat__handzone gseat__handzone--opp"
          :class="zoneCls('main-opp')"
          :ref="
            (el) =>
              registerZone(
                'main-opp',
                el,
                { zone: 'main', owner: opp },
                'Main adverse',
              )
          "
        >
          <HandFan
            :draggable="store.isSandbox"
            :items="handList(opp)"
            :resolve-card="resolveCard"
            :selected-id="selectedId"
            @select="select"
            @zoom="zoomInst"
          />
        </div>
        <div
          class="gpiles"
          tabindex="0"
          :title="`Piles : ${piocheCount(opp)} Pioche / ${discardCount(opp)} Défausse / ${exileCount(opp)} Bannie / ${reserveCount(opp)} Réserve`"
        >
          <div class="gpiles__mini-badge" aria-hidden="true">
            <span class="gpiles__mini-icon">🗃️</span>
            <span class="gpiles__mini-count">{{ piocheCount(opp) }}</span>
          </div>
          <div class="gpiles__content">
            <span
              :class="zoneCls('pioche-opp')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'pioche-opp',
                    el,
                    { zone: 'pioche', owner: opp },
                    'Pioche adverse',
                    { at: 'top' },
                  )
              "
            >
              <PileStack label="Pioche" :count="piocheCount(opp)" deck />
              <button
                v-if="store.isOpponentDeckRevealed"
                type="button"
                class="gpiles__reveal-toggle-btn gpiles__reveal-toggle-btn--active"
                title="Consulter le deck révélé de l'adversaire en lecture seule"
                @click="openOpponentDeckBrowser"
              >
                👁 Voir Deck (Révélé)
              </button>
            </span>
            <span
              :class="zoneCls('defausse-opp')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'defausse-opp',
                    el,
                    { zone: 'defausse', owner: opp },
                    'Défausse adverse',
                    { at: 'top' },
                  )
              "
            >
              <PileStack
                label="Défausse"
                :count="discardCount(opp)"
                :top="topDiscard(opp)"
                :top-card="resolveCard(topDiscard(opp)?.cardId ?? null)"
                browse
                @browse="openPileBrowser(opp, 'defausse')"
                @zoom="zoomInst"
              />
            </span>
            <span
              :class="zoneCls('exil-opp')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'exil-opp',
                    el,
                    { zone: 'exil', owner: opp },
                    'Zone Bannie adverse',
                    { at: 'top' },
                  )
              "
            >
              <PileStack
                label="Bannie"
                :count="exileCount(opp)"
                :top="topExile(opp)"
                :top-card="resolveCard(topExile(opp)?.cardId ?? null)"
                browse
                @browse="openPileBrowser(opp, 'exil')"
                @zoom="zoomInst"
              />
            </span>
            <span
              :class="zoneCls('reserve-opp')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'reserve-opp',
                    el,
                    { zone: 'reserve', owner: opp },
                    'Réserve adverse',
                  )
              "
            >
              <PileStack label="Réserve" :count="reserveCount(opp)" deck reserve />
            </span>
          </div>
        </div>
      </div>
      <div
        class="gzone gzone--field"
        :class="zoneCls('monde-opp')"
        role="group"
        aria-label="Alliés adverses"
        :ref="
          (el) =>
            registerZone(
              'monde-opp',
              el,
              { zone: 'monde' },
              'Terrain adverse (Monde)',
            )
        "
      >
        <span v-if="!allies(opp).length" class="gzone__hint"
          >🛡 Alliés adverses</span
        >
        <TransitionGroup tag="div" name="zone" class="gzone__cards">
          <div
            v-for="inst in allies(opp)"
            :key="inst.instanceId"
            class="gslot"
            :class="slotCls(inst.instanceId)"
            :data-iid="inst.instanceId"
          >
            <div
              v-if="inst.instanceId === store.opponentTargetedCardId"
              class="gslot__target-badge"
            >
              🎯 Ciblée par l'adversaire
            </div>
            <GameCard
              :instance="inst"
              :card="resolveCard(inst.cardId)"
              :draggable="store.isSandbox || inst.controller === me"
              :selected="inst.instanceId === selectedId"
              @select="select(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
              @ctrl-click="onCardCtrlClick(inst.instanceId)"
            />
            <AttachedEquip
              v-if="!isHeroInstance(inst)"
              :bearer="inst"
              :selected-id="selectedId"
              @select="select"
              @zoom="zoomInst"
              @ctrl-click="onCardCtrlClick"
            />
          </div>
        </TransitionGroup>
      </div>
    </section>

    <!-- ════════ ARÈNE : Ligne médiane de démarcation ════════ -->
    <div class="garena-divider" aria-hidden="true">
      <span class="garena-divider__line"></span>
      <span class="garena-divider__symbol">⚔ ARÈNE ⚔</span>
      <span class="garena-divider__line"></span>
    </div>

    <!-- ════════ TOI : champ pleine largeur puis bande (HUD · socle · main · piles) ════════ -->
    <section class="gseat">
      <div
        class="gzone gzone--field gzone--play"
        :class="zoneCls('monde')"
        role="group"
        aria-label="Vos alliés"
        :ref="(el) => registerZone('monde', el, { zone: 'monde' }, 'Monde')"
      >
        <span v-if="!allies(me).length" class="gzone__hint"
          >⚔ Glissez vos Alliés ici pour les déployer</span
        >
        <TransitionGroup tag="div" name="zone" class="gzone__cards">
          <div
            v-for="inst in allies(me)"
            :key="inst.instanceId"
            class="gslot"
            :class="slotCls(inst.instanceId)"
            :data-iid="inst.instanceId"
          >
            <div
              v-if="inst.instanceId === store.opponentTargetedCardId"
              class="gslot__target-badge"
            >
              🎯 Ciblée par l'adversaire
            </div>
            <GameCard
              :instance="inst"
              :card="resolveCard(inst.cardId)"
              draggable
              :selected="inst.instanceId === selectedId"
              @select="select(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
              @ctrl-click="onCardCtrlClick(inst.instanceId)"
            />
            <AttachedEquip
              v-if="!isHeroInstance(inst)"
              :bearer="inst"
              :selected-id="selectedId"
              @select="select"
              @zoom="zoomInst"
              @ctrl-click="onCardCtrlClick"
            />
          </div>
        </TransitionGroup>
      </div>
      <div class="gseat__strip">
        <SeatHud
          :name="store.players[me]?.name ?? String(me)"
          :active="store.turn.active === me"
          :portrait="heroPortrait(me)"
          :hero-name="heroName(me)"
          :accent="heroAccent(me)"
          :counters="heroCounters(me)"
          :resources="store.resourcesOf(me)"
          :bonus="manaBonus(me)"
          @bump="(c, d) => bumpHero(me, c, d)"
        />
        <div class="ghavre" aria-label="Havre-Sac et son intérieur">
          <div class="gzone ghavre__bag">
            <div class="ghavre__head">
              <span class="gzone__label">Havre-Sac</span>
              <div v-if="havreCard(me).length" class="ghavre__res-row">
                <span class="ghavre__pm">
                  <button
                    class="ghavre__btn"
                    data-testid="havre-res-plus-me"
                    :aria-label="`+ Résistance ${store.players[me]?.name ?? ''}`"
                    title="+1 Résistance"
                    @click.stop="bumpResistance(havreCard(me)[0]?.instanceId, 1)"
                  >
                    +
                  </button>
                  <button
                    class="ghavre__btn"
                    data-testid="havre-res-minus-me"
                    :aria-label="`− Résistance ${store.players[me]?.name ?? ''}`"
                    title="−1 Résistance"
                    @click.stop="bumpResistance(havreCard(me)[0]?.instanceId, -1)"
                  >
                    −
                  </button>
                </span>
              </div>
            </div>
            <div
              v-for="inst in havreCard(me)"
              :key="inst.instanceId"
              class="gslot gslot--wide"
              :class="slotCls(inst.instanceId)"
              :data-iid="inst.instanceId"
            >
              <div
                v-if="inst.instanceId === store.opponentTargetedCardId"
                class="gslot__target-badge"
              >
                🎯 Ciblée par l'adversaire
              </div>
              <GameCard
                :instance="inst"
                :card="resolveCard(inst.cardId)"
                :selected="inst.instanceId === selectedId"
                @select="select(inst.instanceId)"
                @zoom="zoomInst(inst.instanceId)"
              />
            </div>
          </div>
          <div
            class="gzone ghavre__inside"
            :class="zoneCls('socle')"
            aria-label="Intérieur du Havre-Sac"
            :ref="
              (el) =>
                registerZone(
                  'socle',
                  el,
                  { zone: 'havreSac', owner: me },
                  'Intérieur du Havre-Sac',
                )
            "
          >
            <span class="gzone__label"
              >Intérieur · {{ interiorCards(me).length }}/{{
                havreTaille(me)
              }}</span
            >
            <TransitionGroup tag="div" name="zone" class="gzone__cards">
              <div
                v-for="inst in interiorCards(me)"
                :key="inst.instanceId"
                class="gslot gslot--small"
                :class="slotCls(inst.instanceId)"
                :data-iid="inst.instanceId"
              >
                <GameCard
                  :instance="inst"
                  :card="resolveCard(inst.cardId)"
                  draggable
                  :selected="inst.instanceId === selectedId"
                  @select="select(inst.instanceId)"
                  @zoom="zoomInst(inst.instanceId)"
                  @ctrl-click="onCardCtrlClick(inst.instanceId)"
                />
                <AttachedEquip
                  v-if="!isHeroInstance(inst)"
                  :bearer="inst"
                  :selected-id="selectedId"
                  @select="select"
                  @zoom="zoomInst"
                  @ctrl-click="onCardCtrlClick"
                />
              </div>
              <div
                v-for="n in emptyInteriorSlots(me)"
                :key="`ghost-me-${n}`"
                class="gslot gslot--small gslot--ghost"
                aria-hidden="true"
              />
            </TransitionGroup>
            <AttachedEquip
              v-if="heroInst(me)"
              :bearer="heroInst(me)!"
              :selected-id="selectedId"
              variant="rail"
              @select="select"
              @zoom="zoomInst"
              @ctrl-click="onCardCtrlClick"
            />
          </div>
        </div>
        <div
          class="gseat__handzone"
          :class="zoneCls('main')"
          :ref="
            (el) =>
              registerZone('main', el, { zone: 'main', owner: me }, 'Main')
          "
        >
          <HandFan
            mine
            :draggable="!store.isSpectator"
            :items="handList(me)"
            :resolve-card="resolveCard"
            :selected-id="selectedId"
            @select="select"
            @zoom="zoomInst"
          />
        </div>
        <div
          class="gpiles"
          tabindex="0"
          :title="`Piles : ${piocheCount(me)} Pioche / ${discardCount(me)} Défausse / ${exileCount(me)} Bannie / ${reserveCount(me)} Réserve`"
        >
          <div class="gpiles__mini-badge" aria-hidden="true">
            <span class="gpiles__mini-icon">🗃️</span>
            <span class="gpiles__mini-count">{{ piocheCount(me) }}</span>
          </div>
          <div class="gpiles__content">
            <span
              :class="[zoneCls('pioche'), 'gpiles__slot--deck']"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'pioche',
                    el,
                    { zone: 'pioche', owner: me },
                    'Pioche',
                    { at: 'top' },
                  )
              "
              @mouseenter="onDeckMouseEnter"
              @mouseleave="onDeckMouseLeave"
            >
              <PileStack
                label="Pioche"
                :count="piocheCount(me)"
                deck
                @act="onPiocheClick"
              />
              <button
                v-if="store.isMyDeckRevealed"
                type="button"
                class="gpiles__reveal-toggle-btn gpiles__reveal-toggle-btn--active"
                title="Deck actuellement révélé à l'adversaire (cliquer pour masquer)"
                @click.stop="store.toggleRevealMyDeck"
              >
                👁 Deck révélé
              </button>

              <!-- Menu d'actions au survol du deck -->
              <Transition name="fade-fast">
                <div v-if="showDeckMenu" class="gdeck-hover-menu" @click.stop>
                  <button
                    class="gmore-item"
                    data-testid="action-draw"
                    title="Piocher une carte de ta Pioche."
                    @click="runDeckAction(drawOne)"
                  >
                    🎴 Piocher
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-mill"
                    title="Envoyer la carte du dessus de la Pioche à la Défausse (Mill)."
                    @click="runDeckAction(millOne)"
                  >
                    💀 Mill
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-search-deck"
                    title="Chercher dans ta Pioche (elle sera mélangée en refermant)."
                    @click="runDeckAction(openDeckSearch)"
                  >
                    🔍 Chercher dans la pioche
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-regard"
                    title="Effet Regard : consulter la carte du dessus de la pioche et choisir où la placer."
                    @click="runDeckAction(triggerRegard)"
                  >
                    👁️ Regard
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-recycle-graveyard"
                    title="Prendre toutes les cartes du cimetière (défausse), les mettre dans le deck et mélanger."
                    @click="runDeckAction(recycleGraveyardToDeck)"
                  >
                    ♻️ Recycler le cimetière
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-shuffle-deck"
                    title="Mélanger ta Pioche."
                    @click="runDeckAction(() => store.shufflePioche(store.perspective))"
                  >
                    🔀 Mélanger
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-toggle-reveal-deck"
                    :title="
                      store.isMyDeckRevealed
                        ? 'Masquer ton Deck à l\'adversaire'
                        : 'Révéler le contenu et l\'ordre de ton Deck à l\'adversaire'
                    "
                    @click="runDeckAction(store.toggleRevealMyDeck)"
                  >
                    {{
                      store.isMyDeckRevealed
                        ? "🙈 Masquer mon Deck"
                        : "👁 Révéler mon Deck"
                    }}
                  </button>
                </div>
              </Transition>
            </span>
            <span
              :class="zoneCls('defausse')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'defausse',
                    el,
                    { zone: 'defausse', owner: me },
                    'Défausse (Cimetière)',
                    { at: 'top' },
                  )
              "
            >
              <PileStack
                label="Défausse"
                :count="discardCount(me)"
                :top="topDiscard(me)"
                :top-card="resolveCard(topDiscard(me)?.cardId ?? null)"
                browse
                @browse="openPileBrowser(me, 'defausse')"
                @zoom="zoomInst"
              />
            </span>
            <span
              :class="zoneCls('exil')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'exil',
                    el,
                    { zone: 'exil', owner: me },
                    'Zone Bannie (Exil)',
                    { at: 'top' },
                  )
              "
            >
              <PileStack
                label="Bannie"
                :count="exileCount(me)"
                :top="topExile(me)"
                :top-card="resolveCard(topExile(me)?.cardId ?? null)"
                browse
                @browse="openPileBrowser(me, 'exil')"
                @zoom="zoomInst"
              />
            </span>
            <span
              :class="zoneCls('reserve')"
              class="gpiles__slot"
              :ref="
                (el) =>
                  registerZone(
                    'reserve',
                    el,
                    { zone: 'reserve', owner: me },
                    'Réserve',
                  )
              "
            >
              <!-- 101.4 : la Réserve est un sideboard (entre les parties) — affichée
                   pour info mais NON piochable en jeu. -->
              <PileStack label="Réserve" :count="reserveCount(me)" reserve browse @browse="openReserveSearch" @act="openReserveSearch" />
            </span>
            <!-- TL4 / TL5 — gestes manuels (table libre non assistée) : Piocher
                 (double le clic sur la pile) + Montrer sa main à l'adversaire
                 (Filouterie). Masqués en mode assisté / hors ligne. -->
            <span class="gpiles__slot gpiles__manual">
              <div
                class="gmore-wrapper"
                @mouseenter="onMoreMouseEnter"
                @mouseleave="onMoreMouseLeave"
              >
                <button
                  type="button"
                  class="gbtn gbtn--sm gbtn--more"
                  data-testid="action-more-menu"
                  title="Actions de table et utilitaires…"
                  @click.stop="showMoreMenu = !showMoreMenu"
                >
                  ⚙️
                </button>

                <div v-if="showMoreMenu" class="gmore-dropdown" @click.stop>
                  <button
                    v-if="canRevealHand"
                    class="gmore-item"
                    data-testid="action-reveal-hand"
                    title="Montrer ta main à l'adversaire (Filouterie)."
                    @click="runMoreAction(revealHandToOpponent)"
                  >
                    👁 Montrer ma main
                  </button>
                  <button
                    v-if="store.isOpponentDeckRevealed"
                    class="gmore-item"
                    data-testid="action-view-opp-deck"
                    title="Consulter le Deck révélé de l'adversaire en lecture seule"
                    @click="runMoreAction(openOpponentDeckBrowser)"
                  >
                    👁 Voir le Deck adverse (Révélé)
                  </button>
                  <button
                    class="gmore-item"
                    title="Incliner toutes les cartes sur le plateau"
                    @click="runMoreAction(tapAllOnBoard)"
                  >
                    🔄 Incliner tout
                  </button>
                  <button
                    class="gmore-item"
                    title="Redresser toutes les cartes sur le plateau"
                    @click="runMoreAction(untapAllOnBoard)"
                  >
                    ⬆️ Redresser tout
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-reset-table"
                    title="Renvoyer toutes les cartes au deck et réinitialiser le Héros et Havre-Sac"
                    @click="runMoreAction(() => store.resetTableAndDeck(me))"
                  >
                    🔄 Réinitialiser ma table & deck
                  </button>
                  <button
                    class="gmore-item"
                    data-testid="action-create-token"
                    title="Mettre en jeu un jeton de créature (effet joué à la main)."
                    @click="
                      runMoreAction(() => {
                        tokenDialog = true;
                      })
                    "
                  >
                    ⬚ Créer un Jeton
                  </button>
                  <button
                    class="gmore-item"
                    title="Lancer un d6 (résultat au journal, tiré par le serveur)."
                    @click="runMoreAction(() => store.rollDie(6))"
                  >
                    🎲 Lancer un Dé (d6)
                  </button>
                  <button
                    class="gmore-item"
                    title="Chi-Fu-Mi aléatoire (résultat au journal, tiré par le serveur)."
                    @click="runMoreAction(() => store.rollDie(3))"
                  >
                    ✊✋✌ Pierre - Feuille - Ciseaux
                  </button>
                </div>
              </div>
            </span>
          </div>
        </div>
      </div>
    </section>

    <!-- ════════ Bouton Fin du tour (façon MTGA) ════════ -->
    <!-- N'apparaît que pour le joueur DONT c'est le tour : en local hot-seat la
         perspective suit le joueur actif (toujours visible) ; en ligne, seul le
         joueur actif le voit. -->
    <button
      v-show="
        !store.isSpectator &&
        (store.online ? store.turn.active === store.mySeat : store.turn.active === store.perspective) &&
        !store.endTurnPending &&
        !store.pendingChifumi &&
        !store.pendingResolution &&
        !store.combat &&
        !store.pendingPayment &&
        !store.effectTargeting &&
        !store.pendingBearer &&
        !store.effectChoice
      "
      :disabled="store.endTurnPending"
      :class="{ 'opacity-50 pointer-events-none': store.endTurnPending }"
      type="button"
      class="gendturn"
      aria-label="Finir le tour"
      data-testid="end-turn"
      @click="store.endTurn()"
    >
      <span class="gendturn__ring" aria-hidden="true"></span>
      <span class="gendturn__txt">Fin du<br />tour</span>
    </button>

    <!-- ════════ Bandeau de PAIEMENT au choix (coût de lancement) ════════ -->
    <Transition name="slidedown">
      <div
        v-if="store.pendingPayment"
        class="gcombat gcombat--effect"
        role="toolbar"
        aria-label="Paiement du coût"
        data-testid="payment-banner"
      >
        <span class="gcombat__step">
          💠 Incline tes producteurs de Ressources —
          {{ store.pendingPayment.chosen.length }}/{{
            store.pendingPayment.cost
          }}
          (clique tes cartes, re-clic pour retirer)
        </span>
        <div class="gcombat__btns">
          <button
            class="gbtn gbtn--accent"
            data-testid="payment-auto"
            @click="store.payAuto()"
          >
            ⚡ Auto
          </button>
          <button
            class="gbtn gbtn--ghost"
            data-testid="payment-cancel"
            @click="store.payCancel()"
          >
            Annuler
          </button>
        </div>
      </div>
    </Transition>
    <!-- ════════ Bandeau de ciblage d'effet ════════ -->
    <Transition name="slidedown">
      <div
        v-if="store.pendingBearer"
        class="gcombat gcombat--effect"
        role="toolbar"
        aria-label="Ciblage de Porteur"
      >
        <span class="gcombat__step">
          🛡️ choisis la créature qui portera cet équipement
        </span>
        <div class="gcombat__btns">
          <button
            class="gbtn gbtn--ghost"
            @click="store.cancelBearerTargeting()"
          >
            Annuler
          </button>
        </div>
      </div>
    </Transition>
    <Transition name="slidedown">
      <div
        v-if="store.effectTargeting"
        class="gcombat gcombat--effect"
        role="toolbar"
        aria-label="Ciblage d'effet"
      >
        <span class="gcombat__step">
          ✨ {{ store.effectTargeting.cardName }} —
          {{
            targetingLabel(
              store.effectTargeting.op,
              store.effectTargeting.multi,
            )
          }}
        </span>
        <div class="gcombat__btns">
          <button class="gbtn gbtn--ghost" @click="store.effectTargetSkip()">
            Passer
          </button>
        </div>
      </div>
    </Transition>

    <!-- ════ Fenêtre d'annulation (Échec Critique) : l'adversaire réagit ════ -->
    <Transition name="slidedown">
      <div
        v-if="store.pendingResolution"
        class="gcombat"
        role="status"
        aria-live="polite"
      >
        <span class="gcombat__step">
          {{ store.pendingResolution.cardName }} vient d'être joué — jouez Échec
          Critique pour en annuler les effets, ou passez.
        </span>
        <div class="gcombat__btns">
          <button
            class="gbtn gbtn--ghost"
            @click="store.passPendingResolution()"
          >
            Passer
          </button>
        </div>
      </div>
    </Transition>

    <!-- ════ Animation Lancer de Dé / Pierre-Feuille-Ciseaux ════ -->
    <Transition name="slidedown">
      <div
        v-if="rollAnimation"
        class="fixed top-20 left-1/2 -translate-x-1/2 z-[120] flex items-center gap-3 rounded-xl border-2 border-primary bg-base-100/95 px-5 py-3 shadow-2xl backdrop-blur-md"
        role="status"
        aria-live="polite"
        data-testid="roll-animation-banner"
      >
        <span class="text-3xl animate-bounce">{{ rollAnimation.icon }}</span>
        <div class="flex flex-col">
          <span class="text-xs font-bold uppercase tracking-wider text-primary">
            {{ rollAnimation.actor }}
          </span>
          <span class="text-sm font-semibold text-base-content">
            {{ rollAnimation.result }}
          </span>
        </div>
      </div>
    </Transition>

    <!-- ════ Mini-jeu Chi-Fu-Mi (Kanigrou : prévention pré-dégâts) ════ -->
    <Transition name="slidedown">
      <div
        v-if="store.pendingChifumi"
        class="gcombat"
        role="status"
        aria-live="polite"
      >
        <span class="gcombat__step">
          <template v-if="chifumiBotActing">
            Chi-Fu-Mi — l'adversaire joue son coup…
          </template>
          <template v-else-if="store.pendingChifumi.phase === 'offer'">
            Le Kanigrou est sur le point de recevoir des Dommages — jouer à
            Chi-Fu-Mi ?
          </template>
          <template v-else-if="store.pendingChifumi.oppChoice === null">
            Chi-Fu-Mi — l'adversaire choisit (en secret).
          </template>
          <template v-else> Chi-Fu-Mi — à votre tour de choisir. </template>
        </span>
        <!-- Boutons masqués quand c'est au BOT d'agir (le driver répond pour
             lui) — sinon l'humain pouvait cliquer À SA PLACE avant le tick. -->
        <div v-if="!chifumiBotActing" class="gcombat__btns">
          <template v-if="store.pendingChifumi.phase === 'offer'">
            <button class="gbtn" @click="store.chifumiAccept()">Jouer</button>
            <button class="gbtn gbtn--ghost" @click="store.chifumiDecline()">
              Subir
            </button>
          </template>
          <template v-else>
            <button class="gbtn" @click="store.chifumiChoose('pierre')">
              ✊ Pierre
            </button>
            <button class="gbtn" @click="store.chifumiChoose('feuille')">
              ✋ Feuille
            </button>
            <button class="gbtn" @click="store.chifumiChoose('ciseaux')">
              ✌ Ciseaux
            </button>
          </template>
        </div>
      </div>
    </Transition>

    <!-- ════════ Bandeau de combat (déclaration → blocage → résolution) ════════ -->
    <Transition name="slidedown">
      <div
        v-if="store.combat && !store.online"
        ref="combatBar"
        tabindex="-1"
        class="gcombat"
        role="toolbar"
        aria-label="Combat en cours"
        @keydown.esc.prevent="store.combatCancel()"
      >
        <span
          v-if="store.online"
          class="gcombat__step"
          role="status"
          aria-live="polite"
        >
          {{
            store.combat.step === "strikes"
              ? "🎯 Clique le bloqueur qui encaisse la Force de l'attaquant surligné (6105)"
              : store.combat.step === "geant"
                ? "🗿 Répartis la Force du Géant entre ses bloqueurs (6135), puis confirme"
                : store.combat.step === "riposte"
                  ? "↩ Clique l'attaquant que la Cible riposte (707.1)"
                  : store.combat.step === "attackers"
                    ? "⚔ Choisis tes attaquants puis une cible adverse"
                    : store.combatCanConfirmBlocks
                      ? store.combat.pendingBlocker
                        ? "🛡 Choisis l'attaquant que ce bloqueur affronte"
                        : "🛡 Déclare tes bloqueurs puis « Confirmer les blocages » (ou confirme à vide pour laisser passer)"
                      : store.combatWaitingForBlocks
                        ? "⏳ En attente des blocages adverses…"
                        : store.combatCanResolve
                          ? "⚔ Blocages déclarés — « Résoudre le combat »"
                          : "⏳ En attente de l'adversaire…"
          }}
        </span>
        <span v-else class="gcombat__step" role="status" aria-live="polite">
          {{
            store.combat.reactingSeat
              ? `↩ Réaction de ${store.players[store.combat.reactingSeat]?.name ?? store.combat.reactingSeat} — joue puis « Fini de réagir »`
              : store.combat.step === "attackers"
                ? "⚔ Choisis tes attaquants puis une cible adverse"
                : store.combat.step === "strikes"
                  ? "🎯 Choisis le bloqueur qui encaisse la Force de l'attaquant en vert"
                  : store.combat.step === "geant"
                    ? "🗿 Répartis la Force du Géant entre ses bloqueurs (clic ou +/−), puis confirme"
                    : store.combat.step === "riposte"
                      ? "↩ La Cible riposte : choisis l'attaquant qu'elle frappe"
                      : store.combat.pendingBlocker
                        ? "🛡 Choisis l'attaquant que ce bloqueur affronte"
                        : store.defenderCanReact
                          ? "⚡ Tu peux RÉAGIR : joue une Action ou un pouvoir, puis bloque et « Résoudre le combat »"
                          : `🛡 Déclare les bloqueurs de ${store.players[opp]?.name ?? opp} (ou « Résoudre le combat » pour laisser passer)`
          }}
        </span>
        <span class="gcombat__info">
          {{ store.combat.attackers.length }} attaquant(s)
          <template v-if="store.combat.step === 'attackers'">
            <template v-if="!store.combat.attackers.length">
              · choisis un attaquant</template
            >
            <template v-else-if="!store.combat.target">
              · cible : à choisir</template
            >
            <template v-else> · prêt à confirmer</template>
          </template>
          <template v-else>
            <template v-if="store.combat.target"> · cible choisie</template>
            <template v-if="store.combat.step === 'blockers'">
              · {{ Object.keys(store.combat.blocks).length }} bloqueur(s)
            </template>
          </template>
        </span>
        <!-- Aperçu (dry-run) : ce que la résolution donnerait MAINTENANT. -->
        <span
          v-if="store.combatPreview"
          class="gcombat__preview"
          data-testid="combat-preview"
        >
          👁 Aperçu :
          <template
            v-if="
              previewHpAfter(store.combat.target?.instanceId ?? '') !== null
            "
          >
            cible {{ previewHpAfter(store.combat.target?.instanceId ?? "") }}
            {{ targetVitalLabel() }}
          </template>
          <template v-if="store.combatPreview.lethal.length">
            · ☠ {{ store.combatPreview.lethal.length }} détruite(s)
          </template>
          <template
            v-else-if="
              previewHpAfter(store.combat.target?.instanceId ?? '') === null
            "
          >
            aucun dégât
          </template>
        </span>
        <!-- Annonce a11y : le ☠/grisage des cartes vouées à mourir n'est pas
             perceptible au lecteur d'écran ; on le verbalise ici. -->
        <p v-if="lethalCardNames().length" class="sr-only" role="status">
          Si le combat est résolu maintenant,
          {{ lethalCardNames().length }} carte(s) seront détruite(s) :
          {{ lethalCardNames().join(", ") }}.
        </p>
        <!-- 6135 — répartition de la Force du GÉANT : préremplie avec la
             politique auto, ajustable par +/− (ou clic sur une carte surlignée),
             la Cible n'acceptant le reliquat que si tous les bloqueurs sont
             létaux (validation whyBadGeantAssign, motif affiché). -->
        <div
          v-if="store.combat.step === 'geant' && store.combat.geantFor"
          class="gcombat__geant"
          role="group"
          aria-label="Répartition de la Force du Géant"
        >
          <span class="gcombat__info">
            🗿 {{ cardNameOf(store.combat.geantFor) }} — reste
            <strong>{{ geantRemaining }}</strong>
          </span>
          <span
            v-for="id in store.combatGeantIds"
            :key="id"
            class="gcombat__geantrow"
          >
            <span class="gcombat__geantname">
              {{ cardNameOf(id)
              }}<template v-if="id === store.combat.target?.instanceId">
                (Cible)</template
              >
            </span>
            <button
              class="gbtn gbtn--ghost gbtn--tiny"
              :aria-label="`Retirer 1 Dommage à ${cardNameOf(id)}`"
              @click="store.combatGeantAdjust(id, -1)"
            >
              −
            </button>
            <span class="gcombat__geantn">{{ geantShare(id) }}</span>
            <button
              class="gbtn gbtn--ghost gbtn--tiny"
              :disabled="geantRemaining <= 0"
              :aria-label="`Ajouter 1 Dommage à ${cardNameOf(id)}`"
              @click="store.combatGeantAdjust(id, +1)"
            >
              +
            </button>
          </span>
          <button
            class="gbtn gbtn--accent"
            data-testid="geant-confirm"
            :disabled="!!store.combatGeantReason"
            :title="store.combatGeantReason ?? undefined"
            @click="store.combatGeantConfirm()"
          >
            Confirmer la répartition
          </button>
          <span
            v-if="store.combatGeantReason"
            class="gcombat__info"
            role="status"
          >
            {{ store.combatGeantReason }}
          </span>
        </div>
        <div class="gcombat__btns">
          <!-- EN LIGNE (P3) : combat au journal, contrôles selon le rôle -->
          <template v-if="store.online">
            <!-- Choix fin LOCAL (frappe 6105 / riposte 707.1) : on clique une
                 carte (pas de bouton de confirmation). L'attaquant peut annuler. -->
            <template
              v-if="
                store.combat.step === 'strikes' ||
                store.combat.step === 'riposte'
              "
            >
              <span class="gcombat__info">Clique une carte pour choisir…</span>
              <button
                v-if="store.combat.step === 'strikes'"
                class="gbtn gbtn--ghost"
                @click="store.combatCancel()"
              >
                Annuler l'attaque
              </button>
            </template>
            <template v-else>
              <button
                v-if="store.combat.step === 'attackers'"
                class="gbtn gbtn--accent"
                :disabled="
                  !store.combat.attackers.length || !store.combat.target
                "
                data-testid="combat-confirm"
                @click="store.combatConfirmAttackers()"
              >
                Confirmer l'attaque
              </button>
              <button
                v-else-if="store.combatCanConfirmBlocks"
                class="gbtn gbtn--accent"
                data-testid="combat-confirm-blocks"
                @click="store.combatConfirmBlocks()"
              >
                Confirmer les blocages
              </button>
              <button
                v-else-if="store.combatCanResolve"
                class="gbtn gbtn--accent"
                data-testid="combat-resolve"
                @click="store.combatResolve()"
              >
                Résoudre le combat
              </button>
              <button
                v-if="
                  store.combat.step === 'attackers' ||
                  store.combatWaitingForBlocks ||
                  store.combatCanResolve
                "
                class="gbtn gbtn--ghost"
                @click="store.combatCancel()"
              >
                {{
                  store.combat.step === "attackers"
                    ? "Annuler"
                    : "Annuler l'attaque"
                }}
              </button>
            </template>
          </template>
          <!-- LOCAL (hot-seat) : pilotage à un écran, inchangé -->
          <template v-else>
            <button
              v-if="store.combat.reactingSeat"
              class="gbtn gbtn--accent"
              @click="store.combatEndReaction()"
            >
              Fini de réagir
            </button>
            <template v-else>
              <button
                v-if="store.combat.step === 'attackers'"
                class="gbtn gbtn--accent"
                :disabled="
                  !store.combat.attackers.length || !store.combat.target
                "
                data-testid="combat-confirm"
                @click="store.combatConfirmAttackers()"
              >
                Confirmer l'attaque
              </button>
              <template v-else-if="store.combat.step === 'blockers'">
                <button
                  class="gbtn gbtn--accent"
                  data-testid="combat-resolve"
                  @click="store.combatResolve()"
                >
                  Résoudre le combat
                </button>
                <!-- Passation de réaction explicite : hot-seat uniquement (en solo,
                     le défenseur réagit AUTO pendant l'attaque — cf. defenderCanReact). -->
                <button
                  v-if="!store.botSeat"
                  class="gbtn gbtn--ghost"
                  @click="store.combatOfferReaction()"
                >
                  Laisser réagir l'adversaire
                </button>
              </template>
              <button class="gbtn gbtn--ghost" @click="store.combatCancel()">
                {{
                  store.combat.step === "attackers"
                    ? "Annuler"
                    : "Annuler l'attaque"
                }}
              </button>
            </template>
          </template>
        </div>
      </div>
    </Transition>

    <!-- ════════ Barre d'action de la carte sélectionnée ════════ -->
    <Transition name="slideup">
      <div
        v-if="selectedInst"
        ref="actionbarRef"
        class="gactionbar"
        role="toolbar"
        tabindex="-1"
        aria-label="Actions de la carte sélectionnée"
        @keydown.esc.prevent="selectedId = null"
      >
        <span class="gactionbar__name">{{ selectedName }}</span>
        <div class="gactionbar__btns">
          <button
            v-if="canActivateSelected"
            class="gbtn gbtn--accent gbtn--activate"
            data-testid="action-activate-card"
            title="Activer un effet de cette carte et notifier l'adversaire qu'il doit le résoudre"
            @click="activateSelectedCard"
          >
            ⚡ Activer
          </button>
          <button
            v-if="canAttackSelected"
            class="gbtn gbtn--accent"
            data-testid="action-attack"
            @click="attackWithSelected"
          >
            ⚔ Attaquer
          </button>
          <button
            v-if="selectedIsMyHero && heroMove"
            class="gbtn gbtn--accent"
            data-testid="action-move-hero"
            :disabled="!!heroMove.reason"
            :title="
              heroMove.reason ??
              (heroMove.to === 'monde'
                ? 'Ton Héros s’expose (ciblable) pour attaquer.'
                : 'Ton Héros se met à l’abri dans son Havre-Sac.')
            "
            @click="moveHeroSelected"
          >
            {{
              heroMove.to === "monde"
                ? "⚔ Sortir dans le Monde"
                : "🛡 Rentrer au Havre-Sac"
            }}
          </button>
          <!-- Allié : Sortir/Rentrer (414.1) — même geste que le Héros, appliqué à
               une créature sélectionnée qui n'est pas le Héros. -->
          <button
            v-else-if="allyMove"
            class="gbtn gbtn--accent"
            data-testid="action-move-ally"
            :disabled="!!allyMove.reason"
            :title="
              allyMove.reason ??
              (allyMove.to === 'monde'
                ? 'Cet Allié sort dans le Monde (exposé, il peut attaquer).'
                : 'Cet Allié rentre à l’abri dans ton Havre-Sac.')
            "
            @click="moveCreatureSelected"
          >
            {{
              allyMove.to === "monde"
                ? "⚔ Sortir dans le Monde"
                : "🛡 Rentrer au Havre-Sac"
            }}
          </button>
          <template v-if="selectedInst.location.zone !== 'main'">
            <button class="gbtn gbtn--accent" @click="tapSelected">
              {{
                selectedInst.orientation === "tapped"
                  ? "↺ Redresser"
                  : "↻ Incliner"
              }}
            </button>
            <button
              class="gbtn gbtn--accent"
              title="Incliner toute la pile (le Porteur + tous ses Équipements attachés)"
              @click="tapStackSelected"
            >
              🥞 Incliner pile
            </button>
            <button
              class="gbtn gbtn--accent"
              title="Redresser toute la pile (le Porteur + tous ses Équipements attachés)"
              @click="untapStackSelected"
            >
              ⬆️ Redresser pile
            </button>
          </template>
          <!-- A19 — FABRICATION (305.4/418.6) : carte de MA main portant une
               Recette. Actif quand la fabrication est légale ; sinon désactivé
               avec la raison lisible (affordance MTGA : l'option existe, la
               contrainte est expliquée). -->
          <button
            v-if="selectedCraft"
            class="gbtn gbtn--accent"
            data-testid="action-craft"
            :disabled="!!selectedCraft.reason"
            :title="
              selectedCraft.reason ??
              `Recette : ${selectedCraft.recette.metier} — incliner un Artisan et recycler ${selectedCraft.recette.n} carte(s) ${selectedCraft.recette.element} de ta Défausse.`
            "
            @click="craftSelected"
          >
            🔨 Fabriquer
          </button>
          <!-- TL3 — ÉQUIPER (table libre) : attacher cet Équipement sur un
               Porteur (clic ensuite sur la créature surlignée). -->
          <button
            v-if="canEquipSelected"
            class="gbtn gbtn--accent"
            data-testid="action-equip"
            title="Attacher cet Équipement à un Porteur (clique ensuite la créature)."
            @click="equipSelected"
          >
            🔗 Équiper
          </button>
          <button
            v-if="isAttachedSelected"
            class="gbtn gbtn--accent"
            title="Détacher cet Équipement et le replacer sur le terrain."
            @click="detachSelected"
          >
            🔓 Détacher
          </button>
          <!-- F5 — « révélez une carte » : montrer CETTE carte de ma main. -->
          <button
            v-if="canShowSelected"
            class="gbtn"
            data-testid="action-show-card"
            title="Montrer cette carte à l'adversaire (elle reste en main)."
            @click="showSelectedCard"
          >
            👁 Montrer
          </button>
          <!-- Transfert de contrôle / possession de carte -->
          <button
            v-if="canTransferControlSelected"
            class="gbtn gbtn--accent"
            data-testid="action-transfer-control"
            title="Transférer le contrôle de cette carte à l'adversaire (ou la restituer)"
            @click="transferControlSelected"
          >
            ⇄ Transférer contrôle
          </button>
          <span class="gactionbar__sep"></span>
          <button class="gbtn" @click="moveSelected('monde')">→ Monde</button>
          <button class="gbtn" @click="moveSelected('havreSac')">
            → Socle
          </button>
          <button
            v-if="selectedInst.location.zone !== 'main'"
            class="gbtn"
            @click="moveSelected('main')"
          >
            → Main
          </button>

          <button class="gbtn" @click="moveSelected('defausse', { at: 'top' })">
            Défausser
          </button>
          <button class="gbtn" @click="moveSelected('exil', { at: 'top' })">
            🚫 Bannir
          </button>
          <button class="gbtn" @click="moveSelected('pioche', { at: 'top' })">
            ↑ Pioche
          </button>
          <button
            class="gbtn"
            @click="moveSelected('pioche', { at: 'bottom' })"
          >
            ↓ Pioche
          </button>
          <span class="gactionbar__sep"></span>
          <template v-if="selectedInst.location.zone !== 'main'">
            <button class="gbtn gbtn--counter" @click="bumpDamage(1)">
              + Dmg
            </button>
            <button class="gbtn gbtn--counter" @click="bumpDamage(-1)">
              − Dmg
            </button>
          </template>
          <!-- Compteur Résistance pour le Havre-Sac ou cartes à résistance -->
          <template v-if="selectedIsHavreSac">
            <button
              class="gbtn gbtn--counter"
              data-testid="bump-res-up"
              title="Modifier Résistance (+1)"
              @click="bumpSelectedResistance(1)"
            >
              + Rés.
            </button>
            <button
              class="gbtn gbtn--counter"
              data-testid="bump-res-down"
              title="Modifier Résistance (−1)"
              @click="bumpSelectedResistance(-1)"
            >
              − Rés.
            </button>
          </template>
          <!-- CADRE — effets « ±N Force » joués à la main : compteur nommé
               « force », public et LU PAR LE COMBAT SERVEUR (effectiveForce). -->
          <button
            class="gbtn gbtn--counter"
            data-testid="bump-custom-up"
            title="Ajouter un compteur (+1)"
            @click="bumpCustomCounter(1)"
          >
            + Ctr
          </button>
          <button
            class="gbtn gbtn--counter"
            data-testid="bump-custom-down"
            title="Retirer un compteur (−1)"
            @click="bumpCustomCounter(-1)"
          >
            − Ctr
          </button>
          <template v-if="store.manualTable">
            <button
              class="gbtn gbtn--counter"
              data-testid="bump-force-up"
              title="Effet manuel : +1 Force (pris en compte par le combat)"
              @click="bumpForce(1)"
            >
              + Force
            </button>
            <button
              class="gbtn gbtn--counter"
              title="Effet manuel : −1 Force (pris en compte par le combat)"
              @click="bumpForce(-1)"
            >
              − Force
            </button>
          </template>
          <button
            class="gbtn"
            @click="
              zoomInst(selectedInst.instanceId);
              selectedId = null;
            "
          >
            ⤢ Agrandir
          </button>
          <button
            class="gbtn gbtn--ghost"
            aria-label="Fermer"
            @click="selectedId = null"
          >
            ✕
          </button>
        </div>
      </div>
    </Transition>

    <!-- ════ Consultation d'une pile publique (Défausse, façon cimetière MTGA) :
         la pile n'affiche que la carte du dessus — ce panneau liste TOUT son
         contenu, du dessus au dessous ; clic sur une carte = agrandir. ════ -->
    <div
      v-if="pileBrowse"
      class="gpilebrowser"
      data-testid="pile-browser"
      role="dialog"
      aria-modal="true"
      :aria-label="`Défausse de ${store.players[pileBrowse.seat]?.name ?? pileBrowse.seat}`"
      tabindex="-1"
      @click.self="pileBrowse = null"
      @keydown.esc.prevent="pileBrowse = null"
    >
      <div class="gpilebrowser__panel">
        <header class="gpilebrowser__head">
          <h2 class="gpilebrowser__title">
            {{
              pileBrowse.zone === "exil"
                ? "Zone Bannie (Exil)"
                : "Défausse (Cimetière)"
            }}
            — {{ store.players[pileBrowse.seat]?.name ?? pileBrowse.seat }}
            <span class="gpilebrowser__count"
              >{{ browsedPile.length }} carte(s)</span
            >
          </h2>
          <button
            class="gbtn gbtn--ghost"
            aria-label="Fermer"
            data-testid="pile-browser-close"
            @click="pileBrowse = null"
          >
            ✕
          </button>
        </header>
        <p class="gpilebrowser__hint">
          Du dessus (la plus récente) au dessous — clique une carte pour
          l'agrandir.
          <template v-if="pileBrowse.seat === me || store.isSandbox">
            <template v-if="(pileBrowse.zone ?? 'defausse') === 'exil'">
              Cartes bannies : replace la carte en jeu dans le Monde ou reprends-la en main.
            </template>
            <template v-else>
              Les effets « Récupérez… » se jouent d'ici : reprends la carte en
              main, en jeu ou sur la Pioche.
            </template>
          </template>
        </p>
        <div class="gpilebrowser__grid">
          <div
            v-for="inst in browsedPile"
            :key="inst.instanceId"
            class="gpilebrowser__slot"
          >
            <GameCard
              :instance="inst"
              :card="resolveCard(inst.cardId)"
              @select="zoomInst(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
            />
            <!-- Actions depuis la zone Bannie (Exil) : → Monde, → Main -->
            <div
              v-if="(pileBrowse.zone ?? 'defausse') === 'exil'"
              class="gpilebrowser__actions"
            >
              <button
                v-if="pileBrowse.seat === me || store.isSandbox"
                class="gbtn gbtn--sm"
                :data-testid="`pile-recover-monde-${inst.instanceId}`"
                title="Mettre cette carte en jeu dans le Monde"
                @click="recoverFromPile(inst.instanceId, 'monde')"
              >
                → Monde
              </button>
              <button
                v-if="pileBrowse.seat === me || store.isSandbox"
                class="gbtn gbtn--sm"
                :data-testid="`pile-recover-main-${inst.instanceId}`"
                title="Reprendre cette carte en main"
                @click="recoverFromPile(inst.instanceId, 'main')"
              >
                → Main
              </button>
            </div>
            <!-- Actions depuis la Défausse (effets « Récupérez… », « Bannissez… ») -->
            <div
              v-else
              class="gpilebrowser__actions"
            >
              <button
                v-if="pileBrowse.seat === me || store.isSandbox"
                class="gbtn gbtn--sm"
                :data-testid="`pile-recover-main-${inst.instanceId}`"
                title="Reprendre cette carte en main"
                @click="recoverFromPile(inst.instanceId, 'main')"
              >
                → Main
              </button>
              <button
                v-if="pileBrowse.seat === me || store.isSandbox"
                class="gbtn gbtn--sm"
                title="Mettre cette carte en jeu dans le Monde"
                @click="recoverFromPile(inst.instanceId, 'monde')"
              >
                → Monde
              </button>
              <button
                v-if="pileBrowse.seat === me || store.isSandbox"
                class="gbtn gbtn--sm"
                title="Poser cette carte en dessous de ta Pioche"
                @click="recoverFromPile(inst.instanceId, 'pioche')"
              >
                ↓ Pioche
              </button>
              <button
                class="gbtn gbtn--sm gbtn--banish"
                :data-testid="`pile-banish-${inst.instanceId}`"
                title="Bannir cette carte (la placer dans la zone Bannie / Exil)"
                @click="recoverFromPile(inst.instanceId, 'exil')"
              >
                🚫 Bannir
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ════ F2 — Recherche dans MA Pioche (tuteur) ════ -->
    <div
      v-if="deckBrowse"
      class="gpilebrowser"
      data-testid="deck-browser"
      role="dialog"
      aria-modal="true"
      aria-label="Recherche dans ta Pioche"
      tabindex="-1"
      @click.self="closeDeckSearch"
      @keydown.esc.prevent="closeDeckSearch"
    >
      <div class="gpilebrowser__panel">
        <header class="gpilebrowser__head">
          <h2 class="gpilebrowser__title">
            Ta Pioche (Ordre réel du deck)
            <span class="gpilebrowser__count"
              >{{ myDeckCards.length }} carte(s)</span
            >
          </h2>
          <button
            class="gbtn gbtn--ghost"
            aria-label="Fermer et mélanger"
            @click="closeDeckSearch"
          >
            ✕
          </button>
        </header>
        <p class="gpilebrowser__hint">
          Consultation privée : les cartes sont présentées dans
          <strong>l'ordre exact de la pioche</strong> (du sommet #1 au fond du
          deck). En refermant, ta Pioche sera <strong>mélangée</strong> (507.4).
        </p>
        <div class="gpilebrowser__grid">
          <div
            v-for="(inst, idx) in myDeckCards"
            :key="inst.instanceId"
            class="gpilebrowser__slot gpilebrowser__slot--hover-actions"
          >
            <div class="gpilebrowser__pos">
              #{{ idx + 1 }}
              {{
                idx === 0
                  ? "· (Sommet)"
                  : idx === myDeckCards.length - 1
                    ? "· (Fond)"
                    : ""
              }}
            </div>
            <GameCard
              :instance="inst"
              :card="resolveCard(inst.instanceId) || resolveCard(inst.cardId)"
              @select="zoomInst(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
            />
            <div class="gpilebrowser__actions">
              <button
                class="gbtn gbtn--sm"
                :data-testid="`deck-take-main-${inst.instanceId}`"
                title="Prendre cette carte en main"
                @click="takeFromDeck(inst.instanceId, 'main')"
              >
                → Main
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Mettre cette carte en jeu dans le Monde"
                @click="takeFromDeck(inst.instanceId, 'monde')"
              >
                → Monde
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Mettre cette carte dans ta Défausse"
                @click="takeFromDeck(inst.instanceId, 'defausse')"
              >
                → Défausse
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Mettre cette carte dans ta Réserve"
                @click="takeFromDeck(inst.instanceId, 'reserve')"
              >
                → Réserve
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- ════ Consultation en lecture seule du Deck adverse (Révélé) ════ -->
    <div
      v-if="oppDeckBrowse"
      class="gpilebrowser"
      data-testid="opp-deck-browser"
      role="dialog"
      aria-modal="true"
      :aria-label="`Deck révélé de ${store.players[opp]?.name ?? opp}`"
      tabindex="-1"
      @click.self="oppDeckBrowse = false"
      @keydown.esc.prevent="oppDeckBrowse = false"
    >
      <div class="gpilebrowser__panel">
        <header class="gpilebrowser__head">
          <h2 class="gpilebrowser__title">
            Deck révélé de {{ store.players[opp]?.name ?? opp }}
            <span class="gpilebrowser__count">
              {{ oppDeckCards.length }} carte(s)
            </span>
          </h2>
          <button
            class="gbtn gbtn--ghost"
            aria-label="Fermer"
            @click="oppDeckBrowse = false"
          >
            ✕
          </button>
        </header>
        <p class="gpilebrowser__hint">
          Consultation en lecture seule : les cartes sont présentées dans
          <strong>l'ordre exact du deck</strong> (du sommet #1 au fond du deck).
          Aucun mélange n'est effectué.
        </p>
        <div class="gpilebrowser__grid">
          <div
            v-for="(inst, idx) in oppDeckCards"
            :key="inst.instanceId"
            class="gpilebrowser__slot"
          >
            <div class="gpilebrowser__pos">
              #{{ idx + 1 }}
              {{
                idx === 0
                  ? "· (Sommet)"
                  : idx === oppDeckCards.length - 1
                    ? "· (Fond)"
                    : ""
              }}
            </div>
            <GameCard
              :instance="inst"
              :card="resolveCard(inst.instanceId) || resolveCard(inst.cardId)"
              @select="zoomInst(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- ════ F2.1 — Recherche / Consultation de la RÉSERVE ════ -->
    <div
      v-if="reserveBrowse"
      class="gpilebrowser"
      data-testid="reserve-browser"
      role="dialog"
      aria-modal="true"
      aria-label="Recherche dans ta Réserve"
      tabindex="-1"
      @click.self="closeReserveSearch"
      @keydown.esc.prevent="closeReserveSearch"
    >
      <div class="gpilebrowser__panel">
        <header class="gpilebrowser__head">
          <h2 class="gpilebrowser__title">
            Ta Réserve
            <span class="gpilebrowser__count"
              >{{ myReserveCards.length }} carte(s)</span
            >
          </h2>
          <button
            class="gbtn gbtn--ghost"
            aria-label="Fermer"
            @click="closeReserveSearch"
          >
            ✕
          </button>
        </header>
        <p class="gpilebrowser__hint">
          Cartes en Réserve : tu peux transférer des cartes vers ton Deck, ta Main ou le Monde.
        </p>
        <div class="gpilebrowser__grid">
          <div
            v-for="(inst, idx) in myReserveCards"
            :key="inst.instanceId"
            class="gpilebrowser__slot"
          >
            <div class="gpilebrowser__pos">#{{ idx + 1 }}</div>
            <GameCard
              :instance="inst"
              :card="resolveCard(inst.instanceId) || resolveCard(inst.cardId)"
              @select="zoomInst(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
            />
            <div class="gpilebrowser__actions">
              <button
                class="gbtn gbtn--sm gbtn--accent"
                title="Placer cette carte dans la Pioche (Deck)"
                @click="takeFromReserve(inst.instanceId, 'pioche')"
              >
                → Deck
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Prendre cette carte en main"
                @click="takeFromReserve(inst.instanceId, 'main')"
              >
                → Main
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Mettre cette carte en jeu dans le Monde"
                @click="takeFromReserve(inst.instanceId, 'monde')"
              >
                → Monde
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Mettre cette carte dans ta Défausse"
                @click="takeFromReserve(inst.instanceId, 'defausse')"
              >
                → Défausse
              </button>
            </div>
          </div>
          <div v-if="myReserveCards.length === 0" class="gpilebrowser__empty">
            Aucune carte dans la Réserve.
          </div>
        </div>
      </div>
    </div>

    <!-- ════ Fenêtre Effet Regard ════ -->
    <div
      v-if="regardModalOpen"
      class="gpilebrowser"
      data-testid="regard-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Effet Regard"
      tabindex="-1"
      @click.self="closeRegardModal"
      @keydown.esc.prevent="closeRegardModal"
    >
      <div class="gpilebrowser__panel">
        <header class="gpilebrowser__head">
          <h2 class="gpilebrowser__title">
            👁️ Effet Regard
            <span class="gpilebrowser__count"
              >{{ regardInstances.length }} carte(s) révélée(s)</span
            >
          </h2>
          <div class="flex items-center gap-2">
            <button
              class="gbtn gbtn--sm gbtn--accent"
              title="Ajouter la carte suivante du dessus de la pioche dans cette fenêtre"
              data-testid="regard-add-more"
              @click="triggerRegard"
            >
              + Regarder 1 de plus
            </button>
            <button
              class="gbtn gbtn--ghost"
              aria-label="Fermer"
              data-testid="regard-close"
              @click="closeRegardModal"
            >
              ✕
            </button>
          </div>
        </header>
        <p class="gpilebrowser__hint">
          Cartes consultées du dessus de la pioche. Choisis où replacer chaque carte (dessous ou dessus de la pioche, défausse/cimetière, main, monde ou zone bannie).
        </p>
        <div class="gpilebrowser__grid">
          <div
            v-for="(inst, idx) in regardInstances"
            :key="inst.instanceId"
            class="gpilebrowser__slot"
          >
            <div class="gpilebrowser__pos">#{{ idx + 1 }}</div>
            <GameCard
              :instance="inst"
              :card="store.resolveInstanceCard(inst.instanceId) || resolveCard(inst.cardId) || resolveCard(inst.instanceId)"
              @select="zoomInst(inst.instanceId)"
              @zoom="zoomInst(inst.instanceId)"
            />
            <div class="gpilebrowser__actions">
              <button
                class="gbtn gbtn--sm"
                title="Replacer sur le dessus de ta Pioche"
                :data-testid="`regard-top-${inst.instanceId}`"
                @click="moveRegardCard(inst.instanceId, 'pioche-top')"
              >
                ↑ Pioche
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Replacer en dessous de ta Pioche"
                :data-testid="`regard-bottom-${inst.instanceId}`"
                @click="moveRegardCard(inst.instanceId, 'pioche-bottom')"
              >
                ↓ Pioche
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Envoyer au cimetière (Défausse)"
                :data-testid="`regard-defausse-${inst.instanceId}`"
                @click="moveRegardCard(inst.instanceId, 'defausse')"
              >
                → Cimetière
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Prendre cette carte en main"
                :data-testid="`regard-main-${inst.instanceId}`"
                @click="moveRegardCard(inst.instanceId, 'main')"
              >
                → Main
              </button>
              <button
                class="gbtn gbtn--sm"
                title="Mettre cette carte en jeu dans le Monde"
                :data-testid="`regard-monde-${inst.instanceId}`"
                @click="moveRegardCard(inst.instanceId, 'monde')"
              >
                → Monde
              </button>
              <button
                class="gbtn gbtn--sm gbtn--banish"
                title="Bannir cette carte (la placer dans la zone Bannie / Exil)"
                :data-testid="`regard-exil-${inst.instanceId}`"
                @click="moveRegardCard(inst.instanceId, 'exil')"
              >
                🚫 Bannir
              </button>
            </div>
          </div>
          <div v-if="regardInstances.length === 0" class="gpilebrowser__empty">
            Toutes les cartes consultées ont été replacées.
          </div>
        </div>
      </div>
    </div>

    <!-- ════ F4 — Créer un jeton de créature ════ -->
    <div
      v-if="tokenDialog"
      class="gpilebrowser"
      data-testid="token-dialog"
      role="dialog"
      aria-modal="true"
      aria-label="Créer un jeton de créature"
      tabindex="-1"
      @click.self="tokenDialog = false"
      @keydown.esc.prevent="tokenDialog = false"
    >
      <div class="gpilebrowser__panel gtokendialog">
        <header class="gpilebrowser__head">
          <h2 class="gpilebrowser__title">Créer un jeton</h2>
          <button
            class="gbtn gbtn--ghost"
            aria-label="Fermer"
            @click="tokenDialog = false"
          >
            ✕
          </button>
        </header>
        <p class="gpilebrowser__hint">
          Pour les effets « Mettez en jeu un jeton "Monstre - X" de Force N
          [Élément] ». Le jeton apparaît dans le Monde, avec le mal
          d'invocation.
        </p>
        <!-- Sélection rapide parmi les cartes jetons Draft (Terra, Aero, Pyro, Akwa) -->
        <div class="gtokendialog__draft-section">
          <span class="gtokendialog__subtitle">Jetons élémentaires (Draft)</span>
          <div class="gtokendialog__draft-grid" role="group" aria-label="Jetons élémentaires Draft">
            <button
              v-for="card in draftTokenCards"
              :key="card.id"
              type="button"
              class="gtokendialog__draft-card"
              :class="{
                'gtokendialog__draft-card--selected': selectedDraftCard?.id === card.id,
              }"
              :data-testid="`token-draft-${card.name.toLowerCase()}`"
              :style="{
                borderColor: selectedDraftCard?.id === card.id ? elementColor(card.stats?.force?.element ?? '') : undefined,
              }"
              @click="selectDraftTokenCard(card)"
            >
              <img
                :src="getCardThumbPath(card)"
                :alt="card.name"
                class="gtokendialog__draft-thumb"
                loading="lazy"
                @error="onTokenImgError"
              />
              <span class="gtokendialog__draft-name">{{ card.name }}</span>
              <span
                class="gtokendialog__draft-element"
                :style="{ color: elementColor(card.stats?.force?.element ?? '') }"
              >
                {{ card.stats?.force?.element }}
              </span>
            </button>
          </div>
        </div>

        <form class="gtokendialog__form" @submit.prevent="submitToken">
          <label class="gtokendialog__field">
            <span>Nom</span>
            <input
              v-model="tokenName"
              data-testid="token-name"
              placeholder="Monstre - Arakne"
              maxlength="60"
              required
            />
          </label>
          <label class="gtokendialog__field">
            <span>Force</span>
            <input
              v-model.number="tokenForce"
              type="number"
              min="0"
              max="99"
              required
            />
          </label>
          <div v-if="selectedDraftCard" class="gtokendialog__field">
            <span>Élément</span>
            <span
              class="gtokendialog__element-badge"
              :style="{ color: elementColor(tokenElement) }"
            >
              {{ tokenElement || "Neutre" }} (implicite : {{ selectedDraftCard.name }})
            </span>
          </div>
          <label v-else class="gtokendialog__field">
            <span>Élément</span>
            <select v-model="tokenElement">
              <option value="">Neutre</option>
              <option value="Air">Air</option>
              <option value="Eau">Eau</option>
              <option value="Feu">Feu</option>
              <option value="Terre">Terre</option>
            </select>
          </label>
          <div class="gtokendialog__actions">
            <button
              v-if="selectedDraftCard"
              type="button"
              class="gbtn gbtn--ghost"
              @click="clearDraftTokenSelection"
            >
              Personnalisé
            </button>
            <button
              class="gbtn gbtn--accent"
              type="submit"
              data-testid="token-create"
            >
              Mettre en jeu
            </button>
          </div>
        </form>
      </div>
    </div>

    <CardZoomModal
      :card="zoomCard"
      :open="zoomOpen"
      @close="zoomOpen = false"
    />

    <!-- SVG overlay des flèches de combat pointant vers leurs cibles -->
    <svg v-if="activeCombatLinks.length" class="gcombat-arrows-svg">
      <defs>
        <marker
          id="arrow-attack"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#ef4444" />
        </marker>
        <marker
          id="arrow-block"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="#3b82f6" />
        </marker>
      </defs>

      <g v-for="link in activeCombatLinks" :key="link.id">
        <line
          :x1="link.x1"
          :y1="link.y1"
          :x2="link.x2"
          :y2="link.y2"
          :stroke="link.type === 'attack' ? '#ef4444' : '#3b82f6'"
          stroke-width="3.5"
          stroke-dasharray="8,5"
          :marker-end="
            link.type === 'attack' ? 'url(#arrow-attack)' : 'url(#arrow-block)'
          "
          class="combat-arrow-line"
        />
      </g>
    </svg>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import type { ComponentPublicInstance } from "vue";
import { useCardStore } from "@/stores/cardStore";
import { useGameStore } from "@/stores/gameStore";
import type { Card } from "@/types/cards";
import type {
  CardCounters,
  Position,
  RedactedInstance,
  RedactedZone,
  Seat,
  ZoneRef,
} from "@/game";
import { otherSeat } from "@/game";
import { requiresBearer } from "@/game/rules/bearer";
import GameCard from "./GameCard.vue";
import AttachedEquip from "./AttachedEquip.vue";
import HandFan from "./HandFan.vue";
import type { HandItem } from "./HandFan.vue";
import SeatHud from "./SeatHud.vue";
import PileStack from "./PileStack.vue";
import CombatTray from "./CombatTray.vue";
import CardZoomModal from "@/components/card/CardZoomModal.vue";

import { recetteOf } from "@/game/rules";
import { chifumiActingSeat } from "@/game/ai/botPolicy";
import { getThumbPath, getCardThumbPath } from "@/utils/imagePaths";
import { elementColor } from "@/config/elementColors";
import { useBoardDnd } from "@/composables/useBoardDnd";
import { useAccessibility } from "@/composables/useAccessibility";
import { useToast } from "@/composables/useToast";

const store = useGameStore();

const rollAnimation = ref<{
  icon: string;
  actor: string;
  result: string;
} | null>(null);
let rollAnimTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  () => store.events.length,
  (len, prev) => {
    if (!len || len <= (prev ?? 0)) return;
    const ev = store.events[len - 1] as {
      type?: string;
      actor?: "A" | "B" | "A1" | "A2" | "B1" | "B2" | "system";
      payload?: { text?: string };
    };
    const text = ev?.payload?.text;
    if (ev?.type !== "SAID" || typeof text !== "string") return;
    const isDie = text.includes("🎲");
    const isRps =
      text.includes("✊") ||
      text.includes("✋") ||
      text.includes("✌") ||
      /Pierre|Feuille|Ciseaux/i.test(text);
    if (!isDie && !isRps) return;

    const actor =
      ev.actor && ev.actor !== "system"
        ? ((store.state.seats[ev.actor] as { playerName?: string } | undefined)?.playerName ?? ev.actor)
        : "Un joueur";
    rollAnimation.value = {
      icon: isDie ? "🎲" : "✊✋✌",
      actor,
      result: text,
    };
    if (rollAnimTimer) clearTimeout(rollAnimTimer);
    rollAnimTimer = setTimeout(() => {
      rollAnimation.value = null;
    }, 2800);
  },
);
const cardStore = useCardStore();
const dnd = useBoardDnd();
const { announce } = useAccessibility();
const toast = useToast();
// Barre d'actions : réf. pour piloter le focus au clavier.
const actionbarRef = ref<HTMLElement | null>(null);
let lastSelectedTrigger: HTMLElement | null = null;

const me = computed(() =>
  store.online && store.mySeat && !store.isSpectator ? store.mySeat : store.perspective,
);
const opp = computed(() => otherSeat(me.value));

const cardIndex = computed(() => {
  const m = new Map<string, Card>();
  for (const c of cardStore.cards) {
    if (!c) continue;
    m.set(c.id, c);
    m.set(String(c.id), c);
    if ((c as any).code) m.set(String((c as any).code), c);
  }
  return m;
});
function resolveCard(cardId: string | null): Card | null {
  if (!cardId) return null;
  const fromInstance = store.resolveInstanceCard(cardId);
  if (fromInstance) return fromInstance;
  const s = String(cardId);
  const byStore =
    cardIndex.value.get(s) ??
    cardIndex.value.get(cardId) ??
    cardStore.cards.find(
      (c) => String(c.id) === s || String((c as any).code) === s,
    );
  if (byStore) return byStore;
  if (store.state?.instances) {
    for (const [instId, inst] of Object.entries(store.state.instances)) {
      if (inst.cardId === cardId || inst.instanceId === cardId) {
        const found = store.resolveInstanceCard(instId);
        if (found) return found;
      }
    }
  }
  return store.resolveInstanceCard(cardId);
}

onMounted(() => {
  if (!cardStore.cards.length) {
    void cardStore.initialize().catch(() => {});
  }
});

const view = computed(() => store.view);

function instancesOf(z: RedactedZone | null | undefined): RedactedInstance[] {
  return z && z.kind === "full" ? z.instances : [];
}
function mondeOwned(seat: Seat): RedactedInstance[] {
  return instancesOf(view.value.monde).filter(
    (i) => (i.controller ?? i.owner) === seat,
  );
}
function havreId(seat: Seat): string | undefined {
  return view.value.seats[seat]?.havreSacInstanceId;
}
/** La carte Havre-Sac elle-même (vit dans le Monde, c'est le « socle » du joueur). */
function havreCard(seat: Seat): RedactedInstance[] {
  return instancesOf(view.value.monde).filter(
    (i) => i.instanceId === havreId(seat),
  );
}
/** L'intérieur du Havre-Sac : Héros, Salles, Équipements… (zone `havreSac`). */
function interiorCards(seat: Seat): RedactedInstance[] {
  return instancesOf(view.value.seats[seat]?.havreSac);
}
/** Taille (capacité) du Havre-Sac = nombre d'emplacements intérieurs (2315). */
function havreTaille(seat: Seat): number {
  const inst = havreCard(seat)[0];
  const taille = resolveCard(inst?.cardId ?? null)?.stats?.taille;
  return typeof taille === "number" && taille > 0 ? taille : 4;
}
/** Une seule case « libre » visible (cible de dépôt) tant qu'il reste de la
 * place : la capacité totale est rappelée par le compteur du label, sinon
 * l'intérieur monopolise la largeur au détriment de la main. */
function emptyInteriorSlots(seat: Seat): number {
  return Math.min(
    1,
    Math.max(0, havreTaille(seat) - interiorCards(seat).length),
  );
}
function allies(seat: Seat): RedactedInstance[] {
  return mondeOwned(seat).filter((i) => i.instanceId !== havreId(seat));
}

function handList(seat: Seat): HandItem[] {
  const s = view.value.seats[seat];
  if (!s) return [];
  const z = s.main;
  if (z.kind === "full")
    return z.instances.map((i) => ({
      key: i.instanceId,
      inst: i,
      // affordance MTGA : ma main uniquement (l'adverse est masquée) → jouable si
      // aucune raison de refus (coût, phase, tour, 1er tour…).
      playable:
        seat === store.perspective
          ? store.cannotPlayReason(i.instanceId) === null
          : undefined,
    }));
  // En mode Entraînement Solo (Sandbox), la main adverse est visible et manipulable
  if (store.isSandbox) {
    const fullList = Object.values(store.state.instances).filter(
      (i) => i.location.zone === "main" && i.location.owner === seat,
    );
    return fullList.map((i) => ({
      key: i.instanceId,
      inst: i,
      playable:
        seat === store.turn.active
          ? store.cannotPlayReason(i.instanceId) === null
          : undefined,
    }));
  }
  return Array.from({ length: z.count }, (_, i) => ({
    key: `back-${seat}-${i}`,
    inst: null,
  }));
}
function piocheCount(seat: Seat): number {
  const z = view.value.seats[seat]?.pioche;
  if (!z) return 0;
  return z.kind === "count" ? z.count : z.instances.length;
}
/**
 * Clic sur MA Pioche. En RÈGLES ASSISTÉES, la pioche est AUTOMATIQUE (fin de
 * tour : la main est complétée jusqu'aux PA — cf. endTurn ; les effets
 * « Piochez … » se résolvent seuls) — cliquer la pile ne doit PAS piocher en
 * douce (façon MTGA : la bibliothèque n'est pas cliquable) ; on explique via
 * l'assistant de règles. Le clic-pioche reste l'affordance du mode MANUEL
 * (assist désactivé, table libre).
 */
function onPiocheClick(): void {
  if (store.assist) {
    store.ruleError =
      "La pioche est automatique : en finissant ton tour, ta main est complétée jusqu'à tes PA (et les effets « Piochez … » se résolvent seuls).";
    return;
  }
  store.ruleError =
    "Pour piocher une carte en mode manuel, utilisez le bouton « Piocher ».";
}
function discardCount(seat: Seat): number {
  return instancesOf(view.value.seats[seat]?.defausse).length;
}
function topDiscard(seat: Seat): RedactedInstance | null {
  const arr = instancesOf(view.value.seats[seat]?.defausse);
  return arr.length ? arr[0] : null;
}
function exileCount(seat: Seat): number {
  return instancesOf(view.value.seats[seat]?.exil).length;
}
function topExile(seat: Seat): RedactedInstance | null {
  const arr = instancesOf(view.value.seats[seat]?.exil);
  return arr.length ? arr[0] : null;
}
// ── Consultation d'une pile publique (Défausse / Exil) ─────────────────────
const pileBrowse = ref<{ seat: Seat; zone?: "defausse" | "exil" } | null>(null);
const browsedPile = computed<RedactedInstance[]>(() => {
  if (!pileBrowse.value) return [];
  const z = pileBrowse.value.zone ?? "defausse";
  return [...instancesOf(view.value.seats[pileBrowse.value.seat]?.[z])];
});
/**
 * RÉCUPÉRATION depuis MA Défausse (effets « Récupérez… ») : déplace la carte
 * vers la main / le jeu / le dessous de la Pioche. La légalité (tour, 506.3,
 * Taille…) est portée par moveTo → MOVE_CARD (serveur en ligne) ; un refus
 * revient en toast. Le browser reste ouvert (récupérations multiples).
 */
function recoverFromPile(
  instanceId: string,
  zone: "main" | "monde" | "havreSac" | "pioche" | "exil",
): void {
  const inst = store.state.instances[instanceId];
  const cardOwner = inst?.owner ?? pileBrowse.value?.seat ?? me.value;
  const ref =
    zone === "monde"
      ? ({ zone } as const)
      : ({ zone, owner: cardOwner } as const);
  store.moveTo(
    instanceId,
    ref,
    zone === "pioche" ? { at: "bottom" } : { at: "any" },
  );
}
// ── F2 — Recherche dans MA Pioche (tuteur « Cherchez… ») ────────────────────
const deckBrowse = ref(false);
/** Instances de MA Pioche (identités révélées à MOI par le LOOK de
 *  searchMyDeck ; l'ordre affiché n'est PAS l'ordre réel — sans importance,
 *  la fermeture mélange). */
const myDeckCards = computed<RedactedInstance[]>(() =>
  deckBrowse.value
    ? store.state.seats[me.value]!.pioche.map((id) => {
        const inst = store.state.instances[id];
        return {
          instanceId: id,
          cardId: inst?.cardId ?? null,
          owner: me.value,
          controller: me.value,
          face: "recto",
          orientation: null,
          counters: inst?.counters ?? {},
          attachments: [],
        } as RedactedInstance;
      })
    : [],
);
function openDeckSearch(): void {
  if (store.searchMyDeck()) deckBrowse.value = true;
}
function closeDeckSearch(): void {
  deckBrowse.value = false;
  store.shuffleMyDeck(); // 507.4 — l'ordre a été vu → mélange obligatoire
}

// ── Consultation en lecture seule du Deck adverse (Révélé) ───────────────────
const oppDeckBrowse = ref(false);
const oppDeckCards = computed<RedactedInstance[]>(() => {
  if (!oppDeckBrowse.value) return [];
  const oppSeat = opp.value;
  return (
    store.state.seats[oppSeat]?.pioche.map((id) => {
      const inst = store.state.instances[id];
      return {
        instanceId: id,
        cardId: inst?.cardId ?? null,
        owner: oppSeat,
        controller: oppSeat,
        face: "recto",
        orientation: null,
        counters: inst?.counters ?? {},
        attachments: [],
      } as RedactedInstance;
    }) ?? []
  );
});
function openOpponentDeckBrowser(): void {
  oppDeckBrowse.value = true;
}
function takeFromDeck(
  instanceId: string,
  zone: "main" | "monde" | "defausse" | "reserve",
): void {
  const ref =
    zone === "monde"
      ? ({ zone } as const)
      : ({ zone, owner: me.value } as const);
  store.moveTo(instanceId, ref, { at: "any" });
}

// ── Effet Regard (consultation progressive du dessus du deck) ───────────────
const regardModalOpen = ref(false);
const regardCardIds = ref<string[]>([]);

const regardInstances = computed<RedactedInstance[]>(() => {
  return regardCardIds.value
    .map((id) => {
      const inst = store.state.instances[id];
      if (!inst) return null;
      const cardId = inst.cardId || store.revealedCardId(id) || null;
      return {
        instanceId: id,
        cardId,
        owner: me.value,
        controller: me.value,
        face: "recto",
        orientation: null,
        counters: inst.counters ?? {},
        attachments: [],
      } as RedactedInstance;
    })
    .filter((x): x is RedactedInstance => Boolean(x));
});

function triggerRegard(): void {
  const pioche = store.state.seats[me.value]?.pioche ?? [];
  const nextTopId = pioche.find((id) => !regardCardIds.value.includes(id));
  if (!nextTopId) {
    store.ruleError = "Aucune carte restante dans la pioche à regarder.";
    if (!regardModalOpen.value && regardCardIds.value.length > 0) {
      regardModalOpen.value = true;
    }
    return;
  }
  regardCardIds.value = [...regardCardIds.value, nextTopId];
  store.regardCard(nextTopId);
  regardModalOpen.value = true;
  nextTick(() => {
    (
      document.querySelector("[data-testid=regard-modal]") as HTMLElement | null
    )?.focus?.();
  });
}

function closeRegardModal(): void {
  regardModalOpen.value = false;
}

function moveRegardCard(
  instanceId: string,
  destination: "pioche-top" | "pioche-bottom" | "defausse" | "main" | "monde" | "exil",
): void {
  const seat = me.value;
  regardCardIds.value = regardCardIds.value.filter((id) => id !== instanceId);
  switch (destination) {
    case "pioche-top":
      store.moveTo(instanceId, { zone: "pioche", owner: seat }, { at: "top" });
      break;
    case "pioche-bottom":
      store.moveTo(instanceId, { zone: "pioche", owner: seat }, { at: "bottom" });
      break;
    case "defausse":
      store.moveTo(instanceId, { zone: "defausse", owner: seat }, { at: "any" });
      break;
    case "main":
      store.moveTo(instanceId, { zone: "main", owner: seat }, { at: "any" });
      break;
    case "monde":
      store.moveTo(instanceId, { zone: "monde" }, { at: "any" });
      break;
    case "exil":
      store.moveTo(instanceId, { zone: "exil", owner: seat }, { at: "any" });
      break;
  }
}

// ── Recycler la défausse / cimetière dans le deck et mélanger ───────────────
function recycleGraveyardToDeck(): void {
  const seat = me.value;
  const discard = [...(store.state.seats[seat]?.defausse ?? [])];
  if (!discard.length) {
    store.ruleError = "Aucune carte dans le cimetière (défausse).";
    return;
  }
  for (const id of discard) {
    store.moveTo(id, { zone: "pioche", owner: seat }, { at: "top" });
  }
  store.shufflePioche(seat);
  toast.success(`Cimetière (${discard.length} carte(s)) remis dans le deck et mélangé.`);
}

// ── F2.1 — Recherche / Consultation de la Réserve ──────────────────────────
const reserveBrowse = ref(false);
function openReserveSearch(): void {
  reserveBrowse.value = true;
}
function closeReserveSearch(): void {
  reserveBrowse.value = false;
}
const myReserveCards = computed<RedactedInstance[]>(() => {
  const ids = store.state.seats[me.value]?.reserve || [];
  return ids.map((id) => store.state.instances[id]).filter(Boolean);
});
function takeFromReserve(
  instanceId: string,
  zone: "pioche" | "main" | "monde" | "defausse",
): void {
  const ref =
    zone === "monde"
      ? ({ zone } as const)
      : ({ zone, owner: me.value } as const);
  store.moveTo(instanceId, ref, { at: "any" });
}

// ── F4 — Créer un jeton de créature (effet joué à la main) ──────────────────
const tokenDialog = ref(false);
const tokenName = ref("");
const tokenForce = ref(1);
const tokenElement = ref("");
const selectedDraftCard = ref<Card | null>(null);

/** Cartes jetons élémentaires officielles de l'extension Draft (Terra, Aero, Pyro, Akwa) + Jeton Neutre (Neutro). */
const draftTokenCards = computed<Card[]>(() => {
  const cards = [...cardStore.cards.filter(
    (c) =>
      c.extension?.name?.toLowerCase() === "draft" &&
      c.mainType === "Allié Élémentaire",
  )];
  // Si Neutro n'est pas déjà dans le catalogue, on ajoute sa carte synthétique
  if (!cards.some((c) => c.id === "neutro-draft")) {
    cards.push({
      id: "neutro-draft",
      name: "Neutro",
      mainType: "Allié Élémentaire",
      subTypes: [],
      extension: {
        name: "Draft",
        id: "draft",
        number: "5/5",
        shortUrl: "",
      },
      rarity: "Commune",
      elements: [],
      stats: {
        niveau: { value: 1, element: "Neutre" },
        force: { value: 1, element: "Neutre" },
      },
      effects: [
        {
          description: "Le Neutro ne peut ni attaquer, ni bloquer.",
          isOncePerTurn: false,
          requiresIncline: false,
          coverage: "auto",
        },
        {
          description: "Le Neutro ne peut pas porter d’Équipement.",
          isOncePerTurn: false,
          requiresIncline: false,
          coverage: "auto",
        },
      ],
      keywords: [],
      artists: ["Ankama"],
      notes: [],
      imageUrl: "/images/cards/neutro-draft.webp",
    } as Card);
  }
  return cards;
});

function selectDraftTokenCard(card: Card): void {
  selectedDraftCard.value = card;
  tokenName.value = card.name;
  tokenForce.value = card.stats?.force?.value ?? 1;
  tokenElement.value = card.stats?.force?.element ?? "";
}

function clearDraftTokenSelection(): void {
  selectedDraftCard.value = null;
}

function onTokenImgError(e: Event): void {
  const img = e.target as HTMLImageElement;
  if (img.src.includes("/thumbs/")) {
    img.src = img.src.replace("/thumbs/", "/");
  } else if (!img.src.endsWith("/images/card-back.webp")) {
    img.src = "/images/card-back.webp";
  }
}

function submitToken(): void {
  const ok = store.createManualToken({
    name: tokenName.value,
    force: tokenForce.value,
    ...(tokenElement.value ? { element: tokenElement.value } : {}),
  });
  if (ok) {
    tokenDialog.value = false;
    tokenName.value = "";
    tokenForce.value = 1;
    tokenElement.value = "";
    selectedDraftCard.value = null;
  }
}

function openPileBrowser(
  seat: Seat,
  zone: "defausse" | "exil" = "defausse",
): void {
  pileBrowse.value = { seat, zone };
  // Focus sur le dialogue → Échap fonctionne immédiatement.
  nextTick(() => {
    (
      document.querySelector("[data-testid=pile-browser]") as HTMLElement | null
    )?.focus?.();
  });
}
function reserveCount(seat: Seat): number {
  const z = view.value.seats[seat]?.reserve;
  return !z ? 0 : z.kind === "count" ? z.count : z.instances.length;
}

// ── Glisser-déposer (pointer, façon MTGA) ────────────────────────────────────
function registerZone(
  id: string,
  el: Element | ComponentPublicInstance | null,
  zone: ZoneRef,
  label: string,
  position?: Position,
): void {
  dnd.registerZone(id, el as HTMLElement | null, { zone, position, label });
}
function zoneCls(id: string): Record<string, boolean> {
  return {
    gdrop: true,
    "gdrop--on": dnd.isDragging.value,
    "gdrop--over": dnd.hoveredZoneId.value === id,
  };
}
onMounted(() => {
  dnd.setDropHandler((instanceId, spec) => {
    if (store.isSpectator) return;
    // EN LIGNE pendant un COMBAT : tryIntent refuse les MOVE/PLAY (combat en
    // cours), et le drop retomberait sur une mutation LOCALE non soumise au
    // serveur → désync. On refuse explicitement (le combat se joue via le HUD).
    if (store.online && store.combat) {
      store.ruleError = "Termine le combat avant de déplacer une carte.";
      return;
    }

    const inst = store.state.instances[instanceId];
    if (!inst) return;
    const card =
      store.resolveInstanceCard(instanceId) ?? resolveCard(inst.cardId);

    // ── DRAG & DROP SUR UNE CARTE (ÉQUIPER DIRECTEMENT) ──
    let targetCardId = spec.targetCardId;
    if (targetCardId && targetCardId !== instanceId) {
      // Si la cible est elle-même un équipement attaché, cibler son porteur
      for (const candidate of Object.values(store.state.instances)) {
        if (candidate.attachments?.includes(targetCardId)) {
          targetCardId = candidate.instanceId;
          break;
        }
      }

      const bearerInst = store.state.instances[targetCardId];
      const bearerInPlay =
        bearerInst &&
        (bearerInst.location.zone === "monde" ||
          bearerInst.location.zone === "havreSac");

      const isEquip =
        card?.mainType === "Équipement" ||
        requiresBearer(card) ||
        store.isSandbox;

      if (bearerInPlay && isEquip) {
        // CAS 1 : Carte en main en mode assisté (ou Sandbox avec effets automatisés)
        if (
          store.assist &&
          (!store.isSandbox || store.assistEffects) &&
          inst.location.zone === "main" &&
          inst.owner === me.value
        ) {
          const dest =
            bearerInst.location.zone === "havreSac" ? "havreSac" : "monde";
          const ok = store.playFromHand(instanceId, targetCardId, dest);
          if (ok) return;
          return;
        }

        // CAS 2 : Carte déjà en jeu, ou mode manuel / sandbox / en ligne
        store.attachCard(instanceId, targetCardId);
        return;
      }
    }

    // règles assistées : un drop main → table passe par le moteur de règles
    // (légalité + inclinaison automatique des Ressources)
    const toPlay = spec.zone.zone === "monde" || spec.zone.zone === "havreSac";
    if (
      store.assist &&
      (!store.isSandbox || store.assistEffects) &&
      toPlay &&
      inst?.location.zone === "main" &&
      inst.owner === me.value
    ) {
      // 303.1 — la zone de drop porte le choix de destination du contrôleur :
      // déposer un Allié sur SON Havre-Sac l'y fait apparaître (façon MTGA).
      const dest: "monde" | "havreSac" =
        spec.zone.zone === "havreSac" && spec.zone.owner === me.value
          ? "havreSac"
          : "monde";
      store.playFromHand(instanceId, undefined, dest);
      return;
    }

    const zoneName = spec.zone.zone;
    const targetZone: ZoneRef =
      zoneName === "monde" || zoneName === "fileAttente"
        ? { zone: zoneName }
        : {
            zone: zoneName,
            owner:
              ("owner" in spec.zone ? spec.zone.owner : undefined) ??
              inst?.owner ??
              me.value,
          };
    store.moveTo(instanceId, targetZone, spec.position ?? { at: "any" });
  });
});
onUnmounted(() => {
  dnd.setDropHandler(null);
  dnd.resetZones();
});

// ── Refus de coup ────────────────────────────────────────────────────────────
// L'affichage VISUEL du refus appartient au coach (RuleAssistant — bandeau
// haut avec la règle dépliable ; il capture store.ruleError AVANT le clear,
// via son propre watch) : plus de toast générique en bas-droite, qui faisait
// DOUBLON et recouvrait la main (pile orange sur refus répétés). On garde
// l'annonce assertive pour les lecteurs d'écran, puis on consomme l'erreur.
watch(
  () => store.ruleError,
  (msg) => {
    if (msg) {
      announce(msg, { politeness: "assertive" });
      store.clearRuleError();
    }
  },
);

// ── Sélection / actions ──────────────────────────────────────────────────────
const selectedId = ref<string | null>(null);
// changement de joueur (passation) → on referme la barre d'action
watch(
  () => store.perspective,
  () => {
    selectedId.value = null;
    store.cancelBearerTargeting(); // un ciblage de Porteur ne survit pas à la passation
  },
);
const selectedInst = computed(() =>
  selectedId.value ? (store.state.instances[selectedId.value] ?? null) : null,
);
const selectedName = computed(() => {
  const inst = selectedInst.value;
  if (!inst) return "";
  return resolveCard(inst.cardId)?.name ?? "Carte face cachée";
});
// Mouvement du Héros (414.1 / 508.x) : le bouton n'apparaît que si la carte
// sélectionnée EST le Héros du joueur affiché. `heroMove.reason` (null = OK)
// désactive le bouton hors Phase Principale / au 1er tour, avec l'explication.
const heroMove = computed(() => store.heroMoveOption);
const selectedIsMyHero = computed(
  () =>
    !!selectedInst.value &&
    !!heroMove.value &&
    selectedInst.value.instanceId === heroMove.value.heroInstanceId,
);

function moveHeroSelected(): void {
  const opt = heroMove.value;
  if (!opt) return;
  store.moveHero(me.value, opt.to); // rejette avec le motif si illégal
  selectedId.value = null; // la zone du Héros a changé → referme la barre
}
// Mouvement d'un ALLIÉ sélectionné (414.1) — exclut le Héros (qui a son propre
// bouton ci-dessus). `creatureMoveOption` renvoie null si ce n'est pas une
// créature contrôlée en jeu ; `reason` (null = OK) désactive avec l'explication.
const allyMove = computed(() => {
  const inst = selectedInst.value;
  if (!inst) return null;
  if (heroMove.value && inst.instanceId === heroMove.value.heroInstanceId)
    return null;
  return store.creatureMoveOption(inst.instanceId);
});
function moveCreatureSelected(): void {
  const inst = selectedInst.value;
  const opt = inst ? store.creatureMoveOption(inst.instanceId) : null;
  if (!inst || !opt) return;
  store.moveCreature(inst.instanceId, opt.to); // rejette avec le motif si illégal
  selectedId.value = null; // la zone a changé → referme la barre
}

const canTransferControlSelected = computed(() => {
  const inst = selectedInst.value;
  if (!inst) return false;
  return inst.location.zone === "monde" || inst.location.zone === "havreSac";
});
function transferControlSelected(): void {
  const inst = selectedInst.value;
  if (!inst) return;
  store.transferControl(inst.instanceId);
  selectedId.value = null;
}
/**
 * Libellé du bandeau de CIBLAGE D'EFFET — un libellé DÉDIÉ par op (le vieux
 * ternaire repliait tout op inconnu sur « subit N Dommages », affichant un
 * effet FAUX : Amal Odoua « le Héros regagne 3 PV » annonçait des dégâts).
 * Repli désormais NEUTRE : ne jamais mentir sur un effet.
 */
function targetingLabel(
  op: NonNullable<(typeof store)["effectTargeting"]>["op"],
  multi: NonNullable<(typeof store)["effectTargeting"]>["multi"],
): string {
  switch (op.op) {
    case "destroyTarget":
      return op.whatAny
        ? "choisis la cible à détruire"
        : `choisis ${
            op.what === "Allié"
              ? "l'Allié"
              : op.what === "Zone"
                ? "la Zone"
                : "l'Équipement"
          } à détruire`;
    case "banishTarget":
      return "choisis la cible à bannir (retirée de la partie)";
    case "damageTarget":
      return `choisis ${op.heroes ? "l'Allié ou Héros" : "l'Allié"} qui subit ${op.n} Dommage(s)`;
    case "healHeroTarget":
      return `choisis le Héros qui regagne ${op.n} PV`;
    case "buffForceTarget":
      return `choisis la cible qui gagne +${op.n} en Force${op.alsoKeyword ? ` et ${op.alsoKeyword}` : ""} jusqu'à la fin du tour`;
    case "buffForceMultiTarget":
      return `choisis une cible qui gagne +${op.n} en Force${op.alsoKeyword ? ` et ${op.alsoKeyword}` : ""} (jusqu'à ${multi?.remaining ?? 0} restante(s)) — « Passer » pour arrêter`;
    case "tapTarget":
      return "choisis la cible à incliner";
    case "untapTarget":
      return "choisis la cible à redresser";
    case "returnToHand":
      return "choisis la cible à renvoyer en main";
    case "removeFromCombatTarget":
      return "choisis l'attaquant ou bloqueur à retirer du combat";
    case "costTapControlled":
      return "coût : choisis une de tes créatures à incliner";
    case "costTapResource":
      return "coût : choisis une carte à incliner pour produire une Ressource";
    case "costDestroyControlled":
      return "coût : choisis une de tes créatures à détruire";
    case "costRecycleControlled":
      return "coût : choisis une de tes créatures à recycler";
    case "damageTargetByForce":
      return "choisis la cible qui subit la Force en Dommages";
    case "playerDraw":
    case "playerLoseStatTurn":
    case "playerGainStat":
      return "choisis le Héros du joueur concerné";
    case "grantKeywordTarget":
      return `choisis la cible qui gagne ${op.keyword}`;
    case "grantResistanceTarget":
      return "choisis la cible qui gagne de la Résistance";
    case "damageMultiTarget":
      return `choisis une cible qui subit ${op.n} Dommage(s) (jusqu'à ${multi?.remaining ?? 0} restante(s)) — « Passer » pour arrêter`;
    case "tapMultiTarget":
      return `choisis une créature à incliner (${multi?.remaining ?? 0} restante(s)) — « Passer » pour arrêter`;
    case "untapMultiTarget":
      return `choisis une créature à redresser (${multi?.remaining ?? 0} restante(s)) — « Passer » pour arrêter`;
    case "drawTargetXp":
      return "choisis l'Allié dont tu piocheras la valeur d'XP";
    case "costPayX":
      return `incline une carte pour payer (${multi?.chosen?.length ?? 0} Ressource(s) payée(s)) — « Passer » pour arrêter`;
    case "distributeDamage":
      return `répartis les Dommages (${multi?.remaining ?? 0} point(s) restant(s)) — clique une cible par point`;
    case "duelTapDuelist":
      return "choisis l'un de tes Alliés ou Héros dressés à incliner (le duelliste)";
    case "duelChooseChallenged":
      return "choisis l'Allié ou Héros adverse à défier en duel";
    default:
      // Repli NEUTRE : jamais un effet inventé (cf. bug Amal Odoua).
      return "choisis la cible de l'effet";
  }
}
function select(instanceId: string): void {
  // Si un ciblage par Ctrl+clic est en cours pour le défenseur ou l'attaquant :
  if (store.turn.active === me.value && pendingAttackerIds.value.length > 0) {
    const inst = store.state.instances[instanceId];
    if (inst && inst.controller !== me.value) {
      onCardCtrlClick(instanceId);
      return;
    }
  }
  if (store.turn.active !== me.value && pendingBlockerId.value) {
    const inst = store.state.instances[instanceId];
    if (inst && inst.controller !== me.value) {
      onCardCtrlClick(instanceId);
      return;
    }
  }
  // PAIEMENT au choix (coût de lancement) : le clic désigne un producteur à
  // incliner (re-clic = désélection) ; « Auto » / « Annuler » au bandeau.
  if (store.pendingPayment) {
    store.payPick(instanceId);
    return;
  }
  // ciblage de Porteur en cours (305.x) : le clic désigne la créature qui
  // portera l'équipement / la Monture en attente de jeu.
  if (store.pendingBearer) {
    store.attachToBearer(instanceId);
    return;
  }
  // effet à cible en cours : le clic désigne la cible
  if (store.effectTargeting) {
    store.effectTargetChoose(instanceId);
    return;
  }
  // combat en cours (mode local assisté uniquement) : les clics désignent attaquants / cible / bloqueurs / riposte
  if (store.combat && !store.online) {
    if (store.combat.step === "attackers") {
      if (store.combatTargetIds.includes(instanceId))
        store.combatChooseTarget(instanceId);
      else store.combatToggleAttacker(instanceId);
      return;
    } else if (store.combat.step === "strikes") {
      store.combatChooseStrike(instanceId);
      return;
    } else if (store.combat.step === "geant") {
      // 6135 — clic sur un bloqueur (ou la Cible) = +1 Dommage (façon MTGA) ;
      // le réglage fin (−) se fait dans le bandeau de répartition.
      store.combatGeantAdjust(instanceId, +1);
      return;
    } else if (store.combat.step === "riposte") {
      store.combatChooseRiposte(instanceId);
      return;
    } else if (store.combat.step === "blockers") {
      // blockers : un Équipement à pouvoir CONDITIONNÉ au combat (Dora) reste
      // SÉLECTIONNABLE pendant la fenêtre (l'action-bar propose l'activation) —
      // sans quoi tous les clics plateau seraient consommés par le blocage.
      if (store.tapPowerNeedsCombat(instanceId)) {
        selectedId.value = selectedId.value === instanceId ? null : instanceId;
        return;
      }
      // si un bloqueur attend, le clic sur un attaquant l'assigne
      if (
        store.combat.pendingBlocker &&
        store.combat.attackers.includes(instanceId)
      ) {
        store.combatChooseBlockTarget(instanceId);
        return;
      }
      const isEligibleBlocker = store.combatBlockerIds.includes(instanceId);
      const isCurrentBlocker = !!store.combat.blocks[instanceId];
      if (isEligibleBlocker || isCurrentBlocker) {
        store.combatToggleBlock(instanceId);
        return;
      }
    }
  }
  if (
    document.activeElement instanceof HTMLElement &&
    (document.activeElement.closest(".hand-fan") ||
      document.activeElement.classList.contains("game-card"))
  ) {
    document.activeElement.blur();
  }
  selectedId.value = selectedId.value === instanceId ? null : instanceId;
}

function onCardCtrlClick(instanceId: string): void {
  const inst = store.state.instances[instanceId];
  if (!inst) return;

  const isMyTurn = store.turn.active === me.value;

  if (isMyTurn) {
    // ── JOUEUR DU TOUR (Attaquant) ──
    const isMyCard = inst.controller === me.value;
    if (isMyCard) {
      if (pendingAttackerIds.value.includes(instanceId)) {
        pendingAttackerIds.value = pendingAttackerIds.value.filter(
          (id) => id !== instanceId,
        );
        store.setCardCombatState(instanceId, null, null);
      } else if (inst.counters?.combatState === "attacking") {
        store.setCardCombatState(instanceId, null, null);
      } else {
        pendingAttackerIds.value.push(instanceId);
        store.setCardCombatState(instanceId, "attacking", null);
      }
    } else {
      const targetId = instanceId;
      if (pendingAttackerIds.value.length > 0) {
        for (const atkId of pendingAttackerIds.value) {
          store.setCardCombatState(atkId, "attacking", targetId);
        }
        pendingAttackerIds.value = [];
      } else {
        for (const [id, item] of Object.entries(store.state.instances)) {
          if (
            item.controller === me.value &&
            item.counters?.combatTargetId === targetId
          ) {
            store.setCardCombatState(id, null, null);
          }
        }
      }
    }
  } else {
    // ── JOUEUR DONT CE N'EST PAS LE TOUR (Défenseur / Bloqueur) ──
    const isMyCard = inst.controller === me.value;
    if (isMyCard) {
      if (pendingBlockerId.value === instanceId) {
        pendingBlockerId.value = null;
        store.setCardCombatState(instanceId, null, null);
      } else if (inst.counters?.combatState === "blocking") {
        store.setCardCombatState(instanceId, null, null);
        pendingBlockerId.value = null;
      } else {
        pendingBlockerId.value = instanceId;
        store.setCardCombatState(instanceId, "blocking", null);
      }
    } else {
      const attackerTargetId = instanceId;
      if (pendingBlockerId.value) {
        const blockerId = pendingBlockerId.value;
        pendingBlockerId.value = null;
        store.setCardCombatState(blockerId, "blocking", attackerTargetId);
      }
    }
  }
}

// A11y clavier : le glisser-déposer souris reste dispo, mais n'est plus la
// SEULE façon de jouer. À la sélection (Entrée/Espace sur la carte, qui est un
// <button>), on annonce et on déplace le focus vers la barre d'actions ;
// au déselect on rend le focus à la carte d'origine.
watch(selectedId, async (id) => {
  if (id) {
    lastSelectedTrigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    announce(`${selectedName.value} sélectionnée. Barre d'actions disponible.`);

    // Priorité au menu d'action : retirer le focus de la main si présent
    if (
      lastSelectedTrigger &&
      (lastSelectedTrigger.closest(".hand-fan") ||
        lastSelectedTrigger.classList.contains("game-card"))
    ) {
      lastSelectedTrigger.blur();
    }

    await nextTick();

    const focusMenu = () => {
      const bar = actionbarRef.value;
      if (!bar) return false;
      const primaryBtn =
        bar.querySelector<HTMLElement>(
          "[data-testid='action-craft']:not([disabled])",
        ) ||
        bar.querySelector<HTMLElement>(
          "[data-testid='action-equip']:not([disabled])",
        ) ||
        bar.querySelector<HTMLElement>(
          "[data-testid='action-attack']:not([disabled])",
        ) ||
        bar.querySelector<HTMLElement>(
          ".gactionbar__btns .gbtn:not([disabled]):not(.gbtn--ghost):not(.gbtn--counter)",
        ) ||
        bar.querySelector<HTMLElement>(
          ".gactionbar__btns .gbtn:not([disabled])",
        );

      if (primaryBtn) {
        primaryBtn.focus();
        return true;
      }
      bar.focus();
      return true;
    };

    if (!focusMenu()) {
      requestAnimationFrame(() => {
        if (!focusMenu()) {
          setTimeout(focusMenu, 30);
        }
      });
    }
  } else if (lastSelectedTrigger?.isConnected) {
    lastSelectedTrigger.focus();
    lastSelectedTrigger = null;
  }
});

// A11y combat : à l'OUVERTURE du combat, déplacer le focus sur le bandeau (sinon
// il retombe sur <body> quand la barre d'action démonte) + annonce. Le bandeau
// gère @keydown.esc → combatCancel. À la fermeture, le focus suit le plateau.
const combatBar = ref<HTMLElement | null>(null);
watch(
  () => !!store.combat,
  async (on) => {
    if (!on) return;
    await nextTick();
    combatBar.value?.focus();
    announce(
      "Combat. Utilise le bandeau pour déclarer, bloquer ou résoudre ; Échap pour annuler.",
    );
  },
);

watch(selectedId, (newId) => {
  store.setTargetedCard(newId);
});

// ── Combat assisté : surbrillances + bouton Attaquer ────────────────────────
function slotCls(instanceId: string): Record<string, boolean> {
  const inst = store.state.instances[instanceId];
  const isSelected = selectedId.value === instanceId;
  const isAdverse = inst?.controller !== me.value;
  const isTargetedByOpponent = store.opponentTargetedCardId === instanceId;
  const isTargeted = (isSelected && isAdverse) || isTargetedByOpponent;
  const draggedCard =
    (dnd.drag.value?.instanceId
      ? store.resolveInstanceCard(dnd.drag.value.instanceId)
      : null) ??
    dnd.drag.value?.card ??
    null;
  const isEquipTarget =
    dnd.isDragging.value &&
    dnd.hoveredCardId.value === instanceId &&
    (!isAdverse || store.isSandbox) &&
    (draggedCard?.mainType === "Équipement" ||
      requiresBearer(draggedCard) ||
      store.isSandbox);

  let out: Record<string, boolean>;
  if (store.turn.phase === "fin") {
    out = {
      "gslot--targeted-strong": isTargeted,
    };
    out["gslot--equip-target"] = isEquipTarget;
    return out;
  }

  if (pendingAttackerIds.value.length > 0) {
    const isSource = pendingAttackerIds.value.includes(instanceId);
    const isEligibleTarget =
      !isSource &&
      inst?.controller !== me.value &&
      (inst?.location.zone === "monde" || inst?.location.zone === "havreSac");
    out = {
      "gslot--atk": isSource,
      "gslot--target-can": isEligibleTarget,
      "gslot--targeted-strong": isTargeted,
    };
  } else if (pendingBlockerId.value) {
    const isSource = pendingBlockerId.value === instanceId;
    const isEligibleTarget =
      !isSource &&
      inst?.controller !== me.value &&
      (inst?.location.zone === "monde" || inst?.location.zone === "havreSac");
    out = {
      "gslot--atk": isSource,
      "gslot--target-can": isEligibleTarget,
      "gslot--targeted-strong": isTargeted,
    };
  } else if (store.pendingPayment) {
    out = {
      "gslot--target-can":
        store.pendingPayment.eligible.includes(instanceId) &&
        !store.pendingPayment.chosen.includes(instanceId),
      "gslot--atk": store.pendingPayment.chosen.includes(instanceId),
      "gslot--targeted-strong": isTargeted,
    };
  } else if (store.effectTargeting) {
    out = {
      "gslot--target-can": store.effectTargetIdsList.includes(instanceId),
      "gslot--targeted-strong": isTargeted,
    };
  } else if (store.pendingBearer) {
    out = {
      "gslot--target-can": store.pendingBearer.eligible.includes(instanceId),
      "gslot--targeted-strong": isTargeted,
    };
  } else {
    const c = store.combat;
    if (!c) {
      out = {
        "gslot--targeted-strong": isTargeted,
      };
    } else {
      out = {
        "gslot--atk-can":
          c.step === "attackers" && store.combatAttackerIds.includes(instanceId),
        "gslot--atk":
          c.attackers.includes(instanceId) ||
          (c.step === "strikes" && c.strikeFor === instanceId) ||
          (c.step === "riposte" && c.riposteFrom === instanceId),
        "gslot--target-can":
          (c.step === "attackers" && store.combatTargetIds.includes(instanceId)) ||
          (c.step === "strikes" && store.combatStrikeIds.includes(instanceId)) ||
          (c.step === "geant" && store.combatGeantIds.includes(instanceId)) ||
          (c.step === "riposte" && store.combatRiposteIds.includes(instanceId)) ||
          (c.step === "blockers" &&
            !!c.pendingBlocker &&
            c.attackers.includes(instanceId)),
        "gslot--target": c.target?.instanceId === instanceId,
        "gslot--blk-can":
          c.step === "blockers" && store.combatBlockerIds.includes(instanceId),
        "gslot--blk":
          (c.step === "blockers" && !!c.blocks[instanceId]) ||
          c.pendingBlocker === instanceId,
        "gslot--lethal": store.combatPreview?.lethal.includes(instanceId) ?? false,
        "gslot--targeted-strong": isTargeted,
      };
    }
  }

  out["gslot--equip-target"] = isEquipTarget;
  if (
    store.activatedCardInstanceId &&
    store.activatedCardInstanceId === instanceId
  ) {
    out["gslot--activated-pulse"] = true;
  }
  return out;
}
/** PV/Résistance projetés d'une cible (Héros/Havre-Sac) après résolution, ou null. */
function previewHpAfter(instanceId: string): number | null {
  const hp = store.combatPreview?.hpAfter[instanceId];
  return hp === undefined ? null : Math.max(0, hp);
}
/** Libellé de la jauge ciblée : « PV » (Héros/Allié) ou « Rés. » (Havre-Sac, 306.3). */
function targetVitalLabel(): string {
  return store.combat?.target?.kind === "havreSac" ? "Rés." : "PV";
}
/** Nom lisible d'une instance du plateau (bandeau Géant, a11y). */
function cardNameOf(instanceId: string): string {
  const inst = store.state.instances[instanceId];
  return resolveCard(inst?.cardId ?? null)?.name ?? "Carte";
}
/** 6135 — part de Dommages actuellement assignée à `id` par le Géant courant. */
function geantShare(id: string): number {
  const c = store.combat;
  if (!c?.geantFor) return 0;
  return c.geantAssign[c.geantFor]?.[id] ?? 0;
}
/** 6135 — Dommages du Géant courant restant à répartir. */
const geantRemaining = computed(() => {
  const c = store.combat;
  if (!c?.geantFor) return 0;
  const sum = Object.values(c.geantAssign[c.geantFor] ?? {}).reduce(
    (s, n) => s + n,
    0,
  );
  return (store.effectiveForceOf(c.geantFor)?.value ?? 0) - sum;
});
/** Noms des cartes qui seront détruites si le combat est résolu (pour l'a11y). */
function lethalCardNames(): string[] {
  const ids = store.combatPreview?.lethal ?? [];
  return ids.map((id) => {
    const inst = store.state.instances[id];
    return resolveCard(inst?.cardId ?? null)?.name ?? "carte";
  });
}
const canActivateSelected = computed(() => {
  const inst = selectedInst.value;
  if (!inst) return false;
  const card = resolveCard(inst.cardId);
  // Le Havre-Sac n'a pas d'effet «Activer» — sa résistance est passive/automatique
  if (card?.mainType === "Havre-Sac") return false;
  return true;
});
function activateSelectedCard(): void {
  if (!selectedId.value) return;
  store.activateCardEffect(selectedId.value);
}
const canAttackSelected = computed(() => {
  const inst = selectedInst.value;
  // N'offrir « Attaquer » que si la carte est un attaquant LÉGAL (redressé, hors
  // mal d'invocation, type combattant) ET qu'une attaque est déclarable ce tour
  // (1/tour, pas au premier tour) — sinon le bouton ouvrait un combat vide + erreur.
  // CADRE : le combat automatisé fait partie du socle de TOUTE partie en ligne
  // (la résolution est serveur) — plus seulement du mode assisté local.
  return (
    (store.assist || store.online) &&
    !store.combat &&
    !!inst &&
    store.canDeclareAttack &&
    store.eligibleAttackerIds.includes(inst.instanceId)
  );
});
function attackWithSelected(): void {
  const id = selectedInst.value?.instanceId;
  selectedId.value = null;
  if (!id) return;
  if (store.online) {
    if (!pendingAttackerIds.value.includes(id)) {
      pendingAttackerIds.value.push(id);
    }
    store.setCardCombatState(id, "attacking", null);
  } else {
    store.beginCombat(id);
  }
}
// CHI-FU-MI vs BOT : c'est au bot d'agir dans le mini-jeu → boutons masqués
// (le driver useBotOpponent joue pour lui au prochain tick).
const chifumiBotActing = computed(
  () => !!store.botSeat && chifumiActingSeat(store) === store.botSeat,
);

function moveSelected(
  zone: "monde" | "havreSac" | "main" | "defausse" | "pioche" | "exil",
  position: Position = { at: "any" },
): void {
  const inst = selectedInst.value;
  if (!inst) return;
  // Jouer depuis la main (clavier/clic) : même chemin que le glisser-déposer,
  // via playFromHand (légalité + coût + inclinaison des Ressources), et non un
  // moveTo brut qui contournerait les règles. Les autres déplacements
  // (Monde→Main, Défausser, Pioche, ou une source hors main) restent en moveTo.
  const toPlay = zone === "monde" || zone === "havreSac";
  if (
    store.assist &&
    toPlay &&
    inst.location.zone === "main" &&
    inst.owner === me.value
  ) {
    // 303.1 — le bouton visé (« → Monde » / « → Socle ») porte le choix de
    // zone d'arrivée du contrôleur (un Allié peut apparaître dans les deux).
    store.playFromHand(inst.instanceId, undefined, zone);
    selectedId.value = null;
    return;
  }
  const targetOwner =
    zone === "havreSac"
      ? (inst.controller === me.value ? me.value : inst.owner)
      : inst.owner;
  const ref =
    zone === "monde" ? { zone } : ({ zone, owner: targetOwner } as const);
  store.moveTo(inst.instanceId, ref, position);
  selectedId.value = null;
}
function tapSelected(): void {
  if (selectedInst.value) store.toggleTap(selectedInst.value.instanceId);
  selectedId.value = null;
}
function tapAllOnBoard(): void {
  if (typeof store.tapAllOnBoard === "function") {
    store.tapAllOnBoard();
  }
}
function untapAllOnBoard(): void {
  if (typeof store.untapAllOnBoard === "function") {
    store.untapAllOnBoard();
  }
}
const showDeckMenu = ref(false);
let deckMenuTimer: ReturnType<typeof setTimeout> | null = null;
function onDeckMouseEnter(): void {
  if (deckMenuTimer) clearTimeout(deckMenuTimer);
  showDeckMenu.value = true;
}
function onDeckMouseLeave(): void {
  deckMenuTimer = setTimeout(() => {
    showDeckMenu.value = false;
    deckMenuTimer = null;
  }, 150);
}
function runDeckAction(fn: () => void): void {
  showDeckMenu.value = false;
  fn();
}

const showMoreMenu = ref(false);
let moreMenuTimer: ReturnType<typeof setTimeout> | null = null;
function onMoreMouseEnter(): void {
  if (moreMenuTimer) clearTimeout(moreMenuTimer);
  showMoreMenu.value = true;
}
function onMoreMouseLeave(): void {
  moreMenuTimer = setTimeout(() => {
    showMoreMenu.value = false;
    moreMenuTimer = null;
  }, 150);
}
function runMoreAction(fn: () => void): void {
  showMoreMenu.value = false;
  fn();
}
function millOne(): void {
  store.millTopDeck(me.value);
}
function onDocClick(e: MouseEvent): void {
  showMoreMenu.value = false;
  showDeckMenu.value = false;
  // Fermer la barre d'action si le clic est en dehors de la barre et des cartes
  if (selectedId.value) {
    const target = e.target as Element | null;
    if (!target?.closest(".gactionbar") && !target?.closest(".game-card")) {
      selectedId.value = null;
    }
  }
}
onMounted(() => {
  window.addEventListener("click", onDocClick);
  scheduleLinkUpdate();
});
onUnmounted(() => {
  window.removeEventListener("click", onDocClick);
  if (deckMenuTimer) clearTimeout(deckMenuTimer);
  if (moreMenuTimer) clearTimeout(moreMenuTimer);
  if (linkAnimationFrame !== null) cancelAnimationFrame(linkAnimationFrame);
});
function tapStackSelected(): void {
  const id = selectedInst.value?.instanceId;
  if (id && typeof store.tapStack === "function") {
    store.tapStack(id);
  }
  selectedId.value = null;
}
function untapStackSelected(): void {
  const id = selectedInst.value?.instanceId;
  if (id && typeof store.untapStack === "function") {
    store.untapStack(id);
  }
  selectedId.value = null;
}
const pendingAttackerIds = ref<string[]>([]);
const pendingBlockerId = ref<string | null>(null);

interface CombatLink {
  id: string;
  type: "attack" | "block";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
const activeCombatLinks = ref<CombatLink[]>([]);

// En fin de tour ou lors du changement de tour : suppression de toutes les déclarations et animations
watch(
  () => [store.turn.number, store.turn.active, store.turn.phase] as const,
  ([num, active, phase], old) => {
    const oldNum = old?.[0];
    const oldActive = old?.[1];
    if (phase === "fin" || num !== oldNum || active !== oldActive) {
      if (pendingAttackerIds.value.length > 0) {
        pendingAttackerIds.value.forEach((id) =>
          store.setCardCombatState(id, null, null),
        );
        pendingAttackerIds.value = [];
      }
      if (pendingBlockerId.value) {
        store.setCardCombatState(pendingBlockerId.value, null, null);
        pendingBlockerId.value = null;
      }
      activeCombatLinks.value = [];
      for (const [id, inst] of Object.entries(store.state.instances)) {
        if (inst.counters?.combatState || inst.counters?.combatTargetId) {
          store.setCardCombatState(id, null, null);
        }
      }
    }
  },
);

function updateCombatLinks(): void {
  if (store.turn.phase === "fin") {
    activeCombatLinks.value = [];
    return;
  }
  const links: CombatLink[] = [];
  const instances = store.state?.instances;
  if (!instances) {
    activeCombatLinks.value = [];
    return;
  }

  const boardEl = document.querySelector(".gtable");
  if (!boardEl) {
    activeCombatLinks.value = [];
    return;
  }
  const boardRect = boardEl.getBoundingClientRect();

  for (const [id, inst] of Object.entries(instances)) {
    const state = inst.counters?.combatState;
    const targetId = inst.counters?.combatTargetId as string | undefined;

    if (state && targetId) {
      const srcEl =
        document.querySelector(`[data-iid="${id}"]`) ??
        document.querySelector(`[data-testid="card-${id}"]`);
      const tgtEl =
        document.querySelector(`[data-iid="${targetId}"]`) ??
        document.querySelector(`[data-testid="card-${targetId}"]`);

      if (srcEl && tgtEl) {
        const srcRect = srcEl.getBoundingClientRect();
        const tgtRect = tgtEl.getBoundingClientRect();

        const x1 = srcRect.left + srcRect.width / 2 - boardRect.left;
        const y1 = srcRect.top + srcRect.height / 2 - boardRect.top;
        const x2 = tgtRect.left + tgtRect.width / 2 - boardRect.left;
        const y2 = tgtRect.top + tgtRect.height / 2 - boardRect.top;

        const type = state === "attacking" ? "attack" : "block";
        links.push({
          id: `${type}-${id}-${targetId}`,
          type,
          x1,
          y1,
          x2,
          y2,
        });
      }
    }
  }

  activeCombatLinks.value = links;
}

let linkAnimationFrame: number | null = null;
function scheduleLinkUpdate() {
  updateCombatLinks();
  linkAnimationFrame = requestAnimationFrame(scheduleLinkUpdate);
}

// TL3 — ÉQUIPER (table libre) : bouton pour attacher À LA MAIN un Équipement
// sélectionné (de ma main ou déjà posé) sur un Porteur, via le ciblage
// pendingBearer → intent ATTACH. Le jeu assisté attache déjà à la pose ; ce
// geste comble le mode manuel (online non assisté), où jouer un Équipement le
// laissait posé sans Porteur.
const canEquipSelected = computed(() => {
  const inst = selectedInst.value;
  if (store.combat || !inst) return false;
  if (isAttachedSelected.value) return false;
  if (store.isSandbox) return true;
  if (store.mode === "2v2") {
    const isTeamA = me.value.startsWith("A");
    const isTargetTeamA = inst.controller.startsWith("A");
    return isTeamA === isTargetTeamA;
  }
  if (inst.controller !== me.value) return false;
  const card = resolveCard(inst.cardId);
  return !!card;
});
const isAttachedSelected = computed(() => {
  const id = selectedId.value;
  if (!id) return false;
  for (const inst of Object.values(store.state.instances)) {
    if (inst.attachments?.includes(id)) return true;
  }
  return false;
});
function equipSelected(): void {
  const inst = selectedInst.value;
  if (!inst) return;
  if (
    store.assist &&
    (!store.isSandbox || store.assistEffects) &&
    inst.location.zone === "main" &&
    inst.owner === me.value
  ) {
    if (store.playFromHand(inst.instanceId)) selectedId.value = null;
    return;
  }
  if (store.attachSelected(inst.instanceId)) selectedId.value = null; // le plateau prend le relais (clic Porteur)
}
function detachSelected(): void {
  const id = selectedInst.value?.instanceId;
  if (!id) return;
  store.detachCard(id);
  selectedId.value = null;
}
// F5 — montrer UNE carte de ma main (« révélez une carte ») : en ligne
// uniquement (en local hot-seat tout est déjà visible).
const canShowSelected = computed(() => {
  const inst = selectedInst.value;
  return (
    store.online &&
    !!inst &&
    inst.owner === me.value &&
    inst.location.zone === "main"
  );
});
function showSelectedCard(): void {
  const id = selectedInst.value?.instanceId;
  if (id) store.revealCardToOpponent(id);
  selectedId.value = null;
}
// TL5 — MONTRER SA MAIN (Filouterie / geste manuel) : révèle toute ma main à
// l'adversaire. Réservé au jeu en ligne (en local hot-seat, tout est déjà
// visible). Bouton global (indépendant de la carte sélectionnée).
const canRevealHand = computed(
  () => store.online && handList(me.value).length > 0,
);
function revealHandToOpponent(): void {
  store.revealMyHand();
}

function drawOne(): void {
  store.draw(me.value);
}
// A19 — FABRICATION : Recette de la carte de MA main sélectionnée (null si la
// carte n'en porte pas ou n'est pas dans ma main) + raison d'illégalité
// éventuelle (whyCannotCraft — Artisan du Métier dressé, Défausse typée…).
const selectedCraft = computed(() => {
  const inst = selectedInst.value;
  if (!inst || inst.location.zone !== "main" || inst.controller !== me.value)
    return null;
  const recette = recetteOf(resolveCard(inst.cardId));
  if (!recette) return null;
  return { recette, reason: store.whyCannotCraft(inst.instanceId) };
});
function craftSelected(): void {
  const inst = selectedInst.value;
  if (!inst) return;
  // La séquence (Artisan → recyclage → Porteur) prend le relais en overlay.
  if (store.craftFromHand(inst.instanceId)) selectedId.value = null;
}
function bumpDamage(delta: number): void {
  if (selectedInst.value)
    store.adjustCounter(selectedInst.value.instanceId, "damage", delta);
  selectedId.value = null;
}
function bumpResistance(instanceId?: string | null, delta: number = 0): void {
  if (!instanceId) return;
  const inst = store.state.instances[instanceId];
  if (!inst) return;
  if (typeof inst.counters.resistance !== "number") {
    const card = resolveCard(inst.cardId);
    const base = (card?.stats as any)?.resistance ?? 0;
    store.adjustCounter(instanceId, "resistance", base + delta);
  } else {
    store.adjustCounter(instanceId, "resistance", delta);
  }
}
const selectedIsHavreSac = computed(() => {
  const inst = selectedInst.value;
  if (!inst) return false;
  const card = resolveCard(inst.cardId);
  return (
    card?.mainType === "Havre-Sac" ||
    inst.counters?.resistance !== undefined ||
    inst.instanceId === havreId(me.value) ||
    inst.instanceId === havreId(opp.value)
  );
});
function bumpSelectedResistance(delta: number): void {
  if (selectedInst.value) {
    bumpResistance(selectedInst.value.instanceId, delta);
  }
  selectedId.value = null;
}
// CADRE : delta de Force manuel (compteur nommé « force », lu par le combat).
function bumpForce(delta: number): void {
  if (selectedInst.value)
    store.adjustCounter(selectedInst.value.instanceId, "force", delta);
  selectedId.value = null;
}

// Compteur incrémentable générique persistant sur n'importe quelle carte.
function bumpCustomCounter(delta: number): void {
  if (selectedInst.value)
    store.adjustCounter(selectedInst.value.instanceId, "custom", delta);
  selectedId.value = null;
}

// ── Zoom ─────────────────────────────────────────────────────────────────────
const zoomCard = ref<Card | null>(null);
const zoomOpen = ref(false);
function zoomInst(instanceId: string): void {
  const inst = store.state.instances[instanceId];
  const card = inst ? resolveCard(inst.cardId) : null;
  if (card) {
    zoomCard.value = card;
    zoomOpen.value = true;
  }
}

// ── HUD de siège ─────────────────────────────────────────────────────────────
function isHeroInstance(inst: RedactedInstance): boolean {
  return (
    inst.instanceId === heroInst(me.value)?.instanceId ||
    inst.instanceId === heroInst(opp.value)?.instanceId
  );
}

function heroInst(seat: Seat) {
  const s = view.value.seats[seat];
  const id = s?.heroInstanceId ?? store.state.seats[seat]?.heroInstanceId;
  if (id && store.state.instances[id]) return store.state.instances[id];

  // Recherche résiliente dans store.state.instances si id manquant ou introuvable
  if (store.state.instances) {
    for (const inst of Object.values(store.state.instances)) {
      if (inst.owner === seat) {
        if (id && inst.instanceId === id) return inst;
        const card = resolveCard(inst.cardId);
        if (card?.mainType === "Héros") return inst;
        if (inst.instanceId === `ci_${seat}_001`) return inst;
      }
    }
  }

  // Recherche dans les zones en jeu de la vue
  const inPlay = [
    ...instancesOf(view.value.seats[seat]?.havreSac),
    ...instancesOf(view.value.monde).filter((i) => i.owner === seat),
  ];
  for (const inst of inPlay) {
    if (id && inst.instanceId === id) {
      return store.state.instances[inst.instanceId] ?? (inst as any);
    }
    const card = resolveCard(inst.cardId);
    if (card?.mainType === "Héros") {
      return store.state.instances[inst.instanceId] ?? (inst as any);
    }
  }
  return null;
}
function heroPortrait(seat: Seat): string | null {
  const inst = heroInst(seat);
  const cardId = inst?.cardId ?? store.activeDecks?.[seat]?.hero?.id ?? null;
  if (!cardId) return null;
  const cleanId = cardId.replace(/_(recto|verso)$/, "");
  const xp = inst?.counters?.xp ?? 0;
  const isVerso = xp >= 6 ? true : (xp < 6 ? false : inst?.face === "verso");
  const faceSuffix = isVerso ? "verso" : "recto";
  return getThumbPath(`/images/cards/${cleanId}_${faceSuffix}.webp`);
}
function heroName(seat: Seat): string | null {
  const inst = heroInst(seat);
  return (
    resolveCard(inst?.cardId ?? null)?.name ??
    store.activeDecks?.[seat]?.hero?.name ??
    null
  );
}
function heroAccent(seat: Seat): string {
  const inst = heroInst(seat);
  const card =
    resolveCard(inst?.cardId ?? null) ?? store.activeDecks?.[seat]?.hero;
  return elementColor(card?.stats?.niveau?.element);
}
function heroCounters(seat: Seat): CardCounters {
  const inst = heroInst(seat);
  const deckHero = store.activeDecks?.[seat]?.hero;
  const heroCard = resolveCard(inst?.cardId ?? null) ?? deckHero;
  const basePv = heroCard?.stats?.pv ?? (heroCard as any)?.pv;
  const basePa = heroCard?.stats?.pa ?? (heroCard as any)?.pa ?? 6;
  const basePm = heroCard?.stats?.pm ?? (heroCard as any)?.pm ?? 3;

  const xp = inst?.counters?.xp ?? 0;
  const currentLvl = inst?.counters?.level ?? (xp >= 6 ? 2 : 1);
  const level = currentLvl >= 3 ? currentLvl : (xp >= 6 ? 2 : 1);

  return {
    ...inst?.counters,
    hp: inst?.counters?.hp ?? basePv ?? 30,
    pa: inst?.counters?.pa ?? basePa,
    pm: inst?.counters?.pm ?? basePm,
    xp,
    level,
  };
}
function bumpHero(seat: Seat, counter: string, delta: number): void {
  const inst = heroInst(seat);
  const id =
    inst?.instanceId ??
    view.value.seats[seat]?.heroInstanceId ??
    store.state.seats[seat]?.heroInstanceId;
  if (!id) return;
  if (counter === "level") {
    return;
  }
  store.adjustCounter(id, counter, delta);
}
/** Bonus du 2e joueur à son 1er tour : Havre-Sac ×2 Ressources (règle 2342).
 *  Disparaît dès que le bonus est CONSOMMÉ (Havre-Sac incliné / jeton d'usage),
 *  pour que le badge « +1 » « parte » quand on l'utilise. */
function manaBonus(seat: Seat): boolean {
  return store.sacBonusAvailable(seat);
}
</script>

<style scoped>
.gtable {
  /* Menu déroulant utilitaire "..." */
}
.gpiles__slot--deck {
  position: relative;
}
.gdeck-hover-menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  width: 190px;
  background: rgba(18, 14, 10, 0.95);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(240, 166, 43, 0.45);
  border-radius: 12px;
  padding: 6px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.9), 0 0 15px rgba(240, 166, 43, 0.15);
  display: flex;
  flex-direction: column;
  gap: 4px;
  z-index: 120;
}
.fade-fast-enter-active,
.fade-fast-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}
.fade-fast-enter-from,
.fade-fast-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}

.gmore-wrapper {
  position: relative;
  display: inline-block;
}
.gmore-dropdown {
  position: absolute;
  bottom: 100%;
  right: 0;
  margin-bottom: 8px;
  width: 240px;
  background: rgba(18, 14, 10, 0.95);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid rgba(240, 166, 43, 0.4);
  border-radius: 12px;
  padding: 6px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.85);
  display: flex;
  flex-direction: column;
  gap: 4px;
  z-index: 100;
}
.gmore-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 12px;
  border-radius: 8px;
  background: transparent;
  color: #f6f5f1;
  font-size: 12px;
  font-weight: 500;
  text-align: left;
  transition:
    background 0.15s ease,
    color 0.15s ease;
}
.gmore-item:hover {
  background: rgba(240, 166, 43, 0.2);
  color: #f0a62b;
}

.gpiles__reveal-toggle-btn {
  display: block;
  margin-top: 4px;
  width: 100%;
  padding: 3px 6px;
  font-size: 0.68rem;
  font-weight: 600;
  border-radius: 6px;
  border: 1px solid rgba(240, 166, 43, 0.4);
  background: rgba(20, 16, 12, 0.9);
  color: #f6f5f1;
  cursor: pointer;
  text-align: center;
  transition: all 0.2s ease;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  backdrop-filter: blur(4px);
}
.gpiles__reveal-toggle-btn:hover {
  background: rgba(240, 166, 43, 0.25);
  border-color: #f0a62b;
  color: #f0a62b;
}
.gpiles__reveal-toggle-btn--active {
  background: linear-gradient(135deg, rgba(147, 51, 234, 0.35), rgba(126, 34, 206, 0.55));
  border-color: #c084fc;
  color: #f3e8ff;
  box-shadow: 0 0 10px rgba(168, 85, 247, 0.4);
}
.gpiles__reveal-toggle-btn--active:hover {
  background: linear-gradient(135deg, rgba(147, 51, 234, 0.55), rgba(126, 34, 206, 0.75));
  color: #fff;
}

.gtable {
  /* Largeur des cartes : bornée à la fois par la largeur (vw) ET la hauteur
     (vh) du viewport. Sur grand écran le terme vw (ou le plafond du clamp)
     l'emporte ; sur écran de portable court, le terme vh fait rétrécir les
     cartes pour que la main ne soit plus rognée (cf. overflow:hidden). */
  --card-field: clamp(72px, min(6.2vw, 8.8vh), 116px);
  --card-wide: clamp(64px, min(5.4vw, 7.6vh), 100px);
  --card-hand: clamp(80px, min(7.2vw, 9.8vh), 126px);
  --card-opp: clamp(48px, min(4.2vw, 5.8vh), 74px);
  --card-havre: clamp(74px, min(6.4vw, 8.8vh), 116px);
  --pile: clamp(50px, min(4.5vw, 6.2vh), 80px);
  position: relative;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 6px clamp(10px, 1.8vw, 24px);
  border-radius: 14px;
  color: #f6f5f1;
  background:
    radial-gradient(
      65% 42% at 50% 50%,
      rgba(240, 78, 34, 0.08) 0%,
      transparent 100%
    ),
    radial-gradient(120% 90% at 50% 50%, #28231c 0%, #17130f 58%, #0c0a07 100%);
  box-shadow:
    inset 0 0 160px rgba(0, 0, 0, 0.72),
    inset 0 0 0 1px rgba(240, 78, 34, 0.2);
  overflow: hidden;
}
.gtable::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image: radial-gradient(
    rgba(255, 255, 255, 0.025) 1px,
    transparent 1px
  );
  background-size: 5px 5px;
  pointer-events: none;
}
.gseat {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-height: 0;
}
.gseat:not(.gseat--opp) {
  padding-bottom: 2px;
}

/* ── Bande de siège : HUD · socle · main · piles ── */
.gseat__strip {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) auto;
  gap: clamp(8px, 1.1vw, 16px);
  align-items: stretch;
}
.gseat__handzone {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  min-width: 0;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.26);
  border: 1px solid rgba(255, 255, 255, 0.05);
  box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.35);
  position: relative;
  padding: 14px 8px 4px;
  transition: z-index 0.2s ease;
}
/* Feature 3.2 : Profondeur d'affichage de la Main (Hand Z-Index) */
.gseat:has(.gseat__handzone:hover),
.gseat__strip:has(.gseat__handzone:hover) {
  z-index: 9999 !important;
}
.gseat__handzone:hover,
.gseat__handzone:focus-within {
  z-index: 9999 !important;
}
.gseat__handzone--opp {
  align-items: center;
  padding: 8px 8px;
}

/* ── Zones ── */
.gzone {
  position: relative;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.24);
  border: 1px solid rgba(255, 255, 255, 0.04);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.03);
  padding: 16px 10px 8px;
}
/* ── Havre-Sac : la carte (le socle) + son intérieur (Héros, Salles, Équip.) ── */
.ghavre {
  display: flex;
  gap: 6px;
  align-items: stretch;
}
.ghavre__bag,
.ghavre__inside {
  border: 1px solid rgba(240, 78, 34, 0.3);
  display: flex;
  align-items: center;
}
.ghavre__inside .gzone__cards {
  flex-wrap: nowrap;
}
/* Héros + Havre-Sac + Salles/Équip. : plus grands que les cartes adverses. */
.ghavre .gslot {
  width: var(--card-havre);
}
/* case vide de l'intérieur : matérialise l'espace disponible (dépôt) */
.gslot--ghost {
  aspect-ratio: 63 / 88;
  border: 1px dashed rgba(246, 245, 241, 0.2);
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.18);
}
/* ── Ligne médiane d'arène ── */
.garena-divider {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin: -6px 0;
  z-index: 5;
  pointer-events: none;
}
.garena-divider__line {
  flex: 1;
  height: 1px;
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(240, 166, 43, 0.2) 20%,
    rgba(240, 78, 34, 0.45) 50%,
    rgba(240, 166, 43, 0.2) 80%,
    transparent 100%
  );
}
.garena-divider__symbol {
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  color: #f0a62b;
  text-shadow: 0 0 8px rgba(240, 166, 43, 0.5);
  padding: 2px 10px;
  border-radius: 999px;
  background: rgba(18, 14, 11, 0.9);
  border: 1px solid rgba(240, 166, 43, 0.3);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.6);
}

.gzone--field {
  flex: 1;
  min-height: calc(var(--card-field) * 88 / 63 + 12px);
  display: flex;
  align-items: center;
  background: linear-gradient(
    180deg,
    rgba(24, 18, 14, 0.45) 0%,
    rgba(14, 11, 8, 0.6) 100%
  );
  border: 1px solid rgba(240, 166, 43, 0.16);
  border-radius: 12px;
  box-shadow: inset 0 0 24px rgba(0, 0, 0, 0.45);
}
.gzone--play {
  border: 1px dashed rgba(240, 166, 43, 0.35);
  background: linear-gradient(
    180deg,
    rgba(14, 11, 8, 0.6) 0%,
    rgba(26, 20, 14, 0.45) 100%
  );
}
.gzone__cards {
  position: relative;
  display: flex;
  align-items: center;
  gap: clamp(6px, 0.9vw, 12px);
  flex-wrap: wrap;
}
.gzone--field .gzone__cards {
  width: 100%;
  justify-content: center;
}
.gzone__label {
  position: absolute;
  top: 4px;
  left: 8px;
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(240, 166, 43, 0.6);
  pointer-events: none;
  background: rgba(14, 11, 8, 0.7);
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid rgba(240, 166, 43, 0.18);
}
.gzone__hint {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 11px;
  letter-spacing: 0.04em;
  color: rgba(240, 166, 43, 0.5);
  pointer-events: none;
}

/* ── Surbrillance des zones de drop (Drag & Drop) ── */
.gdrop {
  transition:
    box-shadow 0.2s ease,
    background-color 0.2s ease,
    border-color 0.2s ease,
    transform 0.2s ease;
}
.gdrop--on {
  border-color: rgba(240, 166, 43, 0.75) !important;
  box-shadow:
    inset 0 0 0 2px rgba(240, 166, 43, 0.5),
    0 0 18px rgba(240, 166, 43, 0.25);
  animation: gdrop-breathe 1.5s ease-in-out infinite;
}
.gdrop--over {
  border-color: #f0a62b !important;
  background-color: rgba(240, 166, 43, 0.18) !important;
  box-shadow:
    inset 0 0 0 2px #f0a62b,
    0 0 28px rgba(240, 166, 43, 0.5) !important;
  animation: none !important;
  transform: scale(1.015);
}
@keyframes gdrop-breathe {
  0%,
  100% {
    box-shadow:
      inset 0 0 0 2px rgba(240, 166, 43, 0.4),
      0 0 14px rgba(240, 166, 43, 0.15);
  }
  50% {
    box-shadow:
      inset 0 0 0 2px rgba(240, 166, 43, 0.75),
      0 0 24px rgba(240, 166, 43, 0.35);
  }
}
/* Surbrillance lors du drag d'un équipement au-dessus d'une créature */
.gslot--equip-target :deep(.game-card) {
  outline: 3px solid #f0a62b !important;
  outline-offset: 2px !important;
  box-shadow: 0 0 24px rgba(240, 166, 43, 0.9) !important;
  transform: scale(1.06) !important;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
  z-index: 50 !important;
}
.ghavre__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  position: absolute;
  top: 3px;
  left: 8px;
  right: 8px;
  pointer-events: none;
}
.ghavre__head .gzone__label {
  position: static;
}
.ghavre__res-row {
  display: flex;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
}
.ghavre__res-badge {
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 10px;
  font-weight: 700;
  color: #38bdf8;
  background: rgba(56, 189, 248, 0.12);
  border: 1px solid rgba(56, 189, 248, 0.35);
  border-radius: 4px;
  padding: 1px 4px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.ghavre__pm {
  display: flex;
  gap: 2px;
}
.ghavre__btn {
  width: 17px;
  height: 17px;
  border-radius: 4px;
  background: rgba(246, 245, 241, 0.15);
  border: 1px solid rgba(246, 245, 241, 0.2);
  color: #f6f5f1;
  font-size: 11px;
  line-height: 1;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition:
    background 0.12s ease,
    transform 0.12s ease;
}
.ghavre__btn:hover {
  background: #38bdf8;
  color: #0f172a;
  transform: translateY(-1px);
}
.ghavre__btn:active {
  transform: translateY(0) scale(0.94);
}

/* ── Slots ── */
.gslot {
  position: relative;
  width: var(--card-field);
}
.gslot--wide {
  width: var(--card-wide);
}
.gslot--small {
  width: var(--card-opp);
}

/* FLIP des zones du terrain */
.zone-move {
  transition: transform 0.3s cubic-bezier(0.25, 0.8, 0.3, 1);
}
.zone-enter-active {
  transition:
    transform 0.32s cubic-bezier(0.2, 1.15, 0.3, 1),
    opacity 0.22s ease;
}
.zone-enter-from {
  transform: translateY(-14px) scale(0.65);
  opacity: 0;
}
.zone-leave-active {
  position: absolute;
  transition:
    transform 0.2s ease,
    opacity 0.16s ease;
}
.zone-leave-to {
  transform: scale(0.8);
  opacity: 0;
}

/* ── Piles ── */
.gpiles {
  position: relative;
  z-index: 30;
  display: flex;
  align-items: center;
  align-self: center;
}
.gpiles__mini-badge {
  display: none;
}
.gpiles__content {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 4px 8px;
  border-radius: 12px;
  background: rgba(18, 14, 11, 0.45);
  border: 1px solid rgba(255, 255, 255, 0.07);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}
.gpiles__slot {
  display: block;
  border-radius: 8px;
}
/* TL4/TL5 — gestes manuels (table libre) : petite colonne de boutons à côté
   des piles du joueur. */
.gpiles__manual {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
}
.gbtn--sm {
  padding: 3px 8px;
  font-size: 0.72rem;
}

/* ── Bouton Fin du tour ── */
.gendturn {
  position: absolute;
  right: clamp(10px, 1.6vw, 26px);
  top: 50%;
  transform: translateY(-50%);
  z-index: 18;
  width: clamp(74px, 6.2vw, 92px);
  height: clamp(74px, 6.2vw, 92px);
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(
    120% 120% at 30% 25%,
    #423223 0%,
    #261c12 55%,
    #140e08 100%
  );
  border: 2px solid rgba(240, 166, 43, 0.65);
  box-shadow:
    0 8px 26px rgba(0, 0, 0, 0.75),
    0 0 20px rgba(240, 166, 43, 0.25),
    inset 0 1px 0 rgba(255, 255, 255, 0.15);
  cursor: pointer;
  transition:
    transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1.2),
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}
.gendturn:hover {
  transform: translateY(-50%) scale(1.08);
  border-color: #f0a62b;
  box-shadow:
    0 10px 32px rgba(0, 0, 0, 0.8),
    0 0 28px rgba(240, 166, 43, 0.55),
    inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.gendturn:active {
  transform: translateY(-50%) scale(0.96);
}
.gendturn:focus-visible {
  outline: 2px solid #f0a62b;
  outline-offset: 3px;
}
.gendturn__ring {
  position: absolute;
  inset: -4px;
  border-radius: 50%;
  background: conic-gradient(
    from 0deg,
    rgba(240, 166, 43, 0) 0%,
    rgba(240, 166, 43, 0.75) 25%,
    rgba(240, 78, 34, 0.9) 50%,
    rgba(240, 166, 43, 0.75) 75%,
    rgba(240, 166, 43, 0) 100%
  );
  -webkit-mask: radial-gradient(
    farthest-side,
    transparent calc(100% - 3px),
    #000 calc(100% - 2px)
  );
  mask: radial-gradient(
    farthest-side,
    transparent calc(100% - 3px),
    #000 calc(100% - 2px)
  );
  animation: gendturn-spin 4s linear infinite;
  pointer-events: none;
}
@keyframes gendturn-spin {
  to {
    transform: rotate(360deg);
  }
}
.gendturn__txt {
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  text-align: center;
  color: #f0a62b;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8);
}

/* ── Combat : bandeau + surbrillances ── */
.gcombat {
  position: absolute;
  left: 50%;
  top: 12px;
  transform: translateX(-50%);
  z-index: 21;
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
  justify-content: center;
  background: rgba(14, 11, 8, 0.92);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(240, 78, 34, 0.5);
  border-radius: 999px;
  padding: 9px 22px;
  box-shadow:
    0 10px 34px rgba(0, 0, 0, 0.6),
    0 0 24px rgba(240, 78, 34, 0.18);
}
.gcombat--effect {
  border-color: rgba(240, 166, 43, 0.55);
  box-shadow:
    0 10px 34px rgba(0, 0, 0, 0.6),
    0 0 24px rgba(240, 166, 43, 0.2);
  /* Ancré sur la ligne « LE MONDE » (bande VIDE par construction) plutôt qu'en
     haut : en haut, le bandeau recouvrait la rangée ADVERSE — précisément là
     où vivent les cibles d'un ciblage d'effet (audit UX 2026-07). Le bandeau
     de COMBAT, lui, reste en haut (établi, et ses étapes ne masquent pas de
     cibles : la sélection se fait sur tout le plateau). */
  top: 50%;
  transform: translate(-50%, -50%);
}
.gcombat__step {
  font-family: Fraunces, Georgia, serif;
  font-size: 15px;
}
.gcombat__info {
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 11px;
  color: rgba(246, 245, 241, 0.65);
}
.gcombat__preview {
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 11px;
  color: #f0a62b;
  background: rgba(240, 166, 43, 0.12);
  border: 1px solid rgba(240, 166, 43, 0.3);
  border-radius: 6px;
  padding: 2px 8px;
}
.gcombat__btns {
  display: flex;
  gap: 6px;
}
/* 6135 — panneau de répartition de la Force du Géant */
.gcombat__geant {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.gcombat__geantrow {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.gcombat__geantname {
  font-size: 0.78rem;
  opacity: 0.9;
  max-width: 14ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gcombat__geantn {
  min-width: 1.6ch;
  text-align: center;
  font-weight: 700;
}
.gbtn--tiny {
  padding: 0 8px;
  min-width: 26px;
}
.slidedown-enter-active,
.slidedown-leave-active {
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
}
.slidedown-enter-from,
.slidedown-leave-to {
  transform: translate(-50%, -14px);
  opacity: 0;
}
/* Variante effet (ancrée à -50% vertical) : même glissé de 14px, depuis SA
   position — sans quoi l'animation partirait du haut du plateau. */
.gcombat--effect.slidedown-enter-from,
.gcombat--effect.slidedown-leave-to {
  transform: translate(-50%, calc(-50% - 14px));
}
/* MOBILE (plateau empilé, la page scrolle) : un bandeau ancré au plateau part
   SOUS la ligne de flottaison (audit UX : bandeau effet mesuré à y=928 pour
   844px d'écran → invisible). On l'épingle au VIEWPORT : les invites de
   ciblage/combat restent toujours à l'écran, comme sur MTGA mobile. */
@media (max-width: 767px) {
  .gcombat {
    position: fixed;
    top: 8px;
  }
  .gcombat--effect {
    top: 50vh;
  }
  /* Mobile : le plateau devient une colonne défilante (height:auto), donc une
     barre `absolute` tomberait au bas du board (souvent sous le pli). On l'ancre
     au VIEWPORT pour que la boucle sélection→action reste atteignable au pouce. */
  .gactionbar {
    position: fixed;
    bottom: 8px;
    z-index: 10001;
  }
}
.gslot--atk-can :deep(.game-card),
.gslot--target-can :deep(.game-card),
.gslot--blk-can :deep(.game-card) {
  cursor: pointer;
}
.gslot--atk-can :deep(.game-card) {
  outline: 2px dashed rgba(95, 178, 42, 0.75);
  outline-offset: 1px;
}
.gslot--atk :deep(.game-card) {
  outline: 3px solid #5fb22a;
  outline-offset: 1px;
  box-shadow: 0 0 18px rgba(95, 178, 42, 0.5);
}
.gslot--target-can :deep(.game-card) {
  outline: 2px dashed rgba(240, 78, 34, 0.8);
  outline-offset: 1px;
}
.gslot--target :deep(.game-card) {
  outline: 3px solid #f04e22;
  outline-offset: 1px;
  box-shadow: 0 0 20px rgba(240, 78, 34, 0.6);
  animation: gtarget-pulse 1.2s ease-in-out infinite;
}
.gslot--activated-pulse :deep(.game-card) {
  outline: 3px solid #f0a62b;
  outline-offset: 2px;
  box-shadow:
    0 0 24px rgba(240, 166, 43, 0.8),
    0 0 45px rgba(240, 78, 34, 0.5);
  animation: gactivated-shockwave 1.1s ease-in-out infinite;
}
@keyframes gactivated-shockwave {
  0%, 100% {
    box-shadow:
      0 0 20px rgba(240, 166, 43, 0.7),
      0 0 35px rgba(240, 78, 34, 0.4);
    transform: scale(1);
  }
  50% {
    box-shadow:
      0 0 32px rgba(240, 166, 43, 1),
      0 0 55px rgba(240, 78, 34, 0.75);
    transform: scale(1.03);
  }
}
@keyframes gtarget-pulse {
  0%,
  100% {
    box-shadow: 0 0 20px rgba(240, 78, 34, 0.6);
  }
  50% {
    box-shadow: 0 0 32px rgba(240, 78, 34, 0.85);
  }
}
.gslot--blk-can :deep(.game-card) {
  outline: 2px dashed rgba(31, 156, 236, 0.8);
  outline-offset: 1px;
}
.gslot--blk :deep(.game-card) {
  outline: 3px solid #1f9cec;
  outline-offset: 1px;
  box-shadow: 0 0 18px rgba(31, 156, 236, 0.55);
}
/* Aperçu de létalité : cette carte mourra si le combat est résolu tel quel. */
.gslot--lethal {
  position: relative;
}
.gslot--lethal :deep(.game-card) {
  filter: grayscale(0.35) brightness(0.72);
}
.gslot--lethal::after {
  content: "☠";
  position: absolute;
  top: 2px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 4;
  font-size: 1.5rem;
  color: #ff5b5b;
  text-shadow: 0 1px 5px rgba(0, 0, 0, 0.85);
  pointer-events: none;
}

/* ── Barre d'action ── */
.gactionbar {
  position: absolute;
  left: 50%;
  bottom: 14px;
  transform: translateX(-50%);
  width: min(96%, 1000px);
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  justify-content: center;
  background: rgba(14, 11, 8, 0.88);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(240, 166, 43, 0.35);
  border-radius: 999px;
  padding: 9px 22px;
  box-shadow:
    0 10px 34px rgba(0, 0, 0, 0.6),
    inset 0 1px 0 rgba(255, 255, 255, 0.06);
  /* Au-dessus de la main (z-9999) et des rappels manuels (z-30) : quand une carte
     est sélectionnée, le menu de la carte prime et s'affiche au-dessus des cartes. */
  z-index: 10001;
}
.gactionbar__name {
  font-family: Fraunces, Georgia, serif;
  font-size: 16px;
  white-space: nowrap;
}
.gactionbar__btns {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  justify-content: center;
}
.gactionbar__sep {
  width: 1px;
  height: 20px;
  background: rgba(246, 245, 241, 0.2);
}
.gbtn {
  font-size: 12px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 999px;
  background: rgba(246, 245, 241, 0.1);
  color: #f6f5f1;
  transition:
    background 0.15s ease,
    transform 0.15s ease;
}
.gbtn:hover {
  background: rgba(246, 245, 241, 0.22);
  transform: translateY(-1px);
}
.gbtn:active {
  transform: translateY(0) scale(0.97);
}
.gbtn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.gbtn:disabled:hover {
  background: rgba(246, 245, 241, 0.1);
  transform: none;
}
.gbtn--accent {
  background: rgba(240, 78, 34, 0.32);
}
.gbtn--accent:hover {
  background: #f04e22;
}
.gbtn--activate {
  background: linear-gradient(135deg, #f0a62b 0%, #f04e22 100%) !important;
  color: #fff !important;
  border: 1px solid rgba(255, 255, 255, 0.3) !important;
  font-weight: 700;
  box-shadow: 0 2px 8px rgba(240, 78, 34, 0.4);
  animation: activate-btn-glow 2.5s ease-in-out infinite alternate;
}
.gbtn--activate:hover {
  filter: brightness(1.15);
  transform: translateY(-1px);
}
@keyframes activate-btn-glow {
  from {
    box-shadow: 0 2px 8px rgba(240, 78, 34, 0.4);
  }
  to {
    box-shadow: 0 3px 14px rgba(240, 166, 43, 0.85);
  }
}
.gbtn--counter {
  font-family: "Space Mono", ui-monospace, monospace;
}
.gbtn--ghost {
  background: transparent;
  outline: 1px solid rgba(246, 245, 241, 0.25);
}
.slideup-enter-active,
.slideup-leave-active {
  transition:
    transform 0.2s ease,
    opacity 0.2s ease;
}
.slideup-enter-from,
.slideup-leave-to {
  transform: translate(-50%, 14px);
  opacity: 0;
}

@media (max-width: 1024px) {
  .gtable {
    height: auto;
    min-height: 0;
  }
  .gzone--field {
    flex: none;
  }
  .gseat__strip {
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  .gseat__handzone {
    grid-column: 1 / -1;
    order: 3;
  }
  .gpiles {
    justify-self: start;
  }
  .gendturn {
    position: relative;
    right: auto;
    top: auto;
    transform: none;
    align-self: flex-end;
  }
  .gendturn:hover,
  .gendturn:active {
    transform: none;
  }
}
@media (max-width: 640px) {
  .gtable {
    padding: 10px 8px 16px;
  }
  .gseat__strip {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 1366px) {
  .gtable {
    --card-field: clamp(54px, min(5.4vw, 7.5vh), 96px);
    --card-wide: clamp(48px, min(4.6vw, 6.5vh), 84px);
    --card-hand: clamp(62px, min(6.2vw, 8.2vh), 104px);
    --card-opp: clamp(36px, min(3.8vw, 5vh), 60px);
    --card-havre: clamp(56px, min(5.6vw, 7.5vh), 96px);
    --pile: clamp(40px, min(4vw, 5.5vh), 66px);
    padding: 4px clamp(6px, 1.2vw, 16px);
    gap: 4px;
  }
  .gseat__strip {
    gap: clamp(6px, 0.8vw, 12px);
  }
  /* Feature 3.1 : Piles repliables sur petits écrans (≤1366px / ≤15") */
  .gpiles {
    width: 38px;
    height: 46px;
    padding: 0;
    justify-content: center;
    border-radius: 8px;
    background: rgba(18, 14, 11, 0.8);
    border: 1px solid rgba(240, 166, 43, 0.35);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
    cursor: pointer;
    outline: none;
    transition: all 0.25s ease-in-out;
  }
  .gpiles:hover,
  .gpiles:focus-within {
    border-color: #f0a62b;
    box-shadow: 0 0 14px rgba(240, 166, 43, 0.45);
    z-index: 200;
  }
  .gpiles__mini-badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    gap: 1px;
    user-select: none;
  }
  .gpiles__mini-icon {
    font-size: 15px;
    line-height: 1;
  }
  .gpiles__mini-count {
    font-family: "Space Mono", ui-monospace, monospace;
    font-size: 9px;
    font-weight: 700;
    line-height: 1;
    color: #f0a62b;
  }
  .gpiles__content {
    position: absolute;
    right: 0;
    z-index: 250;
    gap: 6px;
    padding: 6px 10px;
    background: rgba(18, 14, 11, 0.96);
    border: 1px solid rgba(240, 166, 43, 0.45);
    border-radius: 12px;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.85), 0 0 16px rgba(240, 166, 43, 0.2);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    opacity: 0;
    pointer-events: none;
    transform: scale(0.9) translateY(4px);
    transform-origin: right center;
    transition: all 0.25s ease-in-out;
    white-space: nowrap;
  }
  .gseat--opp .gpiles__content {
    top: 0;
    transform-origin: top right;
  }
  .gseat:not(.gseat--opp) .gpiles__content {
    bottom: 0;
    transform-origin: bottom right;
  }
  .gpiles:hover .gpiles__content,
  .gpiles:focus-within .gpiles__content {
    opacity: 1;
    pointer-events: auto;
    transform: scale(1) translateY(0);
  }
}

@media (max-height: 800px) {
  .gtable {
    --card-field: clamp(50px, 7.2vh, 80px);
    --card-wide: clamp(44px, 6.4vh, 72px);
    --card-hand: clamp(56px, 8vh, 90px);
    --card-opp: clamp(34px, 4.8vh, 54px);
    --card-havre: clamp(50px, 7.2vh, 80px);
    --pile: clamp(38px, 5.4vh, 60px);
    padding: 3px 8px;
    gap: 3px;
  }
  .gzone {
    padding: 10px 6px 4px;
  }
  .gzone--field {
    min-height: calc(var(--card-field) * 88 / 63);
  }
}

/* Écrans larges mais pas assez HAUTS (portables 1366×768, mais aussi le
   1080p de bureau) : le plateau garde sa disposition paysage (la bascule
   mobile n'arrive qu'à ≤1024px) mais la hauteur manque → on resserre les
   marges verticales et on aplatit l'éventail pour que la main tienne
   entièrement dans le plateau (overflow:hidden). Au-delà de 1100px (écrans
   1440p type 28″), il y a assez de place : éventail complet conservé. */
@media (min-width: 1025px) and (max-height: 1300px) {
  .gzone {
    padding: 13px 12px 5px;
  }
  .gzone--field {
    padding: 6px 12px 5px;
    min-height: calc(var(--card-field) * 88 / 63);
  }
  .gseat {
    gap: 2px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .gdrop--on,
  .gendturn__ring,
  .gslot--target :deep(.game-card) {
    animation: none;
  }
  .zone-move,
  .zone-enter-active,
  .zone-leave-active {
    transition: none;
  }
}

/* ── Consultation d'une pile publique (Défausse) ─────────────────────────── */
.gpilebrowser {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(10, 8, 6, 0.78);
  backdrop-filter: blur(3px);
}
.gpilebrowser__panel {
  width: min(920px, 96vw);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  border: 1px solid rgba(246, 245, 241, 0.16);
  background: linear-gradient(180deg, #241d16, #1a1510);
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.65);
  padding: 16px 18px 18px;
}
.gpilebrowser__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.gpilebrowser__title {
  font-size: 18px;
  font-weight: 700;
  color: #f6f5f1;
}
.gpilebrowser__count {
  margin-left: 10px;
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 12px;
  font-weight: 700;
  color: rgba(246, 245, 241, 0.7);
}
.gpilebrowser__hint {
  margin-top: 2px;
  font-size: 12px;
  color: rgba(246, 245, 241, 0.6);
}
.gpilebrowser__pos {
  font-family: "Space Mono", ui-monospace, monospace;
  font-size: 10px;
  font-weight: 700;
  color: #fbbf24;
  text-align: center;
  margin-bottom: 3px;
  background: rgba(0, 0, 0, 0.45);
  padding: 1px 4px;
  border-radius: 4px;
  border: 1px solid rgba(251, 191, 36, 0.25);
}
.gpilebrowser__grid {
  margin-top: 12px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
  gap: 10px;
  padding: 2px;
}
/* Récupération depuis MA Défausse : mini-boutons sous chaque carte. */
.gpilebrowser__actions {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  justify-content: center;
}
/* En mode recherche dans le deck : gain d'espace en révélant les actions uniquement au survol / focus */
.gpilebrowser__slot--hover-actions {
  position: relative;
}
.gpilebrowser__slot--hover-actions .gpilebrowser__actions {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  margin-top: 0;
  padding: 6px 4px;
  background: linear-gradient(
    to top,
    rgba(15, 12, 9, 0.96) 0%,
    rgba(15, 12, 9, 0.88) 75%,
    rgba(15, 12, 9, 0) 100%
  );
  border-bottom-left-radius: 6px;
  border-bottom-right-radius: 6px;
  opacity: 0;
  pointer-events: none;
  transform: translateY(4px);
  transition: opacity 0.15s ease, transform 0.15s ease;
  z-index: 5;
}
.gpilebrowser__slot--hover-actions:hover .gpilebrowser__actions,
.gpilebrowser__slot--hover-actions:focus-within .gpilebrowser__actions {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}
.gbtn--banish {
  background: rgba(147, 51, 234, 0.32);
  color: #e9d5ff;
  border-color: rgba(168, 85, 247, 0.45);
}
.gbtn--banish:hover {
  background: #9333ea;
  color: #ffffff;
  border-color: #a855f7;
}
/* F4 — dialog de création de jeton. */
.gtokendialog {
  max-width: 420px;
}
.gtokendialog__form {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.gtokendialog__subtitle {
  display: block;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: rgba(246, 245, 241, 0.6);
  margin-top: 10px;
  margin-bottom: 6px;
}
.gtokendialog__draft-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 6px;
}
.gtokendialog__draft-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 4px;
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(246, 245, 241, 0.2);
  border-radius: 6px;
  cursor: pointer;
  transition: transform 0.15s ease, border-color 0.15s ease, background-color 0.15s ease;
  color: inherit;
}
.gtokendialog__draft-card:hover {
  transform: translateY(-1px);
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(246, 245, 241, 0.4);
}
.gtokendialog__draft-card--selected {
  background: rgba(255, 255, 255, 0.12);
  border-width: 2px;
  box-shadow: 0 0 10px rgba(0, 0, 0, 0.5);
}
.gtokendialog__draft-thumb {
  width: 100%;
  aspect-ratio: 0.72;
  object-fit: cover;
  border-radius: 4px;
}
.gtokendialog__draft-name {
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}
.gtokendialog__draft-element {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
}
.gtokendialog__element-badge {
  font-size: 13px;
  font-weight: 600;
}
.gtokendialog__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}
.gtokendialog__field {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: rgba(246, 245, 241, 0.8);
}
.gtokendialog__field span {
  width: 64px;
}
.gtokendialog__field input,
.gtokendialog__field select {
  flex: 1;
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(246, 245, 241, 0.2);
  border-radius: 6px;
  padding: 5px 8px;
  color: inherit;
  font-size: 13px;
}
@media (max-width: 640px) {
  .gpilebrowser {
    padding: 10px;
  }
  .gpilebrowser__grid {
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
  }
}
.gcombat-banner--targeting {
  border-color: rgba(255, 200, 0, 0.7);
  background: linear-gradient(
    135deg,
    rgba(40, 25, 10, 0.95),
    rgba(70, 45, 15, 0.95)
  );
  color: #ffea9f;
  box-shadow: 0 4px 20px rgba(255, 200, 0, 0.35);
}

.gslot--targeted-strong :deep(.game-card) {
  outline: 4px solid #ff3300 !important;
  outline-offset: 2px !important;
  box-shadow:
    0 0 32px rgba(255, 51, 0, 0.95),
    0 0 16px rgba(255, 120, 0, 0.9),
    inset 0 0 16px rgba(255, 51, 0, 0.4) !important;
  transform: scale(1.05);
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;
  animation: gtarget-strong-pulse 1.1s ease-in-out infinite !important;
}

@keyframes gtarget-strong-pulse {
  0%,
  100% {
    box-shadow:
      0 0 32px rgba(255, 51, 0, 0.95),
      0 0 16px rgba(255, 120, 0, 0.9);
  }
  50% {
    box-shadow:
      0 0 48px rgba(255, 80, 0, 1),
      0 0 28px rgba(255, 180, 0, 1);
  }
}

.gslot__target-badge {
  position: absolute;
  top: -24px;
  left: 50%;
  transform: translateX(-50%);
  background: linear-gradient(135deg, #ff3300, #ff8800);
  color: #ffffff;
  font-size: 0.72rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.6);
  box-shadow: 0 2px 10px rgba(255, 51, 0, 0.85);
  z-index: 100;
  white-space: nowrap;
  pointer-events: none;
  animation: gtarget-badge-pulse 1s ease-in-out infinite;
}

@keyframes gtarget-badge-pulse {
  0%,
  100% {
    transform: translateX(-50%) scale(1);
  }
  50% {
    transform: translateX(-50%) scale(1.08);
  }
}

.gcombat-arrows-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 20;
}

.combat-arrow-line {
  animation: combat-dash 1s linear infinite;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.7));
}

@keyframes combat-dash {
  to {
    stroke-dashoffset: -26;
  }
}

/* ── Adaptation responsive mobile & petites réso ── */
@media (max-width: 1024px) {
  .gtable {
    --card-field: clamp(48px, min(7vw, 6.8vh), 84px);
    --card-wide: clamp(42px, min(6.2vw, 6vh), 76px);
    --card-hand: clamp(54px, min(8.2vw, 7.8vh), 96px);
    --card-opp: clamp(34px, min(5vw, 4.8vh), 60px);
    --card-havre: clamp(50px, min(7.2vw, 7vh), 86px);
    --pile: clamp(36px, min(5.2vw, 5.2vh), 64px);
    padding: 6px 10px;
    gap: 4px;
  }
  .gseat__strip {
    gap: 8px;
  }
}

@media (max-width: 900px) {
  .gactionbar {
    width: 95vw;
    border-radius: 16px;
    padding: 8px 12px;
    gap: 8px;
    max-height: 42vh;
    overflow-y: auto;
  }
  .gactionbar__name {
    font-size: 14px;
    width: 100%;
    text-align: center;
  }
}

@media (max-width: 768px) {
  .gtable {
    --card-field: clamp(36px, min(9.5vw, 5.5vh), 66px);
    --card-wide: clamp(32px, min(8.5vw, 5vh), 58px);
    --card-hand: clamp(42px, min(11vw, 6.5vh), 72px);
    --card-opp: clamp(26px, min(7vw, 4vh), 46px);
    --card-havre: clamp(38px, min(9.8vw, 5.5vh), 66px);
    --pile: clamp(28px, min(7.5vw, 4.5vh), 50px);
    padding: 4px;
    gap: 3px;
  }
  .gseat__strip {
    gap: 4px;
  }
  .gseat__handzone {
    padding: 6px 4px 2px;
  }
  .gseat__handzone--opp {
    padding: 4px 4px;
  }
  .gzone {
    padding: 8px 4px 4px;
  }
  .ghavre {
    gap: 3px;
  }
  .gbtn {
    font-size: 10px;
    padding: 4px 8px;
  }
  .gpilebrowser {
    padding: 8px;
  }
  .gpilebrowser__dialog {
    max-width: 96vw;
    max-height: 90vh;
    padding: 12px;
  }
}

@media (max-width: 480px) {
  .gtable {
    --card-field: clamp(28px, 7.5vw, 46px);
    --card-wide: clamp(26px, 6.8vw, 42px);
    --card-hand: clamp(32px, 8.8vw, 54px);
    --card-opp: clamp(20px, 5.2vw, 32px);
    --card-havre: clamp(30px, 7.6vw, 46px);
    --pile: clamp(22px, 5.8vw, 36px);
    padding: 2px;
    gap: 2px;
  }
  .gseat__strip {
    grid-template-columns: minmax(0, auto) minmax(0, auto) minmax(0, 1fr) minmax(0, auto);
    gap: 3px;
  }
  .gseat__handzone {
    padding: 4px 2px 2px;
  }
  .gzone {
    padding: 6px 2px 2px;
  }
  .ghavre {
    gap: 2px;
  }
  .gbtn {
    font-size: 9px;
    padding: 3px 6px;
  }
}
</style>
