/**
 * Lecture publique d'une collection partagée (opt-in via `collection_public`,
 * cf. supabase/migrations/0020_collection_sharing.sql). Service côté LECTURE
 * seulement — l'activation/désactivation du partage vit dans profileService.
 */
import { supabase } from "./supabase";

export interface PublicCollectionEntry {
  cardId: string;
  normal: number;
  foil: number;
}

export type PublicCollectionResult =
  | { status: "ok"; username: string; entries: PublicCollectionEntry[] }
  | { status: "not_found" }
  | { status: "private" }
  | { status: "error"; error: string };

/**
 * Résout un pseudo en collection publique. `not_found` couvre aussi bien
 * « ce pseudo n'existe pas » que « ce compte n'a jamais possédé de carte » —
 * distinction sans intérêt côté UI. `private` signale un pseudo existant dont
 * le propriétaire n'a pas activé le partage (la RLS empêcherait de lire les
 * lignes de toute façon ; on le détecte en amont pour un message clair).
 */
export async function getPublicCollectionByUsername(
  username: string,
): Promise<PublicCollectionResult> {
  if (!supabase) return { status: "error", error: "Service indisponible." };
  const clean = username.trim();
  if (!clean) return { status: "not_found" };

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("user_id, username, collection_public")
    // `ilike` = comparaison insensible à la casse, comme l'index unique
    // lower(username) ; on échappe `%`, `_` et `\` (autorisés dans un pseudo)
    // pour qu'un pseudo ne serve pas de motif et ne résolve pas un autre compte.
    .ilike("username", clean.replace(/[\\%_]/g, "\\$&"))
    .maybeSingle();

  if (profileError) {
    return { status: "error", error: profileError.message };
  }
  if (!profile) return { status: "not_found" };

  const row = profile as {
    user_id: string;
    username: string;
    collection_public: boolean;
  };
  if (!row.collection_public) return { status: "private" };

  const { data, error } = await supabase
    .from("collections")
    .select("card_id, normal_quantity, foil_quantity")
    .eq("user_id", row.user_id);

  if (error) return { status: "error", error: error.message };

  const entries: PublicCollectionEntry[] = (
    (data as
      | { card_id: string; normal_quantity: number; foil_quantity: number }[]
      | null) ?? []
  ).map((r) => ({
    cardId: r.card_id,
    normal: r.normal_quantity,
    foil: r.foil_quantity,
  }));

  return { status: "ok", username: row.username, entries };
}
