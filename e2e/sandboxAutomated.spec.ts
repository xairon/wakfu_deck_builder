import { test, expect } from "@playwright/test";

test.describe("Mode Sandbox Automatisé — Table de Jeu", () => {
  test("active l'option d'automatisation des effets par défaut et lance la partie", async ({
    page,
  }) => {
    await page.goto("/play/table");

    // Sélectionner le mode Seul contre soi-même (Sandbox)
    await page.getByText("Seul contre soi-même").click();
    await expect(page.getByTestId("sandbox-section")).toBeVisible();

    // Vérifier que la case "Automatiser la résolution des effets" est cochée par défaut
    const assistCheckbox = page.getByTestId("sandbox-assist-effects");
    await expect(assistCheckbox).toBeVisible();
    await expect(assistCheckbox).toBeChecked();

    // Lancer l'entraînement si les decks par défaut sont prêts
    const startBtn = page.getByTestId("sandbox-start-btn");
    await expect(startBtn).toBeEnabled({ timeout: 10000 });
    await startBtn.click();

    // Vérifier que le match démarre (barre supérieure de jeu visible)
    await expect(page.locator(".gtopbar")).toBeVisible({ timeout: 10000 });
  });
});
