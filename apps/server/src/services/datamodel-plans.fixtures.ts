// Shared setup of the datamodel review (r5) query-plan suites
// (datamodel-plans-*.test.ts): a throwaway `hype_test_*` database per suite
// with every model's indexes, and the bulk seeds (N rows per scanned
// collection) each suite picks, so a scan or blocking sort is far above any
// bound the cases check.
import { afterAll, beforeAll } from "bun:test";
import {
	CoinflipModel,
	CollectionSlotModel,
	CommunityChallengeContributionModel,
	CouponModel,
	ForumCommentModel,
	GameEventModel,
	GiveawayModel,
	JackpotModel,
	LotteryModel,
	MapDayModel,
	MvmWaveModel,
	mongoose,
	NotificationModel,
	NovusWaveModel,
	ProfileModel,
	PromotionClaimModel,
	SafeModel,
	ServerConnectModel,
	ServerDisconnectModel,
	TradeOfferModel,
	UserModel,
	VoteModel,
	VoteResultModel,
	WorkshopSubmissionModel,
} from "@hype/db";

import { testDatabaseUrl } from "../testing/db";
import { testEnvOverride } from "../testing/test-env";

/** Rows per scanned collection: a scan or blocking sort is far above any bound. */
export const N = 3000;
const DAY = 86_400_000;
/** Seeded rows are one second apart from here. */
export const t0 = Date.now() - 30 * DAY;
export const oid = () => new mongoose.Types.ObjectId();
/** The user whose slots and trades the seeds hold (every third / second row). */
export const user = oid();
const profileUserIds = Array.from({ length: N }, () => oid());

/** Every model the suites read or write; each gets its indexes up front. */
const MODELS = [
	CoinflipModel,
	CollectionSlotModel,
	CommunityChallengeContributionModel,
	CouponModel,
	ForumCommentModel,
	GameEventModel,
	GiveawayModel,
	JackpotModel,
	LotteryModel,
	MapDayModel,
	MvmWaveModel,
	NotificationModel,
	NovusWaveModel,
	ProfileModel,
	PromotionClaimModel,
	SafeModel,
	ServerConnectModel,
	ServerDisconnectModel,
	TradeOfferModel,
	UserModel,
	VoteModel,
	VoteResultModel,
	WorkshopSubmissionModel,
];

/** `n` raw rows (no validation, no defaults) built by `make(i)`. */
export const raw = (
	model: { collection: mongoose.Collection },
	make: (i: number) => Record<string, unknown>,
	n = N
) =>
	model.collection.insertMany(
		Array.from({ length: n }, (_, i) => make(i)),
		{ ordered: false }
	);

const SEEDS = {
	coinflips: () =>
		raw(CoinflipModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			ended: i < N - 50,
			hash: `h${i}`,
			number: i + 1,
		})),
	collectionSlots: () =>
		raw(CollectionSlotModel, (i) => ({
			itemId: oid(),
			steamId: `s${i % 100}`,
			userId: i % 3 === 0 ? user : oid(),
		})),
	gameEvents: () =>
		raw(GameEventModel, (i) => ({
			installId: "inst",
			payloadUntil: i < 100 ? new Date(t0) : null,
			receivedAt: new Date(t0 + i * 1000),
			seq: i,
			status: "applied",
			type: "counters.delta",
		})),
	giveaways: () =>
		raw(GiveawayModel, (i) => ({
			endsAt: new Date(t0 + i * 1000),
			number: i + 1,
			status: i < N - 50 ? "ended" : "active",
		})),
	jackpots: () =>
		raw(JackpotModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			ended: i < N - 1,
			hash: `h${i}`,
			participants: [],
			round: i + 1,
		})),
	lotteries: () =>
		raw(LotteryModel, (i) => ({
			number: i + 1,
			status: i < N - 1 ? "drawn" : "open",
		})),
	/** Profiles and their users (1 in 100 banned, 1 in 100 a mod, 1 in 50 ranked). */
	profiles: () =>
		Promise.all([
			raw(ProfileModel, (i) => ({
				lastSeenWebAt: new Date(t0 + i * 1000),
				name: `p${i}`,
				stats: i % 50 === 0 ? { srDodgeball: i } : { srDodgeball: 0 },
				steamId: String(76_561_198_100_000_000n + BigInt(i)),
				userId: profileUserIds[i],
			})),
			raw(UserModel, (i) => ({
				_id: profileUserIds[i],
				banned: i % 100 === 1,
				email: `${i}@steam.invalid`,
				name: `p${i}`,
				role: i % 100 === 2 ? "mod" : "user",
			})),
		]),
	promotionClaims: () =>
		raw(PromotionClaimModel, (i) => ({
			date: new Date(t0),
			promotionId: (i % 2) + 1,
			userId: oid(),
		})),
	safes: () =>
		raw(SafeModel, (i) => ({
			hash: `h${i}`,
			number: i + 1,
			status: ["unlocked", "exploded"][i % 2] ?? "unlocked",
		})),
	serverDisconnects: () =>
		raw(ServerDisconnectModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			hostname: "srv",
			ip: `10.0.0.${i % 50}`,
			map: "pl_badwater",
			name: `p${i}`,
			reason: "Disconnect by user.",
			steamId: String(76_561_198_000_000_000n + BigInt(i)),
		})),
	tradeOffers: () =>
		raw(TradeOfferModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			endedAt: i % 10 === 0 ? null : new Date(t0 + i * 2000),
			partnerId: i % 2 === 0 ? user : oid(),
			senderId: i % 2 === 0 ? oid() : user,
			status: i % 10 === 0 ? "pending" : "declined",
		})),
	votes: () =>
		raw(VoteModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			...(i % 7 === 0 ? {} : { deleted: i % 20 === 0 }),
			tags: [`tag${i % 40}`],
			title: i === 77 ? "Bring back Frosty Badwater" : `Vote ${i}`,
			userId: oid(),
			views: i % 101,
		})),
	workshopSubmissions: () =>
		raw(WorkshopSubmissionModel, (i) => ({
			createdAt: new Date(t0 + i * 1000),
			// Legacy rows may lack `deleted` (→ null in the index).
			...(i % 7 === 0 ? {} : { deleted: i % 20 === 0 }),
			description: `submission ${i} description`,
			ratingNo: i % 13,
			ratingYes: i % 17,
			result: "pending",
			tags: [`tag${i % 40}`],
			title: i === 1234 ? "Frosty Badwater Overhaul" : `Item ${i}`,
			type: "Map",
			userId: oid(),
			views: i % 101,
		})),
} satisfies Record<string, () => Promise<unknown>>;

export type PlanSeed = keyof typeof SEEDS;

/**
 * Registers the suite's database lifecycle: connect to its own
 * `hype_test_datamodel_plans_<scope>` database (autoIndex off), build every
 * model's indexes, run the chosen seeds, and drop the database after.
 */
export function setupPlanDatabase(scope: string, seeds: PlanSeed[]): void {
	const url =
		testEnvOverride("DATAMODEL_PLANS_TEST_DATABASE_URL") ??
		testDatabaseUrl(`datamodel_plans_${scope}`);
	beforeAll(async () => {
		await mongoose.connect(url, { autoIndex: false });
		await Promise.all(
			MODELS.map((m) => m.createCollection().then(() => m.syncIndexes()))
		);
		await Promise.all(seeds.map((seed) => SEEDS[seed]()));
	}, 180_000);
	afterAll(async () => {
		await mongoose.connection.dropDatabase();
		await mongoose.disconnect();
	}, 60_000);
}
