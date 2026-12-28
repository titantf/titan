// titan-hud: Hud Title and Death Card items (owner seq 2119,
// include/titan/item-effects.inc).
// - Hud Title: drawn in its colour above the aim text (target.sp) of a teammate
//   who aims at (or spectates) its owner, on its own HUD channel so the title
//   keeps its colour. It is centred like the aim text, which stands about one
//   empty line below it (places in target-pure.sp, #1615).
// - Death Card: when its owner is killed by another human player, the killer
//   sees the quote as a small card for TITAN_FX_DEATH_CARD_SECONDS; a killer
//   with the target HUD off gets it as one chat line instead. Never for bots
//   and never for a suicide.
// Both texts were checked by the server and are checked again here.

#define CARD_HUD_Y 0.30

Handle g_hTitleHud[MAXPLAYERS + 1];
Handle g_hCardHud[MAXPLAYERS + 1];
static char g_sTitle[MAXPLAYERS + 1][TITAN_FX_TEXT_LEN];
static int g_iTitleColor[MAXPLAYERS + 1];
static bool g_bTitleUp[MAXPLAYERS + 1];   // [viewer]: a Hud Title was drawn last
static char g_sCard[MAXPLAYERS + 1][TITAN_FX_TEXT_LEN];
static char g_sCardColor[MAXPLAYERS + 1][TITAN_FX_COLOR_LEN];

void Cards_CreateSync(int client)
{
	if (g_hTitleHud[client] == null)
	{
		g_hTitleHud[client] = CreateHudSynchronizer();
	}
	if (g_hCardHud[client] == null)
	{
		g_hCardHud[client] = CreateHudSynchronizer();
	}
}

void Cards_Reset(int client)
{
	g_sTitle[client][0] = '\0';
	g_iTitleColor[client] = 0xFFFFFF;
	g_sCard[client][0] = '\0';
	g_sCardColor[client][0] = '\0';
}

/** Read the two items from the loadout section (Cache_Loadout). */
void Cards_Load(int client)
{
	char color[TITAN_FX_COLOR_LEN];
	Cards_Reset(client);
	if (TitanFx_Read(client, TITAN_FX_SLOT_HUDTITLE, TITAN_FX_HUD_TITLE_MAX, false, color, sizeof(color),
		g_sTitle[client], TITAN_FX_TEXT_LEN))
	{
		g_iTitleColor[client] = StringToInt(color, 16);
	}
	TitanFx_Read(client, TITAN_FX_SLOT_DEATHCARD, TITAN_FX_DEATH_QUOTE_MAX, false, g_sCardColor[client],
		TITAN_FX_COLOR_LEN, g_sCard[client], TITAN_FX_TEXT_LEN);
}

/** `target` has a Hud Title that `client` can be shown. */
bool Cards_HasTitle(int client, int target)
{
	return g_sTitle[target][0] != '\0' && g_hTitleHud[client] != null;
}

/** `text` is the target's Hud Title too (the same words are not shown twice, #1615). */
bool Cards_TitleIs(int target, const char[] text)
{
	return StrEqual(g_sTitle[target], text, false);
}

/** The target's Hud Title on the viewer's screen (called with every target HUD draw), none when there is none. */
void Cards_DrawTitle(int client, int target)
{
	if (!Cards_HasTitle(client, target))
	{
		if (g_bTitleUp[client] && g_hTitleHud[client] != null)
		{
			ClearSyncHud(client, g_hTitleHud[client]); // the last target's title may still be up
		}
		g_bTitleUp[client] = false;
		return;
	}
	g_bTitleUp[client] = true;
	int color = g_iTitleColor[target];
	SetHudTextParams(-1.0, TITLE_HUD_Y, 3.1, (color >> 16) & 0xFF, (color >> 8) & 0xFF, color & 0xFF, 255);
	ShowSyncHudText(client, g_hTitleHud[client], "%s", g_sTitle[target]);
}

/** player_death: show the victim's Death Card to the killer, also for a Dead Ringer feign: a missing one gives the Spy away (#3909). */
void Cards_OnDeath(Event event)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int killer = GetClientOfUserId(event.GetInt("attacker"));
	if (victim == killer || !Hud_IsHuman(victim) || !Hud_IsHuman(killer) || g_sCard[victim][0] == '\0')
	{
		return;
	}
	if (!g_Cache[killer].targetHud || g_hCardHud[killer] == null)
	{
		// Chat line: the styled name, as normal chat shows it (#747).
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(victim, name, sizeof(name), "\x07C8CBC2");
		Titan_PrintNamed(killer, "\x01%s\x07C8CBC2:\x01 \x07%s%s", name, g_sCardColor[victim], g_sCard[victim]);
		return;
	}
	// HUD text takes no colour codes: the plain name.
	char plain[MAX_NAME_LENGTH];
	Titan_CleanClientName(victim, plain, sizeof(plain));
	int color = StringToInt(g_sCardColor[victim], 16);
	SetHudTextParams(-1.0, CARD_HUD_Y, float(TITAN_FX_DEATH_CARD_SECONDS), (color >> 16) & 0xFF, (color >> 8) & 0xFF,
		color & 0xFF, 255, 1, 0.2, 0.2, 0.5);
	ShowSyncHudText(killer, g_hCardHud[killer], "%s\n\"%s\"", plain, g_sCard[victim]);
}
