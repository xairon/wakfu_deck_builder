import { describe, it, expect } from "vitest";
import { filterCards, sortCards, type FilterCriteria } from "../useCardFilter";
import {
  createMockAllyCard,
  createMockHeroCard,
  createMockActionCard,
} from "tests/factories/card";

const base: FilterCriteria = {
  query: "",
  extension: [],
  mainType: [],
  subType: [],
  rarity: [],
  element: [],
  minLevel: null,
  maxLevel: null,
  minCost: null,
  maxCost: null,
  minForce: null,
  maxForce: null,
  effectQuery: "",
  hideNotOwned: false,
  ownedIds: new Set<string>(),
};

describe("useCardFilter — filterCards", () => {
  it("force range : ne garde que les cartes dont la force est dans [min,max]", () => {
    const weak = createMockAllyCard({
      id: "w",
      stats: {
        niveau: { value: 1, element: "Feu" },
        force: { value: 2, element: "Feu" },
      },
    });
    const strong = createMockAllyCard({
      id: "s",
      stats: {
        niveau: { value: 1, element: "Feu" },
        force: { value: 9, element: "Feu" },
      },
    });
    expect(
      filterCards([weak, strong], { ...base, minForce: 5 }).map((c) => c.id),
    ).toEqual(["s"]);
  });

  it("force range : exclut les cartes sans valeur de force quand une borne est posée", () => {
    const noForce = createMockActionCard({ id: "a" });
    const withForce = createMockAllyCard({
      id: "b",
      stats: {
        niveau: { value: 1, element: "Feu" },
        force: { value: 4, element: "Feu" },
      },
    });
    expect(
      filterCards([noForce, withForce], { ...base, minForce: 1 }).map(
        (c) => c.id,
      ),
    ).toEqual(["b"]);
  });

  it("effectQuery : filtre sur le texte d'effet (insensible casse/accents)", () => {
    const hit = createMockAllyCard({
      id: "h",
      effects: [{ description: "Piochez une carte." }],
    });
    const miss = createMockAllyCard({
      id: "m",
      effects: [{ description: "Gagnez 1 XP." }],
    });
    expect(
      filterCards([hit, miss], { ...base, effectQuery: "piochez" }).map(
        (c) => c.id,
      ),
    ).toEqual(["h"]);
  });

  it("effectQuery : pour un Héros, cherche dans recto/verso (pas card.effects)", () => {
    const hero = createMockHeroCard({ id: "hero" });
    hero.recto = { ...hero.recto, effects: [{ description: "Trêve sacrée." }] };
    expect(
      filterCards([hero], { ...base, effectQuery: "treve" }).map((c) => c.id),
    ).toEqual(["hero"]);
  });

  it("effectQuery multi-mots : retient la carte si TOUS les termes sont présents (ordre libre, insensible accents)", () => {
    const hit = createMockAllyCard({
      id: "hit",
      effects: [
        { description: "Infligez 2 Dommages à l'Allié de votre choix" },
      ],
    });
    const miss = createMockAllyCard({
      id: "miss",
      effects: [
        { description: "Infligez 2 Dommages à l'Allié de votre choix" },
      ],
    });
    // "dommages allie" : deux mots dans le désordre, accents ignorés
    expect(
      filterCards([hit], { ...base, effectQuery: "dommages allie" }).map(
        (c) => c.id,
      ),
    ).toEqual(["hit"]);
    // "dommages soin" : "soin" absent → pas de correspondance
    expect(
      filterCards([miss], { ...base, effectQuery: "dommages soin" }).map(
        (c) => c.id,
      ),
    ).toEqual([]);
  });

  it("effectQuery : ignore le texte des rulings/errata (kind), ne cherche que les effets réels", () => {
    // Régression Bouftou Dance I-Volution : un ruling mentionnant « Chi-Fu-Mi »
    // (kind:"ruling") faisait remonter la carte alors que ce n'est pas un effet
    // de jeu. La recherche ne doit porter que sur les effets réels.
    const card = createMockAllyCard({
      id: "c",
      effects: [
        { description: "Piochez une carte." },
        {
          description: "En tournoi, la résolution se fait au hasard.",
          kind: "ruling",
        },
      ],
    });
    // « tournoi » n'apparaît que dans le ruling → aucune correspondance
    expect(
      filterCards([card], { ...base, effectQuery: "tournoi" }).map((c) => c.id),
    ).toEqual([]);
    // « piochez » est dans l'effet réel → correspondance
    expect(
      filterCards([card], { ...base, effectQuery: "piochez" }).map((c) => c.id),
    ).toEqual(["c"]);
  });

  it("hideNotOwned : un changement de ownedIds n'est PAS masqué par le cache mémoïsé", () => {
    // Régression : ownedIds est un Set ; la clé JSON par défaut le sérialise en
    // `{}`, donc deux appels aux mêmes critères mais ownedIds différents
    // renverraient le résultat caché périmé. getKey(filterKey) doit l'éviter.
    const a = createMockAllyCard({ id: "a", name: "A" });
    const b = createMockAllyCard({ id: "b", name: "B" });
    const cards = [a, b];
    expect(
      filterCards(cards, {
        ...base,
        hideNotOwned: true,
        ownedIds: new Set(["a"]),
      }).map((c) => c.id),
    ).toEqual(["a"]);
    // mêmes critères, ownedIds élargi → résultat FRAIS, pas le cache de ["a"]
    expect(
      filterCards(cards, {
        ...base,
        hideNotOwned: true,
        ownedIds: new Set(["a", "b"]),
      }).map((c) => c.id),
    ).toEqual(["a", "b"]);
  });

  it("effectQuery : trouve les cartes par leurs mots-clés dans card.keywords (ex: Résistance, Recette)", () => {
    const chevalier = createMockAllyCard({
      id: "chevalier-tenebres",
      name: "Chevalier Ténèbres",
      effects: [{ description: "Défense", isOncePerTurn: false, requiresIncline: false }],
      keywords: [{ name: "Résistance", description: "1" }],
    } as never);
    const equip = createMockAllyCard({
      id: "equip-recette",
      name: "Équipement Recette",
      effects: [],
      keywords: [{ name: "Recette", description: "2 ressources" }],
    } as never);
    const plain = createMockAllyCard({
      id: "plain",
      effects: [{ description: "Piochez 1 carte.", isOncePerTurn: false, requiresIncline: false }],
    });

    expect(
      filterCards([chevalier, equip, plain], { ...base, effectQuery: "résistance" }).map((c) => c.id),
    ).toEqual(["chevalier-tenebres"]);
    expect(
      filterCards([chevalier, equip, plain], { ...base, effectQuery: "recette" }).map((c) => c.id),
    ).toEqual(["equip-recette"]);
  });

  it("element : filtre insensible à la casse (critère minuscule vs donnée capitalisée)", () => {
    // Régression : les données stockent "Feu", mais le sélecteur d'élément
    // (CardPool/CollectionView) passe la valeur en minuscules. Un === strict
    // ne matchait plus rien → « aucune carte » pour chaque élément.
    const feu = createMockAllyCard({
      id: "feu",
      stats: {
        niveau: { value: 1, element: "Feu" },
        force: { value: 2, element: "Feu" },
      },
    });
    const eau = createMockAllyCard({
      id: "eau",
      stats: {
        niveau: { value: 1, element: "Eau" },
        force: { value: 2, element: "Eau" },
      },
    });
    expect(
      filterCards([feu, eau], { ...base, element: ["feu"] }).map((c) => c.id),
    ).toEqual(["feu"]);
  });

  it("element : matche l'orbe `card.element` (Niveau Neutre, sans Force)", () => {
    // Régression du bug rapporté : un Équipement/Action à orbe coloré mais
    // Niveau Neutre était introuvable par couleur (l'orbe n'était lu nulle part).
    const terre = createMockActionCard({
      id: "orbe-terre",
      stats: { niveau: { value: 2, element: "Neutre" } },
      element: "Terre",
    });
    const neutre = createMockActionCard({
      id: "vrai-neutre",
      stats: { niveau: { value: 2, element: "Neutre" } },
    });
    expect(
      filterCards([terre, neutre], { ...base, element: ["terre"] }).map(
        (c) => c.id,
      ),
    ).toEqual(["orbe-terre"]);
  });

  it("element : « Neutre » exclut les cartes au Niveau Neutre mais colorées", () => {
    // Régression du bug rapporté : le Niveau d'un Équipement/Action coloré est
    // Neutre, donc matcher le Niveau versait TOUTES ces cartes dans « Neutre ».
    const terre = createMockActionCard({
      id: "orbe-terre",
      stats: { niveau: { value: 2, element: "Neutre" } },
      element: "Terre",
    });
    const neutre = createMockActionCard({
      id: "vrai-neutre",
      stats: { niveau: { value: 2, element: "Neutre" } },
    });
    expect(
      filterCards([terre, neutre], { ...base, element: ["neutre"] }).map(
        (c) => c.id,
      ),
    ).toEqual(["vrai-neutre"]);
  });

  it("element : matche le symbole de Force (Alliés/Héros)", () => {
    const feu = createMockAllyCard({
      id: "force-feu",
      stats: {
        niveau: { value: 1, element: "Neutre" },
        force: { value: 2, element: "Feu" },
      },
    });
    expect(
      filterCards([feu], { ...base, element: ["feu"] }).map((c) => c.id),
    ).toEqual(["force-feu"]);
    expect(filterCards([feu], { ...base, element: ["neutre"] })).toEqual([]);
  });
});

