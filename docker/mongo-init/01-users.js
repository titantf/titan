// biome-ignore-all lint/correctness/noUndeclaredVariables: mongosh globals (db, require)
// mongosh, run once by the mongo image on an EMPTY data volume
// (/docker-entrypoint-initdb.d, as MONGO_INITDB_ROOT_USERNAME): the
// least-privilege accounts of docker-compose.prod-example.yml. Passwords come
// from the mounted secret files, never from this file.
//
//   hype_app   readWrite + dbAdmin on `hype` (API, scheduler, sync-indexes,
//              the legacy import; dbAdmin: collMod for change-stream
//              pre-images, index builds)
//   backup     backup role (mongodump --oplog of the whole instance)
//   restore    restore role (mongorestore; see docs/ops/backup.md for the
//              users it replaces with --drop)
//
// Rotate a password: db.getSiblingDB("<db>").changeUserPassword(user, pw) as
// root, then update the secret file and restart the services using it.
const fs = require("node:fs");
const secret = (name) => fs.readFileSync(`/run/secrets/${name}`, "utf8").trim();

const hype = db.getSiblingDB("hype");
hype.createUser({
	pwd: secret("mongo_app_password"),
	roles: [
		{ db: "hype", role: "readWrite" },
		{ db: "hype", role: "dbAdmin" },
	],
	user: "hype_app",
});

const admin = db.getSiblingDB("admin");
admin.createUser({
	pwd: secret("mongo_backup_password"),
	roles: [{ db: "admin", role: "backup" }],
	user: "backup",
});
admin.createUser({
	pwd: secret("mongo_restore_password"),
	roles: [{ db: "admin", role: "restore" }],
	user: "restore",
});
