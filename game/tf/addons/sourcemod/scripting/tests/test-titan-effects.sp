// Tests of titan-effects' AFK sprite rules (titan-effects/emote_pure.sp): the
// spawn race, the return path, the respawn and uncloak restores and the
// safety sweep; and of the files of worn items (worn_pure.sp and Voice_Files
// of voice.sp, #1848). Run by game/tests/plugin-tests.sh.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>

#include "harness.sp"
#include "../titan-effects/emote_pure.sp"
#include "../titan-effects/voice.sp"
#include "../titan-effects/worn_pure.sp"
#include "../titan-effects/ubermusic_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-effects",
	author = "Titan",
	description = "SourceMod tests of titan-effects: AFK sprite rules, files of worn items",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	Tests_Begin("titan-effects");
	Tests_Run("EmotePure_MayDraw equipped emotes", Test_EquippedAlwaysDraws);
	Tests_Run("EmotePure_MayDraw idle player", Test_IdleDraws);
	Tests_Run("Spawn race: back before the delayed draw", Test_SpawnRace);
	Tests_Run("Return path: sprite cleared and not redrawn", Test_ReturnPath);
	Tests_Run("Respawn and uncloak never restore the AFK sprite", Test_Restore);
	Tests_Run("Seen action beats a missed idle return", Test_SeenAction);
	Tests_Run("EmotePure_SweepClears", Test_Sweep);
	Tests_Run("!afk draws straight after its own chat message", Test_ManualAfter);
	Tests_Run("!afk: moving again removes the sprite", Test_ManualReturn);
	Tests_Run("EmotePure_IsAfk", Test_IsAfk);
	Tests_Run("WornPure_IsItemFile", Test_WornItemFile);
	Tests_Run("WornPure_Texture", Test_WornTexture);
	Tests_Run("WornPure_Parse", Test_WornParse);
	Tests_Run("WornPure_Since", Test_WornSince);
	Tests_Run("WornPure_Kinds", Test_WornKinds);
	Tests_Run("WornPure_SlotKind", Test_WornSlotKind);
	Tests_Run("WornPure_Room", Test_WornRoom);
	Tests_Run("WornPure_Key", Test_WornKey);
	Tests_Run("Voice_IsFastDl", Test_VoiceIsFastDl);
	Tests_Run("Voice_Files", Test_VoiceFiles);
	Tests_Run("Voice_IsDiscoTaunt", Test_VoiceDiscoTaunt);
	Tests_Run("Voice_DayVariant", Test_VoiceDayVariant);
	Tests_Run("Voice_Resolve plays only what is offered today", Test_VoiceToday);
	Tests_Run("UberMusic_Takes: the newest charge a listener can hear", Test_UberMusicTakes);
	Tests_End();
}

void Test_EquippedAlwaysDraws()
{
	AssertTrue("idle", EmotePure_MayDraw(false, true, -1.0, EMOTE_AFK_GRACE));
	AssertTrue("not idle", EmotePure_MayDraw(false, false, -1.0, EMOTE_AFK_GRACE));
	AssertTrue("just acted", EmotePure_MayDraw(false, false, 0.0, EMOTE_AFK_GRACE));
}

void Test_IdleDraws()
{
	AssertTrue("idle, no action seen", EmotePure_MayDraw(true, true, -1.0, EMOTE_AFK_GRACE));
	AssertTrue("idle, last action long ago", EmotePure_MayDraw(true, true, 300.0, EMOTE_AFK_GRACE));
	AssertTrue("idle, exactly the grace", EmotePure_MayDraw(true, true, EMOTE_AFK_GRACE, EMOTE_AFK_GRACE));
}

