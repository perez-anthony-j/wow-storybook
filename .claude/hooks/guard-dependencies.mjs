import { readFileSync } from "node:fs";
import { basename } from "node:path";

const PROTECTED_FILES = new Set([
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  ".npmrc",
  ".pnpmfile.cjs",
  "guard-dependencies.mjs",
]);
const PROTECTED_SETTINGS = /(^|\/)\.claude\/settings(\.local)?\.json$/;

const ALWAYS_DENIED = new Set([
  "npx",
  "pnpx",
  "bunx",
  "uvx",
  "pipx",
  "corepack",
  "node-gyp",
  "node-gyp-build",
]);

const DENIED_SUBCOMMANDS = new Map([
  [
    "pnpm",
    [
      "add", "update", "up", "upgrade", "remove", "rm", "uninstall", "un",
      "dlx", "create", "import", "link", "ln", "rebuild", "rb",
      "approve-builds", "patch", "patch-commit", "config", "self-update",
      "setup", "env",
    ],
  ],
  [
    "npm",
    [
      "install", "i", "ci", "add", "update", "up", "upgrade", "exec", "x",
      "init", "create", "link", "rebuild", "uninstall", "remove", "rm",
      "config", "set",
    ],
  ],
  ["yarn", ["add", "install", "dlx", "create", "up", "upgrade", "link"]],
  ["bun", ["add", "install", "i", "x", "create", "update", "link"]],
  ["pip", ["install"]],
  ["pip3", ["install"]],
  ["uv", ["add", "pip", "tool", "run", "sync"]],
  ["cargo", ["install"]],
  ["go", ["install"]],
  ["gem", ["install"]],
  ["brew", ["install"]],
  ["apt", ["install"]],
  ["apt-get", ["install"]],
  ["playwright", ["install", "install-deps"]],
]);

const DENIED_PNPM_FLAGS = /^(--config\.|--no-frozen-lockfile|--allow-build|--dangerously-allow-all-builds|--ignore-workspace)/;
const WRITING_COMMANDS = new Set(["sed", "tee", "mv", "cp", "rm", "truncate", "dd", "perl", "ln"]);

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `${reason} Dependency changes in this repository need the owner's approval; stop and ask them.`,
      },
    }),
  );
  process.exit(0);
}

function isProtectedPath(path) {
  return PROTECTED_FILES.has(basename(path)) || PROTECTED_SETTINGS.test(path);
}

function checkSegment(segment) {
  const tokens = segment
    .split(/\s+/)
    .map((token) => basename(token.replace(/["'`()]/g, "")))
    .filter((token) => token !== "");

  for (const token of tokens) {
    if (ALWAYS_DENIED.has(token)) {
      deny(`"${token}" downloads or builds third-party code.`);
    }
  }

  for (const [manager, subcommands] of DENIED_SUBCOMMANDS) {
    if (!tokens.includes(manager)) {
      continue;
    }
    const subcommand = subcommands.find((name) => tokens.includes(name));
    if (subcommand !== undefined) {
      deny(`"${manager} ${subcommand}" changes installed packages or package-manager settings.`);
    }
  }

  if (tokens.includes("yarn") && tokens.length === 1) {
    deny('"yarn" with no arguments installs packages.');
  }

  if (tokens.includes("pnpm")) {
    const flag = tokens.find((token) => DENIED_PNPM_FLAGS.test(token));
    if (flag !== undefined) {
      deny(`"pnpm ${flag}" overrides a package-manager safeguard.`);
    }
    const installs = tokens.includes("install") || tokens.includes("i");
    if (installs && !tokens.includes("--frozen-lockfile")) {
      deny('"pnpm install" is allowed only with --frozen-lockfile.');
    }
  }

  const protectedToken = segment
    .split(/[\s=<>]+/)
    .map((token) => token.replace(/["'`()]/g, ""))
    .find((token) => token !== "" && isProtectedPath(token));
  if (protectedToken !== undefined) {
    const writes = segment.includes(">") || tokens.some((token) => WRITING_COMMANDS.has(token));
    if (writes) {
      deny(`This command writes to ${basename(protectedToken)}.`);
    }
  }
}

const input = JSON.parse(readFileSync(0, "utf8"));
const toolInput = input.tool_input ?? {};

if (input.tool_name === "Bash") {
  for (const segment of String(toolInput.command ?? "").split(/&&|\|\||[;|\n]/)) {
    checkSegment(segment);
  }
} else {
  const path = String(toolInput.file_path ?? toolInput.notebook_path ?? "");
  if (isProtectedPath(path)) {
    deny(`${basename(path)} is protected.`);
  }
}
