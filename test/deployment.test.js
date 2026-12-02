import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const root = new URL("..", import.meta.url).pathname;

async function keysFromTemplate() {
  const text = await fs.readFile(`${root}deploy.env.example`, "utf8");
  return text
    .split("\n")
    .filter((line) => line.trim() && !line.trimStart().startsWith("#"))
    .map((line) => line.split("=")[0].trim());
}

async function isIgnored(file) {
  return run("git", ["check-ignore", "--no-index", "-q", file], { cwd: root }).then(
    () => true,
    () => false,
  );
}

test("deploy.env.example lists all eleven settings", async () => {
  assert.deepEqual(await keysFromTemplate(), [
    "DEPLOY_PROTOCOL",
    "DEPLOY_HOST",
    "DEPLOY_PORT",
    "DEPLOY_USER",
    "DEPLOY_PASSWORD",
    "DEPLOY_PATH",
    "DEPLOY_SOURCE",
    "DEPLOY_DELETE",
    "DEPLOY_SSH_KEY",
    "DEPLOY_ENV_FILE",
    "DEPLOY_TIMEOUT",
  ]);
});

test("deploy.env is ignored, deploy.env.example is not", async () => {
  assert.equal(await isIgnored("deploy.env"), true);
  assert.equal(await isIgnored("deploy.env.example"), false);
});

const script = `${root}scripts/deploy.sh`;

function requiredOnly() {
  return {
    PATH: process.env.PATH,
    DEPLOY_HOST: "example.test",
    DEPLOY_USER: "u",
    DEPLOY_PASSWORD: "secret",
    DEPLOY_PATH: "/htdocs/gallery",
    DEPLOY_SOURCE: "test/fixtures/site",
  };
}

async function failure(args, env) {
  return run(script, args, { env }).then(
    () => null,
    (error) => error,
  );
}

test("deploy.sh is executable and syntactically valid", async () => {
  const { mode } = await fs.stat(script);
  assert.notEqual(mode & 0o111, 0);
  await run("bash", ["-n", script]);
});