// Spawn at t=0, idle check at t=2 queues the draw for t=3. The player moves
// at t=2.5, so the detector reports them back: the draw at t=3 is refused.
void Test_SpawnRace()
{
	AssertTrue("idle at the t=2 check", EmotePure_MayDraw(true, true, -1.0, EMOTE_AFK_GRACE));
	AssertFalse("back at the t=3 draw", EmotePure_MayDraw(true, false, -1.0, EMOTE_AFK_GRACE));
	AssertTrue("nothing kept, sweep clears", EmotePure_SweepClears(true, false, -1.0, EMOTE_AFK_GRACE));
}

// AFK with the sprite up, then the player moves: the return clears it, and
// neither a later draw nor the sweep brings it back while they play.
void Test_ReturnPath()
{
	AssertTrue("sweep clears a drawn sprite after return", EmotePure_SweepClears(true, false, -1.0, EMOTE_AFK_GRACE));
	AssertFalse("no redraw while playing", EmotePure_MayDraw(true, false, 5.0, EMOTE_AFK_GRACE));
	AssertFalse("sweep leaves an idle player alone", EmotePure_SweepClears(true, true, -1.0, EMOTE_AFK_GRACE));
	AssertFalse("sweep leaves equipped emotes alone", EmotePure_SweepClears(false, false, -1.0, EMOTE_AFK_GRACE));
}

// The live report: a Spy who keeps the AFK sprite after uncloaking and
// respawning. A kept AFK sprite is never restored as such.
void Test_Restore()
{
	AssertFalse("respawn does not restore a kept AFK sprite", EmotePure_RestoreOnSpawn(true, true));
	AssertTrue("respawn restores an equipped emote", EmotePure_RestoreOnSpawn(true, false));
	AssertFalse("respawn with nothing kept", EmotePure_RestoreOnSpawn(false, false));
	AssertFalse("uncloak while playing does not redraw it", EmotePure_MayDraw(true, false, -1.0, EMOTE_AFK_GRACE));
}

// The detector still says idle, but the player just dealt damage, built,
// disguised, taunted or chatted: no AFK sprite until the grace runs out.
void Test_SeenAction()
{
	AssertFalse("acted now", EmotePure_MayDraw(true, true, 0.0, EMOTE_AFK_GRACE));
	AssertFalse("acted 29 s ago", EmotePure_MayDraw(true, true, EMOTE_AFK_GRACE - 1.0, EMOTE_AFK_GRACE));
	AssertTrue("sweep clears it", EmotePure_SweepClears(true, true, 1.0, EMOTE_AFK_GRACE));
	AssertTrue("idle again after the grace", EmotePure_MayDraw(true, true, EMOTE_AFK_GRACE + 1.0, EMOTE_AFK_GRACE));
}

void Test_Sweep()
{
	AssertFalse("no AFK sprite", EmotePure_SweepClears(false, true, -1.0, EMOTE_AFK_GRACE));
	AssertFalse("idle, no action", EmotePure_SweepClears(true, true, -1.0, EMOTE_AFK_GRACE));
	AssertTrue("not idle", EmotePure_SweepClears(true, false, 400.0, EMOTE_AFK_GRACE));
}

/** The rules as emote.sp asks them: AFK by hand, shared state, detector, last action. */
static bool MayDrawAfk(bool manual, bool shared, bool detector, float since)
{
	return EmotePure_MayDraw(true, EmotePure_IsAfk(manual, shared, detector),
		EmotePure_SinceAction(manual, since), EMOTE_AFK_GRACE);
}

static bool SweepClearsAfk(bool manual, bool shared, bool detector, float since)
{
	return EmotePure_SweepClears(true, EmotePure_IsAfk(manual, shared, detector),
		EmotePure_SinceAction(manual, since), EMOTE_AFK_GRACE);
}

// #1418: `!afk` is a chat message (a seen action 0 s ago) and the detector has
// not flagged the player yet.
void Test_ManualAfter()
{
	AssertTrue("drawn at once", MayDrawAfk(true, true, false, 0.0));
	AssertFalse("the sweep keeps it", SweepClearsAfk(true, true, false, 1.0));
	AssertFalse("chat while AFK by hand keeps it", SweepClearsAfk(true, true, true, 0.0));
	AssertFalse("chat still blocks an automatic AFK", MayDrawAfk(false, true, true, 0.0));
}

