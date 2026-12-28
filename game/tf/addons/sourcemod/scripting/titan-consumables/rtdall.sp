// titan-consumables: the server-wide RTD items (titantf/titan#1340).
//   Chaos RTD             every living player gets a different random RTD perk
//   Same RTD              every living player gets the same random RTD perk
//   Necro Smash Everyone  RTD's Necro Mash on every living player (friend or
//                         foe caught in a smash dies too, the user included)
// RTD 2.5.5 delivers them through its native RTD2_Force, which tells whether the
// player rolled: someone already in a roll keeps theirs. When nobody rolled the
// item is refunded. Without the native its console command
// `sm_forcertd #userid <token>` does it, unchecked. They work only
// where RTD runs (Slots_ModeAllows) and never in boss modes. The perks come from
// RTD's own perk list (configs/rtd2_perks.default.cfg) without the perks of
// `sm_rtd2_disabled` and the Wasted Roll; a random pick only uses perks made
// for every class and weapon (Chaos also takes the player's class-only perks).
// The three and the Grand Finale (finale.sp) share one server cooldown (titan_consumables_rtdall_cooldown, from
// the last use), and each use is called out to the whole server.

// From RTD 2.5.5 scripting/include/rtd2.inc, without the include (optional: gamemode.sp).
native int RTD2_Force(int client, const char[] sQuery, int iTime = -1, int iInitiator = 0);
#define RTDALL_FORCE_SUCCESS 0 // RTDForce_Success

#define RTDALL_NECRO_TOKEN "necromash"
#define RTDALL_PERKS_FILE "configs/rtd2_perks.default.cfg"
#define RTDALL_SOUND "misc/halloween/spell_skeleton_horde_rise.wav"

enum struct RtdPerk
{
	char token[32];
	char name[48];
	bool good; // RTD counts it as a good perk
	char classes[48]; // "0" = every class, else TFClassType numbers ("1, 2, 3")
}

static ArrayList s_hPerks; // RtdPerk, every perk of RTD's list (read once per map)
static int s_iRtdAllAt;    // GetTime() of the last server-wide RTD item (0 = never)

void RtdAll_Precache()
{
	PrecacheSound(RTDALL_SOUND);
	delete s_hPerks; // read again on the next use: the server may have a new perk list
}

/** One of the three items of this module. */
bool RtdAll_Is(const char[] fn)
{
	return StrEqual(fn, RTDALL_CHAOS) || StrEqual(fn, RTDALL_SAME) || StrEqual(fn, RTDALL_NECRO);
}

/** RTD is loaded here (its force command exists). */
bool RtdAll_Available()
{
	return CommandExists("sm_forcertd");
}

/** Seconds until anyone on this server can use another server-wide RTD item (0 = now). */
int RtdAll_CooldownLeft()
{
	return Cons_CooldownLeft(s_iRtdAllAt, g_cvRtdAllCooldown);
}

/** RTD's perk list (tokens, names, classes) from its perk config, read once per map. */
static ArrayList RtdAll_Perks()
{
	if (s_hPerks != null)
	{
		return s_hPerks;
	}
	s_hPerks = new ArrayList(sizeof(RtdPerk));
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), RTDALL_PERKS_FILE);
	KeyValues kv = new KeyValues("Effects");
	if (!kv.ImportFromFile(path) || !kv.GotoFirstSubKey())
	{
		LogError("Server-wide RTD items: could not read the RTD perk list %s", path);
		delete kv;
		return s_hPerks;
	}
	RtdPerk perk;
	char weapons[64];
	do
	{
		kv.GetString("token", perk.token, sizeof(perk.token));
		kv.GetString("name", perk.name, sizeof(perk.name));
		perk.good = kv.GetNum("good") == 1;
		kv.GetString("class", perk.classes, sizeof(perk.classes), "0");
		kv.GetString("weapons", weapons, sizeof(weapons), "0");
		TrimString(perk.classes);
		TrimString(weapons);
		// Perks for some weapons only are left out: a forced one does nothing without them.
		if (perk.token[0] != '\0' && StrEqual(weapons, "0"))
		{
			s_hPerks.PushArray(perk);
		}
	} while (kv.GotoNextKey());
	delete kv;
	return s_hPerks;
}

/** `token` is in RTD's `sm_rtd2_disabled` list (comma separated tokens), or the Idle server does not have it. */
static bool RtdAll_IsDisabled(const char[] token)
{
	if (TitanRtdIdle_Is() && !TitanRtdIdle_Allowed(token))
	{
		return true;
	}
	ConVar cv = FindConVar("sm_rtd2_disabled");
	if (cv == null)
	{
		return false;
	}
	char list[512], parts[64][32];
	cv.GetString(list, sizeof(list));
	int count = ExplodeString(list, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(parts[i]);
		if (StrEqual(parts[i], token, false))
		{
			return true;
		}
	}
	return false;
}

