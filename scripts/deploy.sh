#!/usr/bin/env bash
# Uploads the built folder to the web space via lftp.
# Configuration: deploy.env in the project folder (template: deploy.env.example)
# or environment variables. The environment takes precedence.
set -u

REPO_ROOT=$(cd "$(dirname "$0")/.." && pwd)
PROGRAM=${LFTP_BIN:-lftp}
DRY_RUN=0
CONFIG_ONLY=0

usage() {
  cat <<'USAGE'
Usage: scripts/deploy.sh [--dry-run] [--print-config]

  --dry-run       show what would be transferred; change nothing
  --print-config  show the resolved configuration and the planned lftp command
                  without transferring (the password stays masked)
  --help, -h      this help

Configuration comes from deploy.env in the project folder or from the
environment; variables that are already set are not overridden by the file.
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --print-config) CONFIG_ONLY=1 ;;
    --help|-h) usage; exit 0 ;;
    *) echo "deploy.sh: unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
  shift
done

ENV_FILE=${DEPLOY_ENV_FILE:-$REPO_ROOT/deploy.env}
if [ -f "$ENV_FILE" ]; then
  while IFS='=' read -r key value || [ -n "$key" ]; do
    case "$key" in ''|\#*) continue ;; esac
    if ! printenv "$key" >/dev/null 2>&1; then
      export "$key=$value"
    fi
  done < "$ENV_FILE"
fi

missing() {
  echo "deploy.sh: $1 is missing (deploy.env or environment)." >&2
  exit 1
}

[ -n "${DEPLOY_HOST:-}" ] || missing DEPLOY_HOST
[ -n "${DEPLOY_USER:-}" ] || missing DEPLOY_USER
[ -n "${DEPLOY_PATH:-}" ] || missing DEPLOY_PATH
if [ -z "${DEPLOY_PASSWORD:-}" ] && [ -z "${DEPLOY_SSH_KEY:-}" ]; then
  missing DEPLOY_PASSWORD
fi

PROTOCOL=${DEPLOY_PROTOCOL:-sftp}
case "$PROTOCOL" in
  sftp|ftp|ftps) ;;
  *)
    echo "deploy.sh: unknown protocol: $PROTOCOL (allowed: sftp, ftp, ftps)" >&2
    exit 1
    ;;
esac

SOURCE=${DEPLOY_SOURCE:-_site}
case "$SOURCE" in
  /*) ;;
  *) SOURCE="$REPO_ROOT/$SOURCE" ;;
esac

if [ -n "${DEPLOY_PORT:-}" ]; then
  PORT=$DEPLOY_PORT
elif [ "$PROTOCOL" = "sftp" ]; then
  PORT=22
else
  PORT=21
fi

# A target path without a leading slash would glue onto the host in the URL.
case "$DEPLOY_PATH" in
  /*|'') ;;
  *) DEPLOY_PATH="/$DEPLOY_PATH" ;;
esac

URL="$PROTOCOL://$DEPLOY_HOST:$PORT$DEPLOY_PATH"

OPTIONS=(--reverse --parallel=4 --verbose=1 --no-perms --exclude-glob=.DS_Store)
[ "${DEPLOY_DELETE:-0}" = "1" ] && OPTIONS+=(--delete)
[ "$DRY_RUN" = "1" ] && OPTIONS+=(--dry-run)

COMMANDS="set cmd:fail-exit yes; set net:max-retries 1;"
if [ -n "${DEPLOY_SSH_KEY:-}" ]; then
  COMMANDS+=" set sftp:connect-program \"ssh -a -x -i $DEPLOY_SSH_KEY\";"
fi
COMMANDS+=" mirror ${OPTIONS[*]} \"$SOURCE\" .; bye"

if [ "$CONFIG_ONLY" = "1" ]; then
  echo "DEPLOY_PROTOCOL=\"$PROTOCOL\""
  echo "DEPLOY_HOST=\"$DEPLOY_HOST\""
  echo "DEPLOY_PORT=\"$PORT\""
  echo "DEPLOY_USER=\"$DEPLOY_USER\""
  echo "DEPLOY_PASSWORD=***"
  echo "DEPLOY_PATH=\"$DEPLOY_PATH\""
  echo "DEPLOY_SOURCE=\"$SOURCE\""
  echo "DEPLOY_DELETE=\"${DEPLOY_DELETE:-0}\""
  if [ -n "${DEPLOY_SSH_KEY:-}" ]; then
    echo "DEPLOY_SSH_KEY=\"***\""
  else
    echo "DEPLOY_SSH_KEY=\"\""
  fi
  echo "DEPLOY_ENV_FILE=\"$ENV_FILE\""
  echo "DEPLOY_TIMEOUT=\"${DEPLOY_TIMEOUT:-600}\""
  if [ "$DRY_RUN" = "1" ]; then
    echo "Dry run: yes"
  else
    echo "Dry run: no"
  fi
  echo "Command: $PROGRAM -u $DEPLOY_USER $URL -e \"$COMMANDS\""
  exit 0
fi

if [ ! -d "$SOURCE" ]; then
  echo "deploy.sh: source $SOURCE is missing. Build first: npm run build" >&2
  exit 1
fi

if ! command -v "$PROGRAM" >/dev/null 2>&1; then
  echo "deploy.sh: lftp is missing. macOS: brew install lftp, Debian/Ubuntu: apt-get install lftp" >&2
  exit 1
fi

TIME_LIMIT=${DEPLOY_TIMEOUT:-600}
case "$TIME_LIMIT" in
  ''|*[!0-9]*)
    echo "deploy.sh: DEPLOY_TIMEOUT must be a number of seconds, got: $TIME_LIMIT" >&2
    exit 1
    ;;
esac
NOTE=""
[ "$DRY_RUN" = "1" ] && NOTE=" (dry run)"
echo "deploy.sh: uploading $SOURCE to $URL$NOTE"

if [ -n "${DEPLOY_PASSWORD:-}" ]; then
  LFTP_PASSWORD="$DEPLOY_PASSWORD" "$PROGRAM" --env-password -u "$DEPLOY_USER" "$URL" -e "$COMMANDS" &
else
  "$PROGRAM" -u "$DEPLOY_USER" "$URL" -e "$COMMANDS" &
fi
LFTP_PID=$!

# lftp retries a failed connection forever and then hangs in Job::WaitDone;
# without a time limit the call would never return.
TICKS=0
TIMED_OUT=0
while kill -0 "$LFTP_PID" 2>/dev/null; do
  sleep 0.5
  TICKS=$((TICKS + 1))
  if [ "$TICKS" -ge $((TIME_LIMIT * 2)) ]; then
    TIMED_OUT=1
    kill -TERM "$LFTP_PID" 2>/dev/null
    sleep 2
    kill -KILL "$LFTP_PID" 2>/dev/null
    break
  fi
done
wait "$LFTP_PID" 2>/dev/null
STATUS=$?

if [ "$TIMED_OUT" = "1" ]; then
  echo "deploy.sh: timed out after ${TIME_LIMIT}s — check server, port and credentials (DEPLOY_TIMEOUT raises the limit)" >&2
  exit 1
fi
exit "$STATUS"
