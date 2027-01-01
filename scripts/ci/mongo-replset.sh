#!/usr/bin/env sh
# One-member MongoDB replica set in a container named `mongo`, waited on until
# it is primary. CI jobs start mongod themselves because service containers
# cannot pass `--replSet`.
#   scripts/ci/mongo-replset.sh                    127.0.0.1:27017
#   scripts/ci/mongo-replset.sh --network hype     mongo:27017 on network hype
#   scripts/ci/mongo-replset.sh --setParameter enableTestCommands=1
# Arguments other than --network go to mongod.
# Without --network the container uses the machine's own network, not a
# published port: test groups take 14% less time (#991).
# There it also deletes no expired rows by itself: a test that plays a past week
# has rows that are old for mongod, and they went once a minute, in mid-test.
# Every step is retried a bounded number of times, so a slow image pull or a
# mongod that is late to answer on a GitHub-hosted runner does not fail the
# job (titantf/titan#966); each failure says which step gave up.
set -eu

image="mongo:8.0"
network=""
if [ "${1:-}" = "--network" ]; then
	network="$2"
	shift 2
fi

fail() {
	echo "MongoDB replica set: $1" >&2
	docker logs --tail 50 mongo >&2 2>&1 || true
	exit 1
}

pulled=""
for _ in 1 2 3; do
	docker pull --quiet "$image" && pulled=1 && break
	sleep 5
done
[ -n "$pulled" ] || fail "could not pull $image"

if [ -n "$network" ]; then
	docker network inspect "$network" > /dev/null 2>&1 || docker network create "$network"
	docker run -d --name mongo --network "$network" "$image" --replSet rs0 --bind_ip_all "$@"
	host="mongo:27017"
else
	docker run -d --name mongo --network host "$image" --replSet rs0 --bind_ip 127.0.0.1 \
		--setParameter diagnosticDataCollectionEnabled=false --setParameter ttlMonitorEnabled=false "$@"
	host="127.0.0.1:27017"
fi

# HOME: mongosh keeps lock files in its home, and the image's home is /data/db.
# The image gives that folder to mongod's user as it starts; a lock file that
# went away in the middle of that stopped the container before mongod ran.
mongosh_eval() {
	docker exec -e HOME=/tmp mongo mongosh --quiet --eval "$1" 2> /dev/null
}

up=""
for _ in $(seq 1 60); do
	[ "$(mongosh_eval 'db.runCommand({ ping: 1 }).ok')" = "1" ] && up=1 && break
	sleep 2
done
[ -n "$up" ] || fail "mongod did not answer a ping in 120 s"

# An initiate that timed out may still have gone through: AlreadyInitialized
# counts as done.
initiated=""
for _ in $(seq 1 10); do
	mongosh_eval "try { rs.initiate({ _id: \"rs0\", members: [{ _id: 0, host: \"$host\" }] }); print(\"ok\") } catch (e) { print(e.codeName === \"AlreadyInitialized\" ? \"ok\" : e.message) }" | grep -qx ok && initiated=1 && break
	sleep 2
done
[ -n "$initiated" ] || fail "rs.initiate did not succeed"

for _ in $(seq 1 60); do
	[ "$(mongosh_eval 'db.hello().isWritablePrimary')" = "true" ] && exit 0
	sleep 2
done
fail "did not become primary in 120 s"
