import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, CopyPlus, Grid3x3, Lock, Minus, Pencil, Plus, Search, Table2, Trash2, Unlock } from 'lucide-react';
import { Fragment as ReactFragment, useMemo, useState, type ReactNode } from 'react';
import { partnerHolders, partnerPassiveText } from '../../domain/calc/partners';
import { groupCopies, highlightNumbers, partnerBenefit, raiseHints, suggestPartners, wantedBy } from '../../domain/calc/partnerInsights';
import { CLASS_IDS, type ClassId, type PartnerDef, type PartnerInstance } from '../../domain/types';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { Avatar, ClassTag, Empty, Modal, PartnerAvatar, Seg, Stars, Tip } from '../components/common';
import { PageSubtitle } from '../components/PageSubtitle';
import { fmtDate } from '../format';
import { PartnerProgressDialog } from '../components/Partners';
import '../styles/phase2.css';

type SortBy = 'name' | 'progression' | 'equipped';
type StateFilter = 'all' | 'free' | 'dupes' | 'raise';

const VIEW_KEY = 'czno.partnersView';
/**
 * 5.0.138: list-view sizes. The portrait is the height of the three-line progression block (3 steppers of 20 px + 2 gaps of 2 px, see
 * .p2-stepper / .p2-prog in phase2.css), so it fills the row without making it taller. The "Equipped on" avatar (32 px in a 36 px
 * button) stays under that height too.
 */
export const LIST_PORTRAIT = 64;
export const HOLDER_AVATAR = 32;
// Grouped (xN) rows keep their old 40 px portrait for now; the owner chooses whether they follow the list size.
export const GROUP_PORTRAIT = 40;

/** A passive text on two lines with "more" (PT2); the numbers stand out. */
export function PassiveText({ def, limitBreak }: { def: PartnerDef; limitBreak: number }) {
  const [open, setOpen] = useState(false);
  const text = partnerPassiveText(def, limitBreak);
  return (
    <div className="p2-passive" data-testid="partner-passive">
      <div className={open ? '' : 'p2-clamp'} style={{ whiteSpace: 'pre-line' }}>
        <b>{def.passive.name}:</b>{' '}
        {highlightNumbers(text).map((s, i) =>
          s.num ? (
            <b key={i} className="p2-num" data-testid="passive-number">
              {s.text}
            </b>
          ) : (
            <ReactFragment key={i}>{s.text}</ReactFragment>
          ),
        )}
      </div>
      {(text.length > 90 || text.includes('\n')) && (
        <button className="btn ghost sm p2-more" onClick={() => setOpen(!open)} data-testid="passive-more" aria-expanded={open}>
          {open ? 'less' : 'more'}
        </button>
      )}
    </div>
  );
}

