// Tests of titan-api's pure logic (titan-api/pure.sp): the event type and
// counter key grammars, remote text sanitising, retry backoff, event ids,
// ordering chains, bootstrap type entries, batch result statuses and the
// counters.delta payload. Run by `bun run game:test:sm`.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <ripext>
#undef REQUIRE_PLUGIN
#include <titan/api>
#define REQUIRE_PLUGIN

#include "harness.sp"
#include "../titan-api/pure.sp"
#include "../titan-api/autoplay_pure.sp"
#include "../titan-api/class_picks_pure.sp"

public Plugin myinfo =
{
	name = "Titan tests: titan-api",
	author = "Titan",
	description = "SourceMod tests of titan-api/pure.sp, autoplay_pure.sp and class_picks_pure.sp",
	version = "1.0.0",
	url = "https://titan.tf"
};

static char s_Payload[16384];

public void OnPluginStart()
{
	Tests_Begin("titan-api");
	Tests_Run("IsValidEventType", Test_EventType);
	Tests_Run("IsValidCounterKey", Test_CounterKey);
	Tests_Run("SanitizeRemoteText", Test_Sanitize);
	Tests_Run("BackoffCeiling", Test_BackoffCeiling);
	Tests_Run("BackoffSeconds", Test_BackoffSeconds);
	Tests_Run("BatchRetryAfter", Test_BatchRetryAfter);
	Tests_Run("MissingWait", Test_MissingWait);
	Tests_Run("ListAppend, ListFind, ListRemove", Test_Lists);
	Tests_Run("BootstrapWait", Test_BootstrapWait);
	Tests_Run("Revs_IsNews (#6311)", Test_RevsIsNews);
	Tests_Run("Sync_IsBenignRetry", Test_BenignRetry);
	Tests_Run("SeqFromEventIdOf", Test_SeqFromEventId);
	Tests_Run("Outbox_ChainKey", Test_ChainKey);
	Tests_Run("Types_ParseEntry", Test_TypesParseEntry);
	Tests_Run("StatusFromString", Test_StatusFromString);
	Tests_Run("EffectiveStatus", Test_EffectiveStatus);
	Tests_Run("Counters_BuildPayload", Test_CountersPayload);
	Tests_Run("Counters_BuildPayload cap", Test_CountersPayloadCap);
	Tests_Run("Autoplay earned types and counters", Test_AutoplayEarned);
	Tests_Run("Autoplay_StripPayload lists", Test_AutoplayLists);
	Tests_Run("Autoplay_StripPayload keeps", Test_AutoplayKeeps);
	Tests_Run("Autoplay_StripPayload killers", Test_AutoplayKillers);
	Tests_Run("ClassPicks_Path", Test_ClassPicksPath);
	Tests_End();
}

/** A class's own loadout pick (#2024): which reads it can answer, and the key that says it is there. */
void Test_ClassPicksPath()
{
	char own[96], mark[96];
	AssertTrue("a field of a slot", ClassPicks_Path("loadout.slots.badge.itemRef", 2, own, sizeof(own), mark, sizeof(mark)));
	AssertTrue("the class's field", StrEqual(own, "loadout.classes.2.badge.itemRef"));
	AssertTrue("the class's mark", StrEqual(mark, "loadout.classes.2.badge.name"));
	AssertTrue("a whole slot (local write)", ClassPicks_Path("loadout.slots.trail", 9, own, sizeof(own), mark, sizeof(mark)));
	AssertTrue("the class's slot", StrEqual(own, "loadout.classes.9.trail"));
	AssertTrue("its mark", StrEqual(mark, "loadout.classes.9.trail.name"));
	AssertFalse("no class yet", ClassPicks_Path("loadout.slots.badge.name", 0, own, sizeof(own), mark, sizeof(mark)));
	AssertFalse("no such class", ClassPicks_Path("loadout.slots.badge.name", 10, own, sizeof(own), mark, sizeof(mark)));
	AssertFalse("the preset", ClassPicks_Path("loadout.preset", 2, own, sizeof(own), mark, sizeof(mark)));
	AssertFalse("no slot", ClassPicks_Path("loadout.slots.", 2, own, sizeof(own), mark, sizeof(mark)));
	AssertFalse("another section", ClassPicks_Path("wallet.credits", 2, own, sizeof(own), mark, sizeof(mark)));
	AssertTrue("a class's value", ClassPicks_IsPick("loadout.classes.4.badge.name"));
	AssertFalse("a shared value", ClassPicks_IsPick("loadout.slots.badge.name"));
}

