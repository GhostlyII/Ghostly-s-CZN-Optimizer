import { useApp } from '../state/store';
import { useUi } from '../state/ui';

/**
 * First-use consent for the optional in-game helpers (the owner, 2026-10-23): each risky feature asks once
 * (Yes / No and typing "I consent"), and the answer is remembered with its date in Settings. Warnings get
 * stronger with the risk: reading the screen < clicking in the game < reading the game's network traffic.
 *
 * Policy wording quotes STOVE's own terms (copies the owner saved 2026-10-31; Operational Policy effective
 * 2 Jan 2026): Terms of Service Article 9 and Operational Policy 8.1.4, whose sanctions table (9.3) lists
 * use of illegal programs under a permanent STOVE restriction. Keep App.tsx DISCLAIMER_TEXT and
 * DISCLAIMER.md in the same words.
 */
export type HelperKey = 'reader' | 'readerAuto' | 'checker' | 'equip' | 'mark' | 'sync';

interface Helper {
  name: string;
  risk: 'Moderate' | 'High' | 'Very high';
  does: string;
  never: string;
  stop: string;
}

const NO_CLICKS_BEYOND = "It never presses Remove, Dismantle, Craft or Upgrade, and never reads or changes the game's memory or files.";
const PAUSES = 'It clicks one step at a time, only while the game is in front. If you touch the mouse or keyboard, or the game leaves the front, it waits, checks that the screen is unchanged and carries on; after more than three interruptions in one run it stops. Press Stop in this app to end it at any time.';

export const HELPERS: Record<HelperKey, Helper> = {
  reader: { name: 'Game Reader (reading the screen)', risk: 'Moderate', does: 'reads your game window like a screenshot while you click through the game yourself.', never: "It sends no input to the game and never reads the game's memory, files or network traffic.", stop: 'Press Pause in the Game Reader to pause scanning.' },
  readerAuto: { name: 'Game Reader, automatic mode', risk: 'High', does: 'clicks through your fragments in the game for you and reads each one.', never: NO_CLICKS_BEYOND, stop: PAUSES.replace('Press Stop', 'Press Pause') },
  checker: { name: 'Checker', risk: 'High', does: "clicks through your characters' pages in the game for you and reads what each one wears.", never: NO_CLICKS_BEYOND, stop: PAUSES.replace('Press Stop', 'Press Pause') },
  equip: { name: 'Equip for me', risk: 'High', does: 'clicks in the game for you to equip the pieces of a build, so it changes your equipment in the game.', never: NO_CLICKS_BEYOND, stop: PAUSES },
  mark: { name: 'Storage marking', risk: 'High', does: 'clicks in the game for you: the trash icon on the pieces the Fragment Analysis calls Discard, and the › arrow to go through Storage.', never: `It only marks pieces; it never dismantles them. ${NO_CLICKS_BEYOND}`, stop: PAUSES },
  sync: { name: 'Sync from game', risk: 'Very high', does: "reads the game's own network traffic on your PC through a local proxy. While a sync runs it trusts a certificate this app creates and redirects the game's server address on your PC.", never: 'It never clicks or sends anything to the game, and nothing is uploaded anywhere.', stop: 'Press Stop when your account has loaded; the certificate and the redirect are removed when the sync stops or the app closes.' },
};

const POLICY =
  'STOVE\'s Terms of Service (Article 9) prohibit using "any computer program or device not provided or authorized by us", and its Operational Policy (8.1.4) imposes "strict sanctions against the development, sharing, distribution, and use of unauthorized programs", up to a permanent ban. This helper is not provided or authorized by Smilegate.';

function body(h: Helper): string {
  return [
    `Risk: ${h.risk}. This helper ${h.does} ${h.never}`,
    h.stop,
    POLICY,
    'By typing "I consent" you confirm that you understand this could get your game account restricted or permanently banned, and that you use this helper entirely at your own risk.',
    "For legal and safety reasons this app and its authors take no responsibility for what happens to your account, your data or your PC when you use it. Ghostly’s CZN Optimizer is an unofficial fan tool, not made, endorsed or supported by Smilegate.",
    'Everything else in the app works without it (manual entry, imports, pasted text). You will only be asked once; you can withdraw your consent any time in Settings.',
  ].join('\n\n');
}

/** True when the player has consented to this helper (now or earlier); asks the first time. */
export async function requireConsent(key: HelperKey): Promise<boolean> {
  const given = useApp.getState().account.settings.helperConsents?.[key];
  if (given) return true;
  const h = HELPERS[key];
  const ok = await useUi.getState().confirm({
    title: `Use ${h.name}?`,
    body: body(h),
    confirmLabel: 'Yes, I consent',
    danger: true,
    typeToConfirm: 'I consent',
  });
  if (!ok) return false;
  const prev = useApp.getState().account.settings.helperConsents ?? {};
  useApp.getState().updateSettings({ helperConsents: { ...prev, [key]: new Date().toISOString() } });
  return true;
}
