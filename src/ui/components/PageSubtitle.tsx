import { useAdvanced } from '../advanced';
import { InfoTip } from './common';

/** 5.0.136 comfy round 2: a one-line page subtitle; the longer explanation shows in full with "Show advanced details" on, else in an info tip. */
export function PageSubtitle(props: { short: string; more: string; testId?: string }) {
  const advanced = useAdvanced();
  if (advanced) return <p data-testid={props.testId}>{props.short} {props.more}</p>;
  return (
    <p data-testid={props.testId}>
      {props.short} <InfoTip>{props.more}</InfoTip>
    </p>
  );
}
