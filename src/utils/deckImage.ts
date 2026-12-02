/**
 * Export d'un deck en image PNG partageable — rendu Canvas natif (aucune
 * dépendance). Les images de cartes sont same-origin, le canvas n'est donc
 * pas « tainted » et toDataURL/toBlob fonctionnent.
 */
import type { Deck } from "@/types/cards";
import { getIllustrationPath, getThumbPath } from "@/utils/imagePaths";
import { cardElement, cardCost } from "@/utils/cardDisplay";
import { elementColors } from "@/config/elementColors";

const PAPER = "#F6F5F1";
const INK = "#1B1A17";
const MUTED = "#6B6862";
const EMBER = "#F04E22";

const W = 1080;
const H = 1350;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const ir = img.width / img.height;
  const r = w / h;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (ir > r) {
    sw = img.height * r;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width / r;
    sy = (img.height - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

export async function exportDeckImage(deck: Deck): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  try {
    await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts
      ?.ready;
  } catch {
    /* polices indisponibles — repli système */
  }

  const main = deck.cards.filter((c) => !c.isReserve);
  const totalMain = main.reduce((a, c) => a + c.quantity, 0);

  // Fond papier
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  // Filet d'encre épais en haut
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, 10);

  const M = 60;
  const bw = W - 2 * M;

  // Calcul préalable de la taille des cartes pour dimensionner le héros à 1.3×
  const sorted = [...main].sort((a, b) => {
    const pa = cardCost(a.card) - cardCost(b.card);
    return pa !== 0 ? pa : a.card.name.localeCompare(b.card.name, "fr");
  });

  const count = sorted.length;
  const cols = count <= 18 ? 6 : count <= 28 ? 7 : 8;
  const rows = Math.max(1, Math.ceil(count / cols));
  const gap = 10;

  let cardW = (bw - gap * (cols - 1)) / cols;
  let cardH = cardW * (10 / 7);

  // Héros = 1,3× la taille d'une carte du deck (plafonné pour garder de la place)
  const heroH = Math.min(280, Math.round(cardH * 1.3));
  const heroW = Math.round(heroH * (7 / 10));
  const bx = M;
  const by = 40;

  // Bandeau illustration du héros (à gauche en haut)
  ctx.fillStyle = "#E5E2DA";
  ctx.fillRect(bx, by, heroW, heroH);
  if (deck.hero) {
    const heroImg =
      (await loadImage(getIllustrationPath(deck.hero.id))) ||
      (await loadImage(`/images/cards/${deck.hero.id}_recto.webp`));
    if (heroImg) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(bx, by, heroW, heroH);
      ctx.clip();
      drawCover(ctx, heroImg, bx, by, heroW, heroH);
      ctx.restore();
    }
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(bx, by, heroW, heroH);

  // En-tête à droite du héros
  const hx = bx + heroW + 28;
  const hw = bw - heroW - 28;

  // Cartouche
  ctx.fillStyle = MUTED;
  ctx.font = "700 20px 'Space Mono', monospace";
  ctx.textBaseline = "alphabetic";
  ctx.fillText("GRIMOIRE — L'ALMANACH DES DOUZE", hx, by + 26);

  // Titre du deck
  ctx.fillStyle = INK;
  ctx.font = "600 48px Fraunces, Georgia, serif";
  let name = deck.name;
  while (ctx.measureText(name).width > hw && name.length > 4)
    name = name.slice(0, -2) + "…";
  ctx.fillText(name, hx, by + 84);

  // Sous-titre : héros · havre-sac · cartes
  ctx.fillStyle = MUTED;
  ctx.font = "18px 'Space Mono', monospace";
  const sub = [deck.hero?.name, deck.havreSac?.name, `${totalMain}/48 CARTES`]
    .filter(Boolean)
    .join("  ·  ")
    .toUpperCase();
  ctx.fillText(sub, hx, by + 118);

  // Répartition élémentaire (filet segmenté) sous le sous-titre
  const dist: Record<string, number> = {};
  for (const dc of main) {
    const el = cardElement(dc.card);
    dist[el] = (dist[el] || 0) + dc.quantity;
  }
  const distEntries = Object.entries(dist).sort((a, b) => b[1] - a[1]);
  const barY = by + 148;
  let cx = hx;
  const barW = hw;
  ctx.fillStyle = "#E2DDD2";
  ctx.fillRect(hx, barY, barW, 8);
  for (const [el, countEl] of distEntries) {
    const segW = (countEl / Math.max(1, totalMain)) * barW;
    ctx.fillStyle = elementColors[el] || elementColors.neutre;
    ctx.fillRect(cx, barY, segW, 8);
    cx += segW;
  }
  // Légende
  ctx.font = "16px 'Space Mono', monospace";
  let lx = hx;
  let ly = barY + 24;
  for (const [el, countEl] of distEntries) {
    const label = `${el.charAt(0).toUpperCase() + el.slice(1)} ${countEl}`;
    const itemW = ctx.measureText(label).width + 44;
    if (lx + itemW > hx + hw) {
      lx = hx;
      ly += 24;
    }
    ctx.fillStyle = elementColors[el] || elementColors.neutre;
    ctx.fillRect(lx, ly, 12, 12);
    ctx.fillStyle = INK;
    ctx.fillText(label, lx + 18, ly + 11);
    lx += itemW;
  }

  // Grille d'images des cartes avec badge de quantité (triée par PA puis nom)
  const listTop = Math.max(by + heroH + 28, ly + 36);
  const availH = H - listTop - 56;
  const totalGridH = rows * cardH + (rows - 1) * gap;
  if (totalGridH > availH) {
    const scale = availH / totalGridH;
    cardW *= scale;
    cardH *= scale;
  }

  // Centrer horizontalement si la grille a été réduite
  const gridW = cols * cardW + (cols - 1) * gap;
  const startX = bx + (bw - gridW) / 2;

  // Charger toutes les images de cartes en parallèle
  const cardImgs = await Promise.all(
    sorted.map(async (dc) => {
      if (dc.card.imageUrl) {
        return loadImage(dc.card.imageUrl);
      }
      const full = `/images/cards/${dc.card.id}.webp`;
      return (await loadImage(getThumbPath(full))) || (await loadImage(full));
    }),
  );

  sorted.forEach((dc, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = startX + col * (cardW + gap);
    const y = listTop + row * (cardH + gap);

    const img = cardImgs[i];
    if (img) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cardW, cardH);
      ctx.clip();
      drawCover(ctx, img, x, y, cardW, cardH);
      ctx.restore();
    } else {
      ctx.fillStyle = "#E5E2DA";
      ctx.fillRect(x, y, cardW, cardH);
    }

    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, cardW, cardH);

    // Badge quantité en haut à gauche
    const badgeSize = Math.max(22, Math.round(cardW * 0.24));
    ctx.fillStyle = EMBER;
    ctx.fillRect(x + 3, y + 3, badgeSize, badgeSize);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 3, y + 3, badgeSize, badgeSize);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = `700 ${Math.round(badgeSize * 0.62)}px 'Space Mono', monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      String(dc.quantity),
      x + 3 + badgeSize / 2,
      y + 3 + badgeSize / 2 + 1,
    );
  });

  // Réinitialiser l'alignement texte pour le pied de page
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  // Pied
  ctx.fillStyle = INK;
  ctx.fillRect(0, H - 4, W, 4);
  ctx.fillStyle = MUTED;
  ctx.font = "18px 'Space Mono', monospace";
  ctx.fillText(
    "wakfu-deck-builder · l'almanach des douze".toUpperCase(),
    M,
    H - 24,
  );

  // Téléchargement
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = `${deck.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase() || "deck"}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
