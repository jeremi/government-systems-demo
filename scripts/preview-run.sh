#!/usr/bin/env bash
set -euo pipefail

# shellcheck source=scripts/environment.sh
source "$(dirname "$(realpath "${BASH_SOURCE[0]}")")/environment.sh"

project_id() {
	case "$1" in
	nairobi) printf '%s\n' nairobi-ke-015 ;;
	pakistan) printf '%s\n' pakistan-pk-001 ;;
	*)
		printf 'Choose nairobi or pakistan.\n' >&2
		return 2
		;;
	esac
}

ready_report() {
	jq -e '
	  .schema_version == "registry.rstack.dev.v1" and .status == "ready" and
	  (.application | test("^http://127\\.0\\.0\\.1:[0-9]+/$")) and
	  (.previewActors == null) and (.runtimeConfigs.session | type == "string") and
	  (.products.evidence | type == "string") and (.scenarios | length > 0) and
	  all(.scenarios[]; .result == "passed")
	' "$1" >/dev/null
}

payment_pid_matches() {
	local pid
	pid=$(<"$demo_run_dir/payment.pid")
	[[ "$pid" =~ ^[0-9]+$ && "$pid" -gt 1 ]] || return 1
	local command
	command=$(ps -p "$pid" -o command=) || return 1
	[[ "$command" == *"payment-simulator serve"* && "$command" == *"$demo_run_dir/payment"*".sqlite"* ]]
}

payment_origin=http://127.0.0.1:8008

payment_ready() {
	curl --fail --silent --connect-timeout 1 --max-time 2 "$payment_origin/healthz" |
		jq -e '.status == "ready"' >/dev/null
}

stop_payment() {
	[[ -s "$demo_run_dir/payment.pid" ]] || return 0
	if payment_pid_matches; then
		kill -TERM "$(<"$demo_run_dir/payment.pid")" || return 1
		local _step
		for _step in {1..30}; do
			if ! payment_pid_matches && ! payment_ready; then break; fi
			sleep 0.2
		done
	fi
	if payment_pid_matches || payment_ready; then
		printf 'Payment simulator still answering. Check the run-owned simulator log.\n' >&2
		return 1
	fi
	: >"$demo_run_dir/payment.pid"
}

start_payment() {
	local project="$1"
	local origin="$2"
	local run_id="$3"
	local db="$demo_run_dir/payment-${run_id}.sqlite"
	local file="$demo_run_dir/payment.pid"
	if [[ -s "$file" ]] && payment_pid_matches && payment_ready; then
		local current_cmd
		current_cmd=$(ps -p "$(<"$file")" -o command= 2>/dev/null || true)
		if [[ "$current_cmd" == *"$db"* && "$current_cmd" == *"${origin}?paymentReturn=1"* ]]; then
			return 0
		fi
		stop_payment
	fi
	# Reserve-test only. A service already on port 8008 is left alone.
	node --input-type=module <<'NODE' || return 1
import { createServer } from "node:net";
const probe = createServer();
probe.once("error", () => {
  process.stderr.write("Port 8008 is in use. Stop the owning simulator before starting this demo.\n");
  process.exitCode = 1;
});
probe.listen(8008, "127.0.0.1", () => probe.close());
NODE
	nohup uv --directory "$demo_root/mocks/payment-simulator" run --locked --no-sync \
		payment-simulator serve --host 127.0.0.1 --port 8008 --currency KES:2 \
		--tenant nairobi-county --biller NCCG-LIQUORPAY \
		--database "$db" --token-file "$project/fixture/payment-gateway-token" \
		--return-url "${origin}?paymentReturn=1" >"$demo_run_dir/payment.log" 2>&1 </dev/null &
	printf '%s\n' "$!" >"$file"
	local _step
	for _step in {1..30}; do
		if payment_pid_matches && payment_ready; then return 0; fi
		if ! kill -0 "$(<"$file")" 2>/dev/null; then break; fi
		sleep 0.2
	done
	printf 'Payment simulator failed to start. Check %s.\n' "$demo_run_dir/payment.log" >&2
	return 1
}

stop_preview() {
	local name="$1"
	local report="$demo_run_dir/$name.json"
	[[ -s "$report" ]] || return 0
	local id
	id=$(jq -er '.run_id // empty' "$report") || return 0
	[[ "$id" =~ ^[0-9a-f]{32}$ ]] || return 1
	local -a cleanup=()
	if [[ "${DEMO_VERIFY_CLEAN:-}" == 1 && "$demo_run_dir" == "$demo_root/.runtime/verify."* ]]; then
		cleanup=(--clean)
	fi
	if [[ -d "$RSTACK_DEV_STATE_DIR/$id" ]]; then
		if stack dev stop "$id" ${cleanup[@]+"${cleanup[@]}"}; then
			return 0
		fi
		stack dev stop "$id" --recover ${cleanup[@]+"${cleanup[@]}"}
	fi
}

start_preview() {
	local name="$1"
	local project
	project="$demo_root/services/$(project_id "$name")"
	local report="$demo_run_dir/$name.json"
	local origin
	local id
	"$demo_root/scripts/check-prereqs.sh"
	node "$demo_root/scripts/prepare-project.mjs" "$(project_id "$name")"
	if [[ "$name" == nairobi ]]; then
		uv --directory "$demo_root/mocks/payment-simulator" sync --locked
	fi
	if [[ -s "$report" ]] &&
		id="$(jq -er '.run_id // empty' "$report")" &&
		[[ "$id" =~ ^[0-9a-f]{32}$ && -d "$RSTACK_DEV_STATE_DIR/$id" ]] &&
		stack --format json dev status "$id" >"$demo_run_dir/status-$name.json" &&
		ready_report "$demo_run_dir/status-$name.json"; then
		origin=$(jq -er .application "$report")
	else
		if [[ "$name" == nairobi ]]; then
			stop_payment
		fi
		stop_preview "$name"
		if ! stack --format json dev start "$project" --clean --ttl "${DEMO_TTL:-4h}" --no-watch >"$report"; then
			stop_preview "$name"
			printf 'Registry Stack start failed. See %s.\n' "$report" >&2
			return 1
		fi
		if ! ready_report "$report"; then
			stop_preview "$name"
			printf 'Expected one Session preview with managed Evidence and passing startup journeys.\n' >&2
			return 1
		fi
		id=$(jq -er .run_id "$report")
		origin=$(jq -er .application "$report")
	fi
	if [[ "$name" == nairobi ]] && ! start_payment "$project" "$origin" "$id"; then
		stop_preview "$name"
		stop_payment
		return 1
	fi
	printf '%s application %s\n' "$name" "$origin"
	printf 'Run report %s\n' "$report"
	jq -r '.externalSignIns[]? | "  \(.kind) \(.signIn)"' "$report"
}