static void Repeat(char[] out, int maxlen, int c, int count)
{
	int n = count < maxlen - 1 ? count : maxlen - 1;
	for (int i = 0; i < n; i++)
	{
		out[i] = c;
	}
	out[n] = '\0';
}

void Test_EventType()
{
	AssertTrue("items.equip", IsValidEventType("items.equip"));
	AssertTrue("a.b (shortest)", IsValidEventType("a.b"));
	AssertTrue("a.b.c.d (three dots)", IsValidEventType("a.b.c.d"));
	AssertTrue("store.buyItem (mixed case tail)", IsValidEventType("store.buyItem"));
	AssertFalse("ab (too short)", IsValidEventType("ab"));
	AssertFalse("items (no dot)", IsValidEventType("items"));
	AssertFalse("Items.equip (upper head)", IsValidEventType("Items.equip"));
	AssertFalse("items. (empty tail)", IsValidEventType("items."));
	AssertFalse("items..equip (empty segment)", IsValidEventType("items..equip"));
	AssertFalse("a.b.c.d.e (four dots)", IsValidEventType("a.b.c.d.e"));
	AssertFalse("items.e1 (digit)", IsValidEventType("items.e1"));
	AssertFalse("item_s.x (underscore)", IsValidEventType("item_s.x"));
	char type[80];
	Repeat(type, sizeof(type), 'a', 62);
	StrCat(type, sizeof(type), ".b");
	AssertFalse("64 characters (TYPE_LEN)", IsValidEventType(type));
	type[61] = '\0';
	StrCat(type, sizeof(type), ".b");
	AssertTrue("63 characters", IsValidEventType(type));
}

void Test_CounterKey()
{
	AssertTrue("xp", IsValidCounterKey("xp"));
	AssertTrue("xp:kill", IsValidCounterKey("xp:kill"));
	AssertTrue("xp:kill:afk", IsValidCounterKey("xp:kill:afk"));
	AssertTrue("stat:a:b:c (three parts)", IsValidCounterKey("stat:a:b:c"));
	AssertTrue("xp:a-b_C9", IsValidCounterKey("xp:a-b_C9"));
	AssertTrue("legend:do:kill:scout:13:blu (five parts)", IsValidCounterKey("legend:do:kill:scout:13:blu"));
	AssertTrue("legend:do:<id>:kill:scout:13:blu (six parts)", IsValidCounterKey("legend:do:65f1c0ffee0000000000abcd:kill:scout:13:blu"));
	AssertFalse("stat:a:b:c:d:e:f:g (seven parts)", IsValidCounterKey("stat:a:b:c:d:e:f:g"));
	AssertFalse("empty", IsValidCounterKey(""));
	AssertFalse("Xp (upper head)", IsValidCounterKey("Xp"));
	AssertFalse("xp: (empty part)", IsValidCounterKey("xp:"));
	AssertFalse("xp::a (empty part)", IsValidCounterKey("xp::a"));
	AssertFalse("xp:a.b (dot)", IsValidCounterKey("xp:a.b"));
	char key[96], part[72];
	Repeat(part, sizeof(part), 'z', 64);
	Format(key, sizeof(key), "xp:%s", part);
	AssertTrue("64 character part", IsValidCounterKey(key));
	Repeat(part, sizeof(part), 'z', 65);
	Format(key, sizeof(key), "xp:%s", part);
	AssertFalse("65 character part", IsValidCounterKey(key));
}

void Test_Sanitize()
{
	char text[128];
	strcopy(text, sizeof(text), "{red}Hello{default} world");
	SanitizeRemoteText(text, sizeof(text));
	AssertStrEq("color tags", text, "Hello world");

	strcopy(text, sizeof(text), "a_b_c");
	text[1] = 0x01;
	text[3] = 0x7F;
	SanitizeRemoteText(text, sizeof(text));
	AssertStrEq("control bytes", text, "abc");

	strcopy(text, sizeof(text), "{not closed");
	SanitizeRemoteText(text, sizeof(text));
	AssertStrEq("unclosed brace kept", text, "{not closed");

	strcopy(text, sizeof(text), "{a b} c");
	SanitizeRemoteText(text, sizeof(text));
	AssertStrEq("brace with a space kept", text, "{a b} c");

	char tag[64];
	Repeat(tag, sizeof(tag), 'x', 40);
	Format(text, sizeof(text), "{%s}", tag);
	SanitizeRemoteText(text, sizeof(text));
	AssertEq("tag over 32 characters kept (length)", strlen(text), 42);

	strcopy(text, sizeof(text), "abcdef");
	SanitizeRemoteText(text, 4);
	AssertStrEq("cut to maxlen", text, "abc");
}

