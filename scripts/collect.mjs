// Collects the docs of each repository listed in projects.json (public repositories of
// OWNER only) into src/content/docs/<repo>/, and writes src/sidebar.json for the sidebar
// and the landing page, in the list's order. Run before `astro build`; everything it writes is git-ignored.
//
// Per repository:
//   docs/index.md      -> /<repo>/            ("Overview", first in the sidebar)
//   README.md          -> /<repo>/getting-started/ (or /<repo>/ when there is no docs/index.md)
//   docs/<path>.md     -> /<repo>/<path>/
//   docs/design/       -> not published: working documents
// The first "# " heading becomes the page title. Relative links to published pages are
// rewritten to their URLs; links to other files in the repository go to GitHub.
//
// Env:
//   GITHUB_TOKEN   optional; raises the GitHub API rate limit
//   LOCAL_REPOS    optional, "name=/path,name2=/path2": read these repositories from a
//                  local checkout instead of GitHub (to preview unpushed docs). They must
//                  still be listed in projects.json and public on GitHub.

import { execFileSync } from "node:child_process";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const OWNER = "vmenon04";
const OUT = "src/content/docs";
const API = "https://api.github.com";

const headers = { Accept: "application/vnd.github+json", "User-Agent": "docs-collector" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

const local = Object.fromEntries(
  (process.env.LOCAL_REPOS ?? "")
    .split(",")
    .filter(Boolean)
    .map((pair) => pair.split("=")),
);

async function api(url) {
  const response = await fetch(url.startsWith("http") ? url : API + url, { headers });
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
  return response.json();
}

async function raw(repo, branch, file) {
  if (local[repo.name]) return readFile(path.join(local[repo.name], file), "utf8");
  const url = `https://raw.githubusercontent.com/${OWNER}/${repo.name}/${branch}/${file}`;
  const response = await fetch(url, { headers: { "User-Agent": headers["User-Agent"] } });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.text();
}

async function walk(dir, base = dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await walk(full, base)));
    else files.push(path.relative(base, full));
  }
  return files;
}

async function listFiles(repo, branch) {
  if (local[repo.name]) {
    const root = local[repo.name];
    const docs = (await walk(path.join(root, "docs"))).map((f) => `docs/${f}`);
    // Tracked files, plus docs not committed yet.
    const tracked = execFileSync("git", ["-C", root, "ls-files"], { encoding: "utf8" }).split("\n").filter(Boolean);
    return [...new Set([...tracked, ...docs])];
  }
  const tree = await api(`/repos/${OWNER}/${repo.name}/git/trees/${branch}?recursive=1`);
  return tree.tree.filter((entry) => entry.type === "blob").map((entry) => entry.path);
}

/** Splits leading YAML front matter from the body. */
function splitFrontMatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  return match ? [match[1], text.slice(match[0].length)] : ["", text];
}

/** Removes the first top-level heading and returns [title, body]. */
function takeTitle(body) {
  const lines = body.split("\n");
  let fenced = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) fenced = !fenced;
    if (!fenced && /^# /.test(lines[i])) {
      const title = lines[i].slice(2).trim();
      lines.splice(i, 1);
      return [title, lines.join("\n").replace(/^\s+/, "")];
    }
  }
  return [null, body];
}

function humanize(file) {
  const name = path.posix.basename(file, path.posix.extname(file)).replace(/[-_]/g, " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function rewriteLinks(body, ctx) {
  const resolve = (target, isImage) => {
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(target)) return target;
    const [file, anchor] = target.split("#");
    if (!file) return target;
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(ctx.source), file));
    const suffix = anchor ? `#${anchor}` : "";
    if (!isImage && ctx.pages.has(resolved)) return ctx.pages.get(resolved) + suffix;
    const isDir = !ctx.files.includes(resolved) && ctx.files.some((f) => f.startsWith(`${resolved}/`));
    const kind = isImage ? "raw" : isDir ? "tree" : "blob";
    return `https://github.com/${OWNER}/${ctx.repo}/${kind}/${ctx.branch}/${resolved}${suffix}`;
  };
  let fenced = false;
  return body
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      if (fenced) return line;
      line = line.replace(/(!?)\[([^\]]*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g, (_, bang, text, target, title) =>
        `${bang}[${text}](${resolve(target, bang === "!")}${title ?? ""})`,
      );
      return line.replace(/^(\s*\[(?!\^)[^\]]+\]:\s*)(\S+)/, (_, lead, target) => lead + resolve(target, false));
    })
    .join("\n");
}

// GitHub's alerts (https://docs.github.com/en/get-started/writing-on-github) as Starlight's asides.
const ALERTS = { NOTE: "note", TIP: "tip", IMPORTANT: "note", WARNING: "caution", CAUTION: "danger" };

/** Turns "> [!WARNING]" and the quoted lines after it into an aside. */
function rewriteAlerts(body) {
  const out = [];
  let fenced = false;
  let inside = false;
  for (const line of body.split("\n")) {
    if (inside && !line.startsWith(">")) {
      out.push(":::");
      inside = false;
    }
    if (inside) {
      out.push(line.replace(/^> ?/, ""));
      continue;
    }
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const kind = !fenced && line.match(/^> ?\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/i)?.[1].toUpperCase();
    if (kind) {
      out.push(`:::${ALERTS[kind]}[${kind[0]}${kind.slice(1).toLowerCase()}]`);
      inside = true;
    } else {
      out.push(line);
    }
  }
  if (inside) out.push(":::");
  return out.join("\n");
}

