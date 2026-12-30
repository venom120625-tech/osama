#!/usr/bin/env bash
# =============================================================================
#  NDMA Jobs Portal - apply code/settings changes on this server
#
#  Run from the install folder (where docker-compose.yml and .env are):
#      ./update.sh              rebuild and restart only what changed
#      ./update.sh --all        rebuild backend and frontend regardless
#      ./update.sh --backend    rebuild the backend only
#      ./update.sh --frontend   rebuild the frontend only
#      ./update.sh --status     show what would be rebuilt, change nothing
#
#  Steps: detect changes -> check backend Python syntax -> back up the database
#  -> build new images (the site keeps running) -> restart changed services
#  -> health checks -> automatic rollback to the previous images on failure.
#
#  Not covered: host nginx (/etc/nginx/...) -> sudo nginx -t && sudo systemctl reload nginx
# =============================================================================
set -Eeuo pipefail
cd "$(dirname "$(readlink -f "$0")")"

[[ -f docker-compose.yml && -f .env ]] || { echo "ERROR: run this from the NDMA Jobs Portal install folder (docker-compose.yml and .env not found)." >&2; exit 1; }

STATE=.update-state
LOG=update.log
KEEP_BACKUPS=15
env_get() { grep -E "^$1=" .env | tail -n 1 | cut -d= -f2- || true; }
PROJECT=$(env_get COMPOSE_PROJECT_NAME); PROJECT=${PROJECT:-ndma-jobs-portal}
WEB_PORT=$(env_get WEB_PORT); BACKEND_PORT=$(env_get BACKEND_PORT)
PG_DB=$(env_get POSTGRES_DB); PG_USER=$(env_get POSTGRES_USER)
PORTAL_URL=$(env_get PORTAL_URL)

# ----------------------------------------------------------------------------- output
if [[ -t 1 ]]; then BOLD=$'\e[1m' DIM=$'\e[2m' GREEN=$'\e[32m' YELLOW=$'\e[33m' RED=$'\e[31m' CYAN=$'\e[36m' RESET=$'\e[0m'
else BOLD="" DIM="" GREEN="" YELLOW="" RED="" CYAN="" RESET=""; fi
step() { printf '\n%s▶ %s%s\n' "$BOLD$CYAN" "$1" "$RESET"; }
ok()   { printf '  %s✔%s %s\n' "$GREEN" "$RESET" "$1"; }
info() { printf '  %s•%s %s\n' "$DIM" "$RESET" "$1"; }
warn() { printf '  %s!%s %s\n' "$YELLOW" "$RESET" "$1"; }
die()  { printf '\n%sERROR:%s %s\n' "$BOLD$RED" "$RESET" "$1" >&2; exit 1; }
trap 'printf "\n%sERROR:%s update stopped unexpectedly (line %s). Details: %s/%s\n" "$BOLD$RED" "$RESET" "$LINENO" "$PWD" "$LOG" >&2' ERR

run() { # run "message" cmd... : output goes to the log, shows elapsed time
  local msg=$1 start=$SECONDS; shift
  if ! (trap - ERR; "$@") >>"$LOG" 2>&1; then
    printf '  %s✖%s %s\n' "$RED" "$RESET" "$msg"; tail -n 25 "$LOG" | sed 's/^/    /'; return 1
  fi
  ok "$msg ($((SECONDS - start))s)"
}

# ----------------------------------------------------------------------------- arguments
MODE=auto STATUS_ONLY=0
case ${1:-} in
  "")         ;;
  --all)      MODE=all ;;
  --backend)  MODE=backend ;;
  --frontend) MODE=frontend ;;
  --status)   STATUS_ONLY=1 ;;
  -h|--help)  sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *)          die "Unknown option: $1 (use --all, --backend, --frontend, --status or --help)" ;;
esac

exec 9>.update.lock
flock -n 9 || die "Another update is already running."

