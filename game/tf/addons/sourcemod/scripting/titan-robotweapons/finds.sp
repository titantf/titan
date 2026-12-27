// titan-robotweapons: weapons found while playing (#1838), in every mode. The
// game counts the active play of each player (on a team, alive, not AFK, no
// autoplay) and asks the site once per block of it (items.weapon.find). The
// site rolls whether there is a weapon and which stats it has, and puts it in
// the player's Titan inventory; the game shows it in chat. From there it is a
// kept weapon like any other: picked in the loadout it comes through loadout.sp.
// The rules are in finds-pure.sp. No finds where play pays nothing (#1728).

/** Seconds between two looks at who plays. */
#define FINDS_TICK 5

static ConVar s_cvFinds;
/** FindTime by Steam account. */
static StringMap s_hTimes;

void Finds_Start()
{
	s_cvFinds = CreateConVar("titan_weaponfinds", "1",
		"Players find weapons with random stats while they play, in every mode (#1838): 0 off, 1 on", _, true, 0.0, true, 1.0);
	s_hTimes = new StringMap();
	CreateTimer(float(FINDS_TICK), Finds_Tick, _, TIMER_REPEAT);
}

public Action Finds_Tick(Handle timer)
{
	if (!s_cvFinds.BoolValue || !g_bApi || TitanNoPay_Is())
	{
		return Plugin_Continue;
	}
	int day = GetTime() / 86400;
	for (int client = 1; client <= MaxClients; client++)
	{
		int account = RobotWeapons_IsHuman(client) ? GetSteamAccountID(client) : 0;
		if (account == 0 || !Finds_IsPlaying(GetClientTeam(client), IsPlayerAlive(client), TitanAfk_Is(client), TitanAutoplay_Is(client)))
		{
			continue;
		}
		FindTime time;
		Finds_Get(account, time);
		if (Finds_Add(time, FINDS_TICK, view_as<int>(TF2_GetPlayerClass(client)), day))
		{
			Finds_Ask(client, account, time, day);
		}
		Finds_Set(account, time);
	}
	return Plugin_Continue;
}

static void Finds_Get(int account, FindTime time)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	if (!s_hTimes.GetArray(key, time, sizeof(time)))
	{
		Finds_Reset(time);
	}
}

static void Finds_Set(int account, const FindTime time)
{
	char key[16];
	IntToString(account, key, sizeof(key));
	s_hTimes.SetArray(key, time, sizeof(time));
}

/** The block is full: the site rolls. */
static void Finds_Ask(int client, int account, FindTime time, int day)
{
	char path[PLATFORM_MAX_PATH], map[128], gamemode[64];
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map));
	TitanMode_ReadGamemode(gamemode, sizeof(gamemode));
	JSONObject payload = new JSONObject();
	payload.SetInt("seconds", time.active < FINDS_WAIT_MAX ? time.active : FINDS_WAIT_MAX);
	payload.SetInt("classType", Finds_Class(time));
	payload.SetString("gamemode", gamemode);
	payload.SetString("map", map);
	Finds_Asked(time, day);
	if (!TitanAPI_EmitWithCallback(client, TITAN_EV_ITEMS_WEAPON_FIND, payload, TITAN_EV_ITEMS_WEAPON_FIND_FLAGS, Finds_OnResult, account))
	{
		Finds_Failed(time);
	}
	delete payload;
}

/** The site's answer. The player may have left: the weapon is theirs all the same. */
public void Finds_OnResult(TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any account)
{
	if (status == TitanEvent_Retry)
	{
		return; // still on its way
	}
	FindTime time;
	Finds_Get(account, time);
	if ((status != TitanEvent_Applied && status != TitanEvent_Duplicate) || result == null)
	{
		LogMessage("weapon find of [U:1:%d]: no answer, status %d code %s", account, status, code[0] != '\0' ? code : "-");
		Finds_Failed(time);
		Finds_Set(account, time);
		return;
	}
	char word[16];
	Finds_Text(result, "outcome", word, sizeof(word));
	FindOutcome outcome = Finds_OutcomeOf(word);
	int left = Finds_Number(result, "left", -1);
	int asked = time.asked;
	Finds_Answered(time, outcome, Finds_Number(result, "waitSeconds", 0), left);
	Finds_Set(account, time);
	if (outcome == FindOutcome_Found)
	{
		Finds_Show(account, result, left);
		return;
	}
	LogMessage("weapon find of [U:1:%d]: %s after %d active seconds, asks again at %d", account, word[0] != '\0' ? word : "no outcome", asked, time.next);
}

