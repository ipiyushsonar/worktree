#!/usr/bin/env node
// Git worktree helper: new | list | rm | prune. See USAGE.
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { basename, resolve } from "node:path";
import { createInterface } from "node:readline/promises";

export const VERSION = "1.1.0";
export const USAGE = `worktree - git worktrees in one predictable place

Usage:
  worktree new <name>                          create a worktree and branch <name>, print its path
  worktree list [--json]                       list worktrees (PATH, BRANCH, COMMIT)
  worktree rm <name|path|branch> [--force] [--dry-run] [--yes]
                                               remove a worktree, then delete its branch
  worktree prune [--dry-run] [--yes]           clear stale worktree records
  worktree --help | --version

rm:    --force removes a dirty worktree and force-deletes the branch (-D).
       Without --force the branch is deleted with -d and kept if unmerged.
       The main worktree and the one you are in are refused.
prune: previews first; --dry-run stops after the preview.
--yes  skips the [y/N] prompt; required when stdin is not a terminal.

Path: C:/EnergyComponents/wt/<work|personal>/<repo>/<name> on Windows,
      ~/wt/<repo>/<name> elsewhere.`;

export type Worktree = { path: string; branch: string; commit: string };

const fwd = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");

/** Compares paths ignoring separator style, trailing slashes and (on Windows) case. */
export const samePath = (a: string, b: string, platform: string = process.platform) =>
  platform === "win32" ? fwd(a).toLowerCase() === fwd(b).toLowerCase() : fwd(a) === fwd(b);

/** Parent of `git rev-parse --git-common-dir` output (<main-repo>/.git). */
export const mainRepoFromCommonDir = (commonDir: string) => fwd(commonDir).replace(/\/[^/]+$/, "");

/** Returns an error message, or null when the name is usable as both a folder and a branch. */
export const validateName = (name: string): string | null => {
  if (!name.trim()) return "name must not be empty";
  if (/[/\\]/.test(name)) return "name must not contain / or \\";
  if (name.includes("..")) return "name must not contain ..";
  return null;
};

export const worktreePath = (mainRepo: string, name: string, platform: string = process.platform, home: string = homedir()) => {
  const repo = fwd(mainRepo);
  const folder = repo.slice(repo.lastIndexOf("/") + 1);
  if (platform !== "win32") return `${fwd(home)}/wt/${folder}/${name}`;
  const personal = repo.toLowerCase().startsWith("c:/energycomponents/personal/");
  return `C:/EnergyComponents/wt/${personal ? "personal" : "work"}/${folder}/${name}`;
};

export const parsePorcelain = (text: string): Worktree[] =>
  text
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const wt: Worktree = { path: "", branch: "", commit: "" };
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("worktree ")) wt.path = line.slice(9);
        else if (line.startsWith("HEAD ")) wt.commit = line.slice(5);
        else if (line.startsWith("branch ")) wt.branch = line.slice(7).replace(/^refs\/heads\//, "");
        else if (line === "detached") wt.branch = "(detached)";
      }
      return wt;
    })
    .filter((w) => w.path);

export type Found = { ok: true; wt: Worktree } | { ok: false; error: string };

/**
 * Resolves a worktree by path, then folder name, then branch name. The first entry of
 * `list` is the main worktree and is never returned.
 */
export const findWorktree = (list: Worktree[], query: string, platform: string = process.platform): Found => {
  if (!query.trim()) return { ok: false, error: "worktree name, path or branch must not be empty" };
  const asPath = [query, resolve(query)];
  const tiers: Worktree[][] = [
    list.filter((w) => asPath.some((p) => samePath(w.path, p, platform))),
    list.filter((w) => basename(fwd(w.path)) === query),
    list.filter((w) => w.branch === query),
  ];
  const hits = tiers.find((t) => t.length > 0);
  if (!hits) return { ok: false, error: `no worktree matches '${query}'` };
  if (hits.length > 1) return { ok: false, error: `'${query}' is ambiguous: ${hits.map((h) => h.path).join(", ")}` };
  const wt = hits[0]!;
  if (wt === list[0]) return { ok: false, error: `refusing to remove the main worktree (${wt.path})` };
  return { ok: true, wt };
};

/** Splits args into known flags and positionals; returns an error for an unknown option. */
export const parseArgs = (args: string[], allowed: string[]): { flags: Set<string>; positional: string[]; error?: string } => {
  const flags = new Set<string>();
  const positional: string[] = [];
  for (const a of args) {
    if (!a.startsWith("-")) positional.push(a);
    else if (allowed.includes(a)) flags.add(a);
    else return { flags, positional, error: `unknown option '${a}'` };
  }
  return { flags, positional };
};