void Test_BackoffCeiling()
{
	AssertEq("attempt 0", BackoffCeiling(0), 1);
	AssertEq("attempt 1", BackoffCeiling(1), 2);
	AssertEq("attempt 5", BackoffCeiling(5), 32);
	AssertEq("attempt 6 (capped)", BackoffCeiling(6), BACKOFF_CAP_SECONDS);
	AssertEq("attempt 100 (capped)", BackoffCeiling(100), BACKOFF_CAP_SECONDS);
}

void Test_BackoffSeconds()
{
	bool inRange = true;
	for (int i = 0; i < 200; i++)
	{
		int s = BackoffSeconds(3);
		if (s < 0 || s > 8)
		{
			inRange = false;
		}
		s = BackoffSeconds(50);
		if (s < 0 || s > BACKOFF_CAP_SECONDS)
		{
			inRange = false;
		}
	}
	AssertTrue("full jitter stays within [0, ceiling]", inRange);
}

void Test_BatchRetryAfter()
{
	AssertEq("502 without a header", BatchRetryAfter(502, 0), 0);
	AssertEq("503 asks for 2 s", BatchRetryAfter(503, 2), 2);
	AssertEq("502 asks for a minute", BatchRetryAfter(502, 60), SERVER_ERROR_WAIT_CAP);
	AssertEq("429 counts in full", BatchRetryAfter(429, 60), 60);
}

static bool WaitWithin(int tries, int low, int high)
{
	for (int i = 0; i < 200; i++)
	{
		int s = MissingWait(tries);
		if (s < low || s > high)
		{
			return false;
		}
	}
	return true;
}

/** A missing part is asked for again with about the next check for news, then less and less often (#3454). */
void Test_MissingWait()
{
	AssertTrue("first about 20 s", WaitWithin(0, 15, 25));
	AssertTrue("then about 40 s", WaitWithin(1, 30, 50));
	AssertTrue("then about 80 s", WaitWithin(2, 60, 100));
	AssertTrue("then about 160 s", WaitWithin(3, 120, 200));
	AssertTrue("never longer", WaitWithin(50, 120, 200));
}

void Test_Lists()
{
	char list[32];
	list[0] = '\0';
	AssertEq("nothing in an empty list", ListFind(list, "quests"), -1);
	ListRemove(list, "quests");
	AssertTrue("still empty", StrEqual(list, ""));
	ListAppend(list, sizeof(list), "groupquests");
	ListAppend(list, sizeof(list), "quests");
	ListAppend(list, sizeof(list), "bans");
	AssertTrue("three", StrEqual(list, "groupquests,quests,bans"));
	AssertEq("the whole name, not the end of another", ListFind(list, "quests"), 12);
	AssertEq("not the start of another", ListFind(list, "group"), -1);
	AssertEq("no name", ListFind(list, ""), -1);
	ListRemove(list, "quests");
	AssertTrue("the middle one is out", StrEqual(list, "groupquests,bans"));
	ListRemove(list, "bans");
	AssertTrue("the last one is out", StrEqual(list, "groupquests"));
	ListAppend(list, sizeof(list), "bans");
	ListRemove(list, "groupquests");
	AssertTrue("the first one is out", StrEqual(list, "bans"));
	ListRemove(list, "bans");
	AssertTrue("empty again", StrEqual(list, ""));
}

/** A new community week reaches the server soon after the old one ends. */
void Test_BootstrapWait()
{
	AssertEq("the week ends later", BootstrapWait(86400, 20, 300), 300);
	AssertEq("the week ends in two minutes", BootstrapWait(120, 20, 300), 140);
	AssertEq("the week ends now", BootstrapWait(0, 20, 300), 20);
	AssertEq("the end and the spread are past the usual time", BootstrapWait(290, 20, 300), 300);
	AssertEq("the week is over, or there is none", BootstrapWait(-1, 20, 300), 300);
}