/** Tells the player what they found and what it does, and the others that they did. */
static void Finds_Show(int account, JSONObject result, int left)
{
	char name[96], word[16], copy[32], tier[16], robot[96];
	Finds_Text(result, "name", name, sizeof(name));
	Finds_Text(result, "quality", word, sizeof(word));
	Finds_Text(result, "inventoryId", copy, sizeof(copy));
	Finds_Text(result, "tier", tier, sizeof(tier));
	Finds_Text(result, "robot", robot, sizeof(robot));
	TitanWeaponRarity rarity = TitanWeaponRarity_Common;
	TitanRarity_OfName(word, rarity);

	char stats[254], plain[254];
	Finds_Stats(result, stats, sizeof(stats), plain, sizeof(plain));
	LogMessage("weapon find of [U:1:%d]: \"%s\" (%s), %s, robot %s, is in the Titan inventory (copy %s), %d left today",
		account, name, word, plain, robot[0] != '\0' ? robot : "-", copy, left);

	int client = Finds_ClientOf(account);
	if (client == 0)
	{
		return;
	}
	char painted[TITAN_PAINTED_BYTES];
	TitanRarity_Paint(rarity, name, painted, sizeof(painted));
	Titan_PrintPlain(client, "You found %s while playing! It is in your Titan inventory.", painted);
	if (stats[0] != '\0')
	{
		Titan_PrintPlain(client, "%s", stats);
	}
	// The robot the site drew for a Mythic or Exotic one (#2929).
	if (robot[0] != '\0' && StrEqual(tier, "exotic"))
	{
		Titan_PrintPlain(client, "It turns you into a robot while you hold it: %s.", robot);
	}
	else if (robot[0] != '\0')
	{
		Titan_PrintPlain(client, "Its robot: %s.", robot);
	}
	if (left > 0)
	{
		Titan_PrintPlain(client, "Pick it in your loadout on titan.tf. You can find %d more today.", left);
	}
	else
	{
		Titan_PrintPlain(client, "Pick it in your loadout on titan.tf.");
	}
	char player[TITAN_CHAT_LINE_BYTES];
	TitanChat_StyledName(client, player, sizeof(player));
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other != client && RobotWeapons_IsHuman(other))
		{
			Titan_PrintNamed(other, "%s\x01 found %s while playing.", player, painted);
		}
	}
}

/** The stats as the site words them: in colour for chat, green for good and red for bad, and plain for the log. */
static void Finds_Stats(JSONObject result, char[] stats, int maxlen, char[] plain, int plainLen)
{
	stats[0] = '\0';
	plain[0] = '\0';
	if (!result.HasKey("stats") || result.IsNull("stats"))
	{
		return;
	}
	JSONArray list = view_as<JSONArray>(result.Get("stats"));
	for (int i = 0; i < list.Length && i < FINDS_STATS_MAX; i++)
	{
		JSONObject stat = view_as<JSONObject>(list.Get(i));
		char text[64];
		Finds_Text(stat, "text", text, sizeof(text));
		if (text[0] != '\0')
		{
			Format(stats, maxlen, "%s%s%s%s\x01", stats, i > 0 ? ", " : "", stat.GetBool("good") ? "\x0799FF99" : "\x07FF8080", text);
			Format(plain, plainLen, "%s%s%s", plain, i > 0 ? ", " : "", text);
		}
		delete stat;
	}
	delete list;
}

/** A text of the answer without colour tags, "" when it is not there. */
static void Finds_Text(JSONObject from, const char[] key, char[] text, int maxlen)
{
	text[0] = '\0';
	if (from.HasKey(key) && !from.IsNull(key))
	{
		from.GetString(key, text, maxlen);
		TitanAPI_SanitizeRemoteText(text, maxlen);
	}
}

/** A whole number of the answer, `none` when it is not there. */
static int Finds_Number(JSONObject from, const char[] key, int none)
{
	return from.HasKey(key) && !from.IsNull(key) ? from.GetInt(key) : none;
}

static int Finds_ClientOf(int account)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (RobotWeapons_IsHuman(client) && GetSteamAccountID(client) == account)
		{
			return client;
		}
	}
	return 0;
}