/** Partner collection: which partner cards you own, their progression and who has them equipped. */
export function PartnersPage() {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const addPartner = useApp((s) => s.addPartner);
  const updatePartner = useApp((s) => s.updatePartner);
  const deletePartner = useApp((s) => s.deletePartner);
  const equipPartner = useApp((s) => s.equipPartner);
  const confirm = useUi((s) => s.confirm);
  const toast = useUi((s) => s.toast);
  const go = useUi((s) => s.go);
  const [q, setQ] = useState('');
  const [addQ, setAddQ] = useState(''); // 1.0 the owner: Add partners has its own search; it never filters the owned list above.
  const [adding, setAdding] = useState<PartnerDef | null>(null);
  const [editing, setEditing] = useState<PartnerInstance | null>(null);
  const [benefitOf, setBenefitOf] = useState<PartnerInstance | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [sortBy, setSortBy] = useState<SortBy>('name');
  const [desc, setDesc] = useState(false);
  const [rarity, setRarity] = useState<0 | 3 | 4 | 5>(0);
  const [cls, setCls] = useState<ClassId | 'all'>('all');
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [view, setViewState] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const setView = (v: 'list' | 'grid') => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* not remembered */
    }
  };
  /** Copies to add, per partner, waiting for Apply. */
  const [pending, setPending] = useState<Record<string, number>>({});
  const pendingTotal = Object.values(pending).reduce((a, b) => a + b, 0);
  const bump = (id: string, d: number) => setPending((p) => ({ ...p, [id]: Math.max(0, (p[id] ?? 0) + d) }));
  const applyPending = () => {
    let n = 0;
    for (const [id, count] of Object.entries(pending)) for (let i = 0; i < count; i++, n++) addPartner(id);
    setPending({});
    toast(`${n} partner ${n === 1 ? 'copy' : 'copies'} added at level 60, Promotion 5, Ego 0. You can edit these in My collection.`, 'success');
  };
  const copies = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of account.partners) m.set(p.partnerId, (m.get(p.partnerId) ?? 0) + 1);
    return m;
  }, [account.partners]);
  const wanted = useMemo(() => wantedBy(gd, account), [gd, account]);
  const hints = useMemo(() => new Map(account.partners.map((p) => [p.id, raiseHints(gd, account, p, wanted)] as const)), [gd, account, wanted]);
  const k = q.trim().toLowerCase();
  const holderName = (p: PartnerInstance) => {
    const h = partnerHolders(account.characters, p.id)[0];
    return h ? (gd.characterById[h]?.name ?? h) : null;
  };
  const owned = useMemo(() => {
    const name = (p: PartnerInstance) => gd.partnerById[p.partnerId].name;
    const list = account.partners.filter((p) => {
      const def = gd.partnerById[p.partnerId];
      if (!def || (k && !name(p).toLowerCase().includes(k))) return false;
      if (rarity && def.rarity !== rarity) return false;
      if (cls !== 'all' && def.class !== cls) return false;
      if (stateFilter === 'free' && partnerHolders(account.characters, p.id).length > 0) return false;
      if (stateFilter === 'dupes' && (copies.get(p.partnerId) ?? 0) < 2) return false;
      if (stateFilter === 'raise' && !(hints.get(p.id)?.length)) return false;
      return true;
    });
    return list.sort((a, b) => {
      // Partners that are not equipped stay last in both directions.
      if (sortBy === 'equipped' && !holderName(a) !== !holderName(b)) return holderName(a) ? -1 : 1;
      const c =
        (sortBy === 'progression' ? a.level - b.level || a.ascend - b.ascend || a.limitBreak - b.limitBreak : 0) ||
        (sortBy === 'equipped' && holderName(a) && holderName(b) ? holderName(a)!.localeCompare(holderName(b)!) : 0) ||
        name(a).localeCompare(name(b));
      return desc ? -c : c;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.partners, account.characters, gd, k, sortBy, desc, rarity, cls, stateFilter, copies, hints]);
  const groups = useMemo(() => groupCopies(owned), [owned]);
  /** Newest date of the data the partner list comes from. */
  const partnerDataDate = useMemo(() => {
    const dates = [...new Set(gd.partners.flatMap((p) => p.sources))].map((s) => gd.sourceById[s]?.pageUpdated ?? gd.sourceById[s]?.retrieved).filter((d): d is string => !!d);
    return dates.sort().at(-1) ?? null;
  }, [gd]);
  // Every partner, owned ones included: you can own several copies of the same partner.
  // 1.0 the owner: name, class or stars ("striker", "5", "5*", "5★") like the Characters search.
  // Uses its own search text (addQ), never the page search above.
  const ak = addQ.trim().toLowerCase();
  const catalogue = gd.partners.filter((p) => !ak || p.name.toLowerCase().includes(ak) || String(p.class ?? '').toLowerCase().includes(ak) || [String(p.rarity), `${p.rarity}*`, `${p.rarity}★`].includes(ak));

  // PT11: the summary strip.
  const summary = useMemo(() => {
    const held = account.partners.filter((p) => partnerHolders(account.characters, p.id).length > 0).length;
    const dupes = [...copies.values()].filter((n) => n > 1).length;
    const unusedHigh = account.partners.filter((p) => gd.partnerById[p.partnerId]?.rarity === 5 && partnerHolders(account.characters, p.id).length === 0).length;
    const raise = account.partners.filter((p) => hints.get(p.id)?.length).length;
    return { total: account.partners.length, distinct: copies.size, held, free: account.partners.length - held, dupes, unusedHigh, raise };
  }, [account.partners, account.characters, copies, gd, hints]);
  // PT10: owned characters with no partner and the owned, free partner their recommendations name.
  const suggestions = useMemo(() => suggestPartners(gd, account), [gd, account]);
  const [suggestOpen, setSuggestOpen] = useState(false);

  const sortHeader = (key: SortBy, label: string) => (
    <th className="sortable" aria-sort={sortBy === key ? (desc ? 'descending' : 'ascending') : 'none'}>
      <button className="p2-th-btn" onClick={() => (sortBy === key ? setDesc(!desc) : (setSortBy(key), setDesc(false)))} data-testid={`partner-th-${key}`}>
        {label} {sortBy === key && (desc ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );

  const step = (inst: PartnerInstance, field: 'level' | 'ascend' | 'limitBreak', d: number) => {
    if (field === 'ascend') {
      const ascend = Math.max(0, Math.min(5, inst.ascend + d));
      if (ascend !== inst.ascend) updatePartner(inst.id, { ascend, level: Math.min(inst.level, (ascend + 1) * 10) });
    } else if (field === 'limitBreak') {
      const limitBreak = Math.max(0, Math.min(4, inst.limitBreak + d));
      if (limitBreak !== inst.limitBreak) updatePartner(inst.id, { limitBreak });
    } else {
      const level = Math.max(1, Math.min((inst.ascend + 1) * 10, inst.level + d));
      if (level !== inst.level) updatePartner(inst.id, { level });
    }
  };
  const stepper = (inst: PartnerInstance, field: 'level' | 'ascend' | 'limitBreak', label: string, value: string, testid: string) => (
    <span className="p2-stepper">
      <button className="btn ghost sm icon reveal-on-hover" aria-label={`${label} down`} onClick={() => step(inst, field, -1)} data-testid={`${testid}-down`}>
        <Minus size={10} />
      </button>
      <span data-testid={testid}>{value}</span>
      <button className="btn ghost sm icon reveal-on-hover" aria-label={`${label} up`} onClick={() => step(inst, field, 1)} data-testid={`${testid}-up`}>
        <Plus size={10} />
      </button>
    </span>
  );

  const remove = async (inst: PartnerInstance, def: PartnerDef) => {
    const holders = partnerHolders(account.characters, inst.id);
    const ok = await confirm({
      title: `Remove ${def.name} from your collection?`,
      body: holders.length ? `It is equipped on ${holders.map((c) => gd.characterById[c]?.name ?? c).join(', ')} and will be unequipped.` : 'You can add it again at any time.',
      confirmLabel: 'Remove',
      danger: true,
    });
    if (!ok) return;
    deletePartner(inst.id);
    toast(`${def.name} removed.`, 'success', undefined, { label: 'Undo', run: () => useApp.getState().undo() });
  };

  const rowActions = (inst: PartnerInstance, def: PartnerDef) => (
    <div className="row" style={{ gap: 4 }} data-testid="partner-actions">
      {/* 5.0.135 -> 5.0.136 comfy round 2: row buttons show on hover or focus; Lock stays visible once locked. */}
      <Tip tip="Add another copy of this partner">
        <button className="btn ghost sm icon reveal-on-hover" aria-label="Add another copy of this partner" onClick={() => setAdding(def)} data-testid={`add-copy-${def.id}`}>
          <CopyPlus size={13} />
        </button>
      </Tip>
      <Tip tip="Edit progression and card stats">
        <button className="btn ghost sm icon reveal-on-hover" aria-label="Edit progression" onClick={() => setEditing(inst)} data-testid="partner-edit">
          <Pencil size={13} />
        </button>
      </Tip>
      <Tip tip={inst.locked ? 'Unlock this copy' : 'Lock this copy (it cannot be removed while locked)'}>
        <button className={`btn ghost sm icon${inst.locked ? '' : ' reveal-on-hover'}`} aria-label={inst.locked ? 'Unlock' : 'Lock'} onClick={() => updatePartner(inst.id, { locked: !inst.locked })} data-testid="partner-lock">
          {inst.locked ? <Lock size={13} /> : <Unlock size={13} />}
        </button>
      </Tip>
      <Tip tip={inst.locked ? 'Locked: unlock it to remove it' : 'Remove from your collection (an Undo button appears)'}>
        <button className="btn ghost sm icon reveal-on-hover" aria-label="Remove from collection" disabled={inst.locked} onClick={() => void remove(inst, def)} data-testid="partner-remove">
          <Trash2 size={13} />
        </button>
      </Tip>
    </div>
  );

  const equippedCell = (inst: PartnerInstance) => {
    const holders = partnerHolders(account.characters, inst.id);
    return (
      <>
        {holders.length ? (
          holders.map((cid) =>
            gd.characterById[cid] ? (
              <button key={cid} className="btn ghost sm p2-holder" onClick={() => go('character', { characterId: cid })} data-testid="partner-holder-link">
                <Avatar character={gd.characterById[cid]} size={HOLDER_AVATAR} /> {gd.characterById[cid].name}
              </button>
            ) : null,
          )
        ) : (
          <span className="faint small">Not equipped</span>
        )}
        {holders.length > 1 && <div className="tiny warn-text">On {holders.length} characters</div>}
      </>
    );
  };

  const identity = (inst: PartnerInstance, def: PartnerDef, extra?: ReactNode) => {
    return (
      <div className="row" style={{ gap: 8 }}>
        <PartnerAvatar partnerId={def.id} size={LIST_PORTRAIT} />
        <div className="stack tight">
          <button className="p2-name" onClick={() => setBenefitOf(inst)} title="Which of your characters would gain most from this partner" data-testid="partner-name-btn">
            <b>{def.name}</b>
          </button>
          <span className="row" style={{ gap: 4 }}>
            <Stars n={def.rarity} /> <ClassTag cls={def.class} />
            {extra}
          </span>
        </div>
      </div>
    );
  };

  const row = (inst: PartnerInstance, nested = false) => {
    const def = gd.partnerById[inst.partnerId];
    return (
      <tr key={inst.id} className={nested ? 'p2-nested' : ''} data-testid="partner-row">
        <td>{identity(inst, def)}</td>
        <td className="small">
          <div className="p2-prog" data-testid="partner-progress">
            {stepper(inst, 'level', 'Level', `Lv ${inst.level}`, 'p-lv')}
            {stepper(inst, 'ascend', 'Promotion', `P${inst.ascend}`, 'p-promo')}
            {stepper(inst, 'limitBreak', 'Ego', `E${inst.limitBreak}`, 'p-ego')}
          </div>
        </td>
        <td className="tiny muted" style={{ maxWidth: 420 }}>
          <PassiveText def={def} limitBreak={inst.limitBreak} />
        </td>
        <td>{equippedCell(inst)}</td>
        <td>{rowActions(inst, def)}</td>
      </tr>
    );
  };

  const toggleGroup = (id: string) =>
    setOpenGroups((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const groupRow = (partnerId: string, list: PartnerInstance[]) => {
    const def = gd.partnerById[partnerId];
    const open = openGroups.has(partnerId);
    const best = [...list].sort((a, b) => b.level - a.level || b.ascend - a.ascend || b.limitBreak - a.limitBreak)[0];
    const heldBy = list.flatMap((i) => partnerHolders(account.characters, i.id));
    return (
      <ReactFragment key={`g-${partnerId}`}>
        <tr data-testid="partner-group">
          <td>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn ghost sm icon" aria-label={open ? `Hide the ${list.length} copies of ${def.name}` : `Show the ${list.length} copies of ${def.name}`} aria-expanded={open} onClick={() => toggleGroup(partnerId)} data-testid={`group-toggle-${partnerId}`}>
                {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>
              <PartnerAvatar partnerId={def.id} size={GROUP_PORTRAIT} />
              <div className="stack tight">
                <span className="row" style={{ gap: 6 }}>
                  <b>{def.name}</b>
                  <span className="badge accent" data-testid="partner-count">×{list.length}</span>
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <Stars n={def.rarity} /> <ClassTag cls={def.class} />
                </span>
              </div>
            </div>
          </td>
          <td className="small muted">
            {list.length} copies, best Lv {best.level} · P{best.ascend} · E{best.limitBreak}
          </td>
          <td className="tiny muted">
            <PassiveText def={def} limitBreak={best.limitBreak} />
          </td>
          <td className="small">{heldBy.length ? `On ${heldBy.length} of ${list.length} copies` : <span className="faint">Not equipped</span>}</td>
          <td />
        </tr>
        {open && list.map((i) => row(i, true))}
      </ReactFragment>
    );
  };

  return (
    <div className="page" data-testid="page-partners">
      <div className="page-head">
        <div>
          <h1>Partners</h1>
          {/* 5.0.135 -> 5.0.136 comfy round 2: one-line subtitle; the rest is in an info tip. */}
          <PageSubtitle short="Your partner cards and their progression." more={`P means Promotion, E means Ego Manifestation. Equip them from a character's "Current equipped partner" section.`} />
        </div>
        <div className="actions">
          <div className="row" style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
            <input className="input" style={{ paddingLeft: 28, width: 220 }} placeholder="Search partners" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </div>
      {account.partners.length > 0 && (
        <div className="card tight p2-summary" data-testid="partner-summary">
          <span><b>{summary.total}</b> partner {summary.total === 1 ? 'copy' : 'copies'} ({summary.distinct} different)</span>
          <span><b>{summary.held}</b> equipped</span>
          <span><b>{summary.free}</b> not equipped</span>
          <span><b>{summary.dupes}</b> with duplicates</span>
          <span title="5-star partners nobody has equipped">
            <b>{summary.unusedHigh}</b> unused 5★
          </span>
          <span title="Used or recommended for a character you own, but not fully raised">
            <b>{summary.raise}</b> worth raising
          </span>
        </div>
      )}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head">
          <h2>My collection ({account.partners.length})</h2>
          <span className="row wrap" style={{ gap: 6, marginLeft: 'auto' }}>
            <Seg
              size="sm"
              value={view}
              onChange={setView}
              testId="partner-view"
              options={[
                { value: 'list', label: <><Table2 size={13} /> List</> },
                { value: 'grid', label: <><Grid3x3 size={13} /> Grid</> },
              ]}
            />
            <select className="select sm" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} aria-label="Sort partners" data-testid="partner-sort">
              <option value="name">Sort: name</option>
              <option value="progression">Sort: progression (level first)</option>
              <option value="equipped">Sort: equipped on</option>
            </select>
            <button className="btn ghost sm icon" onClick={() => setDesc(!desc)} title={desc ? 'Descending (click for ascending)' : 'Ascending (click for descending)'} aria-label="Reverse the sort order" data-testid="partner-sort-dir">
              {desc ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
            </button>
          </span>
        </div>
        {account.partners.length > 0 && (
          <div className="row wrap p2-filters" style={{ gap: 8, marginBottom: 8 }} data-testid="partner-filters">
            <Seg size="sm" value={rarity} onChange={setRarity} options={[{ value: 0, label: 'Any ★' }, { value: 5, label: '5★' }, { value: 4, label: '4★' }, { value: 3, label: '3★' }]} testId="partner-rarity" />
            <select className="select sm" value={cls} onChange={(e) => setCls(e.target.value as ClassId | 'all')} aria-label="Class" data-testid="partner-class">
              <option value="all">All classes</option>
              {CLASS_IDS.map((c) => (
                <option key={c} value={c}>
                  {gd.classes.find((x) => x.id === c)?.name ?? c}
                </option>
              ))}
            </select>
            <Seg
              size="sm"
              value={stateFilter}
              onChange={setStateFilter}
              testId="partner-state"
              options={[
                { value: 'all', label: 'All' },
                { value: 'free', label: 'Not equipped' },
                { value: 'dupes', label: 'Duplicates' },
                { value: 'raise', label: 'Worth raising' },
              ]}
            />
            <span className="small muted" data-testid="partner-shown">{owned.length} of {account.partners.length} shown</span>
          </div>
        )}
        {account.partners.length === 0 ? (
          <Empty title="No partners yet" actions={
            <button className="btn primary" onClick={() => setShowAll(true)} data-testid="partners-browse-all">Browse {gd.partners.length} partners</button>
          }>
            Add the partners you own here or from a character's partner gallery.
          </Empty>
        ) : owned.length === 0 ? (
          <Empty title="No partner matches these filters" />
        ) : view === 'grid' ? (
          <div className="partner-grid p2-pgrid" style={{ maxHeight: 'none' }} data-testid="partner-grid-view">
            {groups.map((g) => {
              const def = gd.partnerById[g.partnerId];
              const best = [...g.copies].sort((a, b) => b.level - a.level || b.ascend - a.ascend || b.limitBreak - a.limitBreak)[0];
              const heldBy = g.copies.flatMap((i) => partnerHolders(account.characters, i.id));
              return (
                <button key={g.partnerId} className="partner-tile p2-ptile" onClick={() => setBenefitOf(best)} data-testid="partner-card">
                  <PartnerAvatar partnerId={def.id} size={96} />
                  <b className="ellipsis" title={def.name}>{def.name}{g.copies.length > 1 ? ` ×${g.copies.length}` : ''}</b>
                  <span className="row" style={{ gap: 4 }}>
                    <Stars n={def.rarity} /> <ClassTag cls={def.class} iconOnly />
                  </span>
                  <span className="tiny muted">Lv {best.level} · P{best.ascend} · E{best.limitBreak}</span>
                  <span className="tiny">{heldBy.length ? heldBy.map((c) => gd.characterById[c]?.name ?? c).join(', ') : <span className="faint">Not equipped</span>}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <table className="tbl p2-sticky" data-testid="owned-partners">
            <thead>
              <tr>
                {sortHeader('name', 'Partner')}
                {sortHeader('progression', 'Progression')}
                <th>Passive (at your Ego level)</th>
                {sortHeader('equipped', 'Equipped on')}
                <th />
              </tr>
            </thead>
            <tbody>{groups.map((g) => (g.copies.length > 1 ? groupRow(g.partnerId, g.copies) : row(g.copies[0])))}</tbody>
          </table>
        )}
      </div>
      {suggestions.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }} data-testid="partner-suggestions">
          <div className="card-head" style={{ cursor: 'pointer' }} role="button" tabIndex={0} aria-expanded={suggestOpen} onClick={() => setSuggestOpen(!suggestOpen)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSuggestOpen(!suggestOpen); } }} data-testid="toggle-suggestions">
            {suggestOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            <h2 style={{ margin: 0 }}>Characters without a partner ({suggestions.length})</h2>
            <span className="small muted">{suggestions.filter((s) => s.instance).length} could use a partner you own</span>
          </div>
          {suggestOpen && (
            <div className="stack tight">
              <p className="small muted" style={{ margin: 0 }}>The suggestion is the first partner in the character's recommendations that you own and nobody has equipped. Community opinion, not a calculation: open the character's partner gallery to compare scores.</p>
              {suggestions.map((s) => {
                const ch = gd.characterById[s.characterId];
                const def = s.instance ? gd.partnerById[s.instance.partnerId] : null;
                return (
                  <div key={s.characterId} className="row" style={{ gap: 8 }} data-testid="partner-suggestion">
                    <Avatar character={ch} size={28} />
                    <button className="btn ghost sm" onClick={() => go('character', { characterId: ch.id })}>{ch.name}</button>
                    {s.instance && def ? (
                      <>
                        <PartnerAvatar partnerId={def.id} size={28} />
                        <span className="small">{def.name} (Lv {s.instance.level} · P{s.instance.ascend} · E{s.instance.limitBreak})</span>
                        <button
                          className="btn sm primary"
                          data-testid="partner-suggest-equip"
                          onClick={() => {
                            equipPartner(ch.id, s.instance!.id);
                            toast(`${def.name} equipped on ${ch.name}.`, 'success');
                          }}
                        >
                          Equip
                        </button>
                      </>
                    ) : (
                      <span className="small faint">No recommended partner that you own is free</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      <div className="card">
        <div className="card-head" style={{ cursor: 'pointer' }} role="button" tabIndex={0} aria-expanded={showAll} onClick={() => setShowAll(!showAll)} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setShowAll(!showAll); } }} data-testid="toggle-all-partners">
          {showAll ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          <h2 style={{ margin: 0 }}>Add partners ({gd.partners.length})</h2>
          <span className="small muted">{showAll ? 'click to hide' : 'click to show every partner, including more copies of ones you own'}</span>
        </div>
        {showAll && (
          <>
            {/* 1.0 the owner: a search box right in Add partners with its own text (addQ); it never filters the owned list above, and the page search never filters this grid. */}
            <div className="row" style={{ position: 'relative', marginBottom: 8 }}>
              <Search size={14} style={{ position: 'absolute', left: 9, color: 'var(--faint)' }} />
              <input className="input" style={{ paddingLeft: 28, width: 260 }} placeholder="Search partners to add" aria-label="Search partners to add" value={addQ} onChange={(e) => setAddQ(e.target.value)} autoFocus data-testid="add-partner-search" />
              {ak && catalogue.length === 0 && <span className="small muted" style={{ marginLeft: 10 }}>No partner matches "{addQ}".</span>}
            </div>
            <p className="small muted" style={{ marginTop: 0 }}>
              {gd.partners.length} partners{partnerDataDate ? `, data updated ${fmtDate(partnerDataDate)}` : ''}. Press + once for each copy you own, then Apply.
            </p>
            <div className="partner-grid" style={{ maxHeight: 'none' }}>
              {catalogue.map((def) => (
                <div key={def.id} className="partner-tile">
                  <div className="row" style={{ gap: 10 }}>
                    <PartnerAvatar partnerId={def.id} size={48} />
                    <div className="stack tight grow" style={{ minWidth: 0 }}>
                      {(pending[def.id] ?? 0) > 0 && (
                        <span className="tiny" data-testid={`pending-${def.id}`}>
                          Owned {copies.get(def.id) ?? 0} <span className="pos">(+{pending[def.id]})</span>
                        </span>
                      )}
                      <b className="ellipsis" title={def.name}>{def.name}</b>
                      <span className="row" style={{ gap: 4 }}>
                        <Stars n={def.rarity} /> <ClassTag cls={def.class} />
                      </span>
                    </div>
                    <span className="stack tight" style={{ gap: 4, flex: 'none' }}>
                      <button className="btn sm icon" onClick={() => bump(def.id, 1)} title={copies.get(def.id) ? `You own ${copies.get(def.id)}; add another copy` : 'Add a copy'} data-testid={`add-partner-${def.id}`}>
                        <Plus size={13} />
                      </button>
                      {(pending[def.id] ?? 0) > 0 && (
                        <button className="btn ghost sm icon" onClick={() => bump(def.id, -1)} title="One copy fewer" data-testid={`remove-pending-${def.id}`}>
                          <Minus size={13} />
                        </button>
                      )}
                    </span>
                  </div>
                  <div className="tiny muted partner-passive">
                    <b>{def.passive.name}:</b> {partnerPassiveText(def, 0)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
      {pendingTotal > 0 && (
        <div className="pending-bar" data-testid="pending-partners">
          <span>
            Add <b>{pendingTotal}</b> partner {pendingTotal === 1 ? 'copy' : 'copies'} to your collection?
          </span>
          <button className="btn" onClick={() => setPending({})}>
            Cancel
          </button>
          <button className="btn primary" onClick={applyPending} data-testid="apply-partners">
            Apply
          </button>
        </div>
      )}
      {adding && (
        <PartnerProgressDialog
          def={adding}
          title={`Add ${adding.name}`}
          confirmLabel="Add to collection"
          onCancel={() => setAdding(null)}
          onConfirm={(p) => {
            addPartner(adding.id, p);
            toast(`${adding.name} added.`, 'success');
            setAdding(null);
          }}
        />
      )}
      {editing && gd.partnerById[editing.partnerId] && (
        <PartnerProgressDialog
          def={gd.partnerById[editing.partnerId]}
          title={`Edit ${gd.partnerById[editing.partnerId].name}`}
          confirmLabel="Save"
          initial={editing}
          onCancel={() => setEditing(null)}
          onConfirm={(p) => {
            updatePartner(editing.id, p);
            setEditing(null);
          }}
        />
      )}
      {benefitOf && <PartnerBenefitDialog inst={benefitOf} onClose={() => setBenefitOf(null)} />}
    </div>
  );
}

/** PT5: which of your characters (wearing gear) would gain most from a partner copy, by the build score with their current pieces. */
function PartnerBenefitDialog({ inst, onClose }: { inst: PartnerInstance; onClose(): void }) {
  const gd = useApp((s) => s.gd);
  const account = useApp((s) => s.account);
  const go = useUi((s) => s.go);
  const def = gd.partnerById[inst.partnerId];
  const rows = useMemo(() => partnerBenefit(gd, account, inst), [gd, account, inst]);
  const wantedChars = wantedBy(gd, account).get(inst.partnerId) ?? [];
  return (
    <Modal title={`Who benefits from ${def.name}`} onClose={onClose} testId="partner-benefit" footer={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="row" style={{ gap: 12, marginBottom: 8 }}>
        <PartnerAvatar partnerId={def.id} size={56} />
        <div className="small muted">
          This copy: Lv {inst.level} · P{inst.ascend} · E{inst.limitBreak}. Each character's score is the build score of the pieces they wear now with this partner instead of their current one (supported stat bonuses and combat effects at the Optimizer's uptimes; Ego skills and unmodelled passive effects are not counted).
        </div>
      </div>
      {wantedChars.length > 0 && (
        <p className="small" data-testid="partner-benefit-recs">
          Recommended for: {wantedChars.map((c) => gd.characterById[c]?.name).join(', ')}.
        </p>
      )}
      {rows.length === 0 ? (
        <p className="muted" data-testid="partner-benefit-empty">No owned character wears any piece yet, so there is no build to score with this partner.</p>
      ) : (
        <table className="tbl">
          <thead>
            <tr>
              <th>Character</th>
              <th className="num">Score change</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const c = gd.characterById[r.characterId];
              return (
                <tr key={r.characterId} data-testid="partner-benefit-row">
                  <td>
                    <span className="row" style={{ gap: 6 }}>
                      <Avatar character={c} size={24} /> {c.name}
                    </span>
                  </td>
                  <td className={`num ${r.deltaPct > 0.05 ? 'pos' : r.deltaPct < -0.05 ? 'neg' : 'faint'}`}>{r.already ? 'equipped now' : `${r.deltaPct >= 0 ? '+' : ''}${r.deltaPct.toFixed(1)}%`}</td>
                  <td>
                    <button
                      className="btn ghost sm"
                      onClick={() => {
                        onClose();
                        go('character', { characterId: c.id });
                      }}
                    >
                      Open
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Modal>
  );
}
