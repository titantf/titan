// Added to pets_tf2/walk.sp on the test server only (pets-walk.sh).
/**
 * Gives the player a new pet: 0 the smallest that walks at its smallest size, 1 each time the next one that walks, 2 the
 * biggest that walks at its biggest size, 3 a ground pet that does not walk and has
 * no way of its own (a ball that players kick, one that roams). The number of its type, 0 = there is none.
 */
public int Test_Pet(int client, int kind)
{
	static int next = 0;
	int[] types = new int[g_PetCount + 1];
	int count = 0;
	for (int type = 1; type <= g_PetCount; type++)
	{
		Test_Size(client, type, kind);
		if (g_Pet[type].missing || g_Pet[type].model[0] == '\0' || g_Pet[type].height == HEIGHT_CUSTOM || Npc_CanWalk(client, type) != (kind != 3))
			continue;
		if (kind == 3 && (g_Pet[type].acts & (ACT_POP | ACT_ROAM | ACT_BUILD | ACT_KICK)))
			continue;
		int at = count++;
		for (; at > 0 && Space_PetReach(types[at - 1]) > Space_PetReach(type); at--)
			types[at] = types[at - 1];
		types[at] = type;
	}
	KillPet(client, false);
	g_Type[client] = 0;
	if (count == 0)
		return 0;
	g_Type[client] = types[kind == 0 ? 0 : (kind == 2 ? count - 1 : (kind == 1 ? next++ % count : count / 2))];
	Test_Size(client, g_Type[client], kind);
	SpawnPet(client, true);
	return g_Type[client];
}

static void Test_Size(int client, int type, int kind)
{
	g_Item[client].size = kind == 0 || kind == 2 ? Item_Size(kind == 0 ? 1 : 100000, g_Pet[type].sizeMin, g_Pet[type].sizeMax) : 0.0;
}

/** The number of pets in pets.cfg. */
public int Test_Count()
{
	return g_PetCount;
}

/** Gives the player this pet, in the size of Test_Size; false when the server does not have it. */
public bool Test_One(int client, int type, int kind)
{
	KillPet(client, false);
	g_Type[client] = 0;
	if (g_Pet[type].missing || g_Pet[type].model[0] == '\0')
		return false;
	g_Type[client] = type;
	Test_Size(client, type, kind);
	SpawnPet(client, true);
	return true;
}

/** What this pet does now (STATE_*); its "motion", and the speed at which its walk plays at its normal pace. */
public int Test_Look(int client, int &motion, float &pace)
{
	int type = g_Type[client];
	motion = g_Pet[type].motion;
	pace = g_Pet[type].moveRate * Pet_Size(client);
	return g_State[client];
}

public void Test_Model(int type, char[] model, int maxlength)
{
	strcopy(model, maxlength, g_Pet[type].model);
}

/** This pet flies around its owner and never rests ("acts roam"). */
public bool Test_Roams(int type)
{
	return (g_Pet[type].acts & ACT_ROAM) != 0;
}

/** From where the entity of a pet is to where its feet are, for a model with its origin elsewhere: that swings as it turns. */
public void Test_Feet(int client, const float ang[3], float pos[3])
{
	float to[3];
	to = pos;
	FeetTo(client, g_Type[client], ang, to);
	for (int i = 0; i < 3; i++)
		pos[i] += pos[i] - to[i];
}

/** Where the pet is: its entity, or -1. `least` is the nearest it may be to its owner. */
public int Test_Where(int client, float &least)
{
	least = g_Type[client] == 0 ? 0.0 : Space_LeastFor(client, g_Type[client]);
	return PetEntity(client);
}

public void Test_Name(int type, char[] name, int maxlength)
{
	strcopy(name, maxlength, "none");
	if (type > 0)
		strcopy(name, maxlength, g_Pet[type].name);
}

/** Why the pet does not think, or what it waits for: for the line of a trial that failed. */
public void Test_Why(int client, char[] why, int maxlength)
{
	int conds[] = { 4, 13, 64, 66, 3 };
	char on[32];
	for (int i = 0; i < sizeof conds; i++)
	{
		if (TF2_IsPlayerInCondition(client, view_as<TFCond>(conds[i])))
			Format(on, sizeof on, "%s%d,", on, conds[i]);
	}
	float owner[3], pos[3];
	GetClientAbsOrigin(client, owner);
	if (PetEntity(client) != -1)
		GetEntPropVector(PetEntity(client), Prop_Data, "m_vecOrigin", pos);
	FormatEx(why, maxlength, "client %d unseen %d conds %s type %d of %d walk %d stands %d fails %d ground %d move %d owner %.0f %.0f %.0f pet %.0f %.0f %.0f",
		client, PetUnseen(client), on, PetType(client), g_Type[client], g_Walk[client], g_NpcStands[client], g_PathFails[client],
		(GetEntityFlags(client) & FL_ONGROUND) != 0, GetEntityMoveType(client), owner[0], owner[1], owner[2], pos[0], pos[1], pos[2]);
}

/** Of `tries` places for this player's pet next to `goal`: how many are in or against a wall (titantf/titan#5491). */
public int Test_Places(int client, const float goal[3], int tries)
{
	int bad = 0;
	float pos[3], mins[3] = { -10.1, -10.1, 18.0 }, maxs[3] = { 10.1, 10.1, 30.0 }; // its body, over a step
	for (int i = 0; i < tries; i++)
	{
		if (!Npc_GroundNear(client, g_Type[client], goal, pos))
			continue;
		Handle trace = TR_TraceHullFilterEx(pos, pos, mins, maxs, MASK_NPCSOLID, Npc_Ground);
		bad += TR_StartSolid(trace) ? 1 : 0;
		delete trace;
	}
	return bad;
}

/** What a walking pet does on this tick: for the line of one that turned back. */
public void Test_Step(int client, char[] step, int maxlength)
{
	int pet = PetEntity(client);
	CBaseNPC npc = pet > 0 && g_Walk[client] ? TheNPCs.FindNPCByEntIndex(pet) : INVALID_NPC;
	bool ground = false;
	if (npc != INVALID_NPC)
	{
		NextBotGroundLocomotion loco = npc.GetLocomotion();
		ground = loco.IsOnGround() && !loco.IsClimbingOrJumping();
	}
	FormatEx(step, maxlength, "walk=%d stands=%d straight=%d ground=%d fails=%d stuck=%.1f", g_Walk[client], g_NpcStands[client], g_Straight[client], ground,
		g_PathFails[client], GetGameTime() - g_StuckTime[client]);
}

/** Which code this is: pets-walk.sh writes it here. */
public void Test_Build(char[] name, int maxlength)
{
	strcopy(name, maxlength, "BUILD");
}
