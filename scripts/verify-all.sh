#!/usr/bin/env bash
# shellcheck disable=SC2329
set -euo pipefail

verify_root="$(dirname "$(dirname "$(realpath "${BASH_SOURCE[0]}")")")"
umask 077
mkdir -p "$verify_root/.runtime"
DEMO_RUN_DIR="$(mktemp -d "$verify_root/.runtime/verify.XXXXXXXX")"
export DEMO_RUN_DIR DEMO_VERIFY_CLEAN=1
# shellcheck source=scripts/environment.sh
source "$verify_root/scripts/environment.sh"

log="$DEMO_RUN_DIR/commands.log"
results="$DEMO_RUN_DIR/gates.tsv"
failed=0
printf 'Verification receipts %s\n' "$DEMO_RUN_DIR"

run() {
	{
		printf '$'
		if [[ "$1" == stack ]]; then
			printf ' %q' "$demo_rstack" "${@:2}"
		else
			printf ' %q' "$@"
		fi
		printf '\n'
	} >>"$log"
	local result=0
	"$@" >>"$log" 2>&1 || result=$?
	printf 'exit %s\n\n' "$result" >>"$log"
	return "$result"
}

gate() {
	local number="$1"
	local label="$2"
	shift 2
	printf '\nGate %s %s\n' "$number" "$label" >>"$log"
	local result=0
	"$@" || result=$?
	printf '%s\t%s\t%s\n' "$number" "$result" "$label" >>"$results"
	printf 'Gate %s exit %s  %s\n' "$number" "$result" "$label"
	if [[ "$result" != 0 ]]; then failed=1; fi
}

check_baseline() {
	if [[ -n "${DEMO_REHEARSAL_ROOT:-}" ]]; then
		run node "$demo_root/scripts/snapshot-protected.mjs" "$DEMO_REHEARSAL_ROOT" "${DEMO_BASELINE_BEFORE:?Give the initial protected snapshot}"
	else
		# A new public checkout has no rehearsal directories.
		run git --no-optional-locks -C "$demo_root" status --short -- projects runs &&
			[[ ! -e "$demo_root/projects" && ! -e "$demo_root/runs" ]]
	fi
}

check_install() {
	run "$demo_root/scripts/check-prereqs.sh" || return
	run stack --version || return
	run node "$demo_root/tests/hygiene/check-public-dependencies.mjs" || return
	mkdir -p "$DEMO_RUN_DIR/npm"
	cp "$demo_root/package.json" "$demo_root/package-lock.json" "$DEMO_RUN_DIR/npm/"
	run npm ci --prefix "$DEMO_RUN_DIR/npm" --registry https://registry.npmjs.org --ignore-scripts --no-audit --no-fund || return
	run env UV_PROJECT_ENVIRONMENT="$DEMO_RUN_DIR/simulator-venv" \
		uv --directory "$demo_root/mocks/payment-simulator" sync --locked || return
}

check_contracts() {
	local name project status=0
	for name in nairobi-ke-015 pakistan-pk-001; do
		project="$demo_root/services/$name"
		run node "$demo_root/scripts/prepare-project.mjs" "$name" || status=1
		run product_tool breg check "$project/registry" --deny-warnings || status=1
		run product_tool casework check "$project/casework" --deny-warnings || status=1
		run product_tool evidence check "$project/evidence/project" --deny-warnings || status=1
		run stack service check "$project/service.yaml" --deny-warnings || status=1
		if run node "$demo_root/scripts/session-fixture.mjs" "$project"; then
			run stack service session-functions --check --service "$project/service.yaml" \
				--session "$project/fixture/session-check.yaml" --identity "$project/fixture/identity-receipt.json" || status=1
		else
			status=1
		fi
		run stack dev check "$project" --deny-warnings || status=1
	done
	return "$status"
}

test_simulator() {
	local simulator="$demo_root/mocks/payment-simulator"
	# The lock still contains the upstream TestClient compatibility warning.
	# shellcheck disable=SC2016
	local legacy_warning='ignore:Using `httpx` with `starlette.testclient` is deprecated:starlette.exceptions.StarletteDeprecationWarning'
	run uv --directory "$simulator" sync --locked &&
		run uv --directory "$simulator" run --locked ruff check "$simulator" &&
		run uv --directory "$simulator" run --locked ruff format --check "$simulator" &&
		run uv --directory "$simulator" run --locked pytest -q -W "$legacy_warning"
}