# ----------------------------------------------------------------------------- detect changes
tree_hash() { # content hash of a folder, ignoring build output and caches
  find "$1" -type f ! -path '*/node_modules/*' ! -path '*/__pycache__/*' ! -path '*/.pytest_cache/*' \
       ! -path '*/dist/*' ! -path '*/venv/*' ! -path '*/.venv/*' ! -name '*.pyc' -print0 |
    sort -z | xargs -0 sha1sum | sha1sum | cut -d' ' -f1
}
NEW_BACKEND=$(tree_hash backend)
NEW_FRONTEND=$(tree_hash frontend)
NEW_CONFIG=$(cat .env docker-compose.yml compose.standalone.yml 2>/dev/null | sha1sum | cut -d' ' -f1)
OLD_BACKEND="" OLD_FRONTEND="" OLD_CONFIG=""
[[ -f $STATE ]] && source "$STATE"

BUILD=()
case $MODE in
  all)      BUILD=(backend web) ;;
  backend)  BUILD=(backend) ;;
  frontend) BUILD=(web) ;;
  auto)
    [[ $NEW_BACKEND != "$OLD_BACKEND" ]] && BUILD+=(backend)
    [[ $NEW_FRONTEND != "$OLD_FRONTEND" ]] && BUILD+=(web)
    ;;
esac
CONFIG_CHANGED=0; [[ $NEW_CONFIG != "$OLD_CONFIG" ]] && CONFIG_CHANGED=1

printf '\n%sNDMA Jobs Portal - update%s  %s(%s)%s\n' "$BOLD" "$RESET" "$DIM" "$PWD" "$RESET"
step "Changes detected"
[[ -f $STATE ]] || info "First run of update.sh here: everything counts as changed"
[[ " ${BUILD[*]} " == *" backend "* ]] && info "Backend  -> rebuild" || info "Backend  -> unchanged"
[[ " ${BUILD[*]} " == *" web "* ]] && info "Frontend -> rebuild" || info "Frontend -> unchanged"
[[ $CONFIG_CHANGED == 1 ]] && info "Settings (.env / compose files) -> containers will be recreated" || info "Settings -> unchanged"

