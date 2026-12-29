// titan-consumables: consumables whose effect is a command of another game
// mode plugin (legacy consumable/{pocketrtd,escapeticket,entryticket,
// juggernautdisc,drtrager,queuecutter,ssfss,slenderspecial,kickyourself}.sp).
// The other plugin may be missing on this server: Bridge_Available is checked
// before the consume, so the item is refused instead of used up for nothing.

#define SOUND_TICKET "Titan2.1/Content/Items/1/4.mp3"
#define QUEUE_POINTS 25
#define NEXTROUND_SPECIAL "Item_Slender_SpecialRound"

static const char s_sBridges[][][] = {
	{ "Item_PocketRTD", "sm_forcertd" },
	{ LUCKYRTD_FUNCTION, "sm_forcertd" }, // rolled by luck.sp
	{ "Item_EscapeTicket", "sm_sf2_force_escape" },
	{ "Item_EntryTicket", "sm_sf2_setplaystate" },
	{ "Item_JuggernautDisc", "sm_juggernaut" },
	{ "Item_DrTrager", "sf2_boss_profile_override" },
	{ "Item_Slender_SpecialRound", "sf2_specialround_forceenable" }
};

/**
 * The items that set the next Slender round. Who used one is kept until the mode takes the setting: when
 * the map ends before that round, the item goes back to them.
 */
static const char s_sNextRound[][] = { "Item_DrTrager", NEXTROUND_SPECIAL };
static ConVar s_cvNextRound[sizeof(s_sNextRound)];         // hooked at the first use
static int s_iNextRoundUser[sizeof(s_sNextRound)];         // a client, 0 = nothing to give back
static char s_sNextRoundEvent[sizeof(s_sNextRound)][80];   // its consume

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
		// The Saxton Hale plugin, which also picks Death on Deathrun maps, has its command only with the sm_
		// in front: without it the item was refused there as if no such plugin ran.
		strcopy(command, maxlen, Gamemode_IsFF2() ? "ff2_addpoints" : Gamemode_IsVSHPlugin() ? "sm_hale_addpoints" : "");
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
 * A boxing map picks one of its own boxing bosses whatever is set, so Dr. Trager never comes there (#4302).
 */
bool Bridge_CheckNextRound(int client, const char[] fn)
{
	bool special = StrEqual(fn, NEXTROUND_SPECIAL);
	if (!special && !StrEqual(fn, "Item_DrTrager"))
	{
		return true;
	}
	if (!special && GetFeatureStatus(FeatureType_Native, "SF2_IsBoxingMap") == FeatureStatus_Available && SF2_IsBoxingMap())
	{
		Cons_Refuse(client, fn, false, "slender_boxing", "This map only has boxing bosses, so Dr. Trager cannot come. The item was not consumed.");
		return false;
	}
	char command[64], value[64];
	Bridge_Command(fn, command, sizeof(command));
	ConVar setting = FindConVar(command);
	if (setting == null)
	{
		return true;
	}
	setting.GetString(value, sizeof(value));
	if (!Slender_NextRoundSet(special, value))
	{
		return true;
	}
	Cons_Refuse(client, fn, false, "slender_next_round_set", special
		? "The next round is already a special round. The item was not consumed."
		: "Dr. Trager already comes in the next round. The item was not consumed.");
	return false;
}

/** Special Round or Dr. Trager was used: remember by whom until the mode takes it. */
void Bridge_WatchNextRound(int client, const char[] fn, const char[] eventId)
{
	char command[64];
	for (int i = 0; i < sizeof(s_sNextRound); i++)
	{
		if (!StrEqual(fn, s_sNextRound[i]) || !Bridge_Command(fn, command, sizeof(command)))
		{
			continue;
		}
		if (s_cvNextRound[i] == null)
		{
			s_cvNextRound[i] = FindConVar(command);
			if (s_cvNextRound[i] == null)
			{
				return;
			}
			s_cvNextRound[i].AddChangeHook(Bridge_OnNextRoundChanged);
		}
		Bridge_SettleNextRound(i); // two uses at the same moment: only the last one is watched
		s_iNextRoundUser[i] = client;
		strcopy(s_sNextRoundEvent[i], sizeof(s_sNextRoundEvent[]), eventId);
		Results_Keep(client, eventId, fn);
	}
}

/** The use for setting `i` is over: a restart gives nothing back any more. */
static void Bridge_SettleNextRound(int i)
{
	if (s_iNextRoundUser[i] != 0)
	{
		s_iNextRoundUser[i] = 0;
		Keep_Drop(s_sNextRoundEvent[i]);
	}
}

/** The plugin is unloaded: the use stays in the file and is refunded, so its round must not come as well. */
void Bridge_OnPluginEnd()
{
	for (int i = 0; i < sizeof(s_sNextRound); i++)
	{
		if (s_iNextRoundUser[i] != 0)
		{
			s_iNextRoundUser[i] = 0; // first, or the change hook takes the use out of the file
			s_cvNextRound[i].RestoreDefault();
		}
	}
}

/** The mode took the setting (its next round starts), or somebody changed it: nothing to give back any more. */
public void Bridge_OnNextRoundChanged(ConVar setting, const char[] oldValue, const char[] newValue)
{
	for (int i = 0; i < sizeof(s_sNextRound); i++)
	{
		if (s_cvNextRound[i] == setting && !Slender_NextRoundSet(StrEqual(s_sNextRound[i], NEXTROUND_SPECIAL), newValue))
		{
			Bridge_SettleNextRound(i);
		}
	}
}

/** The map ends before the next round: the item goes back and its setting is cleared. Who leaves before it gets nothing back, the round still comes. */
void Bridge_OnLeaving(int client, bool mapChange)
{
	for (int i = 0; i < sizeof(s_sNextRound); i++)
	{
		if (s_iNextRoundUser[i] != client)
		{
			continue;
		}
		if (!mapChange || !Cons_IsHuman(client))
		{
			Bridge_SettleNextRound(i);
		}
		else
		{
			s_iNextRoundUser[i] = 0;
			s_cvNextRound[i].RestoreDefault(); // else it would also work on the next Slender map
			Results_Undelivered(client, s_sNextRoundEvent[i], s_sNextRound[i]);
		}
	}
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
	if (StrEqual(fn, "Item_PocketRTD"))
	{
		return RtdAll_Force(client, ""); // refused (already in a roll, dead): refunded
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
