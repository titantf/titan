#!/usr/bin/env sh
# One-member MongoDB replica set in a container named `mongo`, waited on until
# it is primary. CI jobs start mongod themselves because service containers
# cannot pass `--replSet`.
#   scripts/ci/mongo-replset.sh                    127.0.0.1:27017
#   scripts/ci/mongo-replset.sh --network hype     mongo:27017 on network hype
#   scripts/ci/mongo-replset.sh --setParameter enableTestCommands=1
# Arguments other than --network go to mongod.
set -eu

network=""
if [ "${1:-}" = "--network" ]; then
	network="$2"
	shift 2
fi

if [ -n "$network" ]; then
	docker network create "$network"
	docker run -d --name mongo --network "$network" mongo:8.0 --replSet rs0 --bind_ip_all "$@"
	host="mongo:27017"
else
	docker run -d --name mongo -p 27017:27017 mongo:8.0 --replSet rs0 --bind_ip_all "$@"
	host="127.0.0.1:27017"
fi

for _ in $(seq 1 30); do
	docker exec mongo mongosh --quiet --eval 'db.runCommand({ ping: 1 }).ok' && break
	sleep 2
done
docker exec mongo mongosh --quiet --eval "rs.initiate({ _id: \"rs0\", members: [{ _id: 0, host: \"$host\" }] })"
for _ in $(seq 1 30); do
	[ "$(docker exec mongo mongosh --quiet --eval 'db.hello().isWritablePrimary')" = "true" ] && exit 0
	sleep 2
done
echo "MongoDB did not become primary" >&2
exit 1
