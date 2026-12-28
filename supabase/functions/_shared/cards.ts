// Helper Edge (Deno) : charge les données de cartes côté serveur depuis la
// table `cards` pour la validation autoritative des règles (coûts, types).
// `Card` est un import de TYPE (élidé à la compilation → Deno-safe, n'entraîne
// aucun alias `@/` runtime dans le bundle).
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { Card } from "../../../src/types/cards.ts";

/** Charge les cartes référencées (par id) en une Map id→Card pour getCard. */
export async function loadCards(
  db: SupabaseClient,
  ids: string[],
): Promise<Map<string, Card>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  const map = new Map<string, Card>();
  for (let i = 0; i < uniq.length; i += 500) {
    const { data, error } = await db
      .from("cards")
      .select("id, data")
      .in("id", uniq.slice(i, i + 500));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) map.set(r.id as string, r.data as Card);
  }
  // Repli sur `custom_cards` pour les cartes personnalisées (`custom-<uuid>` ou `<uuid>`)
  const missing = uniq.filter((id) => !map.has(id));
  if (missing.length > 0) {
    const rawIds = [
      ...new Set(
        missing.flatMap((id) => {
          const base = id.replace(/_(recto|verso)$/, "");
          return [id, base, base.replace(/^custom[-_]/, "")];
        }),
      ),
    ];
    const { data: customRows } = await db
      .from("custom_cards")
      .select("id, card_data")
      .in("id", rawIds);
    for (const r of customRows ?? []) {
      const cid = String(r.id);
      const card = r.card_data as Card;
      map.set(cid, card);
      map.set(`custom_${cid}`, card);
      map.set(`custom_${cid}_recto`, card);
      map.set(`custom-${cid}`, card);
      map.set(`custom-${cid}_recto`, card);
      if (card?.id) map.set(card.id, card);
    }
  }
  return map;
}
