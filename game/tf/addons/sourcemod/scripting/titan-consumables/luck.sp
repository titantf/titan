// titan-consumables: Struck by Lightning (titantf/titan#292), Team Criticals
// (#293), Lucky RTD (#278) and Cash Magnet (#269). All four wait for the
// server's answer (Results_WaitsForResult); an effect that can no longer be
// delivered then returns false and the unit is refunded.
//   Struck by Lightning  a joke: a bolt from the sky kills the user. Everyone
//                        sees and hears it. Normal servers and MvM.
//   Team Criticals       crits for every living player of the user's team for
//                        TEAMCRITS_SECONDS, until death or the round end. One
//                        per TEAMCRITS_COOLDOWN on a server. Off in boss
//                        modes, MvM, Attack on Teufort and Dodgeball.
//   Lucky RTD            a random perk RTD marks as good and that suits the
//                        user's class, through the Pocket RTD's bridge and in
//                        the same game modes.
//   Cash Magnet          floor loot within MAGNET_RADIUS flies to the user for
//                        MAGNET_SECONDS (gems, XP badges, XP vials, gold,
//                        crumpkins). titan-supply only moves its pickups
//                        (TitanSupply_PullLoot): each one is still collected by
//                        its own touch, the normal `economy.loot`. Modes as for
//                        Team Criticals. Ends on death, disconnect, round end,
//                        map change and plugin unload.

#define LIGHTNING_KILLICON "spellbook_lightning"
#define LIGHTNING_LOG_NAME "struck_by_lightning"

#define TEAMCRITS_SECONDS 10.0
#define TEAMCRITS_COOLDOWN 60 // seconds between two on one server
#define TEAMCRITS_SOUND "items/powerup_pickup_crits.wav"

#define MAGNET_RADIUS 600.0
#define MAGNET_SECONDS 30.0
#define MAGNET_TICK 0.1
#define MAGNET_STEP 80.0 // units per tick (800 per second)
#define MAGNET_NATIVE "TitanSupply_PullLoot"
#define MAGNET_SOUND "misc/halloween/spell_pickup_rare.wav"

static bool s_bStriking; // the user is dying to the bolt: kill feed icon

static int s_iCritsUserId[MAXPLAYERS + 1]; // userid of who got crits from the running Team Criticals
static float s_flCritsUntil;               // GetGameTime() it runs out at
static int s_iTeamCritsAt;                 // GetTime() of the last one (0 = never)

static int s_iMagnetUserId[MAXPLAYERS + 1]; // userid while a Cash Magnet runs
static float s_flMagnetUntil[MAXPLAYERS + 1];
static Handle s_hMagnetTimer[MAXPLAYERS + 1];

