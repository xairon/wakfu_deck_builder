/**
 * Profils publics — un pseudo réutilisable par utilisateur (auteur des decks
 * publiés, futur nom en partie en ligne). Lecture ouverte (anon inclus) ;
 * écriture réservée au propriétaire (RLS). Réf. supabase/migrations/0004_profiles.sql.
 */
import { supabase } from "./supabase";
import { useAuthStore } from "@/stores/authStore";
import { userRoleSchema, type UserRole } from "@/schema";

/** Pseudo de l'utilisateur courant, ou null si non défini / hors-ligne. */
export async function getMyProfile(): Promise<{ username: string } | null> {
  if (!supabase) return null;
  const authStore = useAuthStore();
  if (!authStore.userId) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("username")
    .eq("user_id", authStore.userId)
    .maybeSingle();
  if (error) {
    console.error("Lecture du profil impossible:", error);
    return null;
  }
  return data ? { username: (data as { username: string }).username } : null;
}

/** Définit / met à jour le pseudo public. Renvoie l'erreur lisible si échec. */
export async function setUsername(
  username: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase)
    return { ok: false, error: "Service indisponible (hors-ligne)." };
  const authStore = useAuthStore();
  if (!authStore.userId) return { ok: false, error: "Connecte-toi d'abord." };
  const clean = username.trim();
  if (clean.length < 2 || clean.length > 24)
    return { ok: false, error: "Le pseudo doit faire 2 à 24 caractères." };
  const { error } = await supabase
    .from("profiles")
    .upsert(
      { user_id: authStore.userId, username: clean },
      { onConflict: "user_id" },
    );
  if (error) {
    if (error.code === "23505")
      return { ok: false, error: "Ce pseudo est déjà pris." };
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

/** Vrai si la collection de l'utilisateur courant est publique (collection_public). */
export async function getMyCollectionPublic(): Promise<boolean> {
  if (!supabase) return false;
  const authStore = useAuthStore();
  if (!authStore.userId) return false;
  const { data, error } = await supabase
    .from("profiles")
    .select("collection_public")
    .eq("user_id", authStore.userId)
    .maybeSingle();
  if (error) {
    console.error(
      "[profileService] lecture de collection_public impossible :",
      error,
    );
    return false;
  }
  return Boolean((data as { collection_public?: boolean } | null)?.collection_public);
}

/**
 * Active / désactive le partage public de la collection. Exige un pseudo déjà
 * défini (`profiles.username`) : c'est lui qui sert d'adresse
 * (/collection/publique/<pseudo>).
 */
export async function setCollectionPublic(
  isPublic: boolean,
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase)
    return { ok: false, error: "Service indisponible (hors-ligne)." };
  const authStore = useAuthStore();
  if (!authStore.userId) return { ok: false, error: "Connecte-toi d'abord." };
  const profile = await getMyProfile();
  if (!profile) {
    return {
      ok: false,
      error: "Définis d'abord un pseudo public dans ton profil.",
    };
  }
  const { error } = await supabase
    .from("profiles")
    .update({ collection_public: isPublic })
    .eq("user_id", authStore.userId);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Résout des pseudos par user_id (pour afficher les auteurs dans la galerie). */
export async function getUsernames(
  userIds: string[],
): Promise<Record<string, string>> {
  if (!supabase || !userIds.length) return {};
  const { data, error } = await supabase
    .from("profiles")
    .select("user_id, username")
    .in("user_id", [...new Set(userIds)]);
  if (error || !data) return {};
  const map: Record<string, string> = {};
  for (const r of data as { user_id: string; username: string }[])
    map[r.user_id] = r.username;
  return map;
}

/**
 * Rôle de l'utilisateur courant. **Replie sur `"user"` à la moindre incertitude**
 * (pas de backend, requête en échec, exception levée par le client, valeur
 * inattendue) : en cas de doute, aucun privilège. Ce rôle ne sert QU'À
 * l'affichage — la sécurité réelle est la RLS. JAMAIS d'exception : la
 * requête est protégée par un `try/catch` (le client Supabase peut lever,
 * pas seulement renvoyer `{ error }`). Un échec de requête ou une exception
 * sont journalisés en `console.warn`, sinon une table ou une RLS cassée
 * serait indiscernable de « rôle par défaut ».
 */
export async function getMyRole(): Promise<UserRole> {
  if (!supabase) return "user";
  const authStore = useAuthStore();
  if (!authStore.userId) return "user";
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("user_id", authStore.userId)
      .maybeSingle();
    if (error) {
      if (error.code !== "42703" && error.code !== "PGRST204") {
        console.warn(
          "[profileService] requête `profiles.role` en échec :",
          error,
        );
      }
      return "user";
    }
    if (!data) return "user";
    const parsed = userRoleSchema.safeParse((data as { role?: unknown }).role);
    return parsed.success ? parsed.data : "user";
  } catch (err) {
    console.warn(
      "[profileService] exception lors de la lecture du rôle :",
      err,
    );
    return "user";
  }
}
