// titan-consumables: consumables whose effect is a command of another game
// mode plugin (legacy consumable/{pocketrtd,escapeticket,entryticket,
// juggernautdisc,drtrager,queuecutter,ssfss,slenderspecial,kickyourself}.sp).
// The other plugin may be missing on this server: Bridge_Available is checked
// before the consume, so the item is refused instead of used up for nothing.

#define SOUND_TICKET "Titan2.1/Content/Items/1/4.mp3"
#define QUEUE_POINTS 25
/** The boss profile of Slender Fortress that Item_DrTrager brings in the next round. */
#define TRAGER_PROFILE "drtrager"

static const char s_sBridges[][][] = {
	{ "Item_PocketRTD", "sm_forcertd" },
	{ LUCKYRTD_FUNCTION, "sm_forcertd" }, // rolled by luck.sp
	{ "Item_EscapeTicket", "sm_sf2_force_escape" },
	{ "Item_EntryTicket", "sm_sf2_setplaystate" },
	{ "Item_JuggernautDisc", "sm_juggernaut" },
	{ "Item_DrTrager", "sf2_boss_profile_override" },
	{ "Item_Slender_SpecialRound", "sf2_specialround_forceenable" }
};

void Bridge_Precache()
{
	PrecacheSound(SOUND_TICKET, true);
}

/** The command (or cvar) an item runs. False when `fn` is not a bridge item or has none here. */
bool Bridge_Command(const char[] fn, char[] command, int maxlen)
{
	command[0] = '\0';
	if (StrEqual(fn, "Item_QueueCutter"))
	{
		strcopy(command, maxlen, Gamemode_IsFF2() ? "ff2_addpoints" : Gamemode_IsVSH() ? "hale_addpoints" : "");
	}
	else if (StrEqual(fn, "Item_SSfSS"))
	{
		g_cvSsfssCommand.GetString(command, maxlen);
	}
	for (int i = 0; i < sizeof(s_sBridges); i++)
	{
		if (StrEqual(fn, s_sBridges[i][0]))
		{
			strcopy(command, maxlen, s_sBridges[i][1]);
		}
	}
	return command[0] != '\0';
}

/** True when the plugin that delivers `fn` is loaded. */
bool Bridge_Available(const char[] fn)
{
	char command[64];
	return Bridge_Command(fn, command, sizeof(command)) && (CommandExists(command) || FindConVar(command) != null);
}

/**
 * Special Round and Dr. Trager set the next Slender round, and the mode reads that once when the round starts.
 * Set already, by anyone: a second item would be spent for nothing, so it is refused (#2603).
 */
bool Bridge_CheckNextRound(int client, const char[] fn)
{
	bool special = StrEqual(fn, "Item_Slender_SpecialRound");
	if (!special && !StrEqual(fn, "Item_DrTrager"))
	{
		return true;
	}
	char command[64], value[64];
	Bridge_Command(fn, command, sizeof(command));
	ConVar setting = FindConVar(command);
	if (setting == null)
	{
		return true;
	}
	setting.GetString(value, sizeof(value));
	if (special ? setting.IntValue != 1 : !StrEqual(value, TRAGER_PROFILE, false))
	{
		return true;
	}
	Cons_Refuse(client, fn, false, "slender_next_round_set", special
		? "The next round is already a special round. The item was not consumed."
		: "Dr. Trager already comes in the next round. The item was not consumed.");
	return false;
}

/** Run the bridge command of `fn`. False when the item has no bridge here. */
bool Bridge_Apply(int client, const char[] fn)
{
	if (StrEqual(fn, "Item_KickYourself"))
	{
		KickClient(client, "You kicked yourself");
		return true;
	}
	char command[64];
	if (!Bridge_Available(fn) || !Bridge_Command(fn, command, sizeof(command)))
	{
		return false;
	}
	int userid = GetClientUserId(client);
	if (StrEqual(fn, "Item_JuggernautDisc") || StrEqual(fn, "Item_SSfSS"))
	{
		char steam3[32];
		GetClientAuthId(client, AuthId_Steam3, steam3, sizeof(steam3));
		ServerCommand("%s \"%s\"", command, steam3);
	}
	else if (StrEqual(fn, "Item_DrTrager"))
	{
		ServerCommand("%s %s", command, TRAGER_PROFILE);
	}
	else if (StrEqual(fn, "Item_Slender_SpecialRound"))
	{
		ServerCommand("%s 1", command);
	}
	else if (StrEqual(fn, "Item_QueueCutter"))
	{
		ServerCommand("%s #%d %d", command, userid, QUEUE_POINTS);
	}
	else if (StrEqual(fn, "Item_EntryTicket"))
	{
		ServerCommand("%s #%d 1", command, userid);
	}
	else
	{
		ServerCommand("%s #%d", command, userid);
	}
	if (StrEqual(fn, "Item_EscapeTicket") || StrEqual(fn, "Item_EntryTicket"))
	{
		EmitSoundToAll(SOUND_TICKET, client, SNDCHAN_BODY, _, _, 1.0, 100);
	}
	return true;
}
