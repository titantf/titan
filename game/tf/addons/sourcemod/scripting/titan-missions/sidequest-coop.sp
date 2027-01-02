// titan-missions: which mode this server plays, for the kinds' modes
// (sidequest-modes.sp, #1663), and the co-op version of the quiz and the quick
// kinds: with all players on one team nobody has to be first. Everyone who is
// right or does it in time is paid; it ends once the whole team did it or the
// clock runs out, and fails only when nobody did.

/** This server's mode now, one SQ_FIT_*. */
int SideQuest_ModeNow()
{
	if (QL_SingleTeam() == -1)
	{
		return SQ_FIT_NORMAL;
	}
	if (QL_IsMachineAttacks())
	{
		return SQ_FIT_STORY;
	}
	return Titan_IsMvM() || QL_MapContains("mvm_") ? SQ_FIT_MVM : SQ_FIT_ONETEAM;
}

/** Players who did it, on whichever team they are. */
static int SideQuestCoop_Done()
{
	int done = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && g_bSqContributor[client] && GetClientTeam(client) > view_as<int>(TFTeam_Spectator))
		{
			done++;
		}
	}
	return done;
}

/** Players it waits for: everyone who did it and everyone else who is not AFK (#1957). */
static int SideQuestCoop_Players()
{
	int players = SideQuestCoop_Done();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && !g_bSqContributor[client] && GetClientTeam(client) > view_as<int>(TFTeam_Spectator)
			&& !TitanAfk_Is(client))
		{
			players++;
		}
	}
	return players;
}

/** 1 won (`why` says how many did it), -1 nobody did it by the end (`over`), 0 running. */
int SideQuestCoop_Decide(bool over, char[] why, int whyLen)
{
	int done = SideQuestCoop_Done();
	int players = SideQuestCoop_Players();
	int result = SideQuest_CoopResult(done, players, over);
	if (result > 0)
	{
		FormatEx(why, whyLen, "%d of %d did it", done, players);
	}
	return result;
}

/** Adds the team's progress under the task: "2 of 5 right". */
void SideQuestCoop_Progress(char[] status, int maxlen)
{
	Format(status, maxlen, "%s\n \n%d of %d %s", status, SideQuestCoop_Done(), SideQuestCoop_Players(),
		SideQuest_IsMenuKind(g_iSqKind) ? "right" : "done");
}

/** `client` did it: paid when the contract ends, whoever else does it. */
void SideQuestCoop_Credit(int client)
{
	if (g_bSqContributor[client])
	{
		return;
	}
	SideQuestKills_Credit(client);
	Titan_PrintPlain(client, "%s You earn the reward when the contract ends.", SideQuest_IsMenuKind(g_iSqKind) ? "Right!" : "Done!");
}

/** The round or wave ended while a co-op quiz or quick kind ran: whoever did it is still paid, nobody fails it with `lost`. False when none runs. */
bool SideQuestCoop_RoundOver(const char[] lost)
{
	if (g_bSqRace || !SideQuest_IsAskKind(g_iSqKind))
	{
		return false;
	}
	char why[96];
	int result = SideQuestCoop_Decide(true, why, sizeof(why));
	if (result <= 0)
	{
		strcopy(why, sizeof(why), lost);
	}
	SideQuest_Finish(result, why, false);
	return true;
}

/** 10 s after the server's config: the kinds a draw can take here, for the server log (#1663). */
public Action SideQuestCoop_LogPool(Handle timer)
{
	char mode[16];
	char kinds[512] = "";
	char out[512] = "";
	int count = 0;
	int now = SideQuest_ModeNow();
	SideQuest_ModeName(now, mode, sizeof(mode));
	for (int kind = 0; kind < SQ_KIND_COUNT; kind++)
	{
		if (SideQuest_FitsMode(kind, now) && SideQuest_KindOn(kind))
		{
			Format(kinds, sizeof(kinds), "%s%s%s", kinds, count == 0 ? "" : ", ", g_sSqKindIds[kind]);
			count++;
		}
		else
		{
			Format(out, sizeof(out), "%s%s%s", out, out[0] == '\0' ? "" : ", ", g_sSqKindIds[kind]);
		}
	}
	LogMessage("Team contract pool (%s%s): %d of %d kinds: %s. Left out: %s", mode, SideQuest_MapBlocked() ? ", blocked on this map" : "",
		count, SQ_KIND_COUNT, kinds, out);
	return Plugin_Stop;
}
