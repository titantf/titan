// The picture of a Titan 3D avatar (#1833): the player's see-through look on
// the backdrop item they wear, the team wall without one. It follows the
// backdrop without a new save, and its pictures leave storage with it.
import { describe, expect, test } from "bun:test";
import {
	AVATAR_CHOICE_ERROR_CODES,
	AVATAR_PICTURE_SIZE,
	AVATAR_SHEET_CELL_MIN,
} from "@hype/contracts/avatar-choice";
import {
	SHEET_COLUMNS,
	SMALL_SHEET_CELL,
	smallSheetKey,
	titanLook,
} from "@hype/contracts/avatar-look";
import { wornPose } from "@hype/contracts/wardrobe-catalog";
import { Image } from "bun";

import {
	db,
	keyOf,
	makeUser,
	objects,
	PUBLIC_URL,
	registerMediaUploadSuite,
	remove,
	type SessionUser,
	uploaded,
} from "../media/testing/kit";
import { webpChunks } from "../page-background/sniff";
import { png } from "../page-background/testing/pictures";

const { equipFlair } = await import("../flair/flair");
const { avatarDueOf, chooseAvatar } = await import("./avatar-choice");
const { syncAllAvatarLooks } = await import("./avatar-look");

registerMediaUploadSuite();

const { FlairUnlockModel, ProfileModel, UserModel } = db;
const LOOKS = "looks/";

/** A player who owns `items` and saved a look with something see-through. */
async function withLook(...items: string[]) {
	const user = await makeUser();
	await FlairUnlockModel.create(
		items.map((itemId) => ({ itemId, steamId: user.steamId }))
	);
	const cut = await uploaded(
		user,
		png(AVATAR_PICTURE_SIZE, AVATAR_PICTURE_SIZE, { alpha: true })
	);
	const { avatar } = await chooseAvatar(user.id, {
		kind: "loadout",
		team: "blu",
		tfClass: "spy",
		upload: cut.id,
	});
	return { avatar, cut, user };
}

/** The picture every page, share card and the game reads. */
async function shown({ id }: SessionUser): Promise<string> {
	const [profile, account] = await Promise.all([
		ProfileModel.findOne({ userId: id }).lean(),
		UserModel.findById(id).lean(),
	]);
	expect(account?.image).toBe(profile?.avatar ?? "");
	return profile?.avatar ?? "";
}

const drawnKeys = () =>
	[...objects.keys()].filter((key) => key.startsWith(LOOKS));

const pictureAt = (address: string): Uint8Array => {
	const object = objects.get(address.slice(PUBLIC_URL.length + 1));
	if (!object) {
		throw new Error(`nothing stored for ${address}`);
	}
	return object.bytes;
};

