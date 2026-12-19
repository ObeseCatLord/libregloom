#!/bin/sh
# Runs inside a cc-job pod (see tools/cluster-test): Playwright suite against the image's chromium.
#   tools/cc-test.sh [--shard i/n] [playwright args or spec files...]
# Uses CC_TEST_WORKERS workers (default CC_JOB_CPU), private game imports from /w/private if they were sent (otherwise the specs
# that need them skip), and leaves the HTML report, junit.xml and the run log in /w/out/.
set -eu
cd "$(dirname "$0")/.."

[ -n "${NODE_MODULES_DIR:-}" ] || { echo "cc-test: NODE_MODULES_DIR unset (run through cc-job --flake .)" >&2; exit 2; }
# node_modules is read-only in the image, but Vite wants to write node_modules/.vite: link entry by entry.
rm -rf node_modules
mkdir node_modules
for e in "$NODE_MODULES_DIR"/* "$NODE_MODULES_DIR"/.bin; do ln -s "$e" "node_modules/$(basename "$e")"; done
mkdir -p node_modules/.vite

if [ -d private ]; then
  export LIBREGLOOM_CACHE="$PWD/private" LIBREGLOOM_DIGITAL_CACHE="$PWD/private/digital"
  echo "cc-test: private imports: $(ls private | tr '\n' ' ')"
else
  echo "cc-test: no private imports; specs that need them will skip"
fi

# Some specs read the checkout's git HEAD, and the job's copy has no .git: make a throwaway one.
git config --global --add safe.directory "$PWD"
if [ ! -d .git ]; then
  git init -q && git add -A >/dev/null 2>&1 && git -c user.name=cc-test -c user.email=cc-test@localhost commit -qm snapshot >/dev/null 2>&1 || true
fi

mkdir -p out
export LIBREGLOOM_OFFLINE="${LIBREGLOOM_OFFLINE-1}"
export PLAYWRIGHT_HTML_OUTPUT_DIR="$PWD/out/report" PLAYWRIGHT_HTML_OPEN=never
export PLAYWRIGHT_JUNIT_OUTPUT_FILE="$PWD/out/junit.xml"
set +e
{ npx playwright test --workers "${CC_TEST_WORKERS:-${CC_JOB_CPU:-1}}" --reporter=list,html,junit --output out/test-results "$@" 2>&1; echo $? > out/rc; } | tee out/run.log
exit "$(cat out/rc)"