void Luck_Init()
{
	HookEvent("player_death", Luck_OnDeathPre, EventHookMode_Pre);
	HookEvent("player_death", Luck_OnSpawnOrDeath);
	HookEvent("player_spawn", Luck_OnSpawnOrDeath);
	HookEvent("teamplay_round_win", Luck_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEventEx("teamplay_round_stalemate", Luck_OnRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Luck_OnRoundEnd, EventHookMode_PostNoCopy); // a restarted round
}

void Luck_Precache()
{
	PrecacheSound(TEAMCRITS_SOUND);
	PrecacheSound(MAGNET_SOUND);
}

/** One of the four items of this module. */
bool Luck_Is(const char[] fn)
{
	return StrEqual(fn, LIGHTNING_FUNCTION) || StrEqual(fn, TEAMCRITS_FUNCTION) || StrEqual(fn, LUCKYRTD_FUNCTION)
		|| StrEqual(fn, CASHMAGNET_FUNCTION);
}

/** The game modes each item works in (Slots_ModeAllows). */
bool Luck_ModeAllows(const char[] fn)
{
	if (StrEqual(fn, LUCKYRTD_FUNCTION))
	{
		return Bridge_Available(fn); // as the Pocket RTD; Slots_CheckUsable refuses it in boss modes
	}
	if (StrEqual(fn, LIGHTNING_FUNCTION))
	{
		// normal servers and MvM; not in boss modes, Prop Hunt, Deathrun, SF2 or Dodgeball
		return Gamemode_IsNormalMode() && !Gamemode_IsDodgeball();
	}
	return Gamemode_SharedCheatRules();
}

/** Refusals before the consume: the item is not spent. */
bool Luck_CheckUsable(int client, const char[] fn)
{
	RtdPerk perk;
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
	}
	else if (GetClientTeam(client) < 2)
	{
		Titan_PrintPlain(client, "\x07FF4040Join a team first. The item was not consumed.");
	}
	else if (StrEqual(fn, TEAMCRITS_FUNCTION) && Luck_CritsCooldownLeft() > 0)
	{
		Cons_PrintCooldown(client, "Team Criticals", Luck_CritsCooldownLeft());
	}
	else if (StrEqual(fn, LUCKYRTD_FUNCTION) && !RtdAll_LuckyPerk(client, perk))
	{
		Titan_PrintPlain(client, "\x07FF4040No good RTD perk fits your class on this server right now. The item was not consumed.");
	}
	else if (StrEqual(fn, CASHMAGNET_FUNCTION) && !Luck_MagnetAvailable())
	{
		Titan_PrintPlain(client, "\x07FF4040Cash Magnets are not available on this server right now. The item was not consumed.");
	}
	else if (StrEqual(fn, CASHMAGNET_FUNCTION) && s_iMagnetUserId[client] != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Your Cash Magnet is still running. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Confirmed consume. False = refund. */
bool Luck_Apply(int client, const char[] fn)
{
	if (!IsPlayerAlive(client) || GetClientTeam(client) < 2 || !Luck_ModeAllows(fn))
	{
		return false;
	}
	if (StrEqual(fn, LIGHTNING_FUNCTION))
	{
		return Luck_Strike(client);
	}
	if (StrEqual(fn, TEAMCRITS_FUNCTION))
	{
		return Luck_TeamCrits(client);
	}
	if (StrEqual(fn, LUCKYRTD_FUNCTION))
	{
		return Luck_Roll(client);
	}
	return Luck_MagnetStart(client);
}

// ---- Struck by Lightning (#292) ----

/** The bolt always kills, also through an ÜberCharge or a Dead Ringer. Nobody is credited. */
static bool Luck_Strike(int client)
{
	World_Lightning(client); // the Thanos Snap's bolt and thunder, for everyone
	s_bStriking = true;
	ForcePlayerSuicide(client);
	s_bStriking = false;
	if (IsPlayerAlive(client))
	{
		return false;
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used \x07FFE066Struck by Lightning\x01 and got exactly that!", name);
	LogMessage("Struck by Lightning: %L was killed by the bolt", client);
	return true;
}

/** Kill feed of the bolt: the lightning icon, logged as "struck_by_lightning". */
public Action Luck_OnDeathPre(Event event, const char[] name, bool dontBroadcast)
{
	if (!s_bStriking)
	{
		return Plugin_Continue;
	}
	event.SetString("weapon", LIGHTNING_KILLICON);
	event.SetString("weapon_logclassname", LIGHTNING_LOG_NAME);
	return Plugin_Changed;
}

// ---- Team Criticals (#293) ----

/** Seconds until anyone on this server can use Team Criticals again (0 = now). */
static int Luck_CritsCooldownLeft()
{
	int left = s_iTeamCritsAt == 0 ? 0 : s_iTeamCritsAt + TEAMCRITS_COOLDOWN - GetTime();
	return left > 0 ? left : 0;
}

static bool Luck_TeamCrits(int client)
{
	if (Luck_CritsCooldownLeft() > 0)
	{
		return false; // a team mate or an enemy was faster
	}
	int team = GetClientTeam(client);
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_iCritsUserId[i] = 0;
		if (!IsClientInGame(i) || !IsPlayerAlive(i) || GetClientTeam(i) != team)
		{
			continue;
		}
		// Only crits this item gives are taken back at the round end.
		if (!TF2_IsPlayerInCondition(i, TFCond_CritCanteen))
		{
			s_iCritsUserId[i] = GetClientUserId(i);
		}
		TF2_AddCondition(i, TFCond_CritCanteen, TEAMCRITS_SECONDS, client);
		count++;
	}
	s_flCritsUntil = GetGameTime() + TEAMCRITS_SECONDS;
	s_iTeamCritsAt = GetTime();
	EmitSoundToAll(TEAMCRITS_SOUND, client);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used \x07FF4B4BTeam Criticals\x01: the whole %s team has crits for %d seconds!", name,
		team == 2 ? "RED" : "BLU", RoundToFloor(TEAMCRITS_SECONDS));
	LogMessage("Team Criticals: %L gave %d players crits for %.0f seconds", client, count, TEAMCRITS_SECONDS);
	return true;
}

/** Round over or plugin unload: the crits this item gave end early. */
static void Luck_CritsEnd()
{
	bool running = GetGameTime() < s_flCritsUntil;
	s_flCritsUntil = 0.0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (running && s_iCritsUserId[i] != 0 && GetClientOfUserId(s_iCritsUserId[i]) == i && IsClientInGame(i)
			&& TF2_IsPlayerInCondition(i, TFCond_CritCanteen))
		{
			TF2_RemoveCondition(i, TFCond_CritCanteen);
		}
		s_iCritsUserId[i] = 0;
	}
}

