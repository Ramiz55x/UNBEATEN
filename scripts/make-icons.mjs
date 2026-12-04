// Regenerates every icon size from the single master picture  resources/icon.png  (1024×1024).
//   resources/icon.png / icon-only.png  → master (rook on dark diagonal background)
//   resources/icon-background.png / icon-foreground.png → Android adaptive icon layers (already prepared)
// To change the game icon: replace resources/icon.png and run  node scripts/make-icons.mjs
import sharp from "sharp";
import fs from "fs";

const master = fs.readFileSync("resources/icon.png");
const render = (file, size) => sharp(master).resize(size, size).png().toFile(file);

fs.mkdirSync("public/icons", { recursive: true });
fs.mkdirSync("desktop/build", { recursive: true });

fs.copyFileSync("resources/icon.png", "resources/icon-only.png");
await render("public/icons/icon-512.png", 512);
await render("public/icons/icon-192.png", 192);
await render("public/icons/apple-touch-icon.png", 180);
await render("public/icons/favicon-64.png", 64);
await render("desktop/build/icon.png", 512);
console.log("icons generated");
