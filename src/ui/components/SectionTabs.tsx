import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

type SectionOption<T> = { value: T; label: ReactNode; title?: string; testId?: string };

export function SectionTabs<T extends string>(props: {
  label: string;
  value: T;
  options: SectionOption<NoInfer<T>>[];
  onChange(value: T): void;
  testId?: string;
  children: ReactNode;
}) {
  const id = useId();
  const row = useRef<HTMLDivElement>(null);
  const panelId = id + '-panel';
  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = props.options.length;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % count; break;
      case 'ArrowLeft': next = (index + count - 1) % count; break;
      case 'Home': next = 0; break;
      case 'End': next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    row.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <>
      <div ref={row} className="section-nav" role="tablist" aria-label={props.label} data-testid={props.testId}>
        {props.options.map((option, index) => {
          const selected = option.value === props.value;
          return (
            <button key={option.value} type="button" role="tab" id={id + '-' + option.value}
              aria-selected={selected} aria-controls={panelId} tabIndex={selected ? 0 : -1}
              className={selected ? 'on' : ''} title={option.title} data-testid={option.testId}
              onKeyDown={(event) => moveFocus(event, index)} onClick={() => props.onChange(option.value)}>
              {option.label}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={panelId} aria-labelledby={id + '-' + props.value} tabIndex={0}>
        {props.children}
      </div>
    </>
  );
}
