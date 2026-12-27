// titan-mvm: every class collects money from as far away as a Scout (titantf/titan#2903). In TF2 only
// the Scout pulls packs in (288 units); every other class has to stand on them (72 units).
//
// TF2 has no setting for it, so this does what CTFPlayerShared::RadiusCurrencyCollectionCheck does for a
// Scout: a pack in reach and in sight flies to the player for one second, then it is put on them. TF2
// itself pays it out when it touches them, and it pays every pack only once. So the money, the team's
// stats and the credit bonus stay TF2's own, and only a Scout still gets health for it.
//
// A pack that a living Scout can reach is left to the Scout. The nearest other defender gets the rest.
// Money that is paid out already (m_bDistributed: a Sniper's kill) stays where it is.
//
// titan-mvm.sp calls CashReach_Init, after CashCarry_Init. Log lines (grep "cash: reach"):
//   cash: reach ready, every class collects money from 288 units (#2903)
//   cash: reach: a soldier took $25 from 240 units away        (first one of each class on a map)

#define REACH_EVERY 0.15     // seconds between two pushes, as for a Scout
#define REACH_UNITS 288.0    // a Scout's reach
#define REACH_STAND 72.0     // the reach every class has in TF2
#define REACH_FLIES 1.0      // seconds a pack flies before it is put on the player
#define REACH_GIVE_UP 3.0    // and after this long it is free again
#define REACH_PUSH 550.0     // TF2's push toward the player, a quarter of it up
#define REACH_TOUCH 160.0    // a pack that is paid out is at most this far from the player's feet

enum struct ReachPull
{
	int pack;     // entity reference
	int userid;   // who it flies to
	float from;   // how far away it was
	float start;  // when it began to fly
}

static ArrayList s_hPulls;
/** The classes that have their log line on this map, a bit each. */
static int s_iReachLogged;

void CashReach_Init()
{
	s_hPulls = new ArrayList(sizeof(ReachPull));
	CreateTimer(REACH_EVERY, Timer_CashReach, _, TIMER_REPEAT);
	HookEventEx("mvm_pickup_currency", CashReach_OnPickup);
	HookEventEx("mvm_reset_stats", CashReach_OnReset, EventHookMode_PostNoCopy);
	LogMessage("cash: reach ready, every class collects money from %.0f units (#2903)", REACH_UNITS);
}

/** A new mission or map. */
public void CashReach_OnReset(Event event, const char[] name, bool dontBroadcast)
{
	s_iReachLogged = 0;
}

public Action Timer_CashReach(Handle timer)
{
	// The team that lost the round gets no money any more.
	if (!Mvm_Playing() || GameRules_GetRoundState() == RoundState_TeamWin)
	{
		s_hPulls.Clear();
		return Plugin_Continue;
	}
	for (int i = s_hPulls.Length - 1; i >= 0; i--)
	{
		ReachPull pull;
		s_hPulls.GetArray(i, pull);
		if (!CashReach_Pull(pull))
		{
			s_hPulls.Erase(i);
		}
	}
	int others[MAXPLAYERS + 1], scouts[MAXPLAYERS + 1], otherCount, scoutCount;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!CashReach_Can(client))
		{
			continue;
		}
		if (TF2_GetPlayerClass(client) == TFClass_Scout)
		{
			scouts[scoutCount++] = client;
		}
		else
		{
			others[otherCount++] = client;
		}
	}
	if (otherCount == 0)
	{
		return Plugin_Continue;
	}
	int pack = -1;
	while ((pack = FindEntityByClassname(pack, "item_currencypack*")) != -1)
	{
		if (CashReach_Paid(pack) || s_hPulls.FindValue(EntIndexToEntRef(pack), ReachPull::pack) != -1)
		{
			continue;
		}
		float away;
		int client = CashReach_Nearest(pack, others, otherCount, away);
		if (client == 0 || away <= REACH_STAND || CashReach_Nearest(pack, scouts, scoutCount) != 0)
		{
			continue; // nobody, TF2 pays it out itself, or a Scout pulls it in
		}
		ReachPull pull;
		pull.pack = EntIndexToEntRef(pack);
		pull.userid = GetClientUserId(client);
		pull.from = away;
		pull.start = GetGameTime();
		s_hPulls.PushArray(pull);
		CashReach_Pull(pull);
	}
	return Plugin_Continue;
}