// titan-players ends the `!afk` state on the first movement, shot or `!afk`.
void Test_ManualReturn()
{
	AssertTrue("sweep clears it", SweepClearsAfk(false, false, false, 5.0));
	AssertFalse("no redraw while playing", MayDrawAfk(false, false, false, 5.0));
	AssertFalse("no redraw long after the last action", MayDrawAfk(false, false, false, 300.0));
}

void Test_IsAfk()
{
	AssertTrue("by hand, detector silent", EmotePure_IsAfk(true, true, false));
	AssertTrue("automatic", EmotePure_IsAfk(false, true, true));
	AssertFalse("shared state stale, detector says back (#918)", EmotePure_IsAfk(false, true, false));
	AssertFalse("detector says idle, but the player just voted", EmotePure_IsAfk(false, false, true));
}

// #1848: only files of items other players see or hear are remembered.
void Test_WornItemFile()
{
	AssertTrue("emote", WornPure_IsItemFile("materials/Titan2/Content/Items/emote/1842_2.vmt"));
	AssertTrue("trail", WornPure_IsItemFile("materials/Titan2/Content/Items/trail/ice1.vtf"));
	AssertTrue("medic cry of a class", WornPure_IsItemFile("sound/Titan2.1/Content/Items/7/3496/spy1.mp3"));
	AssertTrue("AFK design", WornPure_IsItemFile("materials/Titan2/Content/Misc/AFK_CoffeeHat.vmt"));
	AssertFalse("another file of that folder", WornPure_IsItemFile("materials/Titan2/Content/Misc/AFK.vmt"));
	AssertFalse("round-end music", WornPure_IsItemFile("sound/Titan2.1/Content/Items/24/1.mp3"));
	AssertFalse("folder 6 is not 60", WornPure_IsItemFile("sound/Titan2.1/Content/Items/60/1.mp3"));
	AssertFalse("a sound of the game", WornPure_IsItemFile("sound/vo/scout_medic01.mp3"));
	AssertFalse("climbs out", WornPure_IsItemFile("materials/Titan2/Content/Items/emote/../../x.vmt"));
	AssertFalse("space", WornPure_IsItemFile("materials/Titan2/Content/Items/emote/a b.vmt"));
	AssertFalse("empty", WornPure_IsItemFile(""));
}

void Test_WornTexture()
{
	char texture[PLATFORM_MAX_PATH];
	AssertTrue("a material", WornPure_Texture("materials/a/b.vmt", texture, sizeof(texture)));
	AssertStrEq("its texture", texture, "materials/a/b.vtf");
	AssertFalse("no material", WornPure_Texture("materials/a/b.vtf", texture, sizeof(texture)));
	AssertFalse("empty", WornPure_Texture("", texture, sizeof(texture)));
}