test_functions() {
	run node --test "$demo_root/tests/unit/*.test.ts" "$demo_root/tests/hygiene/*.test.mjs" \
		"$demo_root/services/nairobi-ke-015/tests/*.test.ts" \
		"$demo_root/services/pakistan-pk-001/tests/*.test.ts" \
		"$demo_root/services/pakistan-pk-001/tests/*.test.mjs" || return
	local bregctl name evidence
	bregctl=$(stack --format json components list | jq -er '.components[] | select(.name == "breg" and .installed).path') || return
	run node "$demo_root/tests/breg/check-tariffs.mjs" "$bregctl" "$DEMO_RUN_DIR/tariff-receipts" || return
	for name in nairobi-ke-015 pakistan-pk-001; do
		evidence="$demo_root/services/$name/evidence/project"
		run product_tool evidence test "$evidence" --posture development \
			--target "$evidence/local-target.yaml" --deny-warnings || return
	done
}

start_for_verification() {
	run "$demo_root/scripts/start-nairobi.sh" || true
	run "$demo_root/scripts/start-pakistan.sh" || true
	export NAIROBI_RUN_REPORT="$DEMO_RUN_DIR/nairobi.json"
	export PAKISTAN_RUN_REPORT="$DEMO_RUN_DIR/pakistan.json"
	export DEMO_BROWSER_RECEIPT="$DEMO_RUN_DIR/browser.jsonl"
	export DEMO_SCREENSHOTS="${DEMO_SCREENSHOTS:-$DEMO_RUN_DIR/screenshots}"
}

browser_gate() {
	run env -u NO_COLOR FORCE_COLOR=0 npm exec --prefix "$demo_root" -- playwright test --config "$demo_root/playwright.config.ts" \
		"$1.spec.ts" --grep "$2"
}

check_lifecycle() {
	local status=0
	run shellcheck -x --source-path="$demo_root" "$demo_root"/scripts/*.sh || status=1
	run shfmt -d "$demo_root/scripts" || status=1
	run "$demo_root/node_modules/.bin/prettier" --check --ignore-path "$demo_root/.prettierignore" \
		"$demo_root/{README.md,docs/**/*.md,playwright.config.ts,package.json,package-lock.json,scripts/*.mjs,support/*.ts,tests/**/*.{ts,mjs},services/**/*.{yaml,yml,json,md,ts,mjs,html,css}}" || status=1
	local before after name id
	for name in nairobi pakistan; do
		before=$(jq -er '.run_id' "$DEMO_RUN_DIR/$name.json") || {
			status=1
			continue
		}
		run "$demo_root/scripts/start-$name.sh" || status=1
		after=$(jq -er '.run_id' "$DEMO_RUN_DIR/$name.json") || {
			status=1
			continue
		}
		[[ "$before" == "$after" ]] || status=1
	done
	run "$demo_root/scripts/stop-all.sh" || status=1
	run "$demo_root/scripts/stop-all.sh" || status=1
	for name in nairobi pakistan; do
		id=$(jq -er '.run_id' "$DEMO_RUN_DIR/$name.json") || {
			status=1
			continue
		}
		if [[ -d "$RSTACK_DEV_STATE_DIR/$id" ]] ||
			[[ -n "$(docker ps --quiet --filter "label=org.registrystack.rstack.dev-run=$id")" ]]; then
			printf 'Run %s has resources after stop.\n' "$name" >>"$log"
			status=1
		fi
	done
	[[ ! -s "$DEMO_RUN_DIR/payment.pid" ]] || status=1
	return "$status"
}

cleanup() {
	"$demo_root/scripts/stop-all.sh" >>"$log" 2>&1
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

gate 2 "Public dependencies and released tools" check_install
gate 3 "Native product and Session authoring checks" check_contracts
gate 4 "Payment simulator" test_simulator
gate 5 "Service functions and retry safety" test_functions
start_for_verification
gate 6 "Nairobi approval, checkout and issued proof" browser_gate nairobi '@gate6\b'
gate 7 "Nairobi isolation, payment refusal and signed revocation" browser_gate nairobi '@gate7\b'
gate 8 "Pakistan catalog, export and signed edition" browser_gate pakistan '@gate8\b'
gate 9 "Pakistan Gazette rule and independent validation" browser_gate pakistan '@gate9\b'
gate 10 "Eight pages with zero visible UUIDs" run node "$demo_root/scripts/check-browser-receipt.mjs" \
	dom "$DEMO_BROWSER_RECEIPT" "$NAIROBI_RUN_REPORT" "$PAKISTAN_RUN_REPORT"
gate 11 "Loopback-only browser requests" run node "$demo_root/scripts/check-browser-receipt.mjs" \
	network "$DEMO_BROWSER_RECEIPT" "$NAIROBI_RUN_REPORT" "$PAKISTAN_RUN_REPORT"
gate 12 "Clean, repeatable startup and shutdown" check_lifecycle
gate 13 "Public repository hygiene" run node "$demo_root/tests/hygiene/check-public-hygiene.mjs"
gate 14 "Documentation and high-DPI captures" run node "$demo_root/scripts/check-docs.mjs" "$DEMO_SCREENSHOTS"
gate 1 "Protected rehearsal baseline" check_baseline
exit "$failed"
