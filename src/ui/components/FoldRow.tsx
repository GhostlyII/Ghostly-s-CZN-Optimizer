import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { readPref, writePref } from '../pagePrefs';
import '../styles/laneA.css';

/**
 * A full-width row of side-by-side panels with a fold arrow (Optimizer and Character page). Open or folded is remembered per row on this PC
 * (local preferences, never part of the account). The panels stay mounted while folded, so what is typed or opened inside is kept.
 * `cols` picks a column recipe from laneA.css ("wide-first": the first panel gets twice the width).
 * `left` / `right` give two explicit column stacks (panels stack under each other, nothing stretches to the other column's height); one column below 1100 px. Without them `children` fill the old `cols` grid.
 */
export function FoldRow(props: { id: string; title: ReactNode; hint?: ReactNode; cols?: 'wide-first' | 'even'; defaultOpen?: boolean; children?: ReactNode; left?: ReactNode; right?: ReactNode; testId?: string }) {
  const key = `czno.fold.${props.id}`;
  const [open, setOpen] = useState<boolean>(() => readPref<boolean>(key, props.defaultOpen ?? true, (v): v is boolean => typeof v === 'boolean'));
  const toggle = () => {
    writePref(key, !open);
    setOpen(!open);
  };
  const tid = props.testId ?? `fold-${props.id}`;
  return (
    <section className={`fold-row ${open ? '' : 'folded'}`} data-testid={tid}>
      <button type="button" className="fold-row-head" onClick={toggle} aria-expanded={open} data-testid={`${tid}-toggle`} title={open ? 'Fold this row' : 'Open this row'}>
        {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        <b>{props.title}</b>
        {props.hint && <span className="small muted fold-row-hint">{props.hint}</span>}
      </button>
      {props.left !== undefined || props.right !== undefined ? (
        <div className="fold-panels fold-cols" hidden={!open}>
          <div className="fold-col" data-testid={`${tid}-left`}>{props.left}</div>
          <div className="fold-col" data-testid={`${tid}-right`}>{props.right}</div>
        </div>
      ) : (
        <div className={`fold-panels ${props.cols ?? ''}`} hidden={!open}>
          {props.children}
        </div>
      )}
    </section>
  );
}