test("deploy.sh reads no setting that is missing from the template", async () => {
  const text = await fs.readFile(script, "utf8");
  const used = [...new Set([...text.matchAll(/\$\{?(DEPLOY_[A-Z_]+)/g)].map((m) => m[1]))];
  assert.deepEqual(used.sort(), (await keysFromTemplate()).sort());
});

test("a missing required setting aborts with a clear message", async () => {
  const error = await failure([], { PATH: process.env.PATH, DEPLOY_ENV_FILE: "/dev/null" });
  assert.notEqual(error, null);
  assert.match(error.stderr, /DEPLOY_HOST/);
  assert.match(error.stderr, /is missing/);
});

test("an unknown protocol is named", async () => {
  const error = await failure([], {
    ...requiredOnly(),
    DEPLOY_ENV_FILE: "/dev/null",
    DEPLOY_PROTOCOL: "gopher",
  });
  assert.match(error.stderr, /gopher/);
  assert.match(error.stderr, /sftp/);
});

test("environment variable beats deploy.env, password is never printed", async () => {
  const dir = await fs.mkdtemp(`${os.tmpdir()}/deploy-`);
  const file = `${dir}/env`;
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
  const error = await failure([], {
    ...requiredOnly(),
    DEPLOY_ENV_FILE: "/dev/null",
    LFTP_BIN: "/does/not/exist/lftp",
  });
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

async function fakeLftp(body) {
  const dir = await fs.mkdtemp(`${os.tmpdir()}/lftp-`);
  const file = `${dir}/lftp`;
  await fs.writeFile(file, `#!/bin/bash\n${body}\n`);
  await fs.chmod(file, 0o755);
  return file;
}

test("aborts when lftp does not respond", async () => {
  const lftp = await fakeLftp("exec sleep 30");
  const started = Date.now();
  const error = await failure([], {
    ...requiredOnly(),
    DEPLOY_ENV_FILE: "/dev/null",
    LFTP_BIN: lftp,
    DEPLOY_TIMEOUT: "1",
  });
  assert.match(error.stderr, /timed out/);
  assert.ok(Date.now() - started < 15000, "watchdog did not abort");
});

test("passes on the exit code of lftp", async () => {
  const lftp = await fakeLftp("exit 4");
  const error = await failure([], {
    ...requiredOnly(),
    DEPLOY_ENV_FILE: "/dev/null",
    LFTP_BIN: lftp,
  });
  assert.equal(error.code, 4);
});

test("workflow tests before deploying and caches the images", async () => {
  const text = await fs.readFile(`${root}.github/workflows/deploy.yml`, "utf8");
  assert.ok(text.indexOf("npm test") < text.indexOf("scripts/deploy.sh"));
  assert.ok(text.indexOf("actions/cache") < text.indexOf("npm run build"));
  for (const name of ["DEPLOY_HOST", "DEPLOY_USER", "DEPLOY_PASSWORD", "DEPLOY_PATH"]) {
    assert.match(text, new RegExp(`secrets\\.${name}`));
  }
});

test("workflow only runs when started manually", async () => {
  const text = await fs.readFile(`${root}.github/workflows/deploy.yml`, "utf8");
  const triggers = text.split(/^on:\n/m)[1].split(/^\S/m)[0];
  assert.match(triggers, /workflow_dispatch/);
  assert.doesNotMatch(triggers, /^\s+push:/m);
});

test("workflow uses no third-party actions", async () => {
  const text = await fs.readFile(`${root}.github/workflows/deploy.yml`, "utf8");
  const used = [...text.matchAll(/uses:\s*(\S+)/g)].map((match) => match[1]);
  assert.ok(used.length > 0);
  for (const action of used) {
    assert.match(action, /^actions\/(checkout|setup-node|cache)@v4$/);
  }
});

test("netlify.toml builds with npm run build and publishes _site", async () => {
  const text = await fs.readFile(`${root}netlify.toml`, "utf8");
  assert.match(text, /command\s*=\s*"npm run build"/);
  assert.match(text, /publish\s*=\s*"_site"/);
});

test("LICENSE is ISC as in package.json", async () => {
  const pkg = JSON.parse(await fs.readFile(`${root}package.json`, "utf8"));
  const text = await fs.readFile(`${root}LICENSE`, "utf8");
  assert.equal(pkg.license, "ISC");
  assert.match(text, /ISC License/);
  assert.match(text, /Copyright \(c\) 2026 Joachim Kliemann/);
  assert.match(text, /THE SOFTWARE IS PROVIDED "AS IS"/);
});

test("README explains all three options, both repo variants and noindex", async () => {
  const text = await fs.readFile(`${root}README.md`, "utf8");
  for (const required of [
    "deploy.env.example",
    "scripts/deploy.sh",
    "npm run deploy",
    ".github/workflows/deploy.yml",
    "netlify.toml",
    "Public or private",
    "private repo",
    "noindex",
    "LICENSE",
  ]) {
    assert.ok(text.includes(required), `README does not mention ${required}`);
  }
});

test("deploy.env without a trailing newline is read completely", async () => {
  const dir = await fs.mkdtemp(`${os.tmpdir()}/deploy-`);
  const file = `${dir}/env`;
  await fs.writeFile(
    file,
    "DEPLOY_HOST=no-newline\nDEPLOY_USER=u\nDEPLOY_PASSWORD=p\nDEPLOY_PATH=/x",
  );
  const { stdout } = await run(script, ["--print-config"], {
    env: { PATH: process.env.PATH, DEPLOY_ENV_FILE: file },
  });
  assert.match(stdout, /DEPLOY_HOST="no-newline"/);
  assert.match(stdout, /DEPLOY_PATH="\/x"/);
});

test("DEPLOY_PATH without a leading slash gets one", async () => {
  const { stdout } = await run(script, ["--print-config"], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null", DEPLOY_PATH: "htdocs/gallery" },
  });
  assert.match(stdout, /DEPLOY_PATH="\/htdocs\/gallery"/);
  assert.match(stdout, /sftp:\/\/example\.test:22\/htdocs\/gallery/);
});

test("--print-config works without a built folder", async () => {
  const { stdout } = await run(script, ["--print-config"], {
    env: { ...requiredOnly(), DEPLOY_ENV_FILE: "/dev/null", DEPLOY_SOURCE: "/does/not/exist" },
  });
  assert.match(stdout, /DEPLOY_SOURCE="\/does\/not\/exist"/);

  const error = await failure([], {
    ...requiredOnly(),
    DEPLOY_ENV_FILE: "/dev/null",
    DEPLOY_SOURCE: "/does/not/exist",
  });
  assert.match(error.stderr, /source \/does\/not\/exist is missing/);
});
