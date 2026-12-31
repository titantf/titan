// titan-tf2loadout: after each spawn and resupply TF2 has given the player
// their own items; a moment later the loadout of their class goes over them
// (weapons.sp, hats.sp). The delay is between titan-robotweapons (0.15 s) and
// titan-legends (0.2 s), which is the order of the weapons in a slot. The
// player's loadout is looked up here each time, so a change on titan.tf counts
// from the next resupply. What a random slot (#2285) has is in worn.sp.

#define TF2L_GIVE_DELAY 0.17
/** Longest list of given items in the log. */
#define GIVE_LOG 960

static Handle s_hTimer[MAXPLAYERS + 1];
/* TF2 gave the player their own items (else: upgrades refunded, weapons only). */
static bool s_bOwn[MAXPLAYERS + 1];
/* What the log said this life, so a resupply says it again only after kills with a Strange weapon. */
static char s_sLogged[MAXPLAYERS + 1][GIVE_LOG];
/* The log said on this map that tf_econ_data is missing. */
static bool s_bToldEcon;
/* The charge of our Medi Gun that a resupply took just now, its item number, and until when that counts. */
static float s_fCharge[MAXPLAYERS + 1];
static int s_iChargeItem[MAXPLAYERS + 1];
static float s_fChargeUntil[MAXPLAYERS + 1];

void Give_Start()
{
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		Weapons_Forget(client);
		Hats_Forget(client);
	}
	HookEvent("post_inventory_application", Give_OnInventory);
	HookEvent("player_spawn", Give_OnSpawn);
}

/** Map end: SourceMod ends the timers itself. */
void Give_Reset()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		s_hTimer[client] = null;
		Worn_ForgetTell(client, true);
		Give_Forget(client);
	}
	Worn_Reset();
	s_bToldEcon = false;
}

void Give_Forget(int client)
{
	delete s_hTimer[client];
	s_sLogged[client][0] = '\0';
	Worn_ForgetTell(client);
	Worn_Forget(client);
	Weapons_Forget(client);
	s_fChargeUntil[client] = 0.0;
	Wrench_Forget(client);
	Hats_Forget(client);
	Late_Set(client, false);
	Refused_Forget(client);
}

public void Give_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	s_sLogged[client][0] = '\0';
	s_fChargeUntil[client] = 0.0; // comes after the items of this spawn: a new life starts without charge
	Worn_OnSpawn(client);
}

/** TF2 took this weapon of ours at a resupply, as it is none of the player's own; it is there until the end of the frame. */
void Charge_Keep(int client, int weapon)
{
	if (weapon > MaxClients && HasEntProp(weapon, Prop_Send, "m_flChargeLevel"))
	{
		s_fCharge[client] = GetEntPropFloat(weapon, Prop_Send, "m_flChargeLevel");
		s_iChargeItem[client] = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
		s_fChargeUntil[client] = GetGameTime() + 1.0;
	}
}

/** The charge for our new Medi Gun: the kept one when it is the same item (another one starts empty, as in TF2), else `charge`. */
float Charge_Take(int client, int defindex, float charge)
{
	bool kept = GetGameTime() < s_fChargeUntil[client] && s_iChargeItem[client] == defindex && s_fCharge[client] > charge;
	s_fChargeUntil[client] = 0.0;
	return kept ? s_fCharge[client] : charge;
}

public void Give_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	Random_OnInventory(client);
	Give_Schedule(client, true);
}

/** titan-mvm refunded the player's upgrades: our weapons again, new ones without them. */
public void TitanMvm_OnUpgradesRefunded(int client)
{
	if (!Tf2L_IsHuman(client))
	{
		return;
	}
	Worn_OnRefunded(client);
	if (Weapons_HasAny(client))
	{
		Give_Schedule(client, false);
	}
}

/** A mode with its own weapons, or a match, starts on this map: the player's own weapons again. */
public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Random_OnMode();
	PvpOff off = Tf2L_Off();
	if (off != PvpOff_Mode && off != PvpOff_Match)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Tf2L_IsHuman(client) && IsPlayerAlive(client) && Weapons_HasAny(client))
		{
			TF2_RegeneratePlayer(client);
		}
	}
}

