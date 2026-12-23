import { execFileSync } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const PACKAGE = `token-bonfire-${version}.tgz`;
// Commands people copied earlier keep working: old addresses lead to the current package.
const RETIRED = ["0.3.0", "0.4.0", "0.5.0"];

const bundle = (entry, outdir) =>
  build({
    entryPoints: [entry], outdir, entryNames: "app", bundle: true, minify: true, format: "esm", target: "es2022", logLevel: "warning",
    define: { __PACKAGE__: JSON.stringify(PACKAGE) },
  });

async function buildLocal() {
  await rm("dist/local", { recursive: true, force: true });
  await mkdir("dist/local", { recursive: true });
  await bundle("public/app.js", "dist/local");
  for (const file of ["index.html", "style.css", "icon.svg"]) await cp(`public/${file}`, `dist/local/${file}`);
}

async function buildSite() {
  await rm("dist/site", { recursive: true, force: true });
  await mkdir("dist/site/flags", { recursive: true });
  await bundle("site/app.js", "dist/site");
  await cp("public/icon.svg", "dist/site/icon.svg");
  for (const file of await readdir("site")) if (!file.endsWith(".js")) await cp(`site/${file}`, `dist/site/${file}`);
  // Firefox cannot draw an SVG into a texture unless the file states its size.
  const flags = "node_modules/flag-icons/flags/4x3";
  for (const file of (await readdir(flags)).filter((name) => /^[a-z]{2}\.svg$/.test(name))) {
    const svg = await readFile(`${flags}/${file}`, "utf8");
    await writeFile(`dist/site/flags/${file}`, svg.replace("<svg ", '<svg width="320" height="240" '));
  }
  await writeFile("dist/site/_redirects", RETIRED.map((old) => `/token-bonfire-${old}.tgz /${PACKAGE} 302\n`).join(""));
  // Visitors run this package straight from the site: npx https://.../token-bonfire-x.y.z.tgz
  execFileSync("npm", ["pack", "--silent", "--pack-destination", "dist/site"], { stdio: ["ignore", "ignore", "inherit"] });
}

await buildLocal();
if (process.argv[2] !== "local") await buildSite();
