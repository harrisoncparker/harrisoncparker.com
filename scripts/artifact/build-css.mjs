import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { readFileSync, writeFileSync } from "node:fs";
const from = new URL("./styles.css", import.meta.url).pathname;
const out = await postcss([tailwind()]).process(readFileSync(from, "utf8"), { from });
writeFileSync(process.argv[2], out.css);
console.log("css bytes", out.css.length);
