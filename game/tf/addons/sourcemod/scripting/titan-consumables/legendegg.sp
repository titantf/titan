// titan-consumables: the Legend Eggs (titantf/titan#1075). Item_LegendEgg1 …
// Item_LegendEgg7 hatch the legend in that slot of the roster (Legend I … VII)
// through titan-legends' optional natives (<titan/legends>): on MvM and Attack
// on Teufort the nearest robot becomes the giant legend where the player aims
// (during a wave only), on a normal server a bot joins as the neutral legend.
// titan-legends owns every rule (the cap of legends out, the egg cooldown,
// titan_legends_eggs, the place); this module asks it before the consume
// (TitanLegends_CanSpawnFromEgg, so a refusal leaves the egg unspent), hatches
// when the consume is queued (TitanLegends_SpawnFromEgg; a refusal then gives
// the unit back), and refunds the egg when titan-legends reports that the
// neutral legend's bot never came (TitanLegends_OnEggFailed). Without
// titan-legends the egg is refused, not spent. Normal modes and MvM only: a
// boss, minigame or other special mode is refused here with its name in chat,
// and titan-legends refuses every map whose mode has no legends (#1125: Gun
// Game, Deathrun, TF2Ware...) and every Machine Attacks map (#1155: the story
// brings its own boss). Every refusal keeps the egg.

#define LEGEND_EGG_PREFIX "Item_LegendEgg"
#define LEGEND_EGG_EVENT_LEN 80

static int s_iLegendEggUser[MAXPLAYERS + 1];                      // userid of a player whose neutral legend is coming (0 = none)
static char s_sLegendEggEvent[MAXPLAYERS + 1][LEGEND_EGG_EVENT_LEN]; // its consume, refunded when the legend never comes

/** The roster slot (1-7) of a Legend Egg function; 0 when `fn` is not one. */
int LegendEgg_Slot(const char[] fn)
{
	int prefix = strlen(LEGEND_EGG_PREFIX);
	if (strncmp(fn, LEGEND_EGG_PREFIX, prefix) != 0 || strlen(fn) != prefix + 1)
	{
		return 0;
	}
	int slot = fn[prefix] - '0';
	return slot >= 1 && slot <= 7 ? slot : 0;
}

static bool LegendEgg_Available()
{
	return GetFeatureStatus(FeatureType_Native, "TitanLegends_CanSpawnFromEgg") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "TitanLegends_SpawnFromEgg") == FeatureStatus_Available;
}

/** The game mode's name for a chat line: sm_servertype, else "this game mode". */
static void LegendEgg_ModeName(char[] out, int maxlen)
{
	ConVar serverType = FindConVar("sm_servertype");
	out[0] = '\0';
	if (serverType != null)
	{
		serverType.GetString(out, maxlen);
		TrimString(out);
	}
	if (out[0] == '\0' || StrEqual(out, "Unknown", false))
	{
		strcopy(out, maxlen, "this game mode");
	}
}

/** The chat line of an egg refused by its game mode (#1125). */
static void LegendEgg_PrintWrongMode(int client)
{
	char mode[64];
	LegendEgg_ModeName(mode, sizeof(mode));
	Titan_PrintPlain(client, "\x07FF4040Legend Eggs can't hatch in %s. The item was not consumed.", mode);
}

/** Tell the player why the egg cannot hatch (the egg is not spent). */
static void LegendEgg_PrintRefusal(int client, TitanLegendsEgg result, int seconds)
{
	switch (result)
	{
		case TitanLegendsEgg_AlreadyAlive:
			Titan_PrintPlain(client, "\x07FF4040This server has the most legends it allows out at once. The item was not consumed.");
		case TitanLegendsEgg_Cooldown:
			Titan_PrintPlain(client, "\x07FF4040You hatched a Legend Egg recently: wait %d more %s. The item was not consumed.", seconds, seconds == 1 ? "second" : "seconds");
		case TitanLegendsEgg_BadPlace:
			Titan_PrintPlain(client, "\x07FF4040The legend does not fit where you aim. Aim at open ground. The item was not consumed.");
		case TitanLegendsEgg_NotLoaded:
			Titan_PrintPlain(client, "\x07FF4040The legends are not running right on this server. Try again on the next map. The item was not consumed.");
		case TitanLegendsEgg_UnknownLegend:
			Titan_PrintPlain(client, "\x07FF4040This server does not know this legend yet. Try again in a minute. The item was not consumed.");
		case TitanLegendsEgg_ModeOff:
			Titan_PrintPlain(client, "\x07FF4040Legend Eggs are off on this server. The item was not consumed.");
		case TitanLegendsEgg_NoWave:
			Titan_PrintPlain(client, "\x07FF4040A Legend Egg hatches during a wave: start the wave first. The item was not consumed.");
		case TitanLegendsEgg_WrongMode:
			LegendEgg_PrintWrongMode(client);
		case TitanLegendsEgg_StoryMap:
			Titan_PrintPlain(client, "\x07FF4040Legend Eggs can't hatch on Machine Attacks maps: the story brings its own boss. The item was not consumed.");
		default:
			Titan_PrintPlain(client, "\x07FF4040The legend cannot hatch right now. The item was not consumed.");
	}
}

