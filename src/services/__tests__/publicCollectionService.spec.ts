import { describe, it, expect, beforeEach, vi } from "vitest";

let supabaseStub: any = null;

vi.mock("@/services/supabase", () => ({
  get supabase() {
    return supabaseStub;
  },
}));

import { getPublicCollectionByUsername } from "@/services/publicCollectionService";

describe("publicCollectionService.getPublicCollectionByUsername", () => {
  beforeEach(() => {
    supabaseStub = null;
  });

  function stub({
    profile,
    profileError = null,
    collectionRows = [],
    collectionError = null,
  }: {
    profile: { user_id: string; username: string; collection_public: boolean } | null;
    profileError?: unknown;
    collectionRows?: { card_id: string; normal_quantity: number; foil_quantity: number }[];
    collectionError?: unknown;
  }) {
    supabaseStub = {
      from: (table: string) => {
        if (table === "profiles") {
          return {
            select: () => ({
              ilike: () => ({
                maybeSingle: () =>
                  Promise.resolve({ data: profile, error: profileError }),
              }),
            }),
          };
        }
        if (table === "collections") {
          return {
            select: () => ({
              eq: () =>
                Promise.resolve({ data: collectionRows, error: collectionError }),
            }),
          };
        }
        throw new Error(`table inattendue: ${table}`);
      },
    };
  }

  it("devrait renvoyer la collection quand le partage est actif", async () => {
    stub({
      profile: {
        user_id: "u1",
        username: "KareyDass62",
        collection_public: true,
      },
      collectionRows: [
        { card_id: "ally-1", normal_quantity: 2, foil_quantity: 1 },
      ],
    });

    const res = await getPublicCollectionByUsername("KareyDass62");
    expect(res).toEqual({
      status: "ok",
      username: "KareyDass62",
      entries: [{ cardId: "ally-1", normal: 2, foil: 1 }],
    });
  });

  it("devrait échapper % et _ pour qu'un pseudo ne serve pas de motif", async () => {
    const ilike = vi.fn(() => ({
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
    }));
    supabaseStub = { from: () => ({ select: () => ({ ilike }) }) };

    await getPublicCollectionByUsername("a_b%c");

    expect(ilike).toHaveBeenCalledWith("username", "a\\_b\\%c");
  });

  it("devrait renvoyer 'not_found' si le pseudo n'existe pas", async () => {
    stub({ profile: null });
    await expect(getPublicCollectionByUsername("inconnu")).resolves.toEqual({
      status: "not_found",
    });
  });

  it("devrait renvoyer 'not_found' pour un pseudo vide, sans requête", async () => {
    supabaseStub = {
      from: () => {
        throw new Error("ne devrait pas être appelé");
      },
    };
    await expect(getPublicCollectionByUsername("   ")).resolves.toEqual({
      status: "not_found",
    });
  });

  it("devrait renvoyer 'private' si le pseudo existe mais le partage est désactivé", async () => {
    stub({
      profile: {
        user_id: "u1",
        username: "KareyDass62",
        collection_public: false,
      },
    });
    await expect(getPublicCollectionByUsername("KareyDass62")).resolves.toEqual(
      { status: "private" },
    );
  });

  it("devrait renvoyer 'error' si la résolution du profil échoue", async () => {
    stub({ profile: null, profileError: { message: "boom" } });
    const res = await getPublicCollectionByUsername("KareyDass62");
    expect(res.status).toBe("error");
  });

  it("devrait renvoyer 'error' si la lecture de la collection échoue", async () => {
    stub({
      profile: {
        user_id: "u1",
        username: "KareyDass62",
        collection_public: true,
      },
      collectionError: { message: "denied" },
    });
    const res = await getPublicCollectionByUsername("KareyDass62");
    expect(res.status).toBe("error");
  });

  it("devrait renvoyer 'error' si Supabase n'est pas configuré", async () => {
    supabaseStub = null;
    const res = await getPublicCollectionByUsername("KareyDass62");
    expect(res.status).toBe("error");
  });
});
