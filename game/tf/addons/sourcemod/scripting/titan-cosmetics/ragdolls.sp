// titan-cosmetics: Death Ragdoll items (titantf/titan#1485): how a dead body
// looks. One item fits two loadout slots: `ragdoll` is the owner's own body,
// `killragdoll` the bodies of the players they kill. The dead player's own
// choice wins; the killer's shows only when the dead player has none. Replaces
// specialragdolls.sp, whose choice lived on one server.
//
// - The look is read at the death (snapshot `loadout.slots.<key>.function`, an
//   id of DEATH_RAGDOLL_LOOKS in @hype/contracts/death-ragdolls). Random picks
//   one of the others for each death.
// - A client draws a body once, when it first arrives. player_death fires just
//   before the engine makes the body, and the damage hook ends just after, in
//   the same frame: the body is styled there, in place, so there is still one
//   body per death and the engine cleans it up. A death without damage
//   (`kill`, a team change) gets a styled copy the frame after.
// - A Dead Ringer's fake body gets the same look as a real one: a plain one
//   would give the Spy away. The Spy stays hidden.
// - Golden and Ice skins keep their own statue (skin_statue.sp), and Midas Touch
//   (titan-cheats) keeps turning kills to gold instead of the killer's look.
//
// `sm_ragdoll_check` (server console, nobody playing) puts every look on the
// living bots, in both slots, kills them and logs the bodies it reads back.

#define RAGDOLL_NONE -1
#define RAGDOLL_RANDOM "Random"
#define RAGDOLL_OWN "ragdoll"
#define RAGDOLL_KILLS "killragdoll"
/** kRenderFxRagdoll: the engine hides a player blown to pieces with it. */
#define RAGDOLL_RENDERFX_GIB 23

/** The item functions, in the order of the enum TitanRagdoll. */
static const char s_RagdollLooks[][] =
{
	"Gold", "Ice", "Burning", "Electrocuted", "Ash", "Dissolve", "Shatter", "Decapitated", "Gibs", "Launch"
};

/** The look the player's next body gets, set at player_death. */
static int s_iPending[MAXPLAYERS + 1] = { RAGDOLL_NONE, ... };
static bool s_bFeign[MAXPLAYERS + 1];
/** `sm_ragdoll_check`: the look a bot has "equipped" for its own body and for its kills. */
static int s_iTestOwn[MAXPLAYERS + 1] = { RAGDOLL_NONE, ... };
static int s_iTestKills[MAXPLAYERS + 1] = { RAGDOLL_NONE, ... };

void Ragdolls_Init()
{
	RegServerCmd("sm_ragdoll_check", Command_RagdollCheck, "Put every Death Ragdoll look on the living bots, kill them and log the bodies (#1485)");
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Ragdolls_OnClient(client);
		}
	}
}

/** Bots too: a killer's look shows on them. */
void Ragdolls_OnClient(int client)
{
	Ragdolls_Reset(client);
	SDKHook(client, SDKHook_OnTakeDamagePost, Ragdolls_OnTakeDamagePost);
}

void Ragdolls_Reset(int client)
{
	s_iPending[client] = RAGDOLL_NONE;
	s_iTestOwn[client] = RAGDOLL_NONE;
	s_iTestKills[client] = RAGDOLL_NONE;
}

/** The look `client` has in `slot`, RAGDOLL_NONE without one. */
static int Ragdolls_Look(int client, const char[] slot)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return RAGDOLL_NONE;
	}
	if (IsFakeClient(client))
	{
		return StrEqual(slot, RAGDOLL_OWN) ? s_iTestOwn[client] : s_iTestKills[client];
	}
	char path[48], look[32];
	FormatEx(path, sizeof(path), "loadout.slots.%s.function", slot);
	if (!g_bApi || !TitanAPI_GetString(client, path, look, sizeof(look)))
	{
		return RAGDOLL_NONE;
	}
	if (StrEqual(look, RAGDOLL_RANDOM))
	{
		return GetRandomInt(0, sizeof(s_RagdollLooks) - 1);
	}
	for (int i = 0; i < sizeof(s_RagdollLooks); i++)
	{
		if (StrEqual(look, s_RagdollLooks[i]))
		{
			return i;
		}
	}
	return RAGDOLL_NONE;
}

/** player_death, before the engine makes the body: whose look it gets. */
void Ragdolls_OnDeath(int victim, int attacker, bool feign)
{
	s_iPending[victim] = RAGDOLL_NONE;
	if (SkinApply_LeavesStatue(victim))
	{
		return;
	}
	int look = Ragdolls_Look(victim, RAGDOLL_OWN);
	if (look == RAGDOLL_NONE && attacker != victim && !Ragdolls_Midas(attacker))
	{
		look = Ragdolls_Look(attacker, RAGDOLL_KILLS);
	}
	if (look == RAGDOLL_NONE)
	{
		return;
	}
	s_iPending[victim] = look;
	s_bFeign[victim] = feign;
	RequestFrame(Frame_Ragdoll, GetClientUserId(victim));
}

/** The attacker's Midas Touch code is on: titan-cheats turns the body to gold. */
static bool Ragdolls_Midas(int attacker)
{
	return attacker > 0 && LibraryExists(TITAN_CHEATS_LIBRARY) && TitanCheats_GoldenBodies(attacker);
}