describe("useCardFilter — sortCards", () => {
  it("element : trie sur l'Élément imprimé, pas sur le Niveau", () => {
    // Le Niveau d'un Équipement est Neutre : trier dessus les range TOUS en
    // « neutre ». L'Élément imprimé vit dans `card.element` (cf. cardElement).
    const terre = createMockActionCard({
      id: "terre",
      stats: { niveau: { value: 2, element: "Neutre" } },
      element: "Terre",
    });
    const air = createMockActionCard({
      id: "air",
      stats: { niveau: { value: 2, element: "Neutre" } },
      element: "Air",
    });
    expect(sortCards([terre, air], "element", false).map((c) => c.id)).toEqual([
      "air",
      "terre",
    ]);
  });

  it("element : lit la Force à défaut d'Élément imprimé (Alliés/Héros)", () => {
    const feu = createMockAllyCard({
      id: "feu",
      stats: {
        niveau: { value: 1, element: "Neutre" },
        force: { value: 2, element: "Feu" },
      },
    });
    const eau = createMockAllyCard({
      id: "eau",
      stats: {
        niveau: { value: 1, element: "Neutre" },
        force: { value: 2, element: "Eau" },
      },
    });
    expect(sortCards([feu, eau], "element", false).map((c) => c.id)).toEqual([
      "eau",
      "feu",
    ]);
  });
});
