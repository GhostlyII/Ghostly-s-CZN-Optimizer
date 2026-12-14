# resources

Files the app carries inside its exe.

- `win-helper.ps1`: the window helper for the screen scanner (finds and checks the game window, sends the guarded clicks and drags). The exe writes this exact file into its data folder (`runtime/`) and runs it; it must stay byte-identical to what the tests check.