/** The end of the damage that killed: the body was made in this frame, no client has it yet. */
public void Ragdolls_OnTakeDamagePost(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	if (s_iPending[victim] == RAGDOLL_NONE)
	{
		return;
	}
	int ragdoll = s_bFeign[victim] ? Ragdolls_FeignBody(victim) : Titan_RagdollOf(victim);
	if (ragdoll == -1)
	{
		return;
	}
	TitanRagdoll look = view_as<TitanRagdoll>(s_iPending[victim]);
	s_iPending[victim] = RAGDOLL_NONE;
	bool pieces = GetEntProp(ragdoll, Prop_Send, "m_bGib") != 0;
	Titan_StyleRagdoll(ragdoll, look);
	// The engine marks a dead player blown to pieces, and only them.
	if (!s_bFeign[victim] && pieces != (look == TitanRagdoll_Gibs))
	{
		SetEntProp(victim, Prop_Send, "m_nRenderFX", pieces ? 0 : RAGDOLL_RENDERFX_GIB);
	}
}

/** The frame after: a death without damage has its body only now. */
public void Frame_Ragdoll(int userid)
{
	int victim = GetClientOfUserId(userid);
	if (victim == 0 || s_iPending[victim] == RAGDOLL_NONE)
	{
		return;
	}
	TitanRagdoll look = view_as<TitanRagdoll>(s_iPending[victim]);
	s_iPending[victim] = RAGDOLL_NONE;
	if (IsClientInGame(victim) && !s_bFeign[victim])
	{
		Titan_SwapRagdoll(victim, look);
	}
}

/** The body of the Spy's fake death: the engine keeps it apart from m_hRagdoll. */
static int Ragdolls_FeignBody(int victim)
{
	int ragdoll = -1;
	while ((ragdoll = FindEntityByClassname(ragdoll, "tf_ragdoll")) != -1)
	{
		if (GetEntProp(ragdoll, Prop_Send, "m_bFeignDeath") != 0 && GetEntPropEnt(ragdoll, Prop_Send, "m_hPlayer") == victim)
		{
			return ragdoll;
		}
	}
	return -1;
}

/**
 * Every living bot dies once: by an enemy bot with a look for its kills, else
 * by itself with a look of its own, every fourth one without damage.
 */
public Action Command_RagdollCheck(int args)
{
	int bots[MAXPLAYERS + 1], count;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Cosmetics_IsHuman(client))
		{
			LogMessage("Death Ragdoll check: not while players are on.");
			return Plugin_Handled;
		}
		if (IsClientInGame(client) && IsPlayerAlive(client) && !SkinApply_LeavesStatue(client))
		{
			bots[count++] = client;
		}
	}
	static int s_iNext;
	for (int i = 0; i < count; i++)
	{
		int victim = bots[i], killer = 0;
		int look = s_iNext++ % sizeof(s_RagdollLooks);
		for (int j = 0; j < count && i % 2 == 1; j++)
		{
			killer = GetClientTeam(bots[j]) != GetClientTeam(victim) ? bots[j] : killer;
		}
		if (killer != 0)
		{
			s_iTestKills[killer] = look;
			SDKHooks_TakeDamage(victim, killer, killer, 9999.0, DMG_BULLET);
			s_iTestKills[killer] = RAGDOLL_NONE;
		}
		else
		{
			s_iTestOwn[victim] = look;
			if (i % 4 == 0)
			{
				ForcePlayerSuicide(victim);
			}
			else
			{
				SDKHooks_TakeDamage(victim, victim, victim, 9999.0, DMG_BULLET);
			}
			s_iTestOwn[victim] = RAGDOLL_NONE;
		}
		DataPack pack = new DataPack();
		pack.WriteCell(GetClientUserId(victim));
		pack.WriteCell(look);
		pack.WriteString(killer != 0 ? "killer's slot" : "own slot");
		CreateTimer(0.2, Timer_RagdollCheck, pack, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
	}
	LogMessage("Death Ragdoll check: %d living bots.", count);
	return Plugin_Handled;
}

public Action Timer_RagdollCheck(Handle timer, DataPack pack)
{
	pack.Reset();
	int victim = GetClientOfUserId(pack.ReadCell());
	int look = pack.ReadCell();
	char slot[32];
	pack.ReadString(slot, sizeof(slot));
	if (victim == 0 || !IsClientInGame(victim))
	{
		return Plugin_Stop;
	}
	int body = Titan_RagdollOf(victim);
	if (IsPlayerAlive(victim) || body == -1)
	{
		LogMessage("Death Ragdoll check: %s (%s): %N has no body.", s_RagdollLooks[look], slot, victim);
		return Plugin_Stop;
	}
	float speed[3];
	GetEntPropVector(body, Prop_Send, "m_vecRagdollVelocity", speed);
	LogMessage("Death Ragdoll check: %s (%s): gold %d, ice %d, burning %d, electrocuted %d, ash %d, pieces %d, kind %d, up %.0f.",
		s_RagdollLooks[look], slot, GetEntProp(body, Prop_Send, "m_bGoldRagdoll"), GetEntProp(body, Prop_Send, "m_bIceRagdoll"),
		GetEntProp(body, Prop_Send, "m_bBurning"), GetEntProp(body, Prop_Send, "m_bElectrocuted"),
		GetEntProp(body, Prop_Send, "m_bBecomeAsh"), GetEntProp(body, Prop_Send, "m_bGib"),
		GetEntProp(body, Prop_Send, "m_iDamageCustom"), speed[2]);
	return Plugin_Stop;
}
