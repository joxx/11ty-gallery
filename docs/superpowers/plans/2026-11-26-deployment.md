# Deployment and README — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Note:** This plan was originally written in German and translated on 2026-12-02. Identifiers, messages and texts reflect the English codebase after that translation.

**Goal:** The gallery can be published in three documented ways (manually via `lftp`, automatically via GitHub Actions, via Netlify), and the README explains onboarding, deployment, repo visibility and `noindex`.

**Architecture:** A single shell script `scripts/deploy.sh` mirrors `_site` to the web space via `lftp` and reads its configuration from the environment (`deploy.env` locally, repo secrets in Actions). Actions and Netlify run the same build; Netlify only gets a `netlify.toml`. All new files are covered by `node --test` tests that check configuration, template and workflow against each other.

**Tech Stack:** Bash 3.2+ (macOS system version), `lftp` ≥ 4.9, Eleventy 3 (existing), `node --test` (existing), GitHub Actions, Netlify.

**Spec:** `docs/superpowers/specs/2026-11-26-deployment-design.md`

## Global Constraints

- Node ≥ 20; tests run with `npm test` = `node --test "test/**/*.test.js"` (new files are picked up automatically)
- `noindex` stays unchanged: `src/_includes/base.njk` and `src/robots.txt` and their tests in `test/build.test.js` are **not** touched
- No third-party tool besides `lftp`; in Actions only `actions/checkout`, `actions/setup-node`, `actions/cache`
- Credentials never in the repo, never in logs, never as a command-line argument
- `DEPLOY_DELETE` defaults to `0`; deleting only with an explicit `1`
- The repo is public; license ISC (as in `package.json`), copyright holder "Joachim Kliemann", year 2026
- Documentation and commit messages in English, commit style as before (`feat:`, `docs:`, `chore:`, `test:`)

## Review Focus

- **Password in plain text**: in `--print-config`, in error messages and in the Actions log. Expected: it appears nowhere, not even masked-truncated.
- **`mirror --delete` with a wrong `DEPLOY_PATH`**: deletes unrelated files on the web space. Expected: `--delete` only with `DEPLOY_DELETE=1`.
- **Configuration precedence**: in Actions the credentials are environment variables, locally they are in `deploy.env`. Expected: a set environment variable is not overridden by `deploy.env`.
- **Paths with spaces or umlauts** in `DEPLOY_PATH`/`DEPLOY_SOURCE`. Expected: quoted correctly, no word splitting.
- **Missing `lftp`**: Expected: a message with an installation hint, not a `command not found` out of nowhere.

---

### Task 1: Configuration template and protecting the credentials

**Files:**
- Create: `deploy.env.example`
- Modify: `.gitignore`
- Test: `test/deployment.test.js`

**Interfaces:**
- Produces: `deploy.env.example` with exactly these keys (in this order, comments with `#`): `DEPLOY_PROTOCOL`, `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_PASSWORD`, `DEPLOY_PATH`, `DEPLOY_SOURCE`, `DEPLOY_DELETE`, `DEPLOY_SSH_KEY`, `DEPLOY_ENV_FILE`

- [ ] **Step 1: Write the failing test**

```js
// test/deployment.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = new URL("..", import.meta.url).pathname;

export const keysFromTemplate = async () => {
  const text = await fs.readFile(`${root}deploy.env.example`, "utf8");
  return text
    .split("\n")
    .filter((line) => line.trim() && !line.trimStart().startsWith("#"))
    .map((line) => line.split("=")[0].trim());
};

test("deploy.env.example lists all ten settings", async () => {
  assert.deepEqual(await keysFromTemplate(), [
    "DEPLOY_PROTOCOL", "DEPLOY_HOST", "DEPLOY_PORT", "DEPLOY_USER",
    "DEPLOY_PASSWORD", "DEPLOY_PATH", "DEPLOY_SOURCE", "DEPLOY_DELETE",
    "DEPLOY_SSH_KEY", "DEPLOY_ENV_FILE",
  ]);
});

test("deploy.env is ignored, deploy.env.example is not", async () => {
  const ignored = await run("git", ["check-ignore", "--no-index", "-q", "deploy.env"])
    .then(() => true, () => false);
  const template = await run("git", ["check-ignore", "--no-index", "-q", "deploy.env.example"])
    .then(() => true, () => false);
  assert.equal(ignored, true);
  assert.equal(template, false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `ENOENT: deploy.env.example` and `assert.equal(ignored, true)` fails.

- [ ] **Step 3: Create `deploy.env.example` and the `.gitignore` entry**

Template with comment lines that explain each setting in one sentence (protocol `sftp|ftp|ftps`, empty port = 22 or 21, `DEPLOY_PATH` as the target folder on the server, `DEPLOY_SOURCE=_site`, `DEPLOY_DELETE=0` with a warning, empty `DEPLOY_SSH_KEY` = password, empty `DEPLOY_ENV_FILE` = `./deploy.env`). Values: `DEPLOY_PROTOCOL=sftp`, `DEPLOY_HOST=`, `DEPLOY_PORT=`, `DEPLOY_USER=`, `DEPLOY_PASSWORD=`, `DEPLOY_PATH=`, `DEPLOY_SOURCE=_site`, `DEPLOY_DELETE=0`, `DEPLOY_SSH_KEY=`, `DEPLOY_ENV_FILE=`.

Add to `.gitignore`:

```
# real credentials
deploy.env
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, 39 tests (37 old + 2 new).