void Test_RevsIsNews()
{
	AssertFalse("the bootstrap in hand has it", Revs_IsNews("a1", "a1", ""));
	AssertTrue("a boost was placed", Revs_IsNews("b2", "a1", ""));
	AssertFalse("asked for already", Revs_IsNews("b2", "a1", "b2"));
	AssertTrue("the next change", Revs_IsNews("c3", "a1", "b2"));
	AssertTrue("back to the boosts from before", Revs_IsNews("a1", "b2", "b2"));
	AssertTrue("a bootstrap from before the update", Revs_IsNews("a1", "", ""));
	AssertFalse("an older API sends none", Revs_IsNews("", "a1", ""));
}

void Test_BenignRetry()
{
	AssertTrue("BATCH_TIME_BUDGET", Sync_IsBenignRetry("BATCH_TIME_BUDGET"));
	AssertTrue("BLOCKED_BY_PREVIOUS", Sync_IsBenignRetry("BLOCKED_BY_PREVIOUS"));
	AssertTrue("BATCH_IN_PROGRESS", Sync_IsBenignRetry("BATCH_IN_PROGRESS"));
	AssertFalse("GAP", Sync_IsBenignRetry("GAP"));
	AssertFalse("lower case", Sync_IsBenignRetry("batch_time_budget"));
	AssertFalse("empty", Sync_IsBenignRetry(""));
}

void Test_SeqFromEventId()
{
	AssertEq("own id", SeqFromEventIdOf("abc", "abc:42"), 42);
	AssertEq("other install", SeqFromEventIdOf("abc", "abd:42"), 0);
	AssertEq("no colon", SeqFromEventIdOf("abc", "abc42"), 0);
	AssertEq("shorter id", SeqFromEventIdOf("abc", "ab:1"), 0);
	AssertEq("no seq", SeqFromEventIdOf("abc", "abc:"), 0);
}

void Test_ChainKey()
{
	char chain[72];
	Outbox_ChainKey("76561198000000001", "items.equip", chain, sizeof(chain));
	AssertStrEq("player row", chain, "76561198000000001");
	Outbox_ChainKey("", "casino.jackpotDraw", chain, sizeof(chain));
	AssertStrEq("server-scoped row", chain, "#casino.jackpotDraw");
	Outbox_ChainKey("", "mvm.wave", chain, sizeof(chain));
	AssertStrEq("MvM wave", chain, "#mvm.wave");
	Outbox_ChainKey("", "mvm.mission.complete", chain, sizeof(chain));
	AssertStrEq("MvM mission end waits for its waves", chain, "#mvm.wave");
	Outbox_ChainKey("", "mvm.wave.cash", chain, sizeof(chain));
	AssertStrEq("money after a wave waits for that wave", chain, "#mvm.wave");
}

void Test_TypesParseEntry()
{
	char cls[32];
	bool immediate = false;
	bool serverScoped = false;
	int v = 1;
	Types_ParseEntry("store|1|0|3", cls, sizeof(cls), immediate, serverScoped, v);
	AssertStrEq("class", cls, "store");
	AssertTrue("immediate", immediate);
	AssertFalse("serverScoped", serverScoped);
	AssertEq("v", v, 3);

	immediate = false;
	serverScoped = false;
	v = 1;
	Types_ParseEntry("progress", cls, sizeof(cls), immediate, serverScoped, v);
	AssertStrEq("class only", cls, "progress");
	AssertFalse("class only: immediate untouched", immediate);
	AssertEq("class only: v untouched", v, 1);

	Types_ParseEntry("casino|0|1|0", cls, sizeof(cls), immediate, serverScoped, v);
	AssertTrue("serverScoped", serverScoped);
	AssertEq("v 0 clamps to 1", v, 1);
	Types_ParseEntry("casino|0|1|-5", cls, sizeof(cls), immediate, serverScoped, v);
	AssertEq("negative v clamps to 1", v, 1);
}

void Test_StatusFromString()
{
	AssertEq("applied", StatusFromString("applied"), TitanEvent_Applied);
	AssertEq("duplicate", StatusFromString("duplicate"), TitanEvent_Duplicate);
	AssertEq("rejected", StatusFromString("rejected"), TitanEvent_Rejected);
	AssertEq("expired", StatusFromString("expired"), TitanEvent_Expired);
	AssertEq("unknown is a retry", StatusFromString("retry"), TitanEvent_Retry);
	AssertEq("empty is a retry", StatusFromString(""), TitanEvent_Retry);
}

