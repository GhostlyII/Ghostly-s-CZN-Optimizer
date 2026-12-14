# Contributing

Thanks for helping. This is a small fan project, so the most useful contributions are clear bug reports and ideas.

## Reporting a bug

Open an [issue](../../issues/new/choose) with the **Bug report** form and include:

- the app version (bottom right of the window) and the game data date (next to it);
- what you did, what you expected and what happened;
- the output of **Copy diagnostic info** (Settings) and, after a crash, the report saved in `CZN-Optimizer-Crash-Reports` next to the exe.

Check everything you paste for personal details first (account ids, names in file paths, screenshots of your account). Never post your `CZN-Optimizer-Data` folder, backups, sync snapshots or the sync certificate files.

## Wrong numbers

If a stat, card or relic number differs from the game, say which character / card / relic, what the app shows and what the game shows (a screenshot of the game screen helps). Game data → Formulas and Relics → "Show the math" show how the app got its number.

## Code

Pull requests are welcome for the app's own code. Keep changes small and focused, run `npm run typecheck` and `npm test`, and do not add game artwork, game data files or third-party guide content to the repository (see [docs/BUILD_INPUTS.md](docs/BUILD_INPUTS.md) for why the source does not build on its own). By contributing you agree that your code is released under the [MIT license](LICENSE).

## Rights holders

If you own material used by the app and want something changed or removed, open an issue (or use the contact on the profile) and it will be handled promptly.
