import { Image as ImageIcon, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';

function portraitName(characterId: string): string {
  return useApp.getState().gd.characterById[characterId]?.name ?? 'this character';
}

/** Opens the file chooser and saves the chosen image as this character's own picture (shared by the picker buttons and the portrait right-click menu). */
export async function choosePortrait(characterId: string): Promise<void> {
  if (!window.czno) return;
  const toast = useUi.getState().toast;
  const res = await window.czno.files.openImages(false);
  if (res.canceled || !res.files[0]) return;
  const r = await window.czno.portraits.set(characterId, res.files[0].dataUrl);
  if (!r.ok) return toast(r.error ?? 'Could not save the image.', 'error');
  await useApp.getState().refreshPortraits();
  toast(`Picture set for ${portraitName(characterId)}.`, 'success');
  // the owner 2026-12-11: after setting a picture the position and zoom dialog opens, so it can be framed right away.
  useUi.getState().setAdjustPictureFor(characterId);
}

/** Removes this character's own picture so the game art returns. */
export async function restorePortrait(characterId: string): Promise<void> {
  if (!window.czno) return;
  const res = (await window.czno.portraits.remove(characterId)) as { ok?: boolean } | undefined;
  await useApp.getState().refreshPortraits();
  // The framing was made for the custom picture; the game art goes back to its default framing.
  if (res?.ok !== false) {
    const settings = useApp.getState().account.settings;
    if (settings.showcaseFraming?.[characterId]) {
      useApp.getState().updateSettings({ showcaseFraming: Object.fromEntries(Object.entries(settings.showcaseFraming).filter(([k]) => k !== characterId)) });
    }
  }
  useUi.getState().toast(`${portraitName(characterId)} uses the game art again.`, 'success');
}

/**
 * A character picture with a small image button in its corner: pick your own picture for this
 * character (PNG, JPG or WebP; it stays on this PC and replaces the game art everywhere in the app and
 * in the Showcase). The x next to it goes back to the game art. Characters only; desktop app only.
 */
export function PortraitPicker(props: { characterId: string; children?: ReactNode; corner?: 'top-right' | 'bottom-right'; className?: string; /** Only the buttons, placed in a positioned parent (e.g. a Characters card). */ buttonsOnly?: boolean; /** Extra class for the buttons-only box. */ buttonsClassName?: string; /** A normal labelled toolbar button instead of the corner icon (Characters list picture row). */ toolbar?: boolean; /** Toolbar button text (default "Your picture"). */ label?: string }) {
  const custom = useApp((s) => !!s.portraits[props.characterId]);
  const name = useApp((s) => s.gd.characterById[props.characterId]?.name ?? 'this character');
  if (props.toolbar && !window.czno) {
    return (
      <button className="btn sm" disabled title="Your own picture needs the desktop app" data-testid="list-your-picture">
        <ImageIcon size={13} /> {props.label ?? 'Your picture'}
      </button>
    );
  }
  if (!window.czno) return <>{props.children}</>;
  const choose = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await choosePortrait(props.characterId);
  };
  const reset = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await restorePortrait(props.characterId);
  };
  const buttons = (
      <span className={`portrait-picker-buttons ${props.buttonsOnly ? 'pp-corner' : ''} ${props.buttonsClassName ?? ''}`}>
        {custom && (
          <button className="btn ghost sm icon portrait-picker-btn" onClick={reset} title={`Use the game art for ${name} again`} aria-label="Remove your picture" data-testid="portrait-reset">
            <X size={13} />
          </button>
        )}
        <button className="btn ghost sm icon portrait-picker-btn" onClick={choose} title={`Use your own picture for ${name} (stays on this PC)`} aria-label="Choose your own picture" data-testid="portrait-pick">
          <ImageIcon size={13} />
        </button>
      </span>
  );
  if (props.toolbar) {
    return (
      <span className="row" style={{ gap: 4 }}>
        <button className="btn sm" onClick={choose} title={`Use your own picture for ${name} (stays on this PC)`} data-testid="list-your-picture">
          <ImageIcon size={13} /> {props.label ?? 'Your picture'}
        </button>
        {custom && (
          <button className="btn sm ghost icon" onClick={reset} title={`Use the game art for ${name} again`} aria-label="Remove your picture" data-testid="portrait-reset">
            <X size={12} />
          </button>
        )}
      </span>
    );
  }
  if (props.buttonsOnly) return buttons;
  return (
    <div className={`portrait-picker ${props.corner ?? 'bottom-right'} ${props.className ?? ''}`}>
      {props.children}
      {buttons}
    </div>
  );
}
