// titan-mvm: the crits and the uber titan-mvm gives RED last as long as they should, also next to a canteen (#3452).
//
// !buffs, Chaos and the buff briefcase use the conditions of TF2's own canteens, so a canteen and a buff never add up
// and a sentry fires faster with both. TF2 keeps the longer time of the two. But a canteen that runs out, or an
// unused one that is put on again, takes the condition away without a look at the time
// (CTFPowerupBottle::ReapplyProvision). So their end is kept here, and the rest is given back a frame later.
//
// Forgotten when the wave is won or lost (Buffs_EndAll), on death and when the player leaves.

#define BUFFS_KEEP_CRITS 0
#define BUFFS_KEEP_UBER 1
#define BUFFS_KEEP_KINDS 2

static float s_fKeepUntil[MAXPLAYERS + 1][BUFFS_KEEP_KINDS]; // GetGameTime() our own crits and uber end at

static int BuffsKeep_Kind(TFCond condition)
{
	switch (condition)
	{
		case TFCond_CritCanteen:
			return BUFFS_KEEP_CRITS;
		case TFCond_UberchargedCanteen:
			return BUFFS_KEEP_UBER;
	}
	return -1;
}

/** TF2_AddCondition for a defender's crits or uber: what is left comes back when a canteen ends it. */
void BuffsKeep_Give(int client, TFCond condition, float seconds, int inflictor = 0)
{
	int kind = BuffsKeep_Kind(condition);
	if (kind != -1)
	{
		s_fKeepUntil[client][kind] = Buffs_KeepUntil(s_fKeepUntil[client][kind], GetGameTime(), seconds);
	}
	TF2_AddCondition(client, condition, seconds, inflictor);
}

void BuffsKeep_Forget(int client)
{
	for (int kind = 0; kind < BUFFS_KEEP_KINDS; kind++)
	{
		s_fKeepUntil[client][kind] = 0.0;
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	int kind = BuffsKeep_Kind(condition);
	if (kind == -1 || Buffs_KeepLeft(s_fKeepUntil[client][kind], GetGameTime()) == 0.0)
	{
		return;
	}
	RequestFrame(BuffsKeep_Return, GetClientUserId(client)); // TF2 is still in the middle of taking it away
}

/** Dead by now: it was the death that took them. */
public void BuffsKeep_Return(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client < 1 || !IsClientInGame(client))
	{
		return;
	}
	if (!IsPlayerAlive(client) || GetClientTeam(client) != Mvm_HumanTeam())
	{
		BuffsKeep_Forget(client);
		return;
	}
	static const TFCond conditions[BUFFS_KEEP_KINDS] = { TFCond_CritCanteen, TFCond_UberchargedCanteen };
	for (int kind = 0; kind < BUFFS_KEEP_KINDS; kind++)
	{
		float left = Buffs_KeepLeft(s_fKeepUntil[client][kind], GetGameTime());
		if (left > 0.0 && !TF2_IsPlayerInCondition(client, conditions[kind]))
		{
			TF2_AddCondition(client, conditions[kind], left);
		}
	}
}
