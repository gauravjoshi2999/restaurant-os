#!/usr/bin/env bash
# A disposable Docker stack may execute source-only production functions, but
# must never contact production providers even if a trigger is accidentally run.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${BITE_OWNER_PRO_DISPOSABLE:-}" == 1 ]]
container=supabase_db_bite-owner-pro-ci
network=$(docker inspect "$container" | jq -er '.[0].NetworkSettings.Networks | keys | if length == 1 then .[0] else error("Expected one isolated network") end')
[[ "$network" == supabase_network_bite-owner-pro-ci ]]
info=$(docker network inspect "$network")
[[ "$(jq -r '.[0].EnableIPv6' <<<"$info")" == false ]]
subnet=$(jq -er '.[0].IPAM.Config | map(select(.Subnet | contains(":") | not)) | if length == 1 then .[0].Subnet else error("Expected one IPv4 subnet") end' <<<"$info")
[[ "$subnet" =~ ^172\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$ || "$subnet" =~ ^10\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$ ]]
chain=BITE_OWNER_PRO_QA
sudo iptables -N "$chain"
sudo iptables -A "$chain" -d "$subnet" -j RETURN
sudo iptables -A "$chain" -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
sudo iptables -A "$chain" -j REJECT
sudo iptables -I DOCKER-USER 1 -s "$subnet" -j "$chain"
sudo iptables -C DOCKER-USER -s "$subnet" -j "$chain"
before=$(sudo iptables -nvx -L "$chain" | awk '$3 == "REJECT" {print $1}')
if docker exec "$container" bash -c 'timeout 3 bash -c "echo > /dev/tcp/1.1.1.1/443"' 2>/dev/null; then
  echo 'Internet egress unexpectedly succeeded' >&2
  exit 1
fi
after=$(sudo iptables -nvx -L "$chain" | awk '$3 == "REJECT" {print $1}')
[[ "$after" -gt "$before" ]]
mkdir -p artifacts/owner-professional-supabase
printf '{"status":"passed","containerEgressBlocked":true,"rejectedTcpProbe":true,"ipv6Disabled":true}\n' > artifacts/owner-professional-supabase/network.json