static void ExpectEffective(const char[] text, const char[] status, const char[] original, const char[] expected)
{
	JSONObject r = new JSONObject();
	r.SetString("status", status);
	if (original[0] != '\0')
	{
		r.SetString("original", original);
	}
	char out[16];
	EffectiveStatus(r, out, sizeof(out));
	delete r;
	AssertStrEq(text, out, expected);
}

void Test_EffectiveStatus()
{
	ExpectEffective("applied", "applied", "", "applied");
	ExpectEffective("duplicate without original", "duplicate", "", "duplicate");
	ExpectEffective("duplicate of applied", "duplicate", "applied", "duplicate");
	ExpectEffective("duplicate of rejected", "duplicate", "rejected", "rejected");
	ExpectEffective("duplicate of expired", "duplicate", "expired", "expired");
	ExpectEffective("original ignored on rejected", "rejected", "applied", "rejected");
}

void Test_CountersPayload()
{
	StringMap counters = new StringMap();
	counters.SetValue("xp:kill", 1500);
	counters.SetValue("stat:deaths", 0);
	counters.SetValue("stat:kills", 2);
	ArrayList included = new ArrayList(ByteCountToCells(KEY_LEN));
	bool ok = Counters_BuildPayload(counters, 100, 160, included, s_Payload, sizeof(s_Payload));
	AssertTrue("built", ok);
	AssertEq("every visited key is included", included.Length, 3);
	AssertEq("starts with the sorted counters key", StrContains(s_Payload, "{\"counters\":["), 0);
	AssertTrue("xp:kill entry", StrContains(s_Payload, "{\"delta\":1500,\"key\":\"xp:kill\"}") != -1);
	AssertTrue("stat:kills entry", StrContains(s_Payload, "{\"delta\":2,\"key\":\"stat:kills\"}") != -1);
	AssertEq("zero counter left out", StrContains(s_Payload, "stat:deaths"), -1);
	AssertTrue("from and to", StrContains(s_Payload, "],\"from\":100,\"to\":160}") != -1);

	StringMap zeros = new StringMap();
	zeros.SetValue("xp:kill", 0);
	included.Clear();
	AssertFalse("only zero counters", Counters_BuildPayload(zeros, 1, 2, included, s_Payload, sizeof(s_Payload)));
	AssertEq("zero key still included", included.Length, 1);
	delete zeros;
	delete counters;
	delete included;
}

void Test_CountersPayloadCap()
{
	StringMap counters = new StringMap();
	char key[32];
	for (int i = 0; i < 250; i++)
	{
		Format(key, sizeof(key), "stat:k%d", i);
		counters.SetValue(key, 1);
	}
	ArrayList included = new ArrayList(ByteCountToCells(KEY_LEN));
	AssertTrue("built", Counters_BuildPayload(counters, 1, 2, included, s_Payload, sizeof(s_Payload)));
	AssertEq("at most 200 counters per event", included.Length, 200);
	delete counters;
	delete included;
}

/* ---------------- nothing earned while the server plays (#1417) ------------- */

/** A payload from text, the players "1" and "3" being played for; the JSON it leaves goes in s_Payload. */
static bool Strip(const char[] type, const char[] json)
{
	StringMap playing = new StringMap();
	playing.SetValue("1", 1);
	playing.SetValue("3", 3);
	JSONObject payload = JSONObject.FromString(json);
	bool allowed = Autoplay_StripPayload(type, payload, playing);
	payload.ToString(s_Payload, sizeof(s_Payload), JSON_COMPACT | JSON_SORT_KEYS);
	delete payload;
	delete playing;
	return allowed;
}