void Test_WornParse()
{
	int now = 1800000000;
	int at;
	char line[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	FormatEx(line, sizeof(line), "%d sound/Titan2.1/Content/Items/8/9.mp3", now - WORN_DAYS * 86400);
	AssertTrue("worn on the last day", WornPure_Parse(line, now, at, path, sizeof(path)));
	AssertEq("its time", at, now - WORN_DAYS * 86400);
	AssertStrEq("its path", path, "sound/Titan2.1/Content/Items/8/9.mp3");
	AssertFalse("a second older", WornPure_Parse(line, now + 1, at, path, sizeof(path)));
	FormatEx(line, sizeof(line), "%d sound/Titan2.1/Content/Items/8/9.mp3", now + 5000);
	AssertTrue("written with a wrong clock", WornPure_Parse(line, now, at, path, sizeof(path)));
	AssertEq("counts as now", at, now);
	AssertFalse("no time", WornPure_Parse("sound/Titan2.1/Content/Items/8/9.mp3", now, at, path, sizeof(path)));
	FormatEx(line, sizeof(line), "%d cfg/server.cfg", now);
	AssertFalse("another file", WornPure_Parse(line, now, at, path, sizeof(path)));
	AssertFalse("empty", WornPure_Parse("", now, at, path, sizeof(path)));
}

// #1690: from when on the list knows every item worn here.
void Test_WornSince()
{
	int now = 1800000000;
	int since;
	AssertTrue("the first line", WornPure_Since("since 1799000000", now, since));
	AssertEq("its time", since, 1799000000);
	AssertTrue("written with a wrong clock", WornPure_Since("since 1800005000", now, since));
	AssertEq("counts as now", since, now);
	AssertFalse("no time", WornPure_Since("since ", now, since));
	AssertFalse("a file", WornPure_Since("1799000000 sound/Titan2.1/Content/Items/8/9.mp3", now, since));
	char path[PLATFORM_MAX_PATH];
	AssertFalse("is no file either", WornPure_Parse("since 1799000000", now, since, path, sizeof(path)));
}

void Test_WornKinds()
{
	int kinds, since;
	AssertTrue("the second line", WornPure_Kinds("kinds 2", kinds));
	AssertEq("its number", kinds, 2);
	AssertFalse("no number", WornPure_Kinds("kinds ", kinds));
	AssertFalse("the first line", WornPure_Kinds("since 1799000000", kinds));
	AssertFalse("is no time", WornPure_Since("kinds 2", 1800000000, since));
	char path[PLATFORM_MAX_PATH];
	AssertFalse("is no file", WornPure_Parse("kinds 2", 1800000000, since, path, sizeof(path)));
}

// #1690: a first join waits for every file in the table.
void Test_WornRoom()
{
	AssertEq("a short table", WornPure_Room(20), WORN_OFFER_FILES);
	AssertEq("up to the goal", WornPure_Room(WORN_LIST_GOAL - 15), 15);
	AssertEq("a map with many files of its own", WornPure_Room(338), WORN_OFFER_LEAST);
	AssertTrue("a texture", WornPure_IsTexture("materials/Titan2/Content/Items/emote/1_2.vtf"));
	AssertFalse("a material", WornPure_IsTexture("materials/Titan2/Content/Items/emote/1_2.vmt"));
	AssertFalse("nothing", WornPure_IsTexture(""));
}

void Test_WornKey()
{
	int now = 1800000000;
	int old = now - WORN_DAYS * 86400;
	int sound = WornPure_Key("sound/Titan2.1/Content/Items/8/9.mp3", now, false);
	int emote = WornPure_Key("materials/Titan2/Content/Items/emote/1_2.vmt", old, false);
	int meme = WornPure_Key("sound/Titan2.1/Content/Items/7/meme_huh_cat.mp3", old, true);
	int afk = WornPure_Key("materials/Titan2/Content/Misc/AFK_Snore.vmt", old, false);
	AssertTrue("an emote before a sound", emote > sound);
	AssertTrue("a sound that no pack has too", meme > sound);
	AssertTrue("an AFK design before a new emote", afk > WornPure_Key("materials/Titan2/Content/Items/emote/1_2.vmt", now, false));
	AssertTrue("the last used first", WornPure_Key("sound/Titan2.1/Content/Items/8/9.mp3", old, false) < sound);
}

void Test_VoiceIsFastDl()
{
	AssertTrue("a mention sound", Voice_IsFastDl("sound/Titan2.1/Content/Items/107/free_titan.mp3"));
	AssertTrue("our Christmas music", Voice_IsFastDl("sound/Titan2.1/Content/Items/78/xmas_silent_night.mp3"));
	AssertFalse("a sound of the pack", Voice_IsFastDl("sound/Titan2.1/Content/Items/7/749.mp3"));
	AssertTrue("is remembered", WornPure_IsItemFile("sound/Titan2.1/Content/Items/22/xmas_jingle_bells.mp3"));
	AssertFalse("other spawn music is not", WornPure_IsItemFile("sound/Titan2.1/Content/Items/78/1.mp3"));
}

void Test_WornSlotKind()
{
	AssertTrue("emote", WornPure_SlotKind("emote3.function") == WornKind_Sprite);
	AssertTrue("spray", WornPure_SlotKind("spray1.function") == WornKind_Sprite);
	AssertTrue("the sound of a spray is no sprite", WornPure_SlotKind("spraysound.function") == WornKind_None);
	AssertTrue("battle call", WornPure_SlotKind("battlecall2.function") == WornKind_Battle);
	AssertTrue("medic call", WornPure_SlotKind("mediccry.function") == WornKind_Medic);
	AssertTrue("death cry", WornPure_SlotKind("deathcry.function") == WornKind_Death);
	AssertTrue("taunt reaction", WornPure_SlotKind("taunt.function") == WornKind_Taunt);
	AssertTrue("ubercharge reaction", WornPure_SlotKind("ubercharge.function") == WornKind_Uber);
	AssertTrue("trail", WornPure_SlotKind("trail.function") == WornKind_Trail);
	AssertTrue("mention sound", WornPure_SlotKind("mentionsound.function") == WornKind_Mention);
	AssertTrue("AFK sprite", WornPure_SlotKind("afksprite.function") == WornKind_Afk);
	AssertTrue("music", WornPure_SlotKind("dispenser.function") == WornKind_None);
	AssertTrue("another value of the slot", WornPure_SlotKind("emote1.name") == WornKind_None);
	AssertTrue("empty", WornPure_SlotKind("") == WornKind_None);
}

/** How many files Voice_Files gives; `first` gets the first one. */
static int VoiceFiles(const char[] category, const char[] itemFunction, char[] first, int maxlen)
{
	ArrayList files = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	Voice_Files(category, itemFunction, "Titan2.1/Content/Items/6/%s.mp3", files);
	first[0] = '\0';
	int count = files.Length;
	if (count > 0)
	{
		files.GetString(0, first, maxlen);
	}
	delete files;
	return count;
}

void Test_VoiceFiles()
{
	char first[PLATFORM_MAX_PATH];
	AssertEq("no table rows: one file", VoiceFiles("battle", "3000", first, sizeof(first)), 1);
	AssertStrEq("named after the function", first, "sound/Titan2.1/Content/Items/6/3000.mp3");
	AssertEq("one row, seven variants", VoiceFiles("battle", "1889", first, sizeof(first)), 7);
	AssertStrEq("the first variant", first, "sound/Titan2.1/Content/Items/6/1889/1.mp3");
	AssertEq("eleven variants, two digits", VoiceFiles("battle", "2085", first, sizeof(first)), 11);
	AssertStrEq("two digits", first, "sound/Titan2.1/Content/Items/6/2085/trager01.mp3");
	AssertEq("a row per class", VoiceFiles("battle", "1399", first, sizeof(first)), 9);
	AssertEq("another category has no rows", VoiceFiles("taunt", "1399", first, sizeof(first)), 1);
	// 36 variants in the table; the sniper's second is never played.
	AssertEq("death cry", VoiceFiles("death", "1395", first, sizeof(first)), 35);
	AssertEq("reversed death cry", VoiceFiles("death", "reversed", first, sizeof(first)), 9);
	AssertEq("unsafe name", VoiceFiles("battle", "../x", first, sizeof(first)), 0);
	AssertEq("empty slot", VoiceFiles("battle", "", first, sizeof(first)), 0);
	AssertEq("Explosion has no file (#2277)", VoiceFiles("taunt", TAUNT_EXPLOSION, first, sizeof(first)), 0);
	AssertEq("another kind with its number has", VoiceFiles("battle", TAUNT_EXPLOSION, first, sizeof(first)), 1);
}

// #2278: the first of the four never played.
void Test_VoiceDiscoTaunt()
{
	AssertFalse("a track of the Shred Alert", Voice_IsDiscoTaunt("1423"));
	AssertTrue("Aurea Carmina", Voice_IsDiscoTaunt("1424"));
	AssertTrue("the last one", Voice_IsDiscoTaunt("1427"));
	AssertFalse("the one after it", Voice_IsDiscoTaunt("1428"));
	AssertFalse("a name", Voice_IsDiscoTaunt("ws_laugh"));
	AssertFalse("empty slot", Voice_IsDiscoTaunt(""));
}

// #1690: two variants a day, and every variant has its turn.
void Test_VoiceDayVariant()
{
	for (int variants = 2; variants <= 11; variants++)
	{
		int seen;
		for (int day = 20000; day < 20000 + variants; day++)
		{
			int first = Voice_DayVariant(variants, false, day, 0);
			int second = Voice_DayVariant(variants, false, day, 1);
			AssertTrue("two different ones", first != second);
			AssertTrue("in range", first >= 1 && first <= variants && second >= 1 && second <= variants);
			seen |= (1 << first) | (1 << second);
		}
		AssertEq("every one has its turn", seen, (1 << (variants + 1)) - 2);
	}
	AssertEq("one variant", Voice_DayVariant(1, false, 20001, 0), 1);
	for (int day = 20000; day < 20004; day++)
	{
		AssertTrue("never the skipped second one", Voice_DayVariant(5, true, day, 0) != 2 && Voice_DayVariant(5, true, day, 1) != 2);
	}
}

/** The files of an item that are offered on this day. */
static int VoiceOffered(const char[] category, const char[] itemFunction)
{
	char path[PLATFORM_MAX_PATH];
	ArrayList files = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	Voice_Files(category, itemFunction, "Titan2.1/Content/Items/6/%s.mp3", files);
	int count;
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, path, sizeof(path));
		if (!Voice_IsResting(path))
		{
			count++;
		}
	}
	delete files;
	return count;
}

