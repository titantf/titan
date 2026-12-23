// Mission submissions, the staff reads (titantf/titan#1490): the list by
// result, and one submission with its file, its waves and how it would play on
// each server. Decisions are in ./decide.
import {
	MISSION_SUBMISSIONS_PAGE_SIZE,
	type MissionPerson,
	type MissionSubmissionDetail,
	type MissionSubmissionPage,
	type MissionSubmissionRow,
	type MissionSubmissionServer,
} from "@hype/contracts/mission-submissions";
import type { MissionSubmissionsQuery } from "@hype/contracts/mission-submissions-schemas";
import type { MissionWarning } from "@hype/contracts/staff-mission-pools";
import {
	GameServerModel,
	mongoose,
	NewMapModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { loadProfileCards, type ProfileCard } from "../../core/user-cards";
import { byPlace, STAFF_PLACE_FIELDS, staffPlace } from "../format";
import { liveHostnames } from "../live-names";
import { SHIPPED_MISSIONS } from "../mission-pools/lookup";
import { type ServerState, serverStates } from "../mission-pools/states";
import { missionFacts, toWarning } from "../mission-pools/warnings";
import {
	type StoredSubmission,
	type SubmissionRow,
	sentMissions,
	submissionGone,
	toRow,
	toRowWithFile,
	toSubmission,
	WITH_FILE,
} from "./shared";

/** Lower-case maps with a mission that ships with the servers. */
const MAPS = new Set(SHIPPED_MISSIONS.map(({ map }) => map.toLowerCase()));

const person = (id: string, card: ProfileCard | undefined): MissionPerson => ({
	avatar: card?.avatar ?? "",
	id,
	name: card?.name || "Unknown player",
	steamId: card?.steamId ?? "",
});

async function toStaffRows(
	rows: readonly SubmissionRow[]
): Promise<MissionSubmissionRow[]> {
	const cards = await loadProfileCards(
		rows.flatMap((row) => [row.userId, row.decidedById])
	);
	return rows.map((row) => {
		const makerId = String(row.userId);
		const decider = row.decidedById ? String(row.decidedById) : null;
		return {
			...toSubmission(row),
			decidedBy: decider ? person(decider, cards.get(decider)) : null,
			maker: person(makerId, cards.get(makerId)),
			slug: row.slug,
			tests: row.tests.map(({ at, serverId }) => ({
				at: at.toISOString(),
				serverId: String(serverId),
			})),
		};
	});
}

const encodeCursor = (row: SubmissionRow) =>
	`${row.submittedAt.getTime().toString(36)}_${row._id.toString()}`;

/** The row after which the page starts; the query's schema has the shape. */
function decodeCursor(cursor: string | undefined) {
	const [time = "", id = ""] = cursor?.split("_") ?? [];
	const at = new Date(Number.parseInt(time, 36));
	return mongoose.isValidObjectId(id) && !Number.isNaN(at.getTime())
		? { at, id: new mongoose.Types.ObjectId(id) }
		: null;
}

export const countWaitingMissions = (): Promise<number> =>
	WorkshopSubmissionModel.countDocuments({
		...sentMissions(),
		result: "pending",
	}).exec();

/** One result: waiting oldest first (first come, first served), else newest. */
export async function listMissionSubmissions({
	cursor,
	map,
	result,
	userId,
}: MissionSubmissionsQuery): Promise<MissionSubmissionPage> {
	const dir = result === "pending" ? 1 : -1;
	const after = decodeCursor(cursor);
	const op = dir === 1 ? "$gt" : "$lt";
	const [docs, pending] = await Promise.all([
		WorkshopSubmissionModel.find({
			...sentMissions(),
			result,
			...(map ? { "mission.map": map } : {}),
			...(userId ? { userId: new mongoose.Types.ObjectId(userId) } : {}),
			...(after
				? {
						$or: [
							{ "mission.submittedAt": { [op]: after.at } },
							{
								_id: { [op]: after.id },
								"mission.submittedAt": after.at,
							},
						],
					}
				: {}),
		})
			.sort({ "mission.submittedAt": dir, _id: dir })
			.limit(MISSION_SUBMISSIONS_PAGE_SIZE + 1)
			.lean<StoredSubmission[]>(),
		countWaitingMissions(),
	]);
	const page = docs.slice(0, MISSION_SUBMISSIONS_PAGE_SIZE).map(toRow);
	const last = page.at(-1);
	return {
		items: await toStaffRows(page),
		nextCursor: docs.length > page.length && last ? encodeCursor(last) : null,
		pending,
	};
}

/** Whether titan knows the map: a shipped mission or the map library has it. */
const isMapKnown = async (map: string): Promise<boolean> =>
	MAPS.has(map.toLowerCase()) ||
	(await NewMapModel.exists({ map: { $in: [map, map.toLowerCase()] } })) !==
		null;

/** What would go wrong with the mission on one server, by the pools' rules. */
const warningsOn = (
	row: SubmissionRow,
	name: string,
	{ load, maps }: ServerState
): MissionWarning[] =>
	missionFacts({
		current: false,
		emptyOf: new Set(),
		known: [
			{
				label: row.name,
				makerId: String(row.userId),
				map: row.map,
				name: row.missionName,
				needsRafmod: row.needsRafmod,
				// Not null: servers fetch the file, it does not ship with them.
				sha256: "",
				source: "maker",
				tier: "other",
				waves: row.waveCount,
			},
		],
		layers: [
			{
				entries: [
					{ map: row.map, mission: row.missionName, on: true, weight: 1 },
				],
				scope: "server",
			},
		],
		load,
		maps,
	}).map((fact) => toWarning(fact, name));

/** Every server, whether it plays the map, and what would go wrong there. */
async function serversFor(
	row: SubmissionRow
): Promise<MissionSubmissionServer[]> {
	const [servers, names] = await Promise.all([
		GameServerModel.find().select(STAFF_PLACE_FIELDS).lean(),
		liveHostnames(),
	]);
	const states = await serverStates(servers.map(({ _id }) => String(_id)));
	const map = row.map.toLowerCase();
	return servers
		.map((server) => {
			const id = String(server._id);
			return { ...staffPlace(server, names.get(id)), id };
		})
		.sort(byPlace)
		.map(({ id, name }) => {
			const state = states.get(id);
			return {
				hasMap: state?.maps ? state.maps.includes(map) : null,
				id,
				name,
				warnings: state ? warningsOn(row, name, state) : [],
			};
		});
}

/** One submission with everything staff decide on. */
export async function missionSubmissionDetail(
	id: string
): Promise<MissionSubmissionDetail> {
	const doc = await WorkshopSubmissionModel.findOne({
		...sentMissions(),
		_id: id,
	})
		.select(WITH_FILE)
		.lean<StoredSubmission>();
	if (!doc) {
		throw submissionGone();
	}
	const stored = toRowWithFile(doc);
	const [[row], mapKnown, servers] = await Promise.all([
		toStaffRows([stored]),
		isMapKnown(stored.map),
		serversFor(stored),
	]);
	if (!row) {
		throw submissionGone();
	}
	return {
		...row,
		mapKnown,
		popfile: stored.popfile,
		servers,
		waveList: stored.waveList,
	};
}
