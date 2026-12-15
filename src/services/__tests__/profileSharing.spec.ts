import { describe, it, expect, beforeEach, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";

let supabaseStub: any = null;

vi.mock("@/services/supabase", () => ({
  get supabase() {
    return supabaseStub;
  },
  isSupabaseConfigured: () => !!supabaseStub,
}));
vi.mock("@/stores/authStore", () => ({
  useAuthStore: () => ({ userId: "user-1" }),
}));

import {
  getMyCollectionPublic,
  setCollectionPublic,
} from "@/services/profileService";

describe("profileService.getMyCollectionPublic", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    supabaseStub = null;
  });

  it("devrait renvoyer true quand collection_public est activé", async () => {
    supabaseStub = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: { collection_public: true }, error: null }),
          }),
        }),
      }),
    };
    await expect(getMyCollectionPublic()).resolves.toBe(true);
  });

  it("devrait renvoyer false quand collection_public est désactivé", async () => {
    supabaseStub = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: { collection_public: false }, error: null }),
          }),
        }),
      }),
    };
    await expect(getMyCollectionPublic()).resolves.toBe(false);
  });

  it("devrait renvoyer false si la requête échoue", async () => {
    supabaseStub = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () =>
              Promise.resolve({ data: null, error: { message: "boom" } }),
          }),
        }),
      }),
    };
    await expect(getMyCollectionPublic()).resolves.toBe(false);
  });

  it("devrait renvoyer false si Supabase n'est pas configuré", async () => {
    supabaseStub = null;
    await expect(getMyCollectionPublic()).resolves.toBe(false);
  });

  it("devrait renvoyer false si aucun profil n'existe", async () => {
    supabaseStub = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      }),
    };
    await expect(getMyCollectionPublic()).resolves.toBe(false);
  });
});

describe("profileService.setCollectionPublic", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    supabaseStub = null;
  });

  function stubWithProfile(updateError: unknown = null) {
    supabaseStub = {
      from: (table: string) => {
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: () =>
                  Promise.resolve({
                    data: { username: "KareyDass62" },
                    error: null,
                  }),
              }),
            }),
            update: () => ({
              eq: () => Promise.resolve({ error: updateError }),
            }),
          };
        }
        throw new Error(`table inattendue: ${table}`);
      },
    };
  }

  it("devrait activer le partage quand un pseudo existe déjà", async () => {
    stubWithProfile();
    await expect(setCollectionPublic(true)).resolves.toEqual({ ok: true });
  });

  it("devrait échouer si aucun pseudo n'est défini", async () => {
    supabaseStub = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      }),
    };
    const res = await setCollectionPublic(true);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/pseudo/i);
  });

  it("devrait renvoyer l'erreur si la mise à jour échoue", async () => {
    stubWithProfile({ message: "denied" });
    const res = await setCollectionPublic(true);
    expect(res.ok).toBe(false);
    expect(res.error).toBe("denied");
  });

  it("devrait échouer si Supabase n'est pas configuré", async () => {
    supabaseStub = null;
    const res = await setCollectionPublic(true);
    expect(res.ok).toBe(false);
  });
});
