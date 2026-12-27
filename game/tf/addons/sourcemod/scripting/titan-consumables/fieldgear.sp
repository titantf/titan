// titan-consumables: the Shield (titantf/titan#289), and the shared gate, apply
// and clean-up of it, the Launchpad (launchpad.sp) and the next-death items
// (nextdeath.sp). All five wait for the server's result and are refunded when
// they cannot be delivered (Results_WaitsForResult). So do the four of conjure.sp
// (and conjure_storm.sp), which go through the same gate, apply and clean-up.
// The three of trick.sp do the same.
// So do the ones of extras.sp (#935).
//
// Shield: TF2's own projectile shield (entity_medigun_shield, about 250 wide
// and 190 high, 145 units in front of the user) for SHIELD_SECONDS. It stops
// enemy bullets and projectiles; it does not burn or slow the enemies that
// touch it (that is an MvM upgrade). The entity lives while its owner's
// rage drains, so the rage meter is held as the shield's clock and given back.
//
// It ends with its time, the user's death, disconnect or change of team, the end
// of the round, a map change and a plugin unload.

#define SHIELD_ENTITY "entity_medigun_shield"
#define SHIELD_SECONDS 10.0
#define SHIELD_METER 99.0 // under 100: a full meter would let a banner or an MvM shield go off
#define SHIELD_DEPLOY "weapons/medi_shield_deploy.wav"
#define SHIELD_MODEL "models/props_mvm/mvm_player_shield.mdl"
#define SHIELD_MODEL_BIG "models/props_mvm/mvm_player_shield2.mdl"

static int s_iShieldUser[MAXPLAYERS + 1]; // userid while the Shield is up
static int s_iShieldRef[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iShieldTeam[MAXPLAYERS + 1];
static float s_flShieldEnd[MAXPLAYERS + 1];
static float s_flShieldRage[MAXPLAYERS + 1]; // the user's own rage, given back at the end
static Handle s_hShieldTimer[MAXPLAYERS + 1];

/* --------------------------- shared by all five --------------------------- */

void Field_Init()
{
	HookEvent("player_death", Field_OnDeath);
	HookEvent("player_spawn", Field_OnSpawn);
	HookEvent("teamplay_round_start", Field_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Field_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEventEx("teamplay_round_stalemate", Field_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEventEx("arena_win_panel", Field_OnRoundEdge, EventHookMode_PostNoCopy);
	Extra_Init();
}

void Field_Precache()
{
	PrecacheModel(SHIELD_MODEL);
	PrecacheModel(SHIELD_MODEL_BIG);
	PrecacheSound(SHIELD_DEPLOY);
	Pad_Precache();
	NextDeath_Precache();
	Conjure_Precache();
	Trick_Precache();
	Extra_Precache();
}

bool Field_Is(const char[] fn)
{
	return StrEqual(fn, SHIELD_FUNCTION) || StrEqual(fn, LAUNCHPAD_FUNCTION) || NextDeath_Kind(fn) != -1
		|| Trick_Is(fn) || Conjure_Is(fn) || Extra_Is(fn);
}

/** Needs entity room when it is used. The next-death items look for room at the death instead. */
bool Field_Spawns(const char[] fn)
{
	return StrEqual(fn, SHIELD_FUNCTION) || StrEqual(fn, LAUNCHPAD_FUNCTION) || Trick_Spawns(fn) || Conjure_Spawns(fn) || Extra_Spawns(fn);
}

bool Field_ModeAllows(const char[] fn)
{
	int kind = NextDeath_Kind(fn);
	if (kind != -1)
	{
		return NextDeath_ModeAllows(kind);
	}
	if (StrEqual(fn, SPELLCALLER_FUNCTION))
	{
		return Gamemode_SharedCheatRules(); // not in MvM: the action key casts titan-mvm's robot spells there
	}
	if (Extra_Is(fn))
	{
		return Gamemode_SharedCheatRules(); // not in MvM, Attack on Teufort and Dodgeball either
	}
	// normal servers and MvM; not in boss modes, Prop Hunt, Deathrun, SF2 or Dodgeball
	return Gamemode_IsNormalMode() && !Gamemode_IsDodgeball();
}

/** Refusals before the consume: the item is not spent. */
bool Field_CheckUsable(int client, const char[] fn)
{
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive to use this. The item was not consumed.");
		return false;
	}
	if (GetClientTeam(client) < 2)
	{
		Titan_PrintPlain(client, "\x07FF4040Join a team first. The item was not consumed.");
		return false;
	}
	if (StrEqual(fn, SHIELD_FUNCTION))
	{
		return Shield_CheckUsable(client);
	}
	if (StrEqual(fn, LAUNCHPAD_FUNCTION))
	{
		return Pad_CheckUsable(client);
	}
	if (Conjure_Is(fn))
	{
		return Conjure_CheckUsable(client, fn);
	}
	if (Extra_Is(fn))
	{
		return Extra_CheckUsable(client, fn);
	}
	if (Trick_Is(fn))
	{
		return Trick_CheckUsable(client, fn);
	}
	return NextDeath_CheckUsable(client, NextDeath_Kind(fn));
}

/** The server confirmed the consume. False = refund. */
bool Field_Apply(int client, const char[] fn, const char[] choice, const char[] eventId)
{
	if (StrEqual(fn, SHIELD_FUNCTION))
	{
		return Shield_Apply(client);
	}
	if (StrEqual(fn, LAUNCHPAD_FUNCTION))
	{
		return Pad_Apply(client);
	}
	if (Conjure_Is(fn))
	{
		return Conjure_Apply(client, fn);
	}
	if (Extra_Is(fn))
	{
		return Extra_Apply(client, fn, choice, eventId);
	}
	if (Trick_Is(fn))
	{
		return Trick_Apply(client, fn);
	}
	return NextDeath_Apply(client, NextDeath_Kind(fn), choice);
}

/** Remove an entity by reference and forget it. */
void Field_Kill(int &ref)
{
	int entity = EntRefToEntIndex(ref);
	ref = INVALID_ENT_REFERENCE;
	if (entity > MaxClients && IsValidEntity(entity))
	{
		RemoveEntity(entity);
	}
}

/** `client` is still the player with this userid, in the game and on `team`. */
bool Field_IsSame(int client, int userid, int team)
{
	return IsClientInGame(client) && GetClientUserId(client) == userid && GetClientTeam(client) == team;
}

public void Field_OnDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (!Cons_IsValid(client) || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return;
	}
	Shield_End(client, false);
	Pad_Landed(client);
	Trick_End(client, false);
	Conjure_End(client, false);
	Extra_OnDeath(client);
	if (Cons_IsHuman(client))
	{
		NextDeath_OnDeath(client, event.GetInt("inflictor_entindex"));
	}
}

public void Field_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (Cons_IsValid(client))
	{
		Shield_End(client, false);
		Trick_End(client, false);
		Extra_OnSpawn(client);
	}
}

