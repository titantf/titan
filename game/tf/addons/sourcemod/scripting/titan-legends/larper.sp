// titan-legends: The Larper, Lecubon's power (#973: his own design, with the
// CEO's tweaks). Each time the legend spawns it rolls one of four modes and
// says which in chat, in centre text and with a stock sound:
// - Normal: nothing extra (he is only larping today).
// - Mad: while below half health, crits for himself and all three banner
//   effects (Buff Banner mini-crits, Concheror speed and heal on hit,
//   Battalion's Backup resistance and crit immunity). The banner effects, not
//   the crits, also go to his robots within 450 units (allies only on robot
//   servers; nobody elsewhere).
// - Death: a ring of 128 units around him (a stock beam ring, redrawn every
//   second); every 3 s each enemy player inside loses 20% of their own health
//   (Sig_HealthBase). Players only: never buildings or allies.
// - Tryhard: every 15 s another primary from the list, with a sound; the Ham
//   Shank while an enemy player is within 150 units, the primary when they
//   leave (a 0.25 s check).
// A Soldier with The Larper also gets, at each spawn, a random rocket launcher
// that deals damage (never the Rocket Jumper), a random banner (rage builds as
// normal) and the Ham Shank. A legend whose own power is The Larper also wears
// the Crone's Dome in Aged Moustache Grey, added here when the roster's
// cosmetics do not already have it. `mimic` may borrow
// The Larper: on another class the modes work the same without the Soldier
// weapons, so Tryhard only switches to melee and back.
// titan_legends_larper_mode forces a mode for a test (0 normal, 1 mad,
// 2 death, 3 tryhard); -1 (default) rolls.
// Several legends at once (#1080): each Larper has its own mode and timers.
// Mad banners and the Death ring never reach another legend.

#define LARPER_MODE_NORMAL  0
#define LARPER_MODE_MAD     1
#define LARPER_MODE_DEATH   2
#define LARPER_MODE_TRYHARD 3
#define LARPER_MODES        4

#define LARPER_MAD_RANGE     450.0
#define LARPER_DEATH_RADIUS  128.0
#define LARPER_DEATH_SHARE   0.2
#define LARPER_DEATH_PERIOD  3
#define LARPER_SWAP_PERIOD   15
#define LARPER_MELEE_RANGE   150.0
#define LARPER_MELEE_CHECK   0.25
#define LARPER_HAM_SHANK     1013
/** The Crone's Dome (all-class hat) and Aged Moustache Grey as 0xRRGGBB. */
#define LARPER_CRONES_DOME   920
#define LARPER_DOME_PAINT    0x7E7E7E

#define LARPER_SOUND_NORMAL  "ui/quest_alert.wav"
#define LARPER_SOUND_MAD     "misc/halloween/spell_spawn_boss.wav"
#define LARPER_SOUND_DEATH   "misc/halloween/gotohell.wav"
#define LARPER_SOUND_TRYHARD "misc/hologram_start.wav"
#define LARPER_SOUND_PULSE   "player/fall_damage_dealt.wav"
#define LARPER_SOUND_SWAP    "ui/item_gift_wrap_unwrap.wav"
#define LARPER_BEAM          "materials/sprites/laserbeam.vmt"
#define LARPER_HALO          "materials/sprites/halo01.vmt"

/** Soldier primaries that deal damage (never the Rocket Jumper, 237). */
static const int g_iLarperPrimaries[] =
{
	18,   // Rocket Launcher
	513,  // The Original
	127,  // Direct Hit
	228,  // Black Box
	414,  // Liberty Launcher
	441,  // Cow Mangler 5000
	1104, // Air Strike
	730   // Beggar's Bazooka
};

/** Buff Banner, Concheror, Battalion's Backup. */
static const int g_iLarperBanners[] = { 129, 354, 226 };

static const char g_sLarperModeNames[][] = { "Normal", "Mad", "Death", "Tryhard" };

static ConVar s_cvLarperMode;
/* Per legend slot. */
static int s_iLarperMode[MAX_LEGENDS_ACTIVE] = { -1, ... };
/**
 * New at every start and stop of the slot; the Tryhard melee timer carries it.
 * The slot is token % MAX_LEGENDS_ACTIVE.
 */
static int s_iLarperToken[MAX_LEGENDS_ACTIVE];
static int s_iLarperTokenNext;
/** Userid of the player with the WeaponCanSwitchTo hook, 0 for none. */
static int s_iLarperHooked[MAX_LEGENDS_ACTIVE];
static bool s_bLarperMelee[MAX_LEGENDS_ACTIVE];
static bool s_bLarperMadOn[MAX_LEGENDS_ACTIVE];
static int s_iLarperBeam = -1;
static int s_iLarperHalo = -1;