if [[ $STATUS_ONLY == 1 ]]; then echo; exit 0; fi
if [[ ${#BUILD[@]} -eq 0 && $CONFIG_CHANGED == 0 ]]; then
  ok "Nothing to deploy. Use ./update.sh --all to force a rebuild."
  exit 0
fi
printf '\n===== update.sh %s: build=[%s] config_changed=%s =====\n' "$(date '+%F %T')" "${BUILD[*]}" "$CONFIG_CHANGED" >>"$LOG"

# ----------------------------------------------------------------------------- docker access
if ! docker info >/dev/null 2>&1; then
  if [[ -S /var/run/docker.sock && ! -w /var/run/docker.sock ]]; then
    die "$(id -un) is not allowed to use Docker (not in the 'docker' group of this login).
       A server administrator must run:   sudo usermod -aG docker $(id -un)
       then log out and back in (close SSH and VS Code sessions), and run ./update.sh again.
       Nothing was changed."
  fi
  die "Docker is not reachable - is the Docker service running? (sudo systemctl status docker). Nothing was changed."
fi

# ----------------------------------------------------------------------------- checks
if [[ " ${BUILD[*]} " == *" backend "* ]] && command -v python3 >/dev/null 2>&1; then
  step "Checking backend code"
  find backend -name '*.py' ! -path '*/venv/*' ! -path '*/.venv/*' -print0 |
    xargs -0 python3 -c 'import ast, sys
bad = 0
for f in sys.argv[1:]:
    try: ast.parse(open(f, encoding="utf-8").read(), f)
    except SyntaxError as e: bad += 1; print(f"  {f}:{e.lineno}: {e.msg}")
sys.exit(1 if bad else 0)' || die "Python syntax errors above - fix them and run ./update.sh again. Nothing was changed."
  ok "Python syntax OK"
fi

# ----------------------------------------------------------------------------- backup
step "Backing up the database"
mkdir -p backups
BACKUP="backups/pre-update_$(date '+%Y%m%d_%H%M%S').sql.gz"
dump() { docker compose exec -T db pg_dump -U "$PG_USER" -d "$PG_DB" --no-owner --no-privileges | gzip -c >"$BACKUP"; }
# a failed dump leaves an empty file that would count towards the backups kept: remove it
run "Database backup -> $BACKUP" dump || { rm -f "$BACKUP"; die "Database backup failed. Nothing was changed."; }
ls -1t backups/pre-update_*.sql.gz 2>/dev/null | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f
info "Keeping the last $KEEP_BACKUPS pre-update backups"

# ----------------------------------------------------------------------------- build (site stays up)
declare -A PREV=()
if [[ ${#BUILD[@]} -gt 0 ]]; then
  step "Building new images (the site keeps running)"
  for s in "${BUILD[@]}"; do
    img="$PROJECT-$s"
    if id=$(docker image inspect -f '{{.Id}}' "$img:latest" 2>/dev/null); then
      docker tag "$img:latest" "$img:rollback"
      PREV[$s]=$id
    fi
  done
  [[ " ${BUILD[*]} " == *" web "* ]] && info "Frontend build runs npm ci + vite build (about a minute)"
  run "Built: ${BUILD[*]/web/frontend}" docker compose build "${BUILD[@]}" ||
    die "Build failed - the site is still running the previous version. Fix the error above and run ./update.sh again."
fi

# ----------------------------------------------------------------------------- restart
step "Restarting services"
run "Containers updated" docker compose up -d --remove-orphans
# Compose does not always notice a rebuilt image; restart any service still on an older image
switch_to_latest() {
  local s cid
  for s in "$@"; do
    cid=$(docker compose ps -q "$s")
    if [[ -n $cid && $(docker inspect -f '{{.Image}}' "$cid") != "$(docker image inspect -f '{{.Id}}' "$PROJECT-$s:latest")" ]]; then
      run "Switched ${s/web/frontend} to the new image" docker compose up -d --no-deps --force-recreate "$s"
    fi
  done
}
switch_to_latest "${BUILD[@]}"

# ----------------------------------------------------------------------------- health
step "Health checks"
wait_http() { for _ in $(seq 1 60); do curl -fsS -o /dev/null --max-time 5 "$1" 2>/dev/null && return 0; sleep 2; done; return 1; }
healthy=1
wait_http "http://127.0.0.1:$BACKEND_PORT/" && ok "Backend answers (port $BACKEND_PORT)" || { warn "Backend is not answering"; healthy=0; }
wait_http "http://127.0.0.1:$WEB_PORT/" && ok "Web app answers (port $WEB_PORT)" || { warn "Web app is not answering"; healthy=0; }
wait_http "http://127.0.0.1:$WEB_PORT/api/auth/google/config" && ok "Web app reaches the backend (/api)" || { warn "/api proxy is not working"; healthy=0; }

if [[ $healthy == 0 ]]; then
  docker compose logs --tail 40 backend web >>"$LOG" 2>&1 || true
  if [[ ${#PREV[@]} -gt 0 ]]; then
    step "Rolling back to the previous version"
    for s in "${!PREV[@]}"; do docker tag "$PROJECT-$s:rollback" "$PROJECT-$s:latest"; done
    run "Previous images restored" docker compose up -d
    switch_to_latest "${!PREV[@]}"
    wait_http "http://127.0.0.1:$WEB_PORT/api/auth/google/config" && ok "Previous version is running again" || warn "Site still unhealthy - check: docker compose logs backend web"
  fi
  die "The new version failed its health checks and was rolled back. Logs: $PWD/$LOG (and: docker compose logs backend)"
fi

if [[ $PORTAL_URL == https://* ]]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$PORTAL_URL/login" || true)
  [[ $code == 200 ]] && ok "Public site OK: $PORTAL_URL" || warn "Public site returned HTTP $code ($PORTAL_URL) - check host nginx"
fi

# ----------------------------------------------------------------------------- done
cat >"$STATE" <<EOF
OLD_BACKEND=$NEW_BACKEND
OLD_FRONTEND=$NEW_FRONTEND
OLD_CONFIG=$NEW_CONFIG
EOF
for s in "${!PREV[@]}"; do docker image rm "$PROJECT-$s:rollback" >/dev/null 2>&1 || true; done
docker image prune -f >/dev/null 2>&1 || true

printf '\n%s%s✔ Update complete%s  %s\n' "$BOLD" "$GREEN" "$RESET" "$(date '+%F %T')"
docker compose ps --format '  {{.Service}}: {{.Status}}'
printf '  Backup: %s/%s\n  Log:    %s/%s\n\n' "$PWD" "$BACKUP" "$PWD" "$LOG"