- [ ] **Step 5: Commit**

```bash
git add deploy.env.example .gitignore test/deployment.test.js
git commit -m "feat: deploy configuration template and ignored deploy.env"
```

---

### Task 2: `scripts/deploy.sh`

**Files:**
- Create: `scripts/deploy.sh`
- Modify: `package.json` (scripts `deploy`, `deploy:dry`)
- Test: `test/deployment.test.js`

**Interfaces:**
- Consumes: keys from Task 1
- Produces: `scripts/deploy.sh [--dry-run] [--print-config] [--help]`, exit 0 on success, 1 on configuration errors, `lftp`'s exit code on transfer errors. `LFTP_BIN` overrides the program name (default `lftp`, for testing only). `npm run deploy`, `npm run deploy:dry`. `--print-config` prints the resolved configuration **and** the planned `lftp` command line without running it.

- [ ] **Step 1: Write the failing test**

```js
const script = `${root}scripts/deploy.sh`;

test("deploy.sh is executable and syntactically valid", async () => {
  const { mode } = await fs.stat(script);
  assert.notEqual(mode & 0o111, 0);
  await run("bash", ["-n", script]); // throws on syntax errors
});

test("deploy.sh reads no setting that is missing from the template", async () => {
  const text = await fs.readFile(script, "utf8");
  const used = [...new Set([...text.matchAll(/\$\{?(DEPLOY_[A-Z_]+)/g)].map((m) => m[1]))];
  assert.deepEqual(used.sort(), (await keysFromTemplate()).sort());
});

test("a missing required setting aborts with a clear message", async () => {
  const error = await run(script, [], {
    env: { PATH: process.env.PATH, DEPLOY_ENV_FILE: "/dev/null" },
  }).then(() => null, (e) => e);
  assert.notEqual(error, null);
  assert.match(error.stderr, /DEPLOY_HOST/);
  assert.match(error.stderr, /is missing/);
});

test("an unknown protocol is named", async () => {
  const error = await run(script, [], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null", DEPLOY_PROTOCOL: "gopher" },
  }).then(() => null, (e) => e);
  assert.match(error.stderr, /gopher/);
  assert.match(error.stderr, /sftp/);
});

test("environment variable beats deploy.env, password is never printed", async () => {
  const file = `${await fs.mkdtemp("/tmp/deploy-")}/env`;
  await fs.writeFile(file, "DEPLOY_HOST=from-file\nDEPLOY_PASSWORD=from-file\n");
  const { stdout } = await run(script, ["--print-config"], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: file, DEPLOY_HOST: "from-environment" },
  });
  assert.match(stdout, /from-environment/);
  assert.doesNotMatch(stdout, /from-file/);
  assert.match(stdout, /DEPLOY_PASSWORD=\*\*\*/);
  assert.doesNotMatch(stdout, /secret/);
});

test("a path with spaces stays one argument", async () => {
  const { stdout } = await run(script, ["--print-config"], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null", DEPLOY_PATH: "/htdocs/My Photos" },
  });
  assert.match(stdout, /DEPLOY_PATH="\/htdocs\/My Photos"/);
});

test("lftp is named when it is missing", async () => {
  const error = await run(script, [], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null", LFTP_BIN: "/does/not/exist/lftp" },
  }).then(() => null, (e) => e);
  assert.match(error.stderr, /lftp is missing/);
  assert.match(error.stderr, /brew install lftp/);
});

test("--dry-run deletes nothing and mentions the dry run", async () => {
  const without = await run(script, ["--print-config"], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null" },
  }).then((r) => r.stdout);
  assert.doesNotMatch(without, /--delete/);

  const withDelete = await run(script, ["--dry-run", "--print-config"], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null", DEPLOY_DELETE: "1" },
  }).then((r) => r.stdout);
  assert.match(withDelete, /Dry run/);
  assert.match(withDelete, /--dry-run/);
  assert.match(withDelete, /--delete/);
});
```