void Test_VoiceToday()
{
	char sound[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	for (int day = 20000; day < 20005; day++)
	{
		Voice_SetDay(day);
		AssertEq("two per class", VoiceOffered("death", "1395"), 18);
		AssertEq("two of eleven", VoiceOffered("battle", "2085"), 2);
		AssertEq("one per class: all of them", VoiceOffered("battle", "1399"), 9);
		AssertEq("no table rows: its one file", VoiceOffered("battle", "3000"), 1);
		AssertEq("sounds of the game: all of them", VoiceOffered("battle", "82"), 3);
		for (int class = 1; class <= 9; class++)
		{
			for (int i = 0; i < 8; i++)
			{
				AssertTrue("plays", Voice_Resolve("death", "1395", view_as<TFClassType>(class), "%s", sound, sizeof(sound)));
				FormatEx(path, sizeof(path), "sound/%s", sound);
				AssertFalse("offered today", Voice_IsResting(path));
			}
			// One file per class: the sniper's has no second variant to leave out.
			AssertTrue("reversed plays", Voice_Resolve("death", "reversed", view_as<TFClassType>(class), "%s", sound, sizeof(sound)));
		}
	}
}

// #4326: one Ubercharge Music at a time, the newest charge replaces the old one.
void Test_UberMusicTakes()
{
	AssertTrue("nothing playing, near", UberMusic_Takes(false, -1.0, 300.0));
	AssertTrue("nothing playing, far: as before", UberMusic_Takes(false, -1.0, 9000.0));
	AssertTrue("the same Medic's next Vaccinator charge", UberMusic_Takes(true, 2.5, 300.0));
	AssertTrue("the same Medic, far away", UberMusic_Takes(true, 2.5, 9000.0));
	AssertTrue("another Medic next to them", UberMusic_Takes(false, 2.5, 300.0));
	AssertFalse("another Medic out of hearing cuts nothing off", UberMusic_Takes(false, 2.5, UBERMUSIC_RANGE + 1.0));
	AssertTrue("the old track is over", UberMusic_Takes(false, UBERMUSIC_LENGTH, 9000.0));
}