const yaml = (value) => JSON.stringify(value); // JSON strings are valid YAML scalars

function firstParagraph(body) {
  const paragraph = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !/^([#>|`<!-]|\[\^)/.test(p));
  return (paragraph ?? "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/\s+/g, " ");
}

const firstSentence = (text) => text.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? text;

async function collectRepo(repo) {
  const branch = repo.default_branch;
  const files = await listFiles(repo, branch);
  const readme = files.find((f) => /^readme\.md$/i.test(f));
  const docs = files.filter((f) => /^docs\/(?!design\/).+\.md$/i.test(f)).sort();
  const hasOverview = docs.includes("docs/index.md");

  // source path -> { slug, label, order, title }
  const plan = new Map();
  for (const file of docs) {
    const slug = file.slice("docs/".length, -".md".length);
    plan.set(file, slug === "index" ? { slug: "", label: "Overview", order: 0 } : { slug });
  }
  if (readme) {
    // A project with its own docs/getting-started.md gets the README as "Quick start".
    const [slug, label] = docs.includes("docs/getting-started.md")
      ? ["quick-start", "Quick start"]
      : ["getting-started", "Getting started"];
    plan.set(readme, hasOverview ? { slug, label, order: 1, title: label } : { slug: "", label: "Overview", order: 0 });
  }
  const pages = new Map(
    [...plan].map(([file, page]) => [file, `/${repo.name}/${page.slug ? page.slug.replace(/\/index$/, "") + "/" : ""}`]),
  );

  const sources = new Map();
  for (const [file] of plan) {
    const [frontMatter, text] = splitFrontMatter(await raw(repo, branch, file));
    const [heading, body] = takeTitle(text);
    sources.set(file, { frontMatter, heading, body: rewriteLinks(rewriteAlerts(body), { source: file, repo: repo.name, branch, pages, files }) });
  }

  // The overview's links set the sidebar order: pages in the order it first links to
  // them, then any it does not link to, alphabetically.
  const [overviewFile] = [...plan].find(([, page]) => page.slug === "") ?? [];
  const overview = overviewFile ? sources.get(overviewFile) : undefined;
  if (overview) {
    const linked = [...overview.body.matchAll(/\]\((\/[^)#\s]+)/g)].map((m) => m[1]);
    let order = 1;
    for (const url of new Set(linked)) {
      const file = [...pages].find(([, u]) => u === url)?.[0];
      if (file && file !== overviewFile) plan.get(file).order = order++;
    }
  }

  const fmDescription = overview?.frontMatter.match(/^description:\s*["']?(.+?)["']?\s*$/m)?.[1];
  const description = fmDescription || repo.description || firstSentence(firstParagraph(overview?.body ?? ""));

  for (const [file, page] of plan) {
    const { frontMatter, heading, body } = sources.get(file);
    const has = (key) => new RegExp(`^${key}:`, "m").test(frontMatter);
    const lines = frontMatter ? frontMatter.split("\n") : [];
    if (!has("title")) lines.push(`title: ${yaml(page.title ?? heading ?? humanize(file))}`);
    if (!has("editUrl")) lines.push(`editUrl: ${yaml(`https://github.com/${OWNER}/${repo.name}/edit/${branch}/${file}`)}`);
    if (!has("sidebar") && (page.label || page.order !== undefined)) {
      lines.push("sidebar:");
      if (page.label) lines.push(`  label: ${yaml(page.label)}`);
      if (page.order !== undefined) lines.push(`  order: ${page.order}`);
    }
    const out = path.join(OUT, repo.name, `${page.slug || "index"}.md`);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, `---\n${lines.join("\n")}\n---\n\n${body}`);
  }
  return { name: repo.name, description, url: repo.html_url, pages: plan.size };
}

function landingPage(projects) {
  const cards = projects
    .map((p) => `  <LinkCard title={${JSON.stringify(p.label)}} description={${JSON.stringify(p.description)}} href={${JSON.stringify(`/${p.name}/`)}} />`)
    .join("\n");
  return `---
title: docs
description: Documentation for my open-source projects.
template: splash
hero:
  tagline: How my projects work, and how to run them yourself. Each project starts with an overview, followed by its detailed documentation.
editUrl: false
---

import { CardGrid, LinkCard } from '@astrojs/starlight/components';

<CardGrid>
${cards}
</CardGrid>
`;
}

const list = JSON.parse(await readFile("projects.json", "utf8"));
const repos = [];
for (const { repo: name } of list) {
  const repo = await api(`/repos/${OWNER}/${name}`);
  // Never publish a private repository, even if it is listed.
  if (repo.private || repo.visibility !== "public" || repo.owner.login !== OWNER) {
    throw new Error(`${name} is listed in projects.json but is not a public repository of ${OWNER}`);
  }
  repos.push(repo);
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
const projects = [];
for (const [i, repo] of repos.entries()) projects.push({ ...(await collectRepo(repo)), label: list[i].label ?? repo.name });
await writeFile(path.join(OUT, "index.mdx"), landingPage(projects));
await writeFile("src/sidebar.json", JSON.stringify(projects, null, 2) + "\n");
for (const p of projects) console.log(`${p.name}: ${p.pages} pages${local[p.name] ? " (local checkout)" : ""}`);
