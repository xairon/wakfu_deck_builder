/**
 * Composable de filtrage/tri des cartes — extrait de CollectionView.
 *
 * Exporte :
 *   - FilterCriteria  : critères de filtrage (12 existants + force range + effectQuery)
 *   - filterCards()   : filtre pur (mémoïsé, cache 50 entrées)
 *   - sortCards()     : tri pur  (mémoïsé, cache 50 entrées)
 */

import { useMemoize } from "@vueuse/core";
import type { Card } from "@/types/cards";
import { isHeroCard } from "@/types/cards";
import { matchesSearch } from "@/utils/text";
import { isEffectAnnotation } from "@/utils/effectText";
import { cardElement, cardCost } from "@/utils/cardDisplay";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface FilterCriteria {
  /** Recherche par nom ou sous-type */
  query: string;
  /** Filtre par extension (noms exacts) — tableau vide = pas de filtre */
  extension: string[];
  /** Filtre par type principal — tableau vide = pas de filtre */
  mainType: string[];
  /** Filtre par sous-type — tableau vide = pas de filtre */
  subType: string[];
  /** Filtre par rareté — tableau vide = pas de filtre */
  rarity: string[];
  /**
   * Filtre par élément — tableau vide = pas de filtre.
   * Comparé à l'Élément IMPRIMÉ résolu par `cardElement`
   * (orbe `card.element` → symbole de Force → Niveau). Insensible à la casse :
   * les données sont capitalisées ("Feu", "Eau"…) mais les appelants passent
   * parfois la valeur en minuscules.
   */
  element: string[];
  /** Niveau minimum (stats.niveau.value) */
  minLevel: number | null;
  /** Niveau maximum (stats.niveau.value) */
  maxLevel: number | null;
  /** Coût PA minimum (stats.pa) */
  minCost: number | null;
  /** Coût PA maximum (stats.pa) */
  maxCost: number | null;
  /** Force minimum (stats.force.value) */
  minForce: number | null;
  /** Force maximum (stats.force.value) */
  maxForce: number | null;
  /** Recherche dans le texte d'effet (insensible casse/accents) */
  effectQuery: string;
  /** Masquer les cartes non possédées */
  hideNotOwned: boolean;
  /** Ensemble des IDs de cartes possédées (version + foil) */
  ownedIds: Set<string>;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Collecte les textes des effets RÉELS d'une carte pour la recherche plein-texte.
 * Les annotations (rulings/errata, `kind` renseigné) sont EXCLUES : ce ne sont
 * pas des effets de jeu, et un mot n'y figurant que là ne doit pas faire remonter
 * la carte (cf. isEffectAnnotation).
 * Pour les Héros, lit recto.effects et verso.effects (pas card.effects qui
 * n'existe pas sur HeroCard).
 */
function cardEffectTexts(card: Card): string[] {
  const collect = (effects: Array<{ name?: string; description?: string }> | undefined) => {
    const out: string[] = [];
    for (const e of effects ?? []) {
      if (isEffectAnnotation(e as { description: string })) continue;
      if (e.name) out.push(e.name);
      if (e.description) out.push(e.description);
    }
    return out;
  };
  const kwTexts = collect(
    (card as { keywords?: Array<{ name?: string; description?: string }> }).keywords,
  );
  if (isHeroCard(card)) {
    return [
      ...collect(card.recto?.effects),
      ...collect(card.verso?.effects),
      ...kwTexts,
    ];
  }
  return [...collect(card.effects), ...kwTexts];
}

/**
 * Clé de mémoïsation COMPACTE et CORRECTE pour le filtrage.
 * `filterCards` reçoit le catalogue complet → on l'identifie par sa taille ET
 * par les ids de première/dernière carte pour éviter les collisions entre le
 * catalogue standard et le catalogue augmenté des cartes custom (même taille
 * possible si une carte est ajoutée ET une autre retirée). `ownedIds` (un Set)
 * se sérialise en `{}` via la clé JSON par défaut : on l'aplatit en liste
 * triée pour que « masquer les non possédées » ne renvoie pas de résultat
 * périmé quand la collection change.
 * Les tableaux (extension, mainType, subType, rarity, element) sont triés pour
 * que l'ordre de sélection ne génère pas de clés distinctes pour le même filtre.
 */
function filterKey(cards: Card[], c: FilterCriteria): string {
  return JSON.stringify({
    // Discriminant du catalogue : taille + ids de sentinelle (début et fin)
    // pour détecter l'ajout/suppression de cartes custom sans sérialiser tout.
    n: cards.length,
    f: cards[0]?.id ?? "",
    l: cards[cards.length - 1]?.id ?? "",
    q: c.query,
    x: [...c.extension].sort(),
    mt: [...c.mainType].sort(),
    st: [...c.subType].sort(),
    r: [...c.rarity].sort(),
    el: [...c.element].sort(),
    nlv: c.minLevel,
    xlv: c.maxLevel,
    nc: c.minCost,
    xc: c.maxCost,
    nf: c.minForce,
    xf: c.maxForce,
    eq: c.effectQuery,
    h: c.hideNotOwned,
    own: c.hideNotOwned ? [...c.ownedIds].sort() : [],
  });
}


// ── Filtrage mémoïsé ──────────────────────────────────────────────────────────

/**
 * Filtre un tableau de cartes selon les critères fournis.
 * Mémoïsé avec un plafond de 50 entrées (purge automatique).
 */
export const filterCards = useMemoize(
  (cards: Card[], criteria: FilterCriteria): Card[] => {
    /* getKey ci-dessous : voir filterKey (Set ownedIds + perf catalogue). */
    const {
      query,
      extension,
      mainType,
      subType,
      rarity,
      element,
      minLevel,
      maxLevel,
      minCost,
      maxCost,
      minForce,
      maxForce,
      effectQuery,
      hideNotOwned,
      ownedIds,
    } = criteria;

    let filtered = [...cards];

    // Recherche par nom ou sous-type
    if (query) {
      filtered = filtered.filter(
        (card) =>
          matchesSearch(card.name, query) ||
          card.subTypes.some((type) => matchesSearch(type, query)),
      );
    }

    // Extension — multi-sélection : tableau vide = pas de filtre
    if (extension.length > 0) {
      filtered = filtered.filter((card) =>
        extension.includes(card.extension.name),
      );
    }

    // Type principal — multi-sélection
    if (mainType.length > 0) {
      filtered = filtered.filter((card) => mainType.includes(card.mainType));
    }

    // Sous-type — multi-sélection
    if (subType.length > 0) {
      filtered = filtered.filter((card) =>
        card.subTypes.some((st) => subType.includes(st)),
      );
    }

    // Rareté — multi-sélection
    if (rarity.length > 0) {
      filtered = filtered.filter((card) => rarity.includes(card.rarity));
    }

    // Élément — multi-sélection. Une carte n'en a QU'UN : celui imprimé, résolu par `cardElement`
    // (orbe → Force → Niveau). Matcher en plus le Niveau versait toute carte
    // colorée dans « Neutre » (le Niveau des Actions/Équipements l'est presque
    // toujours) sans jamais rien ajouter à sa vraie couleur.
    // `cardElement` renvoie déjà en minuscules ; les appelants passent parfois
    // la valeur capitalisée ("Feu") venue des données.
    if (element.length > 0) {
      const els = element.map((e) => e.toLowerCase());
      filtered = filtered.filter((card) => els.includes(cardElement(card)));
    }

    // Niveau minimum
    if (minLevel !== null) {
      filtered = filtered.filter((card) => {
        const niveau = card.stats?.niveau?.value;
        return niveau !== undefined ? niveau >= minLevel : false;
      });
    }

    // Niveau maximum
    if (maxLevel !== null) {
      filtered = filtered.filter((card) => {
        const niveau = card.stats?.niveau?.value;
        return niveau !== undefined ? niveau <= maxLevel : false;
      });
    }

    // Coût PA minimum
    if (minCost !== null) {
      filtered = filtered.filter((card) => {
        const cost = cardCost(card);
        return cost >= minCost;
      });
    }

    // Coût PA maximum
    if (maxCost !== null) {
      filtered = filtered.filter((card) => {
        const cost = cardCost(card);
        return cost <= maxCost;
      });
    }

    // Force minimum — exclut les cartes sans force si une borne est posée
    if (minForce !== null) {
      filtered = filtered.filter((card) => {
        const force = card.stats?.force?.value;
        return force !== undefined && force !== null
          ? force >= minForce
          : false;
      });
    }

    // Force maximum — exclut les cartes sans force si une borne est posée
    if (maxForce !== null) {
      filtered = filtered.filter((card) => {
        const force = card.stats?.force?.value;
        return force !== undefined && force !== null
          ? force <= maxForce
          : false;
      });
    }

    // Recherche dans le texte d'effet (multi-mots, ordre libre, AND)
    if (effectQuery) {
      filtered = filtered.filter((card) => {
        const hay = cardEffectTexts(card).join(" \n ");
        const terms = effectQuery.split(/\s+/).filter(Boolean);
        return terms.every((t) => matchesSearch(hay, t));
      });
    }

    // Masquer les cartes non possédées
    if (hideNotOwned) {
      filtered = filtered.filter((card) => ownedIds.has(card.id));
    }

    return filtered;
  },
  { getKey: filterKey },
);

// ── Tri mémoïsé ───────────────────────────────────────────────────────────────

/**
 * Trie un tableau de cartes selon le champ et la direction spécifiés.
 * Mémoïsé avec un plafond de 50 entrées (purge automatique).
 */
export const sortCards = useMemoize(
  (cards: Card[], sortField: string, isDesc: boolean): Card[] => {
    const result = [...cards];

    const applyDirection = (r: number) => (isDesc ? -r : r);

    result.sort((cardA, cardB) => {
      const compareExtensions = () => {
        const extensionOrder: Record<string, number> = {
          Incarnam: 0,
          Astrub: 1,
          Amakna: 2,
          "Bonta-Brakmar": 3,
          Pandala: 4,
          Otomaï: 5,
          "DOFUS Collection": 6,
          "Chaos d'Ogrest": 7,
          "Ankama Convention 5": 8,
          "Île des Wabbits": 9,
          Draft: 10,
          "Réveil des dragons": 11,
          "Cadeau de Nowel": 12,
        };

        const getCardNumber = (card: Card) => {
          const match = card.extension.number?.match(/^(\d+)\//);
          return match ? parseInt(match[1]) : 0;
        };

        const extA = extensionOrder[cardA.extension.name] ?? 999;
        const extB = extensionOrder[cardB.extension.name] ?? 999;

        if (extA !== extB) {
          return extA - extB;
        }

        return getCardNumber(cardA) - getCardNumber(cardB);
      };

      switch (sortField) {
        case "number":
          return applyDirection(compareExtensions());

        case "rarity": {
          const rarityOrder: Record<string, number> = {
            Commune: 0,
            "Peu Commune": 1,
            Rare: 2,
            Mythique: 3,
            Légendaire: 4,
          };
          const rarityCompare =
            (rarityOrder[cardA.rarity] || 0) - (rarityOrder[cardB.rarity] || 0);
          if (rarityCompare !== 0) return applyDirection(rarityCompare);
          return compareExtensions();
        }

        case "type": {
          const typeCompare = cardA.mainType.localeCompare(cardB.mainType);
          if (typeCompare !== 0) return applyDirection(typeCompare);
          return compareExtensions();
        }

        case "element": {
          // `cardElement` = source unique (orbe imprimé → Force → Niveau).
          // Trier sur le Niveau rangeait TOUS les Équipements en « neutre » :
          // leur Niveau est Neutre, leur Élément vit ailleurs.
          const elementCompare = cardElement(cardA).localeCompare(
            cardElement(cardB),
          );
          if (elementCompare !== 0) return applyDirection(elementCompare);
          return compareExtensions();
        }

        case "force": {
          const forceA = cardA.stats?.force?.value || 0;
          const forceB = cardB.stats?.force?.value || 0;
          if (forceA !== forceB) return applyDirection(forceA - forceB);
          return compareExtensions();
        }

        default:
          return compareExtensions();
      }
    });

    return result;
  },
);

// ── Cache cap ─────────────────────────────────────────────────────────────────

/**
 * Purge les caches de mémoïsation si leur taille dépasse 50 entrées.
 * À appeler dans le computed qui utilise filterCards/sortCards.
 */
export function pruneFilterCaches(): void {
  if ((filterCards.cache as Map<unknown, unknown>).size > 50)
    filterCards.clear();
  if ((sortCards.cache as Map<unknown, unknown>).size > 50) sortCards.clear();
}
