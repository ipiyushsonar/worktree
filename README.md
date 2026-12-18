# @ipiyushsonar/worktree

Git worktree CLI: create, list, remove and prune worktrees at a predictable path.

## Install

The package is published to GitHub Packages. Installing needs a token with `read:packages`:

```sh
echo "//npm.pkg.github.com/:_authToken=<token>" >> ~/.npmrc
npm install -g @ipiyushsonar/worktree --registry=https://npm.pkg.github.com
```

Requires Node 18 or later.

## Commands

| Command | What it does |
|---|---|
| `worktree new <name>` | Create a worktree and branch `<name>` (an existing branch is reused). Prints only the path. |
| `worktree list [--json]` | List worktrees as PATH, BRANCH, COMMIT, or as JSON. |
| `worktree rm <name\|path\|branch> [--force] [--dry-run] [--yes]` | Remove a worktree, then delete its branch. |
| `worktree prune [--dry-run] [--yes]` | Remove stale worktree records. |
| `worktree --help` / `--version` | Usage and version. |

An unknown command or option prints to stderr and exits 2.

### rm

- The target is matched by absolute path, then folder name, then branch name. An ambiguous match is an error.
- The main worktree and the worktree you are standing in are refused.
- Runs `git worktree remove [--force] <path>`, then `git branch -d <branch>`. `--force` removes a dirty worktree and uses `git branch -D`.
- Without `--force`, a branch that is not fully merged is kept, and the command says so.
- `--dry-run` prints the git commands and runs nothing.
- Without `--yes` it asks `[y/N]` on a terminal. With no terminal it exits 2 with "refusing to run non-interactively without --yes".

### prune

Previews with `git worktree prune --dry-run --verbose` and prints "nothing to prune" when there is nothing. `--dry-run` stops after the preview; otherwise it confirms (same `--yes` rules as `rm`) and runs `git worktree prune --verbose`.

## Path convention

| Platform | Path |
|---|---|
| Windows | `C:/EnergyComponents/wt/<personal\|work>/<repo>/<name>` (`personal` when the repo is under `C:/EnergyComponents/personal/`) |
| Other | `~/wt/<repo>/<name>` |

The main repo is found with `git rev-parse --path-format=absolute --git-common-dir`, so the path is the same from the main checkout or from any worktree.

## Development

```sh
bun install
bun test
bun run typecheck
bun run build
node dist/worktree.js --version
```

## License

MIT
