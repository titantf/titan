// titan-consumables: what the player boss modules share (#1229, #1904): the rows
// of the bosses, the list of powers, and the one player boss of the server.
// playerboss.sp starts and ends it.

#define PLAYERBOSS_HORSEMANN 0 // rows
#define PLAYERBOSS_MERASMUS 1
#define PLAYERBOSS_SAXTON 2
#define PLAYERBOSS_LEGEND 3    // the row, and in the item list Legend I
#define PLAYERBOSS_MERASMUS_MODEL "models/bots/merasmus/merasmus.mdl"

enum PlayerBossPower
{
	PlayerBossPower_None = -1,
	PlayerBossPower_Shockwave = 0,
	PlayerBossPower_Boo,
	PlayerBossPower_FireRing,
	PlayerBossPower_Leap,
	PlayerBossPower_Banner,
	PlayerBossPower_MiniCrits,
	PlayerBossPower_Crits,
	PlayerBossPower_Cloak,
	PlayerBossPower_Brawl,
	PlayerBossPower_Bomb,
	PlayerBossPower_Hellfire,
	PlayerBossPower_BombStorm,
	PlayerBossPower_Teleport
};

#define PLAYERBOSS_POWERS 13

int g_iPBossUser;     // userid, 0 = none
int g_iPBossClient;
int g_iPBossTeam;     // the player's real team: it never changes
int g_iPBossRow;
int g_iPBossSlot;     // legend slot 1 to 7, 0 = not a legend
int g_iPBossMax;
int g_iPBossOwnMax;   // the player's own max health, as TF2 last asked for it
int g_iPBossHealth;   // the lowest health so far: nothing heals a boss
int g_iPBossDress;    // only the newest dress timer applies
TFClassType g_PBossClass;
PlayerBossPower g_PBossOwnPower; // a legend's one power: the action key
char g_sPBossModel[PLATFORM_MAX_PATH]; // "" = the class's own
char g_sPBossIcon[32]; // the kill icon of the power that hits now, "" = the weapon's own
