// Generates every icon needed by the PWA, Electron and Android builds.
//   resources/icon.svg             → full icon (background + crowned King)
//   resources/icon-background.svg  → Android adaptive icon background
//   resources/icon-foreground.svg  → Android adaptive icon foreground (transparent)
// Usage: node scripts/make-icons.mjs
import sharp from "sharp";
import fs from "fs";

const render = (svgFile, file, size) => sharp(fs.readFileSync(svgFile), { density: 300 }).resize(size, size).png().toFile(file);

fs.mkdirSync("public/icons", { recursive: true });
fs.mkdirSync("desktop/build", { recursive: true });

await render("resources/icon.svg", "resources/icon.png", 1024);
await render("resources/icon.svg", "resources/icon-only.png", 1024);
await render("resources/icon.svg", "public/icons/icon-512.png", 512);
await render("resources/icon.svg", "public/icons/icon-192.png", 192);
await render("resources/icon.svg", "public/icons/apple-touch-icon.png", 180);
await render("resources/icon.svg", "public/icons/favicon-64.png", 64);
await render("resources/icon.svg", "desktop/build/icon.png", 512);
fs.copyFileSync("resources/icon.svg", "public/icons/icon.svg");

await render("resources/icon-background.svg", "resources/icon-background.png", 1024);
await render("resources/icon-foreground.svg", "resources/icon-foreground.png", 1024);
console.log("icons generated");