/** A round started or ended: nothing of these items stays on the map. Armed next-death items are kept. */
public void Field_OnRoundEdge(Event event, const char[] name, bool dontBroadcast)
{
	Field_RemoveAll();
}

void Field_RemoveAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Shield_End(client, false);
		Pad_End(client);
		NextDeath_RemoveSentry(client);
		Conjure_End(client, true);
		Trick_End(client, true);
	}
	Extra_RemoveAll();
}

/** The player leaves. A consume that still waits is refunded by Results_OnLeaving. */
void Field_ResetClient(int client)
{
	Shield_End(client, false);
	Pad_ResetClient(client);
	NextDeath_ResetClient(client);
	Trick_End(client, false);
	Conjure_End(client, false);
	Extra_ResetClient(client);
}

/** Map end: the entities go with the map and TIMER_FLAG_NO_MAPCHANGE closes the timers. */
void Field_OnMapEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_iShieldUser[client] = 0;
		s_iShieldRef[client] = INVALID_ENT_REFERENCE;
		s_hShieldTimer[client] = null;
	}
	Pad_OnMapEnd();
	NextDeath_OnMapEnd();
	Conjure_OnMapEnd();
	Trick_OnMapEnd();
	Extra_OnMapEnd();
}

/* --------------------------------- Shield --------------------------------- */

static bool Shield_CheckUsable(int client)
{
	if (s_iShieldUser[client] != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Your Shield is still up. The item was not consumed.");
		return false;
	}
	if (GetEntProp(client, Prop_Send, "m_bRageDraining") != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Wait until your rage has run out. The item was not consumed.");
		return false;
	}
	return true;
}

