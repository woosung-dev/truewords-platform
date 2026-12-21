import { bookColorIndex, type CardLook, photoSrc, sourceText } from "./look";
import type { PickCard } from "./picker";

// 내 훈독 문장은 공개 카드 ID가 없다. URL과 서버에 원문을 싣지 않고 기기에서만 만든다.
export async function lineImage(card: PickCard, look: CardLook, photo?: string): Promise<File> {
  const canvas = document.createElement("canvas");
  const w = 1080;
  canvas.width = w;
  const h = look.format === "story" ? 1920 : 1350;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  const theme = document.querySelector('[data-app="hoondok"]');
  const css = getComputedStyle(theme ?? document.body);
  if (!photo && look.bg === "book") {
    ctx.fillStyle = css.getPropertyValue(`--book-${bookColorIndex(card.work_title)}`);
    ctx.fillRect(0, 0, w, h);
  } else {
    const image = new Image();
    image.src = photo ?? photoSrc(look.bg === "book" ? "field" : look.bg);
    await image.decode();
    const scale = Math.max(w / image.width, h / image.height);
    const iw = image.width * scale,
      ih = image.height * scale;
    ctx.drawImage(image, (w - iw) / 2, (h - ih) / 2, iw, ih);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(0,0,0,0.22)");
  shade.addColorStop(1, "rgba(0,0,0,0.86)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "white";
  ctx.font = "bold 138px serif";
  ctx.fillText("“", 80, 180);
  const family = css.getPropertyValue("--font-word").trim() || "serif";
  await document.fonts.load(`52px ${family}`, card.text).catch(() => {});
  let size = 56;
  let rows: string[] = [];
  do {
    ctx.font = `${size}px ${family}`;
    rows = [];
    for (const paragraph of card.text.split("\n")) {
      let row = "";
      for (const ch of paragraph) {
        if (ctx.measureText(row + ch).width > w - 160) {
          rows.push(row);
          row = "";
        }
        row += ch;
      }
      rows.push(row);
    }
    if (rows.length * size * 1.55 < h - 390) break;
    size -= 2;
  } while (size >= 22);
  if (size < 22) throw new Error("line-too-long");
  rows.forEach((row, i) => {
    ctx.fillText(row, 80, h - 220 - (rows.length - 1 - i) * size * 1.55);
  });
  ctx.fillRect(80, h - 161, w - 160, 2);
  ctx.font = "32px sans-serif";
  ctx.fillText(sourceText(card, look.src), 80, h - 90, w - 310);
  ctx.fillText("훈독", w - 155, h - 90);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) =>
      blob ? resolve(new File([blob], "hoondok.png", { type: "image/png" })) : reject(new Error("png")),
    ),
  );
}
