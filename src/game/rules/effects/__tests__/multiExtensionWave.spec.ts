import { describe, it, expect } from "vitest";
import { CARD_SCRIPTS } from "../cardScripts";

describe("CARD_SCRIPTS — vague multi-extensions automatisées", () => {
  const expectedScripts = [
    ["acceleration-amakna", 0, "onPlay"],
    ["bigou-drif-amakna", 0, "onTap"],
    ["bworky-amakna", 1, "onTurnStart"],
    ["dofus-ebene-amakna", 1, "onArrive"],
    ["fass-larage-amakna", 0, "onTap"],
    ["ronces-apaisantes-amakna", 0, "onPlay"],
    ["croissant-de-xav-le-boulanger-astrub", 0, "onPlay"],
    ["temple-enutrof-astrub", 0, "onTap"],
    ["aiguille-a-tricoter-astrub", 0, "onTap"],
    ["o-ma-mie-bonta-brakmar", 0, "onPlay"],
    ["feu-de-brousse-bonta-brakmar", 0, "onPlay"],
    ["mage-ax-de-madrestam-bonta-brakmar", 0, "onTap"],
    ["oups-bonta-brakmar", 0, "onPlay"],
    ["poisse-bonta-brakmar", 1, "onPlay"],
    ["rire-du-corbeau-noir-bonta-brakmar", 0, "onPlay"],
    ["grougaloragran-reveil-des-dragons", 3, "onArrive"],
    ["papa-nowel-cadeau-de-nowel", 0, "onTap"],
    ["bottes-harry-chaos-dogrest", 0, "onSelfAttacks"],
    ["dofus-emeraude-dofus-collection", 1, "onArrive"],
    ["bowissette-ile-des-wabbits", 0, "onTurnStart"],
    ["echec-critique-ile-des-wabbits", 0, "onPlay"],
    ["arene-des-demons-des-heures-incarnam", 1, "onSelfAttacks"],
    ["craqueboule-poli-otomai", 1, "onArrive"],
    ["abrakaska-ancestral-pandala", 0, "onTap"],
    ["atouin-pandala", 0, "onTurnStart"],
  ] as const;

  it.each(expectedScripts)(
    "devrait exposer un script compilé valide pour %s[%i] (%s)",
    (cardId, effectIdx, trigger) => {
      const entry = CARD_SCRIPTS[cardId]?.[effectIdx];
      expect(entry).toBeDefined();
      expect(entry && "trigger" in entry ? entry.trigger : null).toBe(trigger);
      expect(entry && "ops" in entry ? entry.ops.length : 0).toBeGreaterThan(0);
    },
  );
});
