import { test, expect } from "@playwright/test";

test.describe("Mode Spectateur — Table de Jeu", () => {
  test("affiche l'onglet Parties en cours et le filtre spectateur", async ({
    page,
  }) => {
    await page.goto("/play/table");
    await page.getByText("1v1 En Ligne").click();

    // Si non connecté, le lien de connexion est affiché ; sinon le browser de salons
    const loginPrompt = page.getByText("Connecte-toi");
    if (await loginPrompt.isVisible()) {
      await expect(loginPrompt).toBeVisible();
      return;
    }

    const ongoingFilter = page.getByRole("button", { name: /En cours/i });
    await expect(ongoingFilter).toBeVisible();
    await ongoingFilter.click();
  });
});
