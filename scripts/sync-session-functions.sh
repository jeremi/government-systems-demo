#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/environment.sh
source "$(dirname "$(realpath "${BASH_SOURCE[0]}")")/environment.sh"

case "${1:-}" in
nairobi-ke-015 | pakistan-pk-001) project="$demo_root/services/$1" ;;
*)
	printf 'Choose nairobi-ke-015 or pakistan-pk-001.\n' >&2
	exit 2
	;;
esac

node "$demo_root/scripts/session-fixture.mjs" "$project"
stack service session-functions --service "$project/service.yaml" \
	--session "$project/fixture/session-check.yaml" --identity "$project/fixture/identity-receipt.json" \
	>"$project/fixture/generated-session-functions.yaml"
node "$demo_root/scripts/update-session-block.mjs" "$project"
node "$demo_root/scripts/session-fixture.mjs" "$project"
stack service session-functions --check --service "$project/service.yaml" \
	--session "$project/fixture/session-check.yaml" --identity "$project/fixture/identity-receipt.json"