static void Give_Schedule(int client, bool own)
{
	if (!Tf2L_IsHuman(client))
	{
		return;
	}
	// A refund right after a resupply: the hats of that resupply still have to come.
	s_bOwn[client] = own || (s_hTimer[client] != null && s_bOwn[client]);
	Late_Set(client, false);
	Weapons_Remember(client, s_bOwn[client]);
	delete s_hTimer[client];
	s_hTimer[client] = CreateTimer(TF2L_GIVE_DELAY, Timer_Give, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
}

/** The loadout comes in a moment. */
bool Give_IsDue(int client)
{
	return s_hTimer[client] != null;
}

public Action Timer_Give(Handle timer, any userId)
{
	// By handle: TF2 can give a leaving player their items after OnClientDisconnect,
	// and the slot must not keep that timer for the next player.
	for (int i = 1; i <= MaxClients; i++)
	{
		if (s_hTimer[i] == timer)
		{
			s_hTimer[i] = null;
		}
	}
	int client = GetClientOfUserId(userId);
	if (client != 0)
	{
		Give_Now(client);
		Wrench_After(client, WRENCH_SLOT);
	}
	return Plugin_Stop;
}

static void Give_Now(int client)
{
	Late_Set(client, !Fetch_HasAnswer(client));
	Random_CheckClock();
	if (Random_Runs())
	{
		Give_Random(client);
		return;
	}
	Tf2Loadout loadout;
	PvpOff off = Tf2L_Off();
	if (!Give_Fits(client, off))
	{
		return;
	}
	if (Custom_Give(client, off)) // #886, first: the TF2 loadout leaves a slot alone that has one
	{
		Give_Tell(client);
	}
	if (!Fetch_Loadout(client, view_as<int>(TF2_GetPlayerClass(client)), loadout))
	{
		return;
	}
	if (!Tf2L_Ready())
	{
		Give_TellMissing();
		return;
	}
	Give_Loadout(client, loadout, off);
}

/** The loadout of the class they play, over what TF2 gave them (Weapons_Remember). Also from late.sp. */
void Give_Loadout(int client, const Tf2Loadout loadout, PvpOff off)
{
	char list[GIVE_LOG];
	TFClassType cls = TF2_GetPlayerClass(client);
	Weapons_Give(client, cls, off, list, sizeof(list));
	if (s_bOwn[client])
	{
		Hats_Give(client, cls, list, sizeof(list));
	}
	Worn_Tell(client, loadout);
	Refused_Tell(client, view_as<int>(cls), off);
	if (list[0] == '\0')
	{
		return;
	}
	Give_Tell(client);
	if (s_bOwn[client] && !StrEqual(list, s_sLogged[client]))
	{
		strcopy(s_sLogged[client], sizeof(s_sLogged[]), list);
		char className[16];
		Titan_ClassName(cls, className, sizeof(className));
		LogMessage("TF2 loadout %s given (%s): %s", loadout.slug, className, list); // no name or SteamID
	}
}

/** The random loadout event (#212): its weapons, with the hats of the player's own TF2 loadout. */
static void Give_Random(int client)
{
	PvpOff off = Tf2L_OffNow();
	if (!g_bAttrib || !g_bEcon || !Give_Fits(client, off))
	{
		return;
	}
	char list[GIVE_LOG];
	Tf2Loadout loadout;
	TFClassType cls = TF2_GetPlayerClass(client);
	Random_Give(client, cls, off, list, sizeof(list));
	if (s_bOwn[client] && Tf2L_Ready() && Fetch_Loadout(client, view_as<int>(cls), loadout))
	{
		Hats_Give(client, cls, list, sizeof(list));
		Worn_Tell(client, loadout);
	}
	if (list[0] != '\0')
	{
		Give_Tell(client);
	}
}

/** TitanTf2Loadout_OnGiven. */
void Give_Tell(int client)
{
	Call_StartForward(g_hOnGiven);
	Call_PushCell(client);
	Call_Finish();
}

/** One log line per map, when loadouts are on and somebody has one. */
static void Give_TellMissing()
{
	if (!s_bToldEcon && g_cvEnabled.IntValue != 0)
	{
		s_bToldEcon = true;
		LogError("titan-tf2loadout: %s is not loaded: no TF2 loadouts on this map", g_bEcon ? "tf2attributes" : "tf_econ_data");
	}
}

/** A living player in their own body: no giant, boss or robot; a skin from !skins is their own. A mode with its own rules may give them another one. */
bool Give_Fits(int client, PvpOff off)
{
	if (!Tf2L_IsHuman(client) || !IsPlayerAlive(client) || Titan_IsGiant(client))
	{
		return false;
	}
	if (GetFeatureStatus(FeatureType_Native, "FF2_GetBossIndex") == FeatureStatus_Available && FF2_GetBossIndex(client) >= 0)
	{
		return false;
	}
	char custom[PLATFORM_MAX_PATH], body[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", custom, sizeof(custom));
	GetClientModel(client, body, sizeof(body));
	return Tf2L_FitsBody(custom, body, Titan_IsSkinModel(client), off == PvpOff_Mode);
}

/** "Rocket Launcher (205, Strange, Australium, style 1, 12 counted), Team Captain (378, Unique, paint 8289918)" for the log. `entity`: the item itself, to say how it looks. */
void Give_AddName(char[] list, int maxlen, int defindex, int entity = -1)
{
	char name[64], extras[256];
	Items_Name(defindex, name, sizeof(name));
	Items_Extras(entity, extras, sizeof(extras));
	int length = strlen(list);
	FormatEx(list[length], maxlen - length, "%s%s (%d%s)", length > 0 ? ", " : "", name, defindex, extras);
}

/** The taunt in this slot (1 to 8, #2014) of the player's loadout for the class they play; false for an empty one. `effect`: its particles, "" for none. */
bool Give_Taunt(int client, int slot, Tf2Item item, char[] effect, int maxlen)
{
	effect[0] = '\0';
	Tf2Loadout loadout;
	if (!Tf2L_Ready() || !Tf2L_IsHuman(client) || (IsPlayerAlive(client) && !Give_Fits(client, Tf2L_Off()))
		|| !Fetch_Loadout(client, view_as<int>(TF2_GetPlayerClass(client)), loadout))
	{
		return false;
	}
	int count = Worn_Count(client);
	for (int i = 0; i < count; i++)
	{
		Worn_Get(client, i, item);
		// -1 is a taunt this class can not do.
		if (!Tf2L_IsTauntAt(item, loadout.classType, slot)
			|| TF2Econ_GetItemLoadoutSlot(item.defindex, view_as<TFClassType>(item.classType)) < TF2L_TAUNT_SLOT)
		{
			continue;
		}
		if (item.unusual > 0 && Tf2L_TauntEffect(item.unusual, effect, maxlen))
		{
			Tf2L_TeamEffect(effect, maxlen, GetClientTeam(client));
		}
		return true;
	}
	return false;
}

/** The weapon slots (bits) the player's loadout fills for the class they play, "use my own" not counted (#1851); none in the random event. */
int Give_WeaponSlots(int client)
{
	Tf2Loadout loadout;
	PvpOff off = Tf2L_Off();
	if (Random_Runs() || !Tf2L_Ready() || !Tf2L_IsHuman(client) || (IsPlayerAlive(client) && !Give_Fits(client, off))
		|| !Fetch_Loadout(client, view_as<int>(TF2_GetPlayerClass(client)), loadout))
	{
		return 0;
	}
	int slots = 0;
	int count = Worn_Count(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Item item;
		Worn_Get(client, i, item);
		if (item.classType == loadout.classType && Tf2L_IsWeapon(item.slot) && Tf2L_GivesIn(item.slot, off))
		{
			slots |= Tf2L_SlotBit(Tf2L_WeaponSlot(item.classType,
				TF2Econ_GetItemLoadoutSlot(item.defindex, view_as<TFClassType>(item.classType))));
		}
	}
	return slots;
}