void Test_AutoplayEarned()
{
	AssertTrue("loot pays", Autoplay_IsEarnedType("economy.loot"));
	AssertTrue("dodgeball kill pays", Autoplay_IsEarnedType("dodgeball.kill"));
	AssertTrue("a won Showdown pays", Autoplay_IsEarnedType("store.showdown.win"));
	AssertFalse("chat goes out", Autoplay_IsEarnedType("chat.message"));
	AssertFalse("own play time before the takeover goes out", Autoplay_IsEarnedType("maps.playtime"));
	AssertFalse("counters queued before the takeover go out", Autoplay_IsEarnedType("counters.delta"));
	AssertTrue("time on the server counts", Autoplay_CounterCounts("playtime:seconds"));
	AssertTrue("the New Year show counts for its contract", Autoplay_CounterCounts("challenge:64f000000000000000000001"));
	AssertTrue("and for one with several objectives", Autoplay_CounterCounts("challenge:64f000000000000000000001:2"));
	AssertFalse("no challenge card", Autoplay_CounterCounts("card:64f000000000000000000001"));
	AssertTrue("the wave they were there for", Autoplay_CounterCounts("xp:waveCompleted"));
	AssertTrue("a lost one too", Autoplay_CounterCounts("xp:waveFinished"));
	AssertTrue("and the mission", Autoplay_CounterCounts("xp:missionCompleted"));
	AssertFalse("no XP", Autoplay_CounterCounts("xp:kill"));
	AssertFalse("no stats", Autoplay_CounterCounts("stat:kills"));
}

void Test_AutoplayLists()
{
	AssertTrue("others keep the quest", Strip("missions.complete", "{\"players\":[\"1\",\"2\",\"3\"]}"));
	AssertTrue("only the real player is left", StrEqual(s_Payload, "{\"players\":[\"2\"]}"));
	AssertFalse("nobody played the quest", Strip("missions.complete", "{\"players\":[\"1\",\"3\"]}"));
	AssertTrue("rows", Strip("mvm.challenge.complete", "{\"players\":[{\"steamId\":\"3\"},{\"steamId\":\"4\"}]}"));
	AssertTrue("only the real row is left", StrEqual(s_Payload, "{\"players\":[{\"steamId\":\"4\"}]}"));
	AssertTrue("a round without players still ended", Strip("maps.round.end", "{\"players\":[{\"steamId\":\"1\"}]}"));
	AssertTrue("empty list", StrEqual(s_Payload, "{\"players\":[]}"));
	AssertTrue("an empty list stays as it was", Strip("missions.complete", "{\"players\":[]}"));
	AssertTrue("events without players", Strip("maps.kills", "{\"kills\":[]}"));
}

void Test_AutoplayKeeps()
{
	AssertTrue("the wave goes out", Strip("mvm.wave", "{\"players\":[{\"steamId\":\"3\"},{\"steamId\":\"4\"}]}"));
	AssertTrue("with who is AFK at its end", StrEqual(s_Payload, "{\"players\":[{\"steamId\":\"3\"},{\"steamId\":\"4\"}]}"));
	AssertTrue("the money after a wave goes out", Strip("mvm.wave.cash", "{\"players\":[{\"cash\":5,\"steamId\":\"3\"}]}"));
	AssertTrue("to who picked it up", StrEqual(s_Payload, "{\"players\":[{\"cash\":5,\"steamId\":\"3\"}]}"));
	AssertTrue("the mission goes out when all are AFK at its end", Strip("mvm.mission.complete", "{\"players\":[\"1\",\"3\"]}"));
	AssertTrue("with all of them", StrEqual(s_Payload, "{\"players\":[\"1\",\"3\"]}"));
	AssertTrue("loot goes out", Strip("legend.loot", "{\"hitters\":[{\"steamId\":\"1\"}]}"));
	AssertTrue("to who hit the legend before", StrEqual(s_Payload, "{\"hitters\":[{\"steamId\":\"1\"}]}"));
}

void Test_AutoplayKillers()
{
	AssertTrue("the legend still died", Strip("legend.killed", "{\"killer\":\"1\",\"killerClass\":3,\"legend\":\"x\"}"));
	AssertTrue("without a killer", StrEqual(s_Payload, "{\"killer\":null,\"legend\":\"x\"}"));
	AssertTrue("a real killer stays", Strip("legend.killed", "{\"killer\":\"2\",\"killerClass\":3}"));
	AssertTrue("with the class", StrEqual(s_Payload, "{\"killer\":\"2\",\"killerClass\":3}"));
	AssertTrue("no killer at all", Strip("legend.killed", "{\"killer\":null}"));
	AssertFalse("target shot by the server", Strip("minigames.target.win", "{\"killerSteamId\":\"3\",\"winners\":[\"2\"]}"));
}
