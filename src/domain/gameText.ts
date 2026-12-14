/**
 * the owner's rule (2026-12-01): the 2026-12-01 patch reworded about 2,200 game texts without changing any effect. The math keeps reading the old
 * wording (`text`: importer parsers and every regex in the app), the screen shows the game's current wording (`gameText`, only present when
 * it differs). Next patch the parsers move to the new wording and `gameText` goes away; until then every display site calls shownText().
 */
export const shownText = (x: { text: string; gameText?: string }): string => x.gameText ?? x.text;
