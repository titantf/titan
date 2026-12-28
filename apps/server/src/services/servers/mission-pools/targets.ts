// Where mission pools play (titantf/titan#1488): on every server, on the
// servers of a template, or on single servers. A target has one mission pool at
// most, so naming it for a pool takes it off the pool it had. No revision goes
// up: the missions of the pool stay the same.
import {
	type MissionPoolPlaces,
	type MissionPoolPlacesBody,
	type MissionTarget,
	type MissionTargetRow,
	missionTargetKey,
} from "@hype/contracts/staff-mission-pools";
import {
	GameServerModel,
	MissionPoolModel,
	mongoose,
	ServerTemplateModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { badRequest } from "../../../lib/errors";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "../format";
import { liveHostnames } from "../live-names";
import { assertSeen } from "../seen-list";
import type { LogSave, MayChange } from "../templates/shared";
import {
	allMissionPools,
	type MissionPoolDoc,
	poolOfTarget,
	serversWithTemplate,
} from "./lookup";
import { MISSION_POOL_PLACES_CHANGED, missionPoolGone } from "./shared";

type Session = mongoose.ClientSession;

/** Every place a pool can play, with its pool: all, templates, servers. */
export async function missionTargets(): Promise<MissionTargetRow[]> {
	const [pools, templates, servers, names] = await Promise.all([
		allMissionPools(),
		ServerTemplateModel.find()
			.select("name serverIds")
			.sort({ name: 1 })
			.collation({ locale: "en", strength: 2 })
			.lean(),
		GameServerModel.find().select(STAFF_PLACE_FIELDS).lean(),
		liveHostnames(),
	]);
	const known = new Set(servers.map((server) => String(server._id)));
	const row = (
		target: MissionTarget,
		name: string,
		serverIds: string[]
	): MissionTargetRow => {
		const pool = poolOfTarget(pools, target);
		return {
			name,
			poolId: pool ? String(pool._id) : null,
			poolName: pool?.name ?? null,
			serverIds,
			target,
		};
	};
	return [
		row({ scope: "global" }, "All servers", [...known]),
		...templates.map((template) =>
			row(
				{ scope: "template", templateId: String(template._id) },
				template.name,
				template.serverIds.map(String).filter((id) => known.has(id))
			)
		),
		...servers
			.map((server) => {
				const id = String(server._id);
				return { ...staffPlace(server, names.get(id)), id };
			})
			.sort(byPlace)
			.map(({ id, name }) =>
				row({ scope: "server", serverId: id }, name, [id])
			),
	];
}

/** The places of a pool as targets. */
const targetsOf = (places: MissionPoolPlaces): MissionTarget[] => [
	...(places.forAll ? [{ scope: "global" as const }] : []),
	...places.templateIds.map((templateId) => ({
		scope: "template" as const,
		templateId,
	})),
	...places.serverIds.map((serverId) => ({
		scope: "server" as const,
		serverId,
	})),
];

const placesOf = (pool: MissionPoolDoc): MissionPoolPlaces => ({
	forAll: pool.forAll,
	serverIds: pool.serverIds.map(String),
	templateIds: pool.templateIds.map(String),
});

const objectIds = (list: readonly string[]) =>
	[...new Set(list)].map((id) => new mongoose.Types.ObjectId(id));

/** The templates and servers among some targets, as a pool keeps them. */
const idsIn = (targets: readonly MissionTarget[]) => ({
	serverIds: objectIds(
		targets.flatMap((t) => (t.scope === "server" ? [t.serverId] : []))
	),
	templateIds: objectIds(
		targets.flatMap((t) => (t.scope === "template" ? [t.templateId] : []))
	),
});

/** Every existing target by key: its name, and the servers it reaches. */
async function knownTargets(session: Session) {
	const templateOf = await serversWithTemplate(session);
	const templates = await ServerTemplateModel.find()
		.select("name")
		.session(session)
		.lean();
	const servers = await GameServerModel.find()
		.select(STAFF_PLACE_FIELDS)
		.session(session)
		.lean();
	const out = new Map([
		["global", { name: "all servers", serverIds: [...templateOf.keys()] }],
	]);
	for (const template of templates) {
		const templateId = String(template._id);
		out.set(missionTargetKey({ scope: "template", templateId }), {
			name: `template ${template.name}`,
			serverIds: [...templateOf]
				.filter(([, on]) => on === templateId)
				.map(([serverId]) => serverId),
		});
	}
	for (const server of servers) {
		const serverId = String(server._id);
		out.set(missionTargetKey({ scope: "server", serverId }), {
			name: staffPlace(server).name,
			serverIds: [serverId],
		});
	}
	return out;
}

const keysOf = (places: MissionPoolPlaces) =>
	new Set(targetsOf(places).map(missionTargetKey));

type Known = Awaited<ReturnType<typeof knownTargets>>;

const existing = (keys: ReadonlySet<string>, known: Known) =>
	new Set([...keys].filter((key) => known.has(key)));

/**
 * The places a save asks for. One the pool has whose server or template was
 * deleted falls out without a word; any other unknown one is refused.
 */
function wantedPlaces(
	places: MissionPoolPlaces,
	stored: ReadonlySet<string>,
	known: Known
): Map<string, MissionTarget> {
	const wanted = new Map<string, MissionTarget>();
	for (const target of targetsOf(places)) {
		const key = missionTargetKey(target);
		if (known.has(key)) {
			wanted.set(key, target);
		} else if (!stored.has(key)) {
			throw badRequest(
				target.scope === "template"
					? "One of these server templates no longer exists"
					: "One of these servers is no longer in the registry"
			);
		}
	}
	return wanted;
}

/**
 * Set where a pool plays, as a whole. `mayChange` gets the servers whose
 * missions this changes and throws to refuse (staff limited to some servers).
 */
export const setMissionPoolTargets = (
	id: string,
	places: MissionPoolPlacesBody,
	log: LogSave,
	mayChange?: MayChange
): Promise<void> =>
	withTransaction(async (session) => {
		const pools = await allMissionPools(session);
		const pool = pools.find((other) => String(other._id) === id);
		if (!pool) {
			throw missionPoolGone();
		}
		const known = await knownTargets(session);
		const stored = keysOf(placesOf(pool));
		const had = existing(stored, known);
		assertSeen(
			had,
			places.was && existing(keysOf(places.was), known),
			MISSION_POOL_PLACES_CHANGED,
			"Somebody changed where this pool plays. Look again and save once more."
		);
		const wanted = wantedPlaces(places, stored, known);
		const on = [...wanted.values()].filter(
			(target) => !had.has(missionTargetKey(target))
		);
		const off = [...had].filter((key) => !wanted.has(key));
		await mayChange?.([
			...new Set(
				[...on.map(missionTargetKey), ...off].flatMap(
					(key) => known.get(key)?.serverIds ?? []
				)
			),
		]);
		const taken = on.flatMap((target) => {
			const other = poolOfTarget(pools, target);
			return other ? [{ other, target }] : [];
		});
		await takeOff(id, on, session);
		await MissionPoolModel.updateOne(
			{ _id: pool._id },
			{ $set: { forAll: places.forAll, ...idsIn([...wanted.values()]) } },
			{ session }
		);
		const nameOf = (key: string) => known.get(key)?.name;
		const named = (keys: readonly string[]) =>
			keys.flatMap((key) => nameOf(key) ?? []).join(", ");
		const gone = named(off);
		const changes = [
			on.length > 0 ? `now plays on ${named(on.map(missionTargetKey))}` : "",
			gone ? `no longer plays on ${gone}` : "",
			...taken.map(
				({ other, target }) =>
					`${nameOf(missionTargetKey(target))} had ${other.name}`
			),
		].filter(Boolean);
		if (changes.length > 0) {
			await log(
				`mission pool ${pool.name} (${id}), at the next map change: ${changes.join("; ")}`,
				session
			);
		}
	});

/** Takes the targets off every other pool, before this pool gets them. */
async function takeOff(
	id: string,
	targets: readonly MissionTarget[],
	session: Session
): Promise<void> {
	const _id = { $ne: new mongoose.Types.ObjectId(id) };
	const { serverIds, templateIds } = idsIn(targets);
	if (targets.some((target) => target.scope === "global")) {
		await MissionPoolModel.updateMany(
			{ _id, forAll: true },
			{ $set: { forAll: false } },
			{ session }
		);
	}
	if (templateIds.length > 0) {
		await MissionPoolModel.updateMany(
			{ _id, templateIds: { $in: templateIds } },
			{ $pull: { templateIds: { $in: templateIds } } },
			{ session }
		);
	}
	if (serverIds.length > 0) {
		await MissionPoolModel.updateMany(
			{ _id, serverIds: { $in: serverIds } },
			{ $pull: { serverIds: { $in: serverIds } } },
			{ session }
		);
	}
}
