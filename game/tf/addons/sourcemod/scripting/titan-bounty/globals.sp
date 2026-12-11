// titan-bounty: shared state. The open bounty per player is cached from the
// snapshot (`bounty.openCents`) on load and on every hot patch, never read on
// the player_death hot path.

bool g_bApi;
bool g_bLaw;

int g_OpenCents[MAXPLAYERS + 1];
bool g_ClaimPending[MAXPLAYERS + 1];

void Bounty_ResetClient(int client)
{
	g_OpenCents[client] = 0;
	g_ClaimPending[client] = false;
}

/** Re-read the cached open bounty; announce it on join (legacy Client_CheckBounty). */
void Bounty_Refresh(int client, bool announce)
{
	if (!g_bApi || !Casino_IsHuman(client))
	{
		return;
	}
	int cents = 0;
	TitanAPI_GetInt(client, "bounty.openCents", cents);
	g_OpenCents[client] = cents;
	if (announce && cents > 0)
	{
		char money[24];
		Casino_Money(cents, money, sizeof(money));
		Casino_ChatAll("%s%N has a total bounty reward of $%s.", CASINO_LIGHTYELLOW, client, money);
	}
}

/** Optional titan-law progress (`place_bounty`, `claim_bounty`). */
void Bounty_Law(int client, const char[] code)
{
	if (g_bLaw && Casino_IsHuman(client))
	{
		Law_Progress(client, 0, code);
	}
}
