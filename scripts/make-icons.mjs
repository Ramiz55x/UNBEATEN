// Generates every icon needed by the PWA, Electron and Android builds from resources/icon.svg
// Usage: node scripts/make-icons.mjs
// (To use your own artwork, replace resources/icon.png with a 1024x1024 PNG and skip this script.)
import sharp from "sharp";
import fs from "fs";

const svg = fs.readFileSync("resources/icon.svg");
const out = async (file, size) =>
  sharp(svg, { density: 300 }).resize(size, size).png().toFile(file);

fs.mkdirSync("public/icons", { recursive: true });
await out("resources/icon.png", 1024);
await out("resources/icon-only.png", 1024);
await out("public/icons/icon-512.png", 512);
await out("public/icons/icon-192.png", 192);
await out("public/icons/apple-touch-icon.png", 180);
await out("public/icons/favicon-64.png", 64);
fs.copyFileSync("resources/icon.svg", "public/icons/icon.svg");

// Android adaptive icon: background = gradient only, foreground = rook only (scaled into the safe zone)
const full = svg.toString();
const rookOnly = full.replace(/<rect[^>]*\/>\s*<polygon points="0,0 1024,0 0,1024"[^>]*\/>/, "");
const bgOnly = full.replace(/<g fill="#ffffff">[\s\S]*<\/g>/, "");
const scaled = rookOnly.replace('<g fill="#ffffff">', '<g fill="#ffffff" transform="translate(512 512) scale(0.78) translate(-512 -512)">');
await sharp(Buffer.from(scaled), { density: 300 }).resize(1024, 1024).png().toFile("resources/icon-foreground.png");
await sharp(Buffer.from(bgOnly), { density: 300 }).resize(1024, 1024).png().toFile("resources/icon-background.png");

// Desktop icon (256+ px PNG is accepted by electron-builder for Windows .ico generation)
fs.mkdirSync("desktop/build", { recursive: true });
await out("desktop/build/icon.png", 512);
console.log("icons generated");