/** The rage meter is the shield's clock: TF2 blinks it on the last quarter and removes it when the rage stops. */
static void Shield_SetClock(int client, float left)
{
	SetEntPropFloat(client, Prop_Send, "m_flRageMeter", SHIELD_METER * left / SHIELD_SECONDS);
	SetEntProp(client, Prop_Send, "m_bRageDraining", 1);
}

static bool Shield_Apply(int client)
{
	if (!IsPlayerAlive(client) || GetClientTeam(client) < 2 || s_iShieldUser[client] != 0
		|| GetEntProp(client, Prop_Send, "m_bRageDraining") != 0 || !Cons_CanSpawnEntity())
	{
		return false;
	}
	int shield = CreateEntityByName(SHIELD_ENTITY);
	if (shield <= MaxClients)
	{
		return false;
	}
	int team = GetClientTeam(client);
	float pos[3], angles[3];
	GetClientAbsOrigin(client, pos);
	GetClientEyeAngles(client, angles);
	pos[2] += 60.0;
	angles[0] = 0.0;
	angles[2] = 0.0;
	SetEntPropEnt(shield, Prop_Send, "m_hOwnerEntity", client);
	SetEntProp(shield, Prop_Send, "m_iTeamNum", team);
	TeleportEntity(shield, pos, angles, NULL_VECTOR);
	if (!DispatchSpawn(shield))
	{
		RemoveEntity(shield);
		return false;
	}
	SetEntProp(shield, Prop_Send, "m_nSkin", team == view_as<int>(TFTeam_Red) ? 0 : 1);
	SDKHook(shield, SDKHook_StartTouch, Shield_OnTouch);
	SDKHook(shield, SDKHook_Touch, Shield_OnTouch);

	s_iShieldUser[client] = GetClientUserId(client);
	s_iShieldRef[client] = EntIndexToEntRef(shield);
	s_iShieldTeam[client] = team;
	s_flShieldEnd[client] = GetGameTime() + SHIELD_SECONDS;
	s_flShieldRage[client] = GetEntPropFloat(client, Prop_Send, "m_flRageMeter");
	Shield_SetClock(client, SHIELD_SECONDS);
	delete s_hShieldTimer[client];
	s_hShieldTimer[client] = CreateTimer(0.1, Timer_ShieldTick, client, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	EmitSoundToAll(SHIELD_DEPLOY, client);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s raised a \x07008EC1Shield\x01: nothing gets through from the front for %d seconds!", name, RoundToFloor(SHIELD_SECONDS));
	LogMessage("Shield: %L raised a shield for %.0f seconds", client, SHIELD_SECONDS);
	return true;
}

/** Only projectiles touch the shield; the burn and slow of the MvM upgrade stay off. */
public Action Shield_OnTouch(int entity, int other)
{
	char classname[32];
	if (other > MaxClients && GetEntityClassname(other, classname, sizeof(classname)) && StrContains(classname, "tf_projectile") == 0)
	{
		return Plugin_Continue;
	}
	return Plugin_Handled;
}

public Action Timer_ShieldTick(Handle timer, int client)
{
	float left = s_flShieldEnd[client] - GetGameTime();
	if (left <= 0.0 || EntRefToEntIndex(s_iShieldRef[client]) <= MaxClients
		|| !Field_IsSame(client, s_iShieldUser[client], s_iShieldTeam[client]) || !IsPlayerAlive(client))
	{
		s_hShieldTimer[client] = null; // this timer ends now; Shield_End must not delete it
		Shield_End(client, true);
		return Plugin_Stop;
	}
	Shield_SetClock(client, left);
	return Plugin_Continue;
}

/** Take the shield down and give the user's own rage back. */
static void Shield_End(int client, bool tell)
{
	if (s_iShieldUser[client] == 0)
	{
		return;
	}
	bool same = IsClientInGame(client) && GetClientUserId(client) == s_iShieldUser[client];
	s_iShieldUser[client] = 0;
	delete s_hShieldTimer[client];
	Field_Kill(s_iShieldRef[client]);
	if (!same)
	{
		return;
	}
	bool alive = IsPlayerAlive(client);
	SetEntProp(client, Prop_Send, "m_bRageDraining", 0);
	SetEntPropFloat(client, Prop_Send, "m_flRageMeter", alive ? s_flShieldRage[client] : 0.0);
	if (tell && alive)
	{
		Titan_PrintPlain(client, "Your \x07008EC1Shield\x01 is gone.");
	}
}
