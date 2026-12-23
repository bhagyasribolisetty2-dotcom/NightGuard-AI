#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
umask 077

# Load the exact configuration saved by the website. Never use silent defaults.
CONFIG_FILE="$ROOT/.omega/nightguard/dashboard-config.json"

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "[SAFETY] Website configuration not found. Configure the repository first."
  exit 2
fi

CONFIG_VALUES="$(node - "$CONFIG_FILE" <<'NODE'
const fs = require("node:fs");
const config = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

if (
  typeof config.repository !== "string" ||
  !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(config.repository) ||
  typeof config.branch !== "string" ||
  typeof config.projectFolder !== "string" ||
  typeof config.analysisEnabled !== "boolean" ||
  typeof config.repairEnabled !== "boolean" ||
  config.publishingEnabled !== false
) {
  throw new Error("Invalid or incomplete dashboard configuration.");
}

const folder = config.projectFolder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
const parts = folder.split("/");

if (
  !folder ||
  parts.some(part => !part || part === "." || part === ".." || part.startsWith("."))
) {
  throw new Error("Unsafe project folder in dashboard configuration.");
}

process.stdout.write([
  config.repository,
  config.branch,
  folder,
  String(config.analysisEnabled),
  String(config.repairEnabled)
].join("\n"));
NODE
)" || {
  echo "[SAFETY] Could not read a valid website configuration. Stopping."
  exit 2
}

mapfile -t CONFIG_VALUES <<< "$CONFIG_VALUES"