/** A perk a random pick may hand out (not turned off, not the Wasted Roll). */
static bool RtdAll_Pickable(const RtdPerk perk)
{
	return !StrEqual(perk.token, "wastedroll") && !RtdAll_IsDisabled(perk.token);
}

/** The perk suits `cls` (TFClassType number; 0 = must suit every class): made for every class or lists it. */
static bool RtdAll_SuitsClass(const RtdPerk perk, int cls)
{
	if (StrEqual(perk.classes, "0") || perk.classes[0] == '\0')
	{
		return true;
	}
	char parts[10][4];
	int count = ExplodeString(perk.classes, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		TrimString(parts[i]);
		if (StringToInt(parts[i]) == cls)
		{
			return true;
		}
	}
	return false;
}

/** The perk with `token`, when RTD has it turned on. */
bool RtdAll_FindPerk(const char[] token, RtdPerk perk)
{
	ArrayList perks = RtdAll_Perks();
	for (int i = 0; i < perks.Length; i++)
	{
		perks.GetArray(i, perk);
		if (StrEqual(perk.token, token))
		{
			return !RtdAll_IsDisabled(token);
		}
	}
	return false;
}

/** The pickable perks, shuffled (only the ones made for every class when `everyClass`). */
static ArrayList RtdAll_Shuffled(bool everyClass)
{
	ArrayList perks = RtdAll_Perks();
	ArrayList out = new ArrayList(sizeof(RtdPerk));
	RtdPerk perk;
	for (int i = 0; i < perks.Length; i++)
	{
		perks.GetArray(i, perk);
		if (RtdAll_Pickable(perk) && (!everyClass || RtdAll_SuitsClass(perk, 0)))
		{
			out.PushArray(perk);
		}
	}
	for (int i = out.Length - 1; i > 0; i--)
	{
		out.SwapAt(i, GetRandomInt(0, i));
	}
	return out;
}

/** A random good perk that suits the player's class (Lucky RTD, luck.sp). False when there is none. */
bool RtdAll_LuckyPerk(int client, RtdPerk perk)
{
	ArrayList pool = RtdAll_Shuffled(false);
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	bool found = false;
	for (int i = 0; i < pool.Length && !found; i++)
	{
		pool.GetArray(i, perk);
		found = perk.good && RtdAll_SuitsClass(perk, cls);
	}
	delete pool;
	return found;
}

/** Living players on RED and BLU (bots included): RTD can only force perks on them. */
int RtdAll_Targets(int[] targets)
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsValid(i) && IsPlayerAlive(i) && GetClientTeam(i) >= 2)
		{
			targets[count++] = i;
		}
	}
	return count;
}

/** The display name of an item of this module. */
static void RtdAll_ItemName(const char[] fn, char[] name, int maxlen)
{
	strcopy(name, maxlen, StrEqual(fn, RTDALL_CHAOS) ? "Chaos RTD" : StrEqual(fn, RTDALL_SAME) ? "Same RTD" : "Necro Smash Everyone");
}

/** Pickable perks made for every class: how many a Same RTD can pick from. */
static int RtdAll_CountEveryClass()
{
	ArrayList pool = RtdAll_Shuffled(true);
	int count = pool.Length;
	delete pool;
	return count;
}

