import { supabase } from "./supabase";

export interface SiteVisitStats {
  day: number;
  month: number;
  year: number;
}

const VISITOR_ID_KEY = "wakfu-visitor-id";
const LAST_VISIT_DATE_KEY = "wakfu-last-visit-date";

function getOrCreateVisitorId(): string {
  try {
    let id = localStorage.getItem(VISITOR_ID_KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(VISITOR_ID_KEY, id);
    }
    return id;
  } catch {
    return "anon";
  }
}

/**
 * Enregistre la visite du jour pour ce navigateur (au plus 1 appel RPC/jour).
 * Silencieux en cas d'erreur réseau ou de Supabase non configuré.
 */
export async function recordSiteVisit(): Promise<void> {
  if (!supabase) return;
  try {
    const today = new Date().toISOString().slice(0, 10);
    if (localStorage.getItem(LAST_VISIT_DATE_KEY) === today) return;

    const visitorId = getOrCreateVisitorId();
    const { error } = await supabase.rpc("record_site_visit", {
      p_visitor_id: visitorId,
    });
    if (!error) {
      localStorage.setItem(LAST_VISIT_DATE_KEY, today);
    }
  } catch {
    // Best-effort : ne jamais bloquer l'application
  }
}

/**
 * Récupère le nombre de visiteurs uniques par jour, mois et année.
 */
export async function fetchSiteVisitStats(): Promise<SiteVisitStats | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.rpc("get_site_visit_stats");
    if (error || !data || typeof data !== "object") return null;
    const raw = data as Partial<SiteVisitStats>;
    return {
      day: Number(raw.day ?? 0),
      month: Number(raw.month ?? 0),
      year: Number(raw.year ?? 0),
    };
  } catch {
    return null;
  }
}