/** A living human defender. */
static bool CashReach_Can(int client)
{
	return Mvm_IsHuman(client) && IsPlayerAlive(client) && TF2_GetClientTeam(client) == TFTeam_Red;
}

/** The team has the money already, or this is no pack. */
static bool CashReach_Paid(int pack)
{
	return !HasEntProp(pack, Prop_Send, "m_bDistributed") || GetEntProp(pack, Prop_Send, "m_bDistributed") != 0;
}

/** The nearest of these players who has the pack in reach and in sight, 0 for nobody. */
static int CashReach_Nearest(int pack, const int[] clients, int count, float &away = 0.0)
{
	float at[3], feet[3], eyes[3];
	GetEntPropVector(pack, Prop_Data, "m_vecAbsOrigin", at);
	int found = 0;
	away = REACH_UNITS;
	for (int i = 0; i < count; i++)
	{
		GetClientAbsOrigin(clients[i], feet);
		float distance = GetVectorDistance(at, feet);
		if (distance > away)
		{
			continue;
		}
		GetClientEyePosition(clients[i], eyes);
		Handle trace = TR_TraceRayFilterEx(eyes, at, MASK_OPAQUE, RayType_EndPoint, CashReach_Blocks, pack);
		bool hidden = TR_DidHit(trace);
		delete trace;
		if (!hidden)
		{
			away = distance;
			found = clients[i];
		}
	}
	return found;
}

public bool CashReach_Blocks(int entity, int mask, any pack)
{
	return entity == 0 || (entity > MaxClients && entity != pack);
}

/** One step of a pack on its way. False when it is over: paid out, gone, or the player died. */
static bool CashReach_Pull(ReachPull pull)
{
	int pack = EntRefToEntIndex(pull.pack);
	int client = GetClientOfUserId(pull.userid);
	float flies = GetGameTime() - pull.start;
	if (pack == INVALID_ENT_REFERENCE || client == 0 || !CashReach_Can(client) || CashReach_Paid(pack)
		|| flies < 0.0 || flies > REACH_GIVE_UP)
	{
		return false;
	}
	float feet[3], at[3], speed[3], push[3];
	GetClientAbsOrigin(client, feet);
	if (flies >= REACH_FLIES)
	{
		feet[2] += 10.0; // a pack is 20 units high, and its origin is in the middle
		TeleportEntity(pack, feet, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		return true;
	}
	GetEntPropVector(pack, Prop_Data, "m_vecAbsOrigin", at);
	GetEntPropVector(pack, Prop_Data, "m_vecAbsVelocity", speed);
	MakeVectorFromPoints(at, feet, push);
	push[2] = 0.0;
	NormalizeVector(push, push);
	push[2] = 0.25;
	ScaleVector(push, REACH_PUSH);
	AddVectors(speed, push, speed);
	SetEntityFlags(pack, GetEntityFlags(pack) & ~FL_ONGROUND);
	TeleportEntity(pack, NULL_VECTOR, NULL_VECTOR, speed);
	return true;
}

/** TF2 paid out a pack: the proof in the log that it came from further away than TF2 lets it. */
public void CashReach_OnPickup(Event event, const char[] name, bool dontBroadcast)
{
	int client = event.GetInt("player");
	if (s_hPulls.Length == 0 || !Mvm_IsHuman(client))
	{
		return;
	}
	int bit = 1 << view_as<int>(TF2_GetPlayerClass(client));
	if ((s_iReachLogged & bit) != 0)
	{
		return;
	}
	float feet[3], at[3];
	GetClientAbsOrigin(client, feet);
	for (int i = 0; i < s_hPulls.Length; i++)
	{
		ReachPull pull;
		s_hPulls.GetArray(i, pull);
		int pack = EntRefToEntIndex(pull.pack);
		if (pack == INVALID_ENT_REFERENCE || pull.userid != GetClientUserId(client))
		{
			continue;
		}
		GetEntPropVector(pack, Prop_Data, "m_vecAbsOrigin", at);
		if (GetVectorDistance(at, feet) <= REACH_TOUCH)
		{
			static const char classes[][] = { "player", "scout", "sniper", "soldier", "demoman", "medic", "heavy",
				"pyro", "spy", "engineer" };
			s_iReachLogged |= bit;
			LogMessage("cash: reach: a %s took $%d from %.0f units away", classes[view_as<int>(TF2_GetPlayerClass(client))],
				event.GetInt("currency"), pull.from);
			return;
		}
	}
}