const git = (...args: string[]) => {
  const r = spawnSync("git", args, { encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: r.stderr ?? "" };
};

const fail = (msg: string, code: number): never => {
  console.error(msg);
  process.exit(code);
};

/** Resolves when confirmed; exits 2 without a TTY (unless --yes) and 1 when declined. */
async function confirm(question: string, yes: boolean) {
  if (yes) return;
  if (!process.stdin.isTTY) fail("worktree: refusing to run non-interactively without --yes", 2);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  if (!/^y(es)?$/i.test(answer.trim())) fail("worktree: aborted", 1);
}

function newWorktree(name: string | undefined) {
  const bad = name === undefined ? "usage: worktree new <name>" : validateName(name);
  if (bad || name === undefined) fail(`worktree: ${bad}`, 2);
  const common = git("rev-parse", "--path-format=absolute", "--git-common-dir");
  if (!common.ok) fail(common.err.trim() || "worktree: not inside a git repository", 1);
  const path = worktreePath(mainRepoFromCommonDir(common.out), name!);
  const exists = git("rev-parse", "--verify", "--quiet", `refs/heads/${name}`).ok;
  const add = exists ? git("worktree", "add", path, name!) : git("worktree", "add", path, "-b", name!);
  if (!add.ok) {
    process.stderr.write(add.err);
    process.exit(1);
  }
  console.log(path);
}

function listWorktrees() {
  const r = git("worktree", "list", "--porcelain");
  if (!r.ok) fail(r.err.trim() || "worktree: not inside a git repository", 1);
  return parsePorcelain(r.out);
}

function list(json: boolean) {
  const items = listWorktrees();
  if (json) return console.log(JSON.stringify(items, null, 2));
  const rows = [{ path: "PATH", branch: "BRANCH", commit: "COMMIT" }, ...items.map((w) => ({ ...w, commit: w.commit.slice(0, 7) }))];
  const wide = (k: "path" | "branch") => Math.max(...rows.map((x) => x[k].length));
  for (const x of rows) console.log(`${x.path.padEnd(wide("path"))}  ${x.branch.padEnd(wide("branch"))}  ${x.commit}`);
}

async function remove(args: string[]) {
  const { flags, positional, error } = parseArgs(args, ["--force", "--dry-run", "--yes"]);
  if (error) fail(`worktree: ${error}`, 2);
  if (positional.length !== 1) fail("worktree: usage: worktree rm <name|path|branch> [--force] [--dry-run] [--yes]", 2);
  const found = findWorktree(listWorktrees(), positional[0]!);
  if (!found.ok) return fail(`worktree: ${found.error}`, 1);
  const { wt } = found;
  const top = git("rev-parse", "--show-toplevel");
  if (top.ok && samePath(top.out, wt.path)) fail(`worktree: refusing to remove the worktree you are in (${wt.path})`, 1);

  const force = flags.has("--force");
  const hasBranch = wt.branch !== "" && wt.branch !== "(detached)";
  const removeArgs = ["worktree", "remove", ...(force ? ["--force"] : []), wt.path];
  const branchArgs = ["branch", force ? "-D" : "-d", wt.branch];
  if (flags.has("--dry-run")) {
    console.log(`git ${removeArgs.join(" ")}`);
    if (hasBranch) console.log(`git ${branchArgs.join(" ")}`);
    return;
  }
  await confirm(`Remove worktree ${wt.path}${hasBranch ? ` and branch ${wt.branch}` : ""}?`, flags.has("--yes"));

  const rm = git(...removeArgs);
  if (!rm.ok) {
    process.stderr.write(rm.err);
    process.exit(1);
  }
  if (!hasBranch) return console.log(`removed worktree ${wt.path}`);
  const br = git(...branchArgs);
  if (br.ok) return console.log(`removed worktree ${wt.path} and deleted branch ${wt.branch}`);
  process.stderr.write(br.err);
  console.log(`removed worktree ${wt.path}; branch ${wt.branch} kept${force ? "" : " (run with --force to delete it)"}`);
  if (force) process.exit(1);
}

async function prune(args: string[]) {
  const { flags, positional, error } = parseArgs(args, ["--dry-run", "--yes"]);
  if (error) fail(`worktree: ${error}`, 2);
  if (positional.length) fail(`worktree: unexpected argument '${positional[0]}'`, 2);
  const preview = git("worktree", "prune", "--dry-run", "--verbose");
  if (!preview.ok) fail(preview.err.trim() || "worktree: not inside a git repository", 1);
  const text = `${preview.out}\n${preview.err}`.trim();
  if (!text) return console.log("nothing to prune");
  console.log(text);
  if (flags.has("--dry-run")) return;
  await confirm("Prune the worktrees above?", flags.has("--yes"));
  const run = git("worktree", "prune", "--verbose");
  if (!run.ok) {
    process.stderr.write(run.err);
    process.exit(1);
  }
  console.log(`${run.out}\n${run.err}`.trim());
}

export async function main(argv: string[]) {
  const [cmd, ...rest] = argv;
  if (cmd === undefined || cmd === "--help" || cmd === "-h" || cmd === "help") return console.log(USAGE);
  if (cmd === "--version" || cmd === "-v") return console.log(`worktree ${VERSION}`);
  if (cmd === "new") {
    if (rest.length > 1 || rest[0]?.startsWith("-")) fail(`worktree: unexpected argument '${rest.find((a, i) => i > 0 || a.startsWith("-"))}'`, 2);
    return newWorktree(rest[0]);
  }
  if (cmd === "list") {
    const unknown = rest.find((a) => a !== "--json");
    if (unknown) fail(`worktree: unknown option '${unknown}'`, 2);
    return list(rest.includes("--json"));
  }
  if (cmd === "rm") return remove(rest);
  if (cmd === "prune") return prune(rest);
  fail(`worktree: unknown command '${cmd}'\n\n${USAGE}`, 2);
}

// `import.meta.main` is Bun-only; the built file runs under Node, so match the entry script name instead.
if (/[\\/]worktree(\.[cm]?[jt]s)?$/.test(process.argv[1] ?? "")) await main(process.argv.slice(2));
