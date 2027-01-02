// titan-hud: when and where "titan.tf" stands after a spawn (#7081), with no game
// state. Included by titan-hud.sp before logo.sp, and by tests/test-titan-hud.sp.
#include <titan/common/hudplace>

#define LOGO_SECONDS 5.0      // on the screen after each spawn
#define LOGO_HOLD 1.1         // one draw, longer than LEVEL_TICK
#define LOGO_RIGHT 31         // where the text ends, percent of the screen width on a 4:3 screen

/** Seconds to draw it for, `since` seconds after the spawn: 0.0 = do not draw it. */
float Logo_Hold(bool on, float since)
{
	if (!on || since < 0.0 || since >= LOGO_SECONDS)
	{
		return 0.0;
	}
	float left = LOGO_SECONDS - since;
	return left < LOGO_HOLD ? left : LOGO_HOLD;
}

/**
 * Its height: TITAN_HUD_LOGO_Y, or right under the level HUD when the player moved that here.
 * `levelHud` is the setting, 0 when the level HUD does not show; `x` and `y` are its place in
 * percent. After its one or two lines the level HUD has an empty one and the AFK line, and the
 * game moves a text up until all of it fits on the screen: the empty line is always free.
 */
float Logo_Y(int levelHud, int x, int y)
{
	if (levelHud <= 0 || x >= LOGO_RIGHT)
	{
		return TITAN_HUD_LOGO_Y;
	}
	int lines = levelHud <= 2 ? 2 : 1;
	float top = float(y) / 100.0;
	float last = 1.0 - float(lines + 2) * TITAN_HUD_LINE;
	float under = (top < last ? top : last) + float(lines) * TITAN_HUD_LINE;
	return under > TITAN_HUD_LOGO_Y ? under : TITAN_HUD_LOGO_Y;
}