/** Refusals before the consume: the item is not spent. */
bool RtdAll_CheckUsable(int client, const char[] fn)
{
	char item[32];
	RtdAll_ItemName(fn, item, sizeof(item));
	int targets[MAXPLAYERS + 1];
	RtdPerk perk;
	if (Gamemode_IsBossMode() || Gamemode_IsSF2())
	{
		Titan_PrintPlain(client, "\x07FF4040You cannot use this item here. The item was not consumed.");
	}
	else if (RtdAll_CooldownLeft() > 0)
	{
		Cons_PrintCooldown(client, item, RtdAll_CooldownLeft());
	}
	else if (RtdAll_Targets(targets) == 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Nobody is alive to roll right now. The item was not consumed.");
	}
	else if (StrEqual(fn, RTDALL_NECRO) && !RtdAll_FindPerk(RTDALL_NECRO_TOKEN, perk))
	{
		Titan_PrintPlain(client, "\x07FF4040The Necro Mash perk is turned off on this server. The item was not consumed.");
	}
	else if (!StrEqual(fn, RTDALL_NECRO) && RtdAll_CountEveryClass() == 0)
	{
		Titan_PrintPlain(client, "\x07FF4040No RTD perks can be rolled on this server right now. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Force `token` ("" = a random perk) on `target`. False when RTD refused: already in a roll, or dead. */
bool RtdAll_Force(int target, const char[] token)
{
	if (GetFeatureStatus(FeatureType_Native, "RTD2_Force") == FeatureStatus_Available)
	{
		return RTD2_Force(target, token) == RTDALL_FORCE_SUCCESS;
	}
	ServerCommand("sm_forcertd #%d %s", GetClientUserId(target), token);
	return true;
}

/** Force one perk on all of `targets`. How many rolled it. */
static int RtdAll_ForceEach(const int[] targets, int count, const char[] token)
{
	int rolled = 0;
	for (int i = 0; i < count; i++)
	{
		if (RtdAll_Force(targets[i], token))
		{
			rolled++;
		}
	}
	return rolled;
}

/** Applied consume: the perks go out to every living player. False = refund. */
bool RtdAll_Apply(int client, const char[] fn)
{
	int targets[MAXPLAYERS + 1];
	int count = RtdAll_Targets(targets);
	if (!RtdAll_Available() || RtdAll_CooldownLeft() > 0 || count == 0 || Gamemode_IsBossMode())
	{
		return false;
	}
	char item[32], name[TITAN_CHAT_NAME_BYTES], log[1024];
	RtdAll_ItemName(fn, item, sizeof(item));
	TitanChat_StyledName(client, name, sizeof(name));
	RtdPerk perk;
	int rolled = 0;
	if (StrEqual(fn, RTDALL_NECRO))
	{
		if (!RtdAll_FindPerk(RTDALL_NECRO_TOKEN, perk))
		{
			return false;
		}
		rolled = RtdAll_ForceEach(targets, count, perk.token);
		if (rolled == 0)
		{
			return false; // everyone was already in a roll: refunded, no cooldown
		}
		Titan_PrintPlainAll("%s used \x07FF2D2DNecro Smash Everyone\x01: the Necro Hammer comes down on %d player%s!", name, rolled, rolled == 1 ? "" : "s");
		Format(log, sizeof(log), "%s on %d of %d players", perk.token, rolled, count);
	}
	else if (StrEqual(fn, RTDALL_SAME))
	{
		ArrayList pool = RtdAll_Shuffled(true);
		if (pool.Length == 0)
		{
			delete pool;
			return false;
		}
		pool.GetArray(0, perk);
		delete pool;
		rolled = RtdAll_ForceEach(targets, count, perk.token);
		if (rolled == 0)
		{
			return false;
		}
		Titan_PrintPlainAll("%s used a \x07FFD700Same RTD\x01: %d player%s rolled \x07FFD700%s\x01!", name, rolled, rolled == 1 ? "" : "s", perk.name);
		Format(log, sizeof(log), "%s on %d of %d players", perk.token, rolled, count);
	}
	else
	{
		// Chaos: a different perk each, as long as the list lasts (then perks repeat).
		ArrayList pool = RtdAll_Shuffled(false);
		if (pool.Length == 0)
		{
			delete pool;
			return false;
		}
		ArrayList used = new ArrayList();
		strcopy(log, sizeof(log), "");
		for (int i = 0; i < count; i++)
		{
			int cls = view_as<int>(TF2_GetPlayerClass(targets[i]));
			int pick = -1;
			for (int pass = 0; pass < 2 && pick == -1; pass++)
			{
				for (int p = 0; p < pool.Length; p++)
				{
					pool.GetArray(p, perk);
					if ((pass == 1 || used.FindValue(p) == -1) && RtdAll_SuitsClass(perk, cls))
					{
						pick = p;
						break;
					}
				}
			}
			if (pick == -1)
			{
				continue;
			}
			pool.GetArray(pick, perk);
			if (!RtdAll_Force(targets[i], perk.token))
			{
				continue;
			}
			used.Push(pick);
			Format(log, sizeof(log), "%s%s#%d=%s", log, rolled == 0 ? "" : " ", GetClientUserId(targets[i]), perk.token);
			rolled++;
		}
		delete used;
		delete pool;
		if (rolled == 0)
		{
			return false;
		}
		if (rolled == 1)
		{
			Titan_PrintPlainAll("%s used a \x07FF00FFChaos RTD\x01: 1 player rolled a random perk!", name);
		}
		else
		{
			Titan_PrintPlainAll("%s used a \x07FF00FFChaos RTD\x01: %d players rolled a different perk!", name, rolled);
		}
	}
	s_iRtdAllAt = GetTime();
	EmitSoundToAll(RTDALL_SOUND);
	PrintCenterTextAll("%s!", item);
	LogMessage("%s: %L forced %s", item, client, log);
	return true;
}

/** A server-wide RTD item went off elsewhere (the Grand Finale, finale.sp): the shared cooldown starts. */
void RtdAll_MarkUsed()
{
	s_iRtdAllAt = GetTime();
}
