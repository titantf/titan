// Sponsorship requests (one per video, YouTube handle) and the staff approval
// that sets the creator tag (no outside API).
// bun test apps/server/src/services/support  (local replica set, throwaway db)
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	GamePlayerSocialModel,
	mongoose,
	RateLimitModel,
	ServerLogModel,
	SponsorshipRequestModel,
	SponsorshipThreadModel,
	TICKET_STATUS,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	approveSponsorship,
	getSponsorshipReview,
	normalizeYoutubeLink,
	submitYoutubeSponsorship,
} from "./submissions";
import { type Actor, closeTicket, replyToTicket } from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

setDefaultTimeout(60_000);

const oid = () => new mongoose.Types.ObjectId().toHexString();
let seq = 0;
const player = (steamId: string | null = null): Actor => {
	seq += 1;
	return {
		name: `Player ${seq}`,
		role: "user",
		steamId: steamId ?? String(76_561_198_200_000_000n + BigInt(seq)),
		userId: oid(),
	};
};
const staff = (): Actor => ({
	name: "Staffer",
	role: "mod",
	steamId: "76561198000000999",
	userId: oid(),
});

let video = 0;
const nextLink = () => {
	video += 1;
	return `https://www.youtube.com/watch?v=vid${String(video).padStart(8, "0")}`;
};

async function submit(actor: Actor, youtubeHandle = "@TitanClips") {
	return await submitYoutubeSponsorship(actor, {
		description: "Payload on Titan, 20 minutes.",
		link: nextLink(),
		youtubeHandle,
	});
}

const socialOf = (steamId: string) =>
	GamePlayerSocialModel.findOne({ steamId }).lean();

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			SponsorshipRequestModel,
			SponsorshipThreadModel,
			GamePlayerSocialModel,
			RateLimitModel,
		].map((m) => m.createIndexes())
	);
}, 120_000);

beforeEach(async () => {
	await Promise.all([
		GamePlayerSocialModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
	]);
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("sponsorship form", () => {
	test("normalises YouTube links and allows one request per video", async () => {
		expect(normalizeYoutubeLink("https://youtu.be/dQw4w9WgXcQ?t=3")).toBe(
			"https://www.youtube.com/watch?v=dQw4w9WgXcQ"
		);
		expect(normalizeYoutubeLink("javascript:alert(1)")).toBeNull();
		expect(
			normalizeYoutubeLink("https://example.com/watch?v=dQw4w9WgXcQ")
		).toBeNull();
		const link = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
		await submitYoutubeSponsorship(player(), {
			description: "my video",
			link,
			youtubeHandle: "@mychannel",
		});
		await expect(
			submitYoutubeSponsorship(player(), {
				description: "same video",
				link: "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
				youtubeHandle: "otherchannel",
			})
		).rejects.toMatchObject({ code: "ALREADY_REQUESTED" });
		expect(await SponsorshipRequestModel.countDocuments({ link })).toBe(1);
	});

	test("the same video sent twice at once is one request", async () => {
		const link = nextLink();
		const send = () =>
			submitYoutubeSponsorship(player(), {
				description: "my video",
				link,
				youtubeHandle: "@mychannel",
			});
		const results = await Promise.allSettled([send(), send()]);
		const refused = results.filter((r) => r.status === "rejected");
		expect(refused).toHaveLength(1);
		expect(refused[0]?.reason).toMatchObject({ code: "ALREADY_REQUESTED" });
		expect(await SponsorshipRequestModel.countDocuments({ link })).toBe(1);
	});

	test("stores the YouTube handle (leading @ stripped) and rejects a bad one", async () => {
		const me = player();
		const { number } = await submit(me, "  @TitanClips ");
		const ticket = await SponsorshipThreadModel.findOne({ number }).lean();
		const request = await SponsorshipRequestModel.findOne({
			ticketId: ticket?._id,
		}).lean();
		expect(request).toMatchObject({
			status: "pending",
			steamId: me.steamId,
			youtubeHandle: "TitanClips",
		});
		expect(ticket?.message).toContain("@TitanClips");
		await expect(submit(player(), "not a handle!")).rejects.toMatchObject({
			code: "INVALID_CREATOR_HANDLE",
			status: 400,
		});
	});
});

describe("approve sponsorship", () => {
	test("marks the request approved and sets the YouTuber tag (staff correction wins)", async () => {
		const me = player();
		const mod = staff();
		const { number } = await submit(me, "@TitanClipz");
		expect(await getSponsorshipReview(number)).toMatchObject({
			current: { source: null, twitch: "", youtube: "" },
			status: "pending",
			steamId: me.steamId,
			youtubeHandle: "TitanClipz",
		});

		const review = await approveSponsorship(number, mod, {
			youtube: "@TitanClips",
		});
		expect(review).toMatchObject({
			approvedBy: { id: mod.userId },
			current: {
				setBy: { id: mod.userId },
				source: "sponsorship",
				youtube: "TitanClips",
			},
			status: "approved",
			youtubeHandle: "TitanClips",
		});
		expect(review.approvedAt).not.toBeNull();
		const social = await socialOf(me.steamId ?? "");
		expect(social?.creator).toMatchObject({
			source: "sponsorship",
			twitch: "",
			youtube: "TitanClips",
		});
		expect(String(social?.creator?.setBy)).toBe(mod.userId);
		const log = await ServerLogModel.findOne({ actorId: mod.userId }).lean();
		expect(log?.message).toContain(
			`set the creator tag of "${me.steamId}": YouTube @TitanClips (sponsorship)`
		);

		await expect(
			approveSponsorship(number, staff(), { youtube: "Other" })
		).rejects.toMatchObject({ code: "ALREADY_APPROVED", status: 409 });
		expect((await socialOf(me.steamId ?? ""))?.creator?.youtube).toBe(
			"TitanClips"
		);
	});

	test("a request without a Steam account cannot be approved into a tag", async () => {
		const me = { ...player(), steamId: null };
		const { number } = await submit(me);
		expect((await getSponsorshipReview(number)).steamId).toBeNull();
		await expect(
			approveSponsorship(number, staff(), { youtube: "TitanClips" })
		).rejects.toMatchObject({ code: "NO_STEAM_ID", status: 409 });
		expect((await getSponsorshipReview(number)).status).toBe("pending");
		expect(await GamePlayerSocialModel.countDocuments({})).toBe(0);
	});

	test("staff cannot approve their own request", async () => {
		const mod = staff();
		const { number } = await submit(mod);
		await expect(
			approveSponsorship(number, mod, { youtube: "TitanClips" })
		).rejects.toMatchObject({ status: 403 });
		expect(await GamePlayerSocialModel.countDocuments({})).toBe(0);
	});

	test("closing (rejecting) or reopening the ticket sets nothing", async () => {
		const me = player();
		const { number } = await submit(me);
		await replyToTicket(number, staff(), "Not eligible: under 6 minutes.", {
			asStaff: true,
			close: true,
		});
		expect(
			(await SponsorshipThreadModel.findOne({ number }).lean())?.status
		).toBe(TICKET_STATUS.closed);
		await replyToTicket(number, me, "It is 7 minutes, please check again.");
		await closeTicket(number, staff(), { asStaff: true });
		expect((await getSponsorshipReview(number)).status).toBe("pending");
		expect(await GamePlayerSocialModel.countDocuments({})).toBe(0);
		expect(await ServerLogModel.countDocuments({})).toBe(0);
	});

	test("a ticket without a sponsorship request is a 404", async () => {
		await expect(getSponsorshipReview(999_999)).rejects.toMatchObject({
			status: 404,
		});
	});
});
