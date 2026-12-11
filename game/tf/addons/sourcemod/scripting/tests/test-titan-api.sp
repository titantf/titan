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

public Plugin myinfo =
{
	name = "Titan tests: titan-api",
	author = "Titan",
	description = "SourceMod tests of titan-api/pure.sp",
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
	Tests_Run("Sync_IsBenignRetry", Test_BenignRetry);
	Tests_Run("SeqFromEventIdOf", Test_SeqFromEventId);
	Tests_Run("Outbox_ChainKey", Test_ChainKey);
	Tests_Run("Types_ParseEntry", Test_TypesParseEntry);
	Tests_Run("StatusFromString", Test_StatusFromString);
	Tests_Run("EffectiveStatus", Test_EffectiveStatus);
	Tests_Run("Counters_BuildPayload", Test_CountersPayload);
	Tests_Run("Counters_BuildPayload cap", Test_CountersPayloadCap);
	Tests_End();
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
	AssertFalse("stat:a:b:c:d (four parts)", IsValidCounterKey("stat:a:b:c:d"));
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