describe("the picture of a Titan 3D avatar", () => {
	test("is on the team wall without a backdrop, never see-through", async () => {
		const { avatar, cut, user } = await withLook();
		expect(await shown(user)).toBe(avatar);
		expect(titanLook(avatar)).toEqual({
			backdrop: undefined,
			cut: cut.url,
			team: "blu",
		});
		const types = [...webpChunks(pictureAt(avatar))].map(({ type }) => type);
		expect(types).not.toContain("ALPH");
		expect(types).not.toContain("VP8L");
	});

	test("follows the backdrop that is put on, changed and taken off", async () => {
		const {
			avatar: wall,
			cut,
			user,
		} = await withLook("backdrop-stage", "backdrop-sunburst");
		const seen = [wall];
		for (const id of ["backdrop-stage", "backdrop-sunburst"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one change after another
			await equipFlair(user.steamId, "backdrop", id);
			const avatar = await shown(user);
			expect(titanLook(avatar)).toEqual({
				backdrop: id,
				cut: cut.url,
				team: "blu",
			});
			seen.push(avatar);
		}
		const pictures = seen.map((avatar) =>
			Buffer.from(pictureAt(avatar)).toString("base64")
		);
		expect(new Set(pictures).size).toBe(3);

		await equipFlair(user.steamId, "backdrop", null);
		expect(await shown(user)).toBe(wall);
		expect(drawnKeys()).toHaveLength(3);
	});

	test("the job puts right a backdrop that went another way", async () => {
		const { avatar: wall, user } = await withLook("backdrop-stage");
		await equipFlair(user.steamId, "backdrop", "backdrop-stage");
		await ProfileModel.updateOne(
			{ userId: user.id },
			{ $unset: { "flair.backdrop": 1 } }
		);
		expect((await syncAllAvatarLooks(new Date())).changed).toBeGreaterThan(0);
		expect(await shown(user)).toBe(wall);
		expect((await syncAllAvatarLooks(new Date())).changed).toBe(0);
	});

	describe("in the pose the player wears (#1969)", () => {
		const TAUNT = "taunt-kazotsky";
		const ACT = wornPose({ taunt: TAUNT });
		const wear = (user: SessionUser, wardrobe: Record<string, string>) =>
			ProfileModel.updateOne({ userId: user.id }, { $set: { wardrobe } });
		const due = async ({ id }: SessionUser) =>
			avatarDueOf(await ProfileModel.findOne({ userId: id }).lean());
		const square = (user: SessionUser) =>
			uploaded(
				user,
				png(AVATAR_PICTURE_SIZE, AVATAR_PICTURE_SIZE, { alpha: true })
			);
		const sheetOf = (user: SessionUser, rows: number) =>
			uploaded(
				user,
				png(
					AVATAR_SHEET_CELL_MIN * SHEET_COLUMNS,
					AVATAR_SHEET_CELL_MIN * rows,
					{
						alpha: true,
					}
				)
			);
		const loadout = (upload: string) =>
			({ kind: "loadout", team: "red", tfClass: "spy", upload }) as const;

		test("one drawn before it was put on is due, and again after it comes off", async () => {
			const { user } = await withLook();
			expect(await due(user)).toBeNull();
			// An effect is drawn live on top: no new picture.
			await wear(user, { unusual: "unusual-13" });
			expect(await due(user)).toBeNull();

			await wear(user, { taunt: TAUNT, unusual: "unusual-13" });
			expect(await due(user)).toEqual({
				act: ACT,
				tfClass: "spy",
				wardrobe: { taunt: TAUNT },
			});
			const cut = await square(user);
			await chooseAvatar(user.id, { ...loadout(cut.id), act: ACT });
			expect(await due(user)).toBeNull();

			await wear(user, {});
			expect(await due(user)).toEqual({
				act: "",
				tfClass: "spy",
				wardrobe: {},
			});
		});

		test("a picture of a pose that is no longer worn is refused", async () => {
			const { avatar, user } = await withLook();
			const cut = await square(user);
			await expect(
				chooseAvatar(user.id, { ...loadout(cut.id), act: ACT })
			).rejects.toMatchObject({ code: AVATAR_CHOICE_ERROR_CODES.actChanged });
			expect(await shown(user)).toBe(avatar);
		});

		test("the film is in the address, follows the backdrop and goes with the picture", async () => {
			const { user } = await withLook("backdrop-stage");
			await wear(user, { taunt: TAUNT });
			const [cut, sheet] = [await square(user), await sheetOf(user, 2)];
			const film = { frames: 16, ms: 1300, upload: sheet.id };
			const { avatar } = await chooseAvatar(user.id, {
				...loadout(cut.id),
				act: ACT,
				motion: film,
			});
			const smallKey = smallSheetKey(cut.id, sheet.id);
			const small = `${PUBLIC_URL}/${smallKey}`;
			const motion = { frames: 16, ms: 1300, sheet: sheet.url, small };
			expect(titanLook(avatar)).toEqual({
				backdrop: undefined,
				cut: cut.url,
				motion,
				team: "red",
			});
			// Lists play a small copy of it (#1996).
			const { height, width } = await new Image(pictureAt(small)).metadata();
			expect({ height, width }).toEqual({
				height: SMALL_SHEET_CELL * 2,
				width: SMALL_SHEET_CELL * SHEET_COLUMNS,
			});
			await equipFlair(user.steamId, "backdrop", "backdrop-stage");
			expect(titanLook(await shown(user))).toEqual({
				backdrop: "backdrop-stage",
				cut: cut.url,
				motion,
				team: "red",
			});

			// An avatar from before the small copy gets one from the job.
			objects.delete(smallKey);
			await ProfileModel.updateOne(
				{ userId: user.id },
				{ $pull: { "avatarChoice.drawn": smallKey } }
			);
			expect((await syncAllAvatarLooks(new Date())).changed).toBe(0);
			expect(objects.has(smallKey)).toBe(true);

			await chooseAvatar(user.id, { kind: "steam" });
			expect(drawnKeys()).toEqual([]);
			expect(objects.has(keyOf(cut))).toBe(false);
			expect(objects.has(keyOf(sheet))).toBe(false);
		});

		test("goes back to Steam when staff remove its sheet", async () => {
			const { user } = await withLook();
			await wear(user, { taunt: TAUNT });
			const [cut, sheet] = [await square(user), await sheetOf(user, 2)];
			const { steamAvatar } = await chooseAvatar(user.id, {
				...loadout(cut.id),
				act: ACT,
				motion: { frames: 16, ms: 1300, upload: sheet.id },
			});
			expect(objects.has(smallSheetKey(cut.id, sheet.id))).toBe(true);

			const res = await remove(await makeUser("mod"), sheet.id);
			expect(res.status).toBe(200);
			const profile = await ProfileModel.findOne({ userId: user.id }).lean();
			expect(profile?.avatar ?? "").toBe(steamAvatar);
			expect(profile?.avatarChoice?.kind).toBe("steam");
			// The small copy that lists play goes too, and so does the still picture.
			expect(drawnKeys()).toEqual([]);
			expect(objects.has(keyOf(cut))).toBe(false);
		});

		test("a sheet that is no full grid, or not the player's, is refused", async () => {
			const { user } = await withLook();
			const cut = await square(user);
			const other = await makeUser();
			const [short, foreign] = [
				await sheetOf(user, 2),
				await sheetOf(other, 2),
			];
			for (const [upload, frames, code] of [
				[short.id, 24, AVATAR_CHOICE_ERROR_CODES.sheetShape],
				[foreign.id, 16, AVATAR_CHOICE_ERROR_CODES.uploadNotFound],
			] as const) {
				// biome-ignore lint/performance/noAwaitInLoops: one save after another
				await expect(
					chooseAvatar(user.id, {
						...loadout(cut.id),
						motion: { frames, ms: 2000, upload },
					})
				).rejects.toMatchObject({ code });
			}
		});
	});

	test("its pictures go when the player shows another avatar", async () => {
		const { cut, user } = await withLook();
		expect(drawnKeys()).toHaveLength(1);
		await chooseAvatar(user.id, { kind: "steam" });
		expect(drawnKeys()).toEqual([]);
		expect(objects.has(keyOf(cut))).toBe(false);
	});
});
