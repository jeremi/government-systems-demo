#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=scripts/environment.sh
source "$(dirname "$(realpath "${BASH_SOURCE[0]}")")/environment.sh"

for tool in node npm docker uv curl jq git; do
	if ! command -v "$tool" >/dev/null; then
		printf 'Install %s and run this check again.\n' "$tool" >&2
		exit 1
	fi
done

node --input-type=module - "$TMPDIR" <<'NODE'
import { lstatSync } from "node:fs";
const info = lstatSync(process.argv[2]);
if (!info.isDirectory() || (info.mode & 0o777) !== 0o700 || info.uid !== process.getuid())
  throw new Error("Set DEMO_TMPDIR to an owner-only directory (mode 0700).");
if (process.versions.node.split(".")[0] !== "24")
  throw new Error("Registry Stack preview needs Node.js 24.");
NODE

docker info --format 'Docker server {{.ServerVersion}}'
uv --version
version=$(jq -er '.dependencies["@registrystack/client"]' "$demo_root/package.json")
[[ "$(stack --version)" == "rstack $version" ]] || {
	printf 'Select the pinned Registry Stack v%s release.\n' "$version" >&2
	exit 1
}
stack --format json components list | jq -e --arg version "$version" '
	  .release == ("v" + $version) and
	  ([.components[] | select(.installed and .version == $version and
	        (.name == "breg" or .name == "casework" or .name == "evidence" or .name == "session"))] | length == 4)
	' >/dev/null || {
	printf 'Install the breg, casework, evidence and session components at v%s.\n' "$version" >&2
	exit 1
}
[[ "$(product_tool session --version)" == "registry-session $version" ]]
printf 'Node %s. Loopback development prerequisites ready.\n' "$(node --version)"