`requiredOnly()` is a helper in the test file: `{ PATH: process.env.PATH, DEPLOY_HOST: "example.test", DEPLOY_USER: "u", DEPLOY_PASSWORD: "secret", DEPLOY_PATH: "/htdocs/gallery" }`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `ENOENT: scripts/deploy.sh`.

- [ ] **Step 3: Implement `scripts/deploy.sh`**

`#!/usr/bin/env bash`, `set -u` (no `-e`, so our own error messages take effect), `IFS` unchanged. Structure:

```bash
REPO_ROOT=$(cd "$(dirname "$0")/.." && pwd)
ENV_FILE=${DEPLOY_ENV_FILE:-$REPO_ROOT/deploy.env}
DRY_RUN=0; CONFIG_ONLY=0
# parse --dry-run / --print-config / --help, anything unknown -> usage + exit 1

# load deploy.env without overriding variables that are already set:
while IFS='=' read -r key value; do
  case "$key" in ''|\#*) continue;; esac
  [ -n "${!key+x}" ] || export "$key=$value"
done < "$ENV_FILE"   # only if -f "$ENV_FILE"

# check required: DEPLOY_HOST, DEPLOY_USER, DEPLOY_PATH; DEPLOY_PASSWORD only
# if DEPLOY_SSH_KEY is empty. Message: "deploy.sh: DEPLOY_HOST is missing (deploy.env or environment)."
# check protocol: sftp|ftp|ftps, otherwise "unknown protocol: gopher (allowed: sftp, ftp, ftps)"
# resolve DEPLOY_SOURCE relative to REPO_ROOT, the directory must exist
# port: DEPLOY_PORT, or 22 for sftp, 21 otherwise
# --print-config: print every variable, DEPLOY_PASSWORD always as ***
#   format: DEPLOY_PATH="/htdocs/My Photos" (in quotes)
#   then the planned lftp command line, masked and for display only
# --print-config exits with 0 before any network access
```

Transfer (only without `--print-config`):

```bash
LFTP=${LFTP_BIN:-lftp}
command -v "$LFTP" >/dev/null || { echo "deploy.sh: lftp is missing. macOS: brew install lftp, Debian/Ubuntu: apt-get install lftp" >&2; exit 1; }

url="$DEPLOY_PROTOCOL://$DEPLOY_HOST:$PORT$DEPLOY_PATH"
note=""
[ "$DRY_RUN" = 1 ] && note=" (dry run)"
echo "deploy.sh: uploading $DEPLOY_SOURCE to $url$note"

opts=(--reverse --parallel=4 --verbose=1 --no-perms --exclude-glob=.DS_Store)
[ "${DEPLOY_DELETE:-0}" = "1" ] && opts+=(--delete)
[ "$DRY_RUN" = "1" ] && opts+=(--dry-run)

commands="set cmd:fail-exit yes; set net:max-retries 1;"
[ -n "${DEPLOY_SSH_KEY:-}" ] && commands+=" set sftp:connect-program \"ssh -a -x -i $DEPLOY_SSH_KEY\";"
commands+=" mirror ${opts[*]} \"$DEPLOY_SOURCE\" .; bye"

if [ -n "${DEPLOY_PASSWORD:-}" ]; then
  LFTP_PASSWORD="$DEPLOY_PASSWORD" "$LFTP" --env-password -u "$DEPLOY_USER" "$url" -e "$commands"
else
  "$LFTP" -u "$DEPLOY_USER" "$url" -e "$commands"   # key auth, lftp asks for no password
fi
```

`--print-config` prints the same values and `commands` (password masked) and exits before. No password on the `-e` command line, no password in `ps`, `--no-perms` because of shared hosting, `set cmd:fail-exit yes` drives the exit code.

`package.json`:

```json
"deploy": "scripts/deploy.sh",
"deploy:dry": "scripts/deploy.sh --dry-run"
```

- [ ] **Step 4: Run test to verify it passes**

Run: `chmod +x scripts/deploy.sh && npm test`
Expected: PASS, 47 tests.

- [ ] **Step 5: Commit**

```bash
git add scripts/deploy.sh package.json test/deployment.test.js
git commit -m "feat: deploy script for SFTP, FTP and FTPS"
```

