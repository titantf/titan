// Tests of the titan.tf logo after a spawn (titan-hud/logo-pure.sp, #7081), run by test-titan-hud.sp.

static bool Near(float a, float b)
{
	return FloatAbs(a - b) < 0.0005;
}

void Test_LogoHold()
{
	AssertTrue("on, right after the spawn: drawn", Logo_Hold(true, 0.0) > 0.0);
	AssertTrue("on, in the last half second: drawn until 5 seconds", Near(Logo_Hold(true, 4.6), 0.4));
	AssertTrue("on, after 5 seconds: not drawn", Logo_Hold(true, 5.0) == 0.0);
	AssertTrue("each draw outlasts the next tick", Logo_Hold(true, 2.0) > 0.5);
	for (float since = 0.0; since < 6.0; since += 0.5)
	{
		AssertTrue("off: never drawn", Logo_Hold(false, since) == 0.0);
	}
}

/** One line of the logo at `y` shares no height with a block of `lines` lines whose top is at `top`. */
static bool Apart(float y, float top, int lines)
{
	return y + TITAN_HUD_LINE <= top + 0.0005 || y >= top + float(lines) * TITAN_HUD_LINE - 0.0005;
}

void Test_LogoPlace()
{
	AssertTrue("level HUD at its own place", Near(Logo_Y(1, 3, 3), TITAN_HUD_LOGO_Y));
	AssertTrue("no level HUD", Near(Logo_Y(0, 3, 90), TITAN_HUD_LOGO_Y));
	AssertTrue("level HUD at the bottom right", Near(Logo_Y(1, 60, 90), TITAN_HUD_LOGO_Y));
	bool clear = true, inside = true;
	for (int mode = 1; mode <= 5; mode++)
	{
		int lines = mode <= 2 ? 2 : 1;
		for (int place = 0; place <= 100; place++)
		{
			float top = float(place) / 100.0;
			float last = 1.0 - float(lines + 2) * TITAN_HUD_LINE; // the game keeps the whole text on the screen
			if (top > last)
			{
				top = last;
			}
			float y = Logo_Y(mode, 10, place);
			clear = clear && Apart(y, top, lines);
			inside = inside && y >= TITAN_HUD_LOGO_Y && y + TITAN_HUD_LINE <= 1.0;
		}
	}
	AssertTrue("never over the level text, wherever the player put it", clear);
	AssertTrue("always at the bottom and on the screen", inside);
}