if (( ${#CONFIG_VALUES[@]} != 5 )); then
  echo "[SAFETY] Configuration is incomplete. Stopping."
  exit 2
fi

NIGHTGUARD_GITHUB_REPO="${CONFIG_VALUES[0]}"
NIGHTGUARD_TARGET_BRANCH="${CONFIG_VALUES[1]}"
NIGHTGUARD_PROJECT_FOLDER="${CONFIG_VALUES[2]}"
NIGHTGUARD_ANALYSIS_ENABLED="${CONFIG_VALUES[3]}"
NIGHTGUARD_REPAIR_ENABLED="${CONFIG_VALUES[4]}"

if [[ "$NIGHTGUARD_ANALYSIS_ENABLED" != "true" ]]; then
  echo "[SAFETY] Repository analysis is disabled in website configuration."
  exit 2
fi

if ! git check-ref-format --branch "$NIGHTGUARD_TARGET_BRANCH" >/dev/null 2>&1; then
  echo "[SAFETY] Invalid configured target branch."
  exit 2
fi


DURATION="${NIGHTGUARD_SCHEDULER_DURATION_SECONDS:-21600}"
INTERVAL="${NIGHTGUARD_SCHEDULER_INTERVAL_SECONDS:-300}"

if [[ ! "$DURATION" =~ ^[0-9]+$ ]] ||
   [[ ! "$INTERVAL" =~ ^[0-9]+$ ]] ||
   (( DURATION < 1 || INTERVAL < 1 )); then
  echo "[ERROR] Duration and interval must be positive integers."
  exit 2
fi

for key in SONAR_TOKEN SONAR_PROJECT_KEY SONAR_ORGANIZATION \
           SONAR_HOST_URL NIGHTGUARD_GITHUB_REPO; do
  if [[ -z "${!key:-}" ]]; then
    echo "[ERROR] Required environment variable is missing: $key"
    exit 2
  fi
done

mkdir -p .omega/locks reports/nightshift-sessions
chmod 700 .omega/locks reports/nightshift-sessions

exec 8>.omega/locks/scheduler.lock
if ! flock -n 8; then
  echo "[SAFETY] Another NightGuard Scheduler is already running."
  exit 75
fi

SESSION_ID="$(date -u +%Y%m%dT%H%M%SZ)"
SESSION_DIR="reports/nightshift-sessions/$SESSION_ID"
CYCLE_DIR="$SESSION_DIR/cycles"
WORKTREE_ROOT="$HOME/NightGuard-Worktrees/nightshift-$SESSION_ID"
CYCLES_JSONL="$SESSION_DIR/cycles.jsonl"

mkdir -p "$CYCLE_DIR" "$WORKTREE_ROOT"
chmod 700 "$SESSION_DIR" "$CYCLE_DIR" "$WORKTREE_ROOT"
touch "$CYCLES_JSONL"
chmod 600 "$CYCLES_JSONL"

STOP_REQUESTED=0
CYCLE_INDEX=0
SKIPPED_SLOTS=0
START_EPOCH="$(date +%s)"
DEADLINE=$((START_EPOCH + DURATION))
NEXT_START="$START_EPOCH"

echo "=========================================="
echo "       NIGHTGUARD AI NIGHT SCHEDULER"
echo "=========================================="
echo "[SESSION] $SESSION_ID"
echo "[CONFIG] Duration: ${DURATION}s"
echo "[CONFIG] Interval: ${INTERVAL}s"
echo "[CONFIG] Publishing: DISABLED"
echo "[CONFIG] Workflow: EXTENDED"
echo "[EVIDENCE] $SESSION_DIR"

request_stop() {
  STOP_REQUESTED=1
  echo "[SAFETY] Stop requested. Current cycle will finish."
}

trap request_stop INT TERM

append_cycle() {
  CYCLE_INDEX="$1" \
  CYCLE_STATUS="$2" \
  CYCLE_EXIT_CODE="$3" \
  CYCLE_START="$4" \
  CYCLE_END="$5" \
  CYCLE_BRANCH="$6" \
  CYCLE_WORKSPACE="$7" \
  CYCLE_RUN_ID="$8" \
  CYCLE_REPORT="$9" \
  CYCLE_LOG="${10}" \
  CYCLE_DISPOSITION="${11}" \
  node - "$CYCLES_JSONL" <<'NODE'
const fs = require("node:fs");

const record = {
  cycle: Number(process.env.CYCLE_INDEX),
  status: process.env.CYCLE_STATUS,
  exitCode: Number(process.env.CYCLE_EXIT_CODE),
  startedAt: process.env.CYCLE_START,
  endedAt: process.env.CYCLE_END,
  branch: process.env.CYCLE_BRANCH,
  workspace: process.env.CYCLE_WORKSPACE,
  runId: process.env.CYCLE_RUN_ID || null,
  report: process.env.CYCLE_REPORT || null,
  log: process.env.CYCLE_LOG,
  disposition: process.env.CYCLE_DISPOSITION
};

fs.appendFileSync(process.argv[2], JSON.stringify(record) + "\n", {
  mode: 0o600
});
NODE
}

write_summary() {
  node --input-type=module - "$CYCLES_JSONL" \
    "$SESSION_DIR/summary.json" \
    "$SESSION_DIR/summary.md" \
    "$SESSION_ID" <<'NODE'
import fs from "node:fs";

const [jsonl, jsonPath, mdPath, session] = process.argv.slice(2);

const cycles = fs.readFileSync(jsonl, "utf8")
  .split("\n")
  .filter(Boolean)
  .map(line => JSON.parse(line));

const summary = {
  sessionId: session,
  generatedAt: new Date().toISOString(),
  totalCycles: cycles.length,
  succeeded: cycles.filter(c => c.status === "succeeded").length,
  failed: cycles.filter(c => c.status === "failed").length,
  cycles
};

fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2), {
  mode: 0o600
});

const lines = [
  "# NightGuard AI — Night Shift Report",
  "",
  `- Session: ${session}`,
  `- Generated: ${summary.generatedAt}`,
  `- Total cycles: ${summary.totalCycles}`,
  `- Succeeded: ${summary.succeeded}`,
  `- Failed: ${summary.failed}`,
  "",
  "## Cycle evidence",
  ""
];

for (const c of cycles) {
  lines.push(
    `### Cycle ${c.cycle}`,
    `- Status: ${c.status}`,
    `- Exit code: ${c.exitCode}`,
    `- Started: ${c.startedAt}`,
    `- Ended: ${c.endedAt}`,
    `- Branch: ${c.branch}`,
    `- Run ID: ${c.runId ?? "not captured"}`,
    `- Report: ${c.report ?? "not found"}`,
    `- Log: ${c.log}`,
    `- Workspace: ${c.workspace}`,
    `- Disposition: ${c.disposition}`,
    ""
  );
}

fs.writeFileSync(mdPath, lines.join("\n"), { mode: 0o600 });
NODE
}

trap 'write_summary || true' EXIT

while (( NEXT_START < DEADLINE )); do
  if (( STOP_REQUESTED )); then
    break
  fi

  NOW="$(date +%s)"
  if (( NOW < NEXT_START )); then
    sleep "$((NEXT_START - NOW))" || true
  fi

  if (( STOP_REQUESTED )); then
    break
  fi

  NOW="$(date +%s)"
  if (( NOW >= DEADLINE )); then
    break
  fi

  CYCLE_INDEX=$((CYCLE_INDEX + 1))
  CYCLE_START="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  CYCLE_TAG="${SESSION_ID}-${CYCLE_INDEX}"
  BRANCH="repair/nightshift-${CYCLE_TAG}"
  WORKSPACE="$WORKTREE_ROOT/cycle-${CYCLE_INDEX}"
  LOG="$CYCLE_DIR/cycle-${CYCLE_INDEX}.log"
  touch "$LOG"
  chmod 600 "$LOG"

  echo ""
  echo "------------------------------------------"
  echo "[CYCLE $CYCLE_INDEX] Starting $CYCLE_START"
  echo "[CYCLE $CYCLE_INDEX] Branch: $BRANCH"
  echo "------------------------------------------"

  RUN_ID=""
  REPORT=""
  EXIT_CODE=1
  STATUS="failed"
  DISPOSITION="preserved"

    # Always create the repair workspace from the selected GitHub repository.
  TARGET_REPO_ROOT="$WORKTREE_ROOT/target-repository"
  TARGET_BRANCH="$NIGHTGUARD_TARGET_BRANCH"

  if ! git check-ref-format --branch "$TARGET_BRANCH" >/dev/null 2>&1; then
    echo "[ERROR] Invalid target branch: $TARGET_BRANCH"
    exit 2
  fi

  REPORTED_REPO="$(gh repo view "$NIGHTGUARD_GITHUB_REPO" \
    --json nameWithOwner --jq '.nameWithOwner')" || {
      echo "[ERROR] Could not verify the selected GitHub repository."
      exit 1
    }

  if [[ "${REPORTED_REPO,,}" != "${NIGHTGUARD_GITHUB_REPO,,}" ]]; then
    echo "[SAFETY] GitHub repository identity mismatch. Stopping."
    exit 1
  fi

  if [[ ! -d "$TARGET_REPO_ROOT/.git" ]]; then
    if [[ -e "$TARGET_REPO_ROOT" ]]; then
      echo "[SAFETY] Target clone path already exists but is not a Git repository."
      exit 1
    fi

    if ! gh repo clone "$NIGHTGUARD_GITHUB_REPO" "$TARGET_REPO_ROOT"; then
      echo "[ERROR] Could not clone selected repository."
      exit 1
    fi
  fi

  ACTUAL_REPO="$(git -C "$TARGET_REPO_ROOT" remote get-url origin)"

  if [[ "$ACTUAL_REPO" != "https://github.com/$NIGHTGUARD_GITHUB_REPO.git" &&
        "$ACTUAL_REPO" != "https://github.com/$NIGHTGUARD_GITHUB_REPO" &&
        "$ACTUAL_REPO" != "git@github.com:$NIGHTGUARD_GITHUB_REPO.git" &&
        "$ACTUAL_REPO" != "git@github.com:$NIGHTGUARD_GITHUB_REPO" ]]; then
    echo "[SAFETY] Target clone origin does not match selected repository."
    exit 1
  fi

  if ! git -C "$TARGET_REPO_ROOT" fetch origin \
    "refs/heads/$TARGET_BRANCH:refs/remotes/origin/$TARGET_BRANCH"; then
    echo "[ERROR] Could not fetch selected target branch."
    exit 1
  fi

  if [[ -e "$WORKSPACE" ]]; then
    echo "[SAFETY] Workspace already exists. Refusing to overwrite it."
    exit 1
  fi

  if ! git -C "$TARGET_REPO_ROOT" worktree add \
    -b "$BRANCH" \
    "$WORKSPACE" \
    "origin/$TARGET_BRANCH"; then
    echo "[ERROR] Could not create target repository worktree."
    exit 1
  fi

  set +e
  env \
    NIGHTGUARD_REPAIR_WORKSPACE="$WORKSPACE" \
      NIGHTGUARD_PROJECT_FOLDER="$NIGHTGUARD_PROJECT_FOLDER" \
    NIGHTGUARD_TARGET_BRANCH="$TARGET_BRANCH" \
    NIGHTGUARD_EXTENDED_WORKFLOW="1" \
    NIGHTGUARD_ENABLE_PUBLISH="0" \
    NIGHTGUARD_ANALYSIS_ENABLED="$NIGHTGUARD_ANALYSIS_ENABLED" \
    NIGHTGUARD_REPAIR_ENABLED="$NIGHTGUARD_REPAIR_ENABLED" \
    NIGHTGUARD_GITHUB_REPO="$NIGHTGUARD_GITHUB_REPO" \
    bash scripts/nightshift.sh 2>&1 | tee "$LOG"

  EXIT_CODE="${PIPESTATUS[0]}"
  set -e

  RUN_ID="$(grep -Eo 'nightguard-[a-f0-9-]{36}' "$LOG" | head -1 || true)"

  if [[ -n "$RUN_ID" && -f "reports/$RUN_ID.json" ]]; then
    REPORT="reports/$RUN_ID.json"
  fi

  if (( EXIT_CODE == 0 )); then
    STATUS="succeeded"
  fi

    if [[ "$STATUS" == "succeeded" ]]; then
    DISPOSITION="preserved-after-success"
  else
    DISPOSITION="preserved-for-investigation"
  fi

  CYCLE_END="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

  append_cycle \
    "$CYCLE_INDEX" "$STATUS" "$EXIT_CODE" \
    "$CYCLE_START" "$CYCLE_END" "$BRANCH" \
    "$WORKSPACE" "$RUN_ID" "$REPORT" "$LOG" "$DISPOSITION"

  write_summary

  echo "[CYCLE $CYCLE_INDEX] Status: $STATUS"
  echo "[CYCLE $CYCLE_INDEX] Exit code: $EXIT_CODE"
  echo "[CYCLE $CYCLE_INDEX] Evidence: $LOG"

  NEXT_START=$((NEXT_START + INTERVAL))
  NOW="$(date +%s)"

  while (( NEXT_START <= NOW && NEXT_START < DEADLINE )); do
    NEXT_START=$((NEXT_START + INTERVAL))
    SKIPPED_SLOTS=$((SKIPPED_SLOTS + 1))
  done

  if (( EXIT_CODE != 0 )); then
    echo "[WARNING] Cycle failed. Evidence preserved; scheduler continues."
  fi
done

echo ""
echo "[SCHEDULER] Session finished or stopped."
echo "[SCHEDULER] Cycles recorded: $CYCLE_INDEX"
echo "[SCHEDULER] Missed schedule slots: $SKIPPED_SLOTS"
echo "[SCHEDULER] Reports: $SESSION_DIR"