// ---- Lucky RTD (#278) ----

static bool Luck_Roll(int client)
{
	RtdPerk perk;
	if (Gamemode_IsBossMode() || !RtdAll_LuckyPerk(client, perk))
	{
		return false;
	}
	if (!RtdAll_Force(client, perk.token))
	{
		return false; // already in a roll: refunded
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used a \x0732CD32Lucky RTD\x01 and rolled \x0732CD32%s\x01!", name, perk.name);
	LogMessage("Lucky RTD: %L rolled %s", client, perk.token);
	return true;
}

// ---- Cash Magnet (#269) ----

/** titan-supply is loaded and can move its floor loot. */
static bool Luck_MagnetAvailable()
{
	return GetFeatureStatus(FeatureType_Native, MAGNET_NATIVE) == FeatureStatus_Available;
}

static bool Luck_MagnetStart(int client)
{
	if (s_iMagnetUserId[client] != 0 || !Luck_MagnetAvailable())
	{
		return false;
	}
	s_iMagnetUserId[client] = GetClientUserId(client);
	s_flMagnetUntil[client] = GetGameTime() + MAGNET_SECONDS;
	delete s_hMagnetTimer[client];
	s_hMagnetTimer[client] = CreateTimer(MAGNET_TICK, Timer_Magnet, client, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	EmitSoundToAll(MAGNET_SOUND, client);
	float pos[3];
	GetClientAbsOrigin(client, pos);
	pos[2] += 10.0;
	Cons_CreateCircle(pos, MAGNET_RADIUS, 1.5, 2.0, { 255, 215, 0, 255 }, false); // how far it reaches
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used a \x07FFD700Cash Magnet\x01: loot nearby flies to them for %d seconds!", name,
		RoundToFloor(MAGNET_SECONDS));
	LogMessage("Cash Magnet: %L pulls loot within %.0f units for %.0f seconds", client, MAGNET_RADIUS, MAGNET_SECONDS);
	return true;
}

public Action Timer_Magnet(Handle timer, int client)
{
	bool here = s_iMagnetUserId[client] != 0 && GetClientOfUserId(s_iMagnetUserId[client]) == client
		&& IsClientInGame(client) && IsPlayerAlive(client);
	if (here && GetGameTime() < s_flMagnetUntil[client] && Luck_MagnetAvailable())
	{
		TitanSupply_PullLoot(client, MAGNET_RADIUS, MAGNET_STEP);
		return Plugin_Continue;
	}
	s_hMagnetTimer[client] = null; // this timer ends now; Luck_MagnetEnd must not delete it
	Luck_MagnetEnd(client, here);
	return Plugin_Stop;
}

static void Luck_MagnetEnd(int client, bool tell)
{
	if (s_iMagnetUserId[client] == 0)
	{
		return;
	}
	s_iMagnetUserId[client] = 0;
	delete s_hMagnetTimer[client];
	if (tell)
	{
		Titan_PrintPlain(client, "Your \x07FFD700Cash Magnet\x01 wore off.");
	}
}

// ---- clean up ----

public void Luck_OnSpawnOrDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client != 0 && !(StrEqual(name, "player_death") && (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)))
	{
		Luck_ResetClient(client);
	}
}

public void Luck_OnRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	Luck_RemoveAll();
}

/** Death, respawn or disconnect: TF2 drops the crits itself, the magnet stops. */
void Luck_ResetClient(int client)
{
	s_iCritsUserId[client] = 0;
	Luck_MagnetEnd(client, false);
}

/** Map end: TIMER_FLAG_NO_MAPCHANGE already closed the timers, and game time starts over. */
void Luck_OnMapEnd()
{
	s_flCritsUntil = 0.0;
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iCritsUserId[client] = 0;
		s_iMagnetUserId[client] = 0;
		s_hMagnetTimer[client] = null;
	}
}

/** Round end and plugin unload: nothing of these items stays on. */
void Luck_RemoveAll()
{
	Luck_CritsEnd();
	for (int client = 1; client <= MaxClients; client++)
	{
		Luck_MagnetEnd(client, false);
	}
}
