#!/usr/bin/env bash
set -euo pipefail

# Resolve everything from the checkout. The scripts work from any directory.
demo_root="$(dirname "$(dirname "$(realpath "${BASH_SOURCE[0]}")")")"
if command -v mise >/dev/null && demo_node="$(mise which node 2>/dev/null)"; then
	demo_node_dir="$(dirname "$demo_node")"
	export PATH="$demo_node_dir:$PATH"
fi

umask 077
mkdir -p "$demo_root/.runtime"
export TMPDIR="${DEMO_TMPDIR:-$demo_root/.runtime/tmp}"
if [[ "$TMPDIR" == "$demo_root/.runtime/tmp" ]]; then
	mkdir -p "$TMPDIR"
	chmod 0700 "$TMPDIR"
fi

demo_run_dir="${DEMO_RUN_DIR:-$demo_root/.runtime/demo}"
case "$demo_run_dir" in
"$demo_root/.runtime/"*) ;;
*)
	printf 'DEMO_RUN_DIR must be inside the checkout .runtime directory.\n' >&2
	exit 2
	;;
esac
mkdir -p "$demo_run_dir"
if [[ "$(realpath "$demo_run_dir")" != "$demo_run_dir" ]]; then
	printf 'DEMO_RUN_DIR must be a canonical directory owned by this checkout.\n' >&2
	exit 2
fi
export RSTACK_DEV_STATE_DIR="$demo_run_dir/stack"
export REGISTRY_STACK_POSTURE=development
export UV_LINK_MODE=copy

if [[ -n "${RSTACK_DEV_DATABASE_URL:-}" || -n "${RSTACK_DEV_DATABASE_CA:-}" ]]; then
	printf 'This demo uses run-managed Docker PostgreSQL. Remove external database settings.\n' >&2
	exit 2
fi

demo_rstack="${DEMO_RSTACK:-rstack}"

stack() {
	"$demo_rstack" "$@"
}

product_tool() {
	local component="$1"
	shift
	local tool
	tool="$(stack --format json components list | jq -er --arg component "$component" \
		'.components[] | select(.name == $component and .installed) | .path')"
	printf 'Using %s\n' "$tool" >&2
	if [[ "$component" == evidence ]]; then
		EVIDENCE_BIN="$(dirname "$(dirname "$tool")")/evidence/evidence" "$tool" "$@"
	else
		"$tool" "$@"
	fi
}
