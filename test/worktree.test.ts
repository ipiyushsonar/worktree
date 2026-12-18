import { expect, test } from "bun:test";
import {
  findWorktree,
  mainRepoFromCommonDir,
  parseArgs,
  parsePorcelain,
  samePath,
  USAGE,
  validateName,
  VERSION,
  worktreePath,
} from "../src/worktree.ts";

test("win32 path: personal root", () => {
  expect(worktreePath("C:/EnergyComponents/personal/fleet", "feat-x", "win32")).toBe("C:/EnergyComponents/wt/personal/fleet/feat-x");
});

test("win32 path: anything else is work", () => {
  expect(worktreePath("C:/EnergyComponents/work/ec-application", "ECDEV-6378-orchestrator-ux", "win32")).toBe(
    "C:/EnergyComponents/wt/work/ec-application/ECDEV-6378-orchestrator-ux",
  );
  expect(worktreePath("D:/elsewhere/repo", "a", "win32")).toBe("C:/EnergyComponents/wt/work/repo/a");
  // a sibling folder that merely shares the prefix is not personal
  expect(worktreePath("C:/EnergyComponents/personalities/repo", "a", "win32")).toBe("C:/EnergyComponents/wt/work/repo/a");
});

test("win32 path: case-insensitive, backslashes and trailing separators", () => {
  expect(worktreePath("c:\\energycomponents\\PERSONAL\\fleet\\\\", "a", "win32")).toBe("C:/EnergyComponents/wt/personal/fleet/a");
  expect(worktreePath("C:/EnergyComponents/personal/fleet/", "a", "win32")).toBe("C:/EnergyComponents/wt/personal/fleet/a");
});

test("posix path lives under home", () => {
  expect(worktreePath("/home/me/src/fleet", "feat-x", "linux", "/home/me")).toBe("/home/me/wt/fleet/feat-x");
  expect(worktreePath("/Users/me/fleet/", "feat-x", "darwin", "/Users/me/")).toBe("/Users/me/wt/fleet/feat-x");
});

test("validateName accepts ticket slugs and rejects unsafe names", () => {
  expect(validateName("ECDEV-6378-orchestrator-ux")).toBeNull();
  for (const bad of ["", "  ", "a/b", "a\\b", "..", "a..b", "../x"]) expect(validateName(bad)).not.toBeNull();
});

test("mainRepoFromCommonDir strips .git", () => {
  expect(mainRepoFromCommonDir("C:/EnergyComponents/personal/fleet/.git")).toBe("C:/EnergyComponents/personal/fleet");
  expect(mainRepoFromCommonDir("/home/me/fleet/.git/")).toBe("/home/me/fleet");
});

const porcelain = [
  "worktree C:/r/fleet",
  "HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "branch refs/heads/main",
  "",
  "worktree C:/wt/fleet/feat-x",
  "HEAD bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "branch refs/heads/feat/x",
  "",
  "worktree C:/wt/fleet/d",
  "HEAD cccccccccccccccccccccccccccccccccccccccc",
  "detached",
  "",
].join("\r\n");

test("parsePorcelain reads branch, detached and bare blocks", () => {
  expect(parsePorcelain(porcelain)).toEqual([
    { path: "C:/r/fleet", commit: "a".repeat(40), branch: "main" },
    { path: "C:/wt/fleet/feat-x", commit: "b".repeat(40), branch: "feat/x" },
    { path: "C:/wt/fleet/d", commit: "c".repeat(40), branch: "(detached)" },
  ]);
  expect(parsePorcelain("")).toEqual([]);
});

const list = parsePorcelain(porcelain);

test("findWorktree matches by absolute path (separator and case tolerant on win32)", () => {
  expect(findWorktree(list, "C:/wt/fleet/feat-x", "win32")).toEqual({ ok: true, wt: list[1]! });
  expect(findWorktree(list, "c:\\WT\\fleet\\feat-x\\", "win32")).toEqual({ ok: true, wt: list[1]! });
});

test("findWorktree matches by folder name and by branch name", () => {
  expect(findWorktree(list, "feat-x")).toEqual({ ok: true, wt: list[1]! });
  expect(findWorktree(list, "feat/x")).toEqual({ ok: true, wt: list[1]! });
  expect(findWorktree(list, "d")).toEqual({ ok: true, wt: list[2]! });
});

test("findWorktree rejects missing, empty and ambiguous queries", () => {
  expect(findWorktree(list, "nope")).toMatchObject({ ok: false, error: expect.stringContaining("no worktree matches") });
  expect(findWorktree(list, "  ")).toMatchObject({ ok: false });
  const dup = [...list, { path: "C:/wt/other/feat-x", branch: "other", commit: "" }];
  expect(findWorktree(dup, "feat-x")).toMatchObject({ ok: false, error: expect.stringContaining("ambiguous") });
});

test("findWorktree refuses the main worktree by path, folder or branch", () => {
  for (const q of ["C:/r/fleet", "fleet", "main"]) {
    expect(findWorktree(list, q, "win32")).toMatchObject({ ok: false, error: expect.stringContaining("main worktree") });
  }
});

test("samePath ignores separators and trailing slash; case only on win32", () => {
  expect(samePath("C:\\a\\b\\", "C:/a/b", "linux")).toBe(true);
  expect(samePath("C:/A/b", "c:/a/b", "linux")).toBe(false);
  expect(samePath("C:/A/b", "c:/a/b", "win32")).toBe(true);
});

test("parseArgs splits flags from positionals and flags unknown options", () => {
  const ok = parseArgs(["x", "--force", "--yes"], ["--force", "--yes", "--dry-run"]);
  expect([...ok.flags]).toEqual(["--force", "--yes"]);
  expect(ok.positional).toEqual(["x"]);
  expect(parseArgs(["--bogus"], ["--force"]).error).toBe("unknown option '--bogus'");
});

test("usage documents every command and the version is 1.1.0", () => {
  for (const c of ["new", "list", "rm", "prune", "--help", "--version"]) expect(USAGE).toContain(c);
  expect(VERSION).toBe("1.1.0");
});