void Larper_Init()
{
	s_cvLarperMode = CreateConVar("titan_legends_larper_mode", "-1",
		"The Larper's mode for a test: -1 random, 0 normal, 1 mad, 2 death, 3 tryhard",
		_, true, -1.0, true, float(LARPER_MODES - 1));
}

void Larper_Precache()
{
	PrecacheSound(LARPER_SOUND_NORMAL);
	PrecacheSound(LARPER_SOUND_MAD);
	PrecacheSound(LARPER_SOUND_DEATH);
	PrecacheSound(LARPER_SOUND_TRYHARD);
	PrecacheSound(LARPER_SOUND_PULSE);
	PrecacheSound(LARPER_SOUND_SWAP);
	s_iLarperBeam = PrecacheModel(LARPER_BEAM);
	s_iLarperHalo = PrecacheModel(LARPER_HALO);
}

/** A random one of `list`, never `current` while another is there. */
static int Larper_Pick(const int[] list, int count, int current)
{
	int i = (GetURandomInt() & 0x7FFFFFFF) % count;
	if (list[i] == current && count > 1)
	{
		i = (i + 1 + (GetURandomInt() & 0x7FFFFFFF) % (count - 1)) % count;
	}
	return list[i];
}

static bool Larper_IsSoldier(int client)
{
	return TF2_GetPlayerClass(client) == TFClass_Soldier;
}

/**
 * The Crone's Dome in Aged Moustache Grey (#973) on a legend whose own power is
 * The Larper, unless the roster already gives it (then spawn.sp put it on with
 * the roster's paint). Set up like spawn.sp's cosmetics (Spawn_InitItem).
 */
static void Larper_GiveDome(int client, int slot)
{
	if (Legends_PowerFromKey(g_Boss[slot].power) != LegendPower_Larper || g_hSDKEquipWearable == null
		|| !Titan_CanSpawnEntity())
	{
		return;
	}
	for (int i = 0; i < g_Boss[slot].cosmeticCount; i++)
	{
		if (g_Boss[slot].cosmetics[i] == LARPER_CRONES_DOME)
		{
			return;
		}
	}
	int hat = CreateEntityByName("tf_wearable");
	if (hat <= MaxClients || !IsValidEntity(hat))
	{
		return;
	}
	SetEntData(hat, FindSendPropInfo("CTFWearable", "m_iItemDefinitionIndex"), LARPER_CRONES_DOME);
	SetEntData(hat, FindSendPropInfo("CTFWearable", "m_bInitialized"), 1);
	SetEntData(hat, FindSendPropInfo("CTFWearable", "m_iEntityLevel"), 1);
	SetEntData(hat, FindSendPropInfo("CTFWearable", "m_iEntityQuality"), 6);
	SetEntProp(hat, Prop_Send, "m_bValidatedAttachedEntity", 1);
	DispatchSpawn(hat);
	if (g_bAttrib)
	{
		// 142 set item tint RGB, 261 the same for BLU.
		TF2Attrib_SetByDefIndex(hat, 142, float(LARPER_DOME_PAINT));
		TF2Attrib_SetByDefIndex(hat, 261, float(LARPER_DOME_PAINT));
	}
	SDKCall(g_hSDKEquipWearable, client, hat);
}

static void Larper_NewToken(int slot)
{
	s_iLarperTokenNext = (s_iLarperTokenNext + 1) & 0x00FFFFFF;
	s_iLarperToken[slot] = s_iLarperTokenNext * MAX_LEGENDS_ACTIVE + slot;
}