---

### Task 3: Check the script against real `lftp`

**Files:** none new; corrections in `scripts/deploy.sh` if needed

**Interfaces:**
- Consumes: `scripts/deploy.sh` from Task 2

- [ ] **Step 1: Install `lftp`**

Run: `brew install lftp` (once, about 5 MB; alternative without installing: skip Task 3 and note in the final report that the real upload is unverified)

- [ ] **Step 2: Confirm the options**

Run: `lftp -c 'help mirror'`
Expected: the list contains `--parallel`, `--no-perms`, `--delete`, `--dry-run`, `--exclude-glob`. If an option is missing, adapt the script and test to the option that actually exists (if `--dry-run` is missing, implement the dry run via `lftp`'s equivalent of `mirror --dry-run`, or by printing the command line instead of running it).

- [ ] **Step 3: Dry run against a dead host**

Run: `DEPLOY_ENV_FILE=/dev/null DEPLOY_HOST=127.0.0.1 DEPLOY_PORT=1 DEPLOY_USER=u DEPLOY_PASSWORD=p DEPLOY_PATH=/x scripts/deploy.sh --dry-run`
Expected: connection error ("Connection refused" or similar), exit ≠ 0, **no** "unknown option", no `p` in the output.

- [ ] **Step 4: Commit (only if corrections were needed)**

```bash
git add scripts/deploy.sh test/deployment.test.js
git commit -m "fix: adapt deploy script to lftp options"
```

---

### Task 4: GitHub Actions workflow

**Files:**
- Create: `.github/workflows/deploy.yml`
- Test: `test/deployment.test.js`

**Interfaces:**
- Consumes: `scripts/deploy.sh`, `npm test`, `npm run build`, secrets `DEPLOY_PROTOCOL`, `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER`, `DEPLOY_PASSWORD`, `DEPLOY_PATH`, `DEPLOY_DELETE`, `DEPLOY_SSH_KEY`
- Produces: workflow "Deploy" on push to `main` and `workflow_dispatch`

- [ ] **Step 1: Write the failing test**

```js
test("workflow tests before deploying", async () => {
  const text = await fs.readFile(`${root}.github/workflows/deploy.yml`, "utf8");
  assert.ok(text.indexOf("npm test") < text.indexOf("scripts/deploy.sh"));
  assert.ok(text.indexOf("actions/cache") < text.indexOf("npm run build"));
  for (const name of ["DEPLOY_HOST", "DEPLOY_USER", "DEPLOY_PASSWORD", "DEPLOY_PATH"]) {
    assert.match(text, new RegExp(`secrets\\.${name}`));
  }
});

test("workflow uses no third-party actions", async () => {
  const text = await fs.readFile(`${root}.github/workflows/deploy.yml`, "utf8");
  const used = [...text.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1]);
  assert.ok(used.length > 0);
  for (const action of used) assert.match(action, /^actions\/(checkout|setup-node|cache)@v4$/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `ENOENT: .github/workflows/deploy.yml`.

- [ ] **Step 3: Create `.github/workflows/deploy.yml`**

Steps in this order: `checkout` → `setup-node` (`node-version: 22`, `cache: npm`) → `npm ci` → `npm test` → `actions/cache` (`path: .cache/eleventy-img`, `key: eleventy-img-${{ runner.os }}-${{ hashFiles('src/photos/**') }}`, `restore-keys: eleventy-img-${{ runner.os }}-`) → `npm run build` → `sudo apt-get update && sudo apt-get install -y lftp` → `./scripts/deploy.sh` with `env:` from the secrets. Plus `on: push: branches: [main]` and `workflow_dispatch`, `permissions: contents: read`, `concurrency: group: deploy, cancel-in-progress: false`. `DEPLOY_PORT`, `DEPLOY_SSH_KEY`, `DEPLOY_DELETE` optional via `${{ secrets.X }}` (empty is allowed).

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, 49 tests.

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/deploy.yml test/deployment.test.js
git commit -m "feat: GitHub Actions workflow for deploying"
```

---

### Task 5: Netlify configuration

**Files:**
- Create: `netlify.toml`
- Test: `test/deployment.test.js`

**Interfaces:**
- Produces: `netlify.toml` with `[build] command = "npm run build"`, `publish = "_site"`, `[build.environment] NODE_VERSION = "22"`

- [ ] **Step 1: Write the failing test**

```js
test("netlify.toml builds with npm run build and publishes _site", async () => {
  const text = await fs.readFile(`${root}netlify.toml`, "utf8");
  assert.match(text, /command\s*=\s*"npm run build"/);
  assert.match(text, /publish\s*=\s*"_site"/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `ENOENT: netlify.toml`.

- [ ] **Step 3: Create `netlify.toml`**

Only the three settings, plus a comment that the connection is made in the Netlify UI and `noindex` stays unchanged.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, 50 tests.

- [ ] **Step 5: Commit**

```bash
git add netlify.toml test/deployment.test.js
git commit -m "feat: Netlify configuration"
```

---

### Task 6: License

**Files:**
- Create: `LICENSE`
- Test: `test/deployment.test.js`

**Interfaces:**
- Produces: `LICENSE` with the ISC text, `Copyright (c) 2026 Joachim Kliemann`

- [ ] **Step 1: Write the failing test**

```js
test("LICENSE is ISC as in package.json", async () => {
  const pkg = JSON.parse(await fs.readFile(`${root}package.json`, "utf8"));
  const text = await fs.readFile(`${root}LICENSE`, "utf8");
  assert.equal(pkg.license, "ISC");
  assert.match(text, /ISC License/);
  assert.match(text, /Copyright \(c\) 2026 Joachim Kliemann/);
  assert.match(text, /THE SOFTWARE IS PROVIDED "AS IS"/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — `ENOENT: LICENSE`.

- [ ] **Step 3: Create `LICENSE`**

The ISC license text (standard wording), copyright holder Joachim Kliemann, year 2026.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, 51 tests.

- [ ] **Step 5: Commit**

```bash
git add LICENSE test/deployment.test.js
git commit -m "docs: ISC license"
```

---

### Task 7: Rewrite the README

**Files:**
- Modify: `README.md` (replace completely)
- Test: `test/deployment.test.js`

**Interfaces:**
- Consumes: file names and variables from Tasks 1–6

- [ ] **Step 1: Write the failing test**

```js
test("README explains all three options, both repo variants and noindex", async () => {
  const text = await fs.readFile(`${root}README.md`, "utf8");
  for (const required of [
    "deploy.env.example", "scripts/deploy.sh", "npm run deploy",
    ".github/workflows/deploy.yml", "netlify.toml",
    "Public or private", "private repo", "noindex", "LICENSE",
  ]) assert.ok(text.includes(required), `README does not mention ${required}`);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test`
Expected: FAIL — missing mentions (`deploy.env.example`, `Public or private`, `LICENSE`).

- [ ] **Step 3: Write the README**

Structure as in the design, chapters 1–9. Required content per chapter: what this is (one paragraph, public template, link to the repo); quick start (clone, `npm install`, `npm run serve`); creating an album (existing text, taken over unchanged); building locally; **Public or private** (photos in a public repo are public, including in the history; private repo = option 1, options 2 and 3 drop out); **Publishing** (decision table, then per option requirements, commands, where the credentials live, pitfalls — incl. the `DEPLOY_DELETE=1` warning and the `deploy.env` template); image metadata and GPS (existing text); **What `noindex` does and doesn't do**; tests, project structure, design documents, license.

- [ ] **Step 4: Run test to verify it passes**

Run: `npm test`
Expected: PASS, 52 tests.

- [ ] **Step 5: Commit**

```bash
git add README.md test/deployment.test.js
git commit -m "docs: README with quick start, repo visibility and three deployment options"
```

---

### Task 8: Wrap-up

**Files:**
- Modify: `docs/superpowers/specs/2026-11-26-deployment-design.md` (status)

- [ ] **Step 1: Set the design doc to "implemented"**

Change the status line, with the date below it.

- [ ] **Step 2: Full verification**

Run: `npm test && npm run build`
Expected: all tests PASS, `_site/` is created, `_site/robots.txt` starts with `User-agent: *` and `Disallow: /` (unchanged).

- [ ] **Step 3: Check that no credentials are in the repo**

Run: `git ls-files | grep -x "deploy.env"` (expected: no output) and `git log --all -p -S "DEPLOY_PASSWORD=" -- . ':!deploy.env.example' ':!test' | grep -c "DEPLOY_PASSWORD" || true` (expected: 0 hits outside the template and tests).

- [ ] **Step 4: Push**

```bash
git add docs/superpowers/specs/2026-11-26-deployment-design.md
git commit -m "docs: mark deployment and README design as implemented"
git push origin main
```

Expected: push succeeds; the "Deploy" workflow starts and fails as long as no repo secrets are set — that is expected and belongs in the final report (note: secrets cannot be created by a script, only in the GitHub UI or via `gh secret set`).
