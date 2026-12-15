/**
 * Garde-fou statique sur 0022_collection_sharing.sql. 0013_admin_roles.sql
 * n'autorise l'écriture de `profiles` que colonne par colonne : une colonne
 * ajoutée ensuite reste NON écrivable tant qu'on ne l'ouvre pas explicitement.
 * Sans ce grant, l'interrupteur Publique/Privée échoue en prod avec
 * « permission denied for column collection_public ». Les tests unitaires
 * stubbent Supabase et ne peuvent pas le voir, d'où ce test sur le SQL.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/0022_collection_sharing.sql"),
  "utf8",
)
  .replace(/--.*$/gm, "")
  .toLowerCase();

describe("migration 0022 — partage de collection", () => {
  it("devrait accorder l'écriture de collection_public aux utilisateurs connectés", () => {
    expect(sql).toMatch(
      /grant\s+update\s*\(\s*collection_public\s*\)\s+on\s+public\.profiles\s+to\s+authenticated/,
    );
  });

  it("ne devrait ouvrir ni la colonne role ni la table entière", () => {
    expect(sql).not.toMatch(/grant[^;]*\brole\b[^;]*on\s+public\.profiles/);
    expect(sql).not.toMatch(/grant\s+(update|insert|all)[^(;]*on\s+public\.profiles/);
  });
});