void Larper_Start(int client)
{
	int slot = Legends_SlotOf(client);
	if (slot == -1)
	{
		return;
	}
	Larper_Stop(slot);
	int forced = s_cvLarperMode == null ? -1 : s_cvLarperMode.IntValue;
	s_iLarperMode[slot] = forced >= 0 && forced < LARPER_MODES ? forced : (GetURandomInt() & 0x7FFFFFFF) % LARPER_MODES;
	if (Larper_IsSoldier(client))
	{
		Spawn_GiveWeapon(client, view_as<int>(TFClass_Soldier), Larper_Pick(g_iLarperPrimaries, sizeof(g_iLarperPrimaries), -1));
		Spawn_GiveWeapon(client, view_as<int>(TFClass_Soldier), Larper_Pick(g_iLarperBanners, sizeof(g_iLarperBanners), -1));
		Spawn_GiveWeapon(client, view_as<int>(TFClass_Soldier), LARPER_HAM_SHANK);
		Spawn_RefillAmmo(client);
		Titan_SwitchToSlot(client, 0);
		Larper_GiveDome(client, slot);
	}
	if (s_iLarperMode[slot] == LARPER_MODE_TRYHARD)
	{
		SDKHook(client, SDKHook_WeaponCanSwitchTo, Larper_OnCanSwitchTo);
		s_iLarperHooked[slot] = GetClientUserId(client);
		CreateTimer(LARPER_MELEE_CHECK, Timer_LarperMelee, s_iLarperToken[slot], TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	Larper_Announce(client, slot);
}

/** Ends The Larper of the legend of `slot` (powers.sp, while the slot is still set). */
void Larper_Stop(int slot)
{
	if (slot < 0 || slot >= MAX_LEGENDS_ACTIVE)
	{
		return;
	}
	Larper_NewToken(slot);
	int hooked = GetClientOfUserId(s_iLarperHooked[slot]);
	if (hooked != 0)
	{
		SDKUnhook(hooked, SDKHook_WeaponCanSwitchTo, Larper_OnCanSwitchTo);
	}
	s_iLarperHooked[slot] = 0;
	s_iLarperMode[slot] = -1;
	s_bLarperMelee[slot] = false;
	s_bLarperMadOn[slot] = false;
}

static void Larper_Announce(int client, int slot)
{
	int mode = s_iLarperMode[slot];
	char title[128], color[8];
	Legends_Title(g_Boss[slot], title, sizeof(title));
	Legends_TeamColor(g_Boss[slot], color, sizeof(color));
	switch (mode)
	{
		case LARPER_MODE_NORMAL:
		{
			PrintToChatAll("\x07%s%s\x01 is only larping today. \x07%sThe Larper: Normal\x01.", color, title, color);
			EmitSoundToAll(LARPER_SOUND_NORMAL);
		}
		case LARPER_MODE_MAD:
		{
			PrintToChatAll("\x07%s%s\x01 is \x07%sMAD\x01: below half health he crits and %s every banner.", color, title, color,
				g_bRobotServer ? "he and the robots near him get" : "gets");
			EmitSoundToAll(LARPER_SOUND_MAD);
		}
		case LARPER_MODE_DEATH:
		{
			PrintToChatAll("\x07%s%s\x01 brings \x07%sDEATH\x01: stay out of his ring, it takes 20%% of your health every 3 s.", color, title, color);
			EmitSoundToAll(LARPER_SOUND_DEATH);
		}
		case LARPER_MODE_TRYHARD:
		{
			PrintToChatAll("\x07%s%s\x01 is \x07%sTRYHARDING\x01: %s up close.", color, title, color,
				Larper_IsSoldier(client) ? "a new launcher every 15 s, and the Ham Shank" : "he goes for his melee weapon");
			EmitSoundToAll(LARPER_SOUND_TRYHARD);
		}
	}
	PrintCenterTextAll("%s · The Larper: %s", g_Boss[slot].name, g_sLarperModeNames[mode]);
	LogMessage("titan-legends: %L is The Larper, mode %s", client, g_sLarperModeNames[mode]);
}

/** The power tick (1 s, powers.sp). */
void Larper_Tick(int client)
{
	int slot = Legends_SlotOf(client);
	if (slot == -1)
	{
		return;
	}
	switch (s_iLarperMode[slot])
	{
		case LARPER_MODE_MAD: Larper_MadTick(client, slot);
		case LARPER_MODE_DEATH: Larper_DeathTick(client, slot);
		case LARPER_MODE_TRYHARD:
		{
			if (g_iBossTicks[slot] % LARPER_SWAP_PERIOD == 0)
			{
				Larper_SwapPrimary(client, slot);
			}
		}
	}
}

/* ---------------------------------- mad ----------------------------------- */

static void Larper_Banners(int client, float seconds)
{
	TF2_AddCondition(client, TFCond_Buffed, seconds);
	TF2_AddCondition(client, TFCond_RegenBuffed, seconds);
	TF2_AddCondition(client, TFCond_DefenseBuffed, seconds);
}

static void Larper_MadTick(int client, int slot)
{
	if (GetClientHealth(client) * 2 >= g_iBossRobotHealth[slot])
	{
		s_bLarperMadOn[slot] = false;
		return;
	}
	if (!s_bLarperMadOn[slot])
	{
		s_bLarperMadOn[slot] = true;
		PrintCenterTextAll("%s has gone MAD!", g_Boss[slot].name);
		EmitSoundToAll(LARPER_SOUND_MAD, client);
	}
	TF2_AddCondition(client, TFCond_CritCanteen, 1.2);
	Larper_Banners(client, 1.2);
	if (!g_bRobotServer)
	{
		return;
	}
	float pos[3], target[3];
	GetClientAbsOrigin(client, pos);
	int team = GetClientTeam(client);
	for (int ally = 1; ally <= MaxClients; ally++)
	{
		if (ally == client || !IsClientInGame(ally) || !IsPlayerAlive(ally) || GetClientTeam(ally) != team
			|| Legends_IsLegend(ally))
		{
			continue;
		}
		GetClientAbsOrigin(ally, target);
		if (GetVectorDistance(pos, target) <= LARPER_MAD_RANGE)
		{
			Larper_Banners(ally, 1.2);
		}
	}
}

/* --------------------------------- death ---------------------------------- */

static void Larper_DeathTick(int client, int slot)
{
	float pos[3], target[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 8.0;
	bool pulse = g_iBossTicks[slot] % LARPER_DEATH_PERIOD == 0;
	if (s_iLarperBeam != -1)
	{
		// The ring's radius arguments are its diameter on screen.
		int color[4] = { 150, 20, 200, 255 };
		TE_SetupBeamRingPoint(pos, LARPER_DEATH_RADIUS * 2.0, LARPER_DEATH_RADIUS * 2.0 + 1.0, s_iLarperBeam, s_iLarperHalo,
			0, 15, 1.0, pulse ? 16.0 : 6.0, 0.0, color, 10, 0);
		TE_SendToAll();
	}
	if (!pulse)
	{
		return;
	}
	EmitAmbientSound(LARPER_SOUND_PULSE, pos);
	for (int victim = 1; victim <= MaxClients; victim++)
	{
		// Never another legend: 20% of a legend's max health is far too much.
		if (!Legends_IsFoe(client, victim) || Legends_IsLegend(victim))
		{
			continue;
		}
		GetClientAbsOrigin(victim, target);
		if (GetVectorDistance(pos, target) <= LARPER_DEATH_RADIUS)
		{
			float damage = float(Sig_HealthBase(victim)) * LARPER_DEATH_SHARE;
			SDKHooks_TakeDamage(victim, client, client, damage, DMG_GENERIC | DMG_PREVENT_PHYSICS_FORCE);
		}
	}
}

/* -------------------------------- tryhard --------------------------------- */

static void Larper_SwapPrimary(int client, int slot)
{
	if (!Larper_IsSoldier(client))
	{
		return;
	}
	int current = Titan_GetWeaponIndex(GetPlayerWeaponSlot(client, 0));
	Spawn_GiveWeapon(client, view_as<int>(TFClass_Soldier), Larper_Pick(g_iLarperPrimaries, sizeof(g_iLarperPrimaries), current));
	Spawn_RefillAmmo(client);
	// The giant's weapon attributes (#1083, stats.sp) on the new launcher, a frame later like at the spawn.
	RequestFrame(Stats_FrameWeapon, GetClientUserId(client) * 4);
	if (!s_bLarperMelee[slot])
	{
		Titan_SwitchToSlot(client, 0);
	}
	EmitSoundToAll(LARPER_SOUND_SWAP, client);
}

/** An enemy player within LARPER_MELEE_RANGE of the legend. */
static bool Larper_EnemyClose(int client)
{
	float pos[3], target[3];
	GetClientAbsOrigin(client, pos);
	for (int enemy = 1; enemy <= MaxClients; enemy++)
	{
		if (!Legends_IsFoe(client, enemy))
		{
			continue;
		}
		GetClientAbsOrigin(enemy, target);
		if (GetVectorDistance(pos, target) <= LARPER_MELEE_RANGE)
		{
			return true;
		}
	}
	return false;
}

public Action Timer_LarperMelee(Handle timer, int token)
{
	int slot = token % MAX_LEGENDS_ACTIVE;
	int client = g_iBoss[slot];
	if (token != s_iLarperToken[slot] || client == 0 || s_iLarperMode[slot] != LARPER_MODE_TRYHARD)
	{
		return Plugin_Stop;
	}
	if (!IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return Plugin_Continue;
	}
	bool close = Larper_EnemyClose(client);
	if (close == s_bLarperMelee[slot])
	{
		return Plugin_Continue;
	}
	s_bLarperMelee[slot] = close;
	if (close)
	{
		Titan_SwitchToSlot(client, 2);
	}
	else
	{
		Titan_SwitchToSlot(client, GetPlayerWeaponSlot(client, 0) > MaxClients ? 0 : 1);
	}
	return Plugin_Continue;
}

/** Tryhard up close: the melee only (the bot's AI would switch back). */
public Action Larper_OnCanSwitchTo(int client, int weapon)
{
	int slot = Legends_SlotOf(client);
	if (slot == -1 || !s_bLarperMelee[slot] || weapon == GetPlayerWeaponSlot(client, 2))
	{
		return Plugin_Continue;
	}
	return Plugin_Handled;
}
