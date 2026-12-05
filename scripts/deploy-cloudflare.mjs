import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { projectRoot } from "./sites-env.mjs";

const prep = spawnSync(process.execPath, [path.join(projectRoot, "scripts/build-seo-index.mjs")], {
  cwd: projectRoot,
  stdio: "inherit",
});
if (prep.status !== 0) process.exit(prep.status ?? 1);

const build = spawnSync(process.execPath, [path.join(projectRoot, "scripts/run-framework.mjs"), "build"], {
  cwd: projectRoot,
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);

const configPath = path.join(projectRoot, "dist/server/wrangler.json");
const deployConfigPath = path.join(projectRoot, "dist/server/wrangler.deploy.json");
const cfg = JSON.parse(readFileSync(configPath, "utf8"));
cfg.name = "mediatok";
cfg.topLevelName = "mediatok";
cfg.r2_buckets = [];
cfg.d1_databases = [];
cfg.preview_urls = false;
// Ensure Worker runs first on SEO routes (/world/*, /character/*, /robots.txt, /sitemap.xml, /)
cfg.assets = {
  ...cfg.assets,
  run_worker_first: ["/", "/index.html", "/feed", "/worlds", "/characters", "/wallpapers", "/world/*", "/character/*", "/robots.txt", "/sitemap.xml", "/api/*"],
};
writeFileSync(deployConfigPath, JSON.stringify(cfg, null, 2), "utf8");

const deploy = spawnSync(process.execPath, [
  path.join(projectRoot, "node_modules/wrangler/bin/wrangler.js"),
  "deploy",
  "--config",
  deployConfigPath,
], {
  cwd: projectRoot,
  stdio: "inherit",
});
process.exit(deploy.status ?? 1);