/** Refusals before the consume: the egg is not spent. */
bool LegendEgg_CheckUsable(int client, const char[] fn)
{
	int slot = LegendEgg_Slot(fn);
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this.");
		return false;
	}
	if (!((Gamemode_IsNormalMode() && !Gamemode_IsDodgeball()) || Gamemode_IsMvM()))
	{
		LegendEgg_PrintWrongMode(client);
		Cons_Log(client, fn, "refuse kind=rule reason=mode");
		return false;
	}
	if (slot == 0 || !LegendEgg_Available())
	{
		Titan_PrintPlain(client, "\x07FF4040The legends are not running on this server. The item was not consumed.");
		Cons_Log(client, fn, "refuse kind=fault reason=legends_missing");
		return false;
	}
	int seconds = 0;
	TitanLegendsEgg result = TitanLegends_CanSpawnFromEgg(client, slot, seconds);
	if (result != TitanLegendsEgg_Ok)
	{
		LegendEgg_PrintRefusal(client, result, seconds);
		return false;
	}
	return true;
}

/** Applied consume `eventId`: hatch the legend. False = refund. */
bool LegendEgg_Apply(int client, const char[] fn, const char[] eventId)
{
	int slot = LegendEgg_Slot(fn);
	if (slot == 0 || !LegendEgg_Available() || !IsPlayerAlive(client))
	{
		return false;
	}
	char title[96], steamId[32], result[24];
	int seconds = 0;
	TitanLegendsEgg hatched = TitanLegends_SpawnFromEgg(client, slot, title, sizeof(title), seconds);
	if (!GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		strcopy(steamId, sizeof(steamId), "-");
	}
	LegendEgg_ResultName(hatched, result, sizeof(result));
	LogMessage("Legend Egg: %L steamid %s slot %d mode %s result %s", client, steamId, slot,
		Gamemode_IsMvM() ? "mvm" : "normal", result);
	if (hatched != TitanLegendsEgg_Ok)
	{
		LegendEgg_PrintRefusal(client, hatched, seconds);
		return false;
	}
	// A robot server's legend is out now; a normal server's bot joins in a moment.
	s_iLegendEggUser[client] = GetClientUserId(client);
	strcopy(s_sLegendEggEvent[client], sizeof(s_sLegendEggEvent[]), eventId);

	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s hatched \x07FFD700%s\x01!", name, title);
	PrintCenterTextAll("%s has hatched!", title);
	return true;
}

/** titan-legends: the neutral legend of an egg never came: give the egg back. */
public void TitanLegends_OnEggFailed(int userid, int slot)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client))
	{
		LogMessage("Legend Egg: the legend of slot %d never came and its user left: no refund", slot);
		return;
	}
	if (userid != s_iLegendEggUser[client])
	{
		return;
	}
	s_iLegendEggUser[client] = 0;
	char fn[24];
	Format(fn, sizeof(fn), "%s%d", LEGEND_EGG_PREFIX, slot);
	LogMessage("Legend Egg: the legend of slot %d never came: refund of %L's consume %s", slot, client, s_sLegendEggEvent[client]);
	Results_Undelivered(client, s_sLegendEggEvent[client], fn);
}

/** Short name of a result for the server log. */
static void LegendEgg_ResultName(TitanLegendsEgg result, char[] out, int maxlen)
{
	switch (result)
	{
		case TitanLegendsEgg_Ok: strcopy(out, maxlen, "ok");
		case TitanLegendsEgg_AlreadyAlive: strcopy(out, maxlen, "already_alive");
		case TitanLegendsEgg_Cooldown: strcopy(out, maxlen, "cooldown");
		case TitanLegendsEgg_BadPlace: strcopy(out, maxlen, "bad_place");
		case TitanLegendsEgg_NotLoaded: strcopy(out, maxlen, "not_loaded");
		case TitanLegendsEgg_UnknownLegend: strcopy(out, maxlen, "unknown_legend");
		case TitanLegendsEgg_ModeOff: strcopy(out, maxlen, "mode_off");
		case TitanLegendsEgg_NoWave: strcopy(out, maxlen, "no_wave");
		case TitanLegendsEgg_WrongMode: strcopy(out, maxlen, "wrong_mode");
		case TitanLegendsEgg_StoryMap: strcopy(out, maxlen, "story_map");
		default: strcopy(out, maxlen, "unknown");
	}
}
