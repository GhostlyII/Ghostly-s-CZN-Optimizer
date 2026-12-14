import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { crashTestIsArmed, disarmCrashTest, onCrashTest, reportCrash } from '../crash';
import { Callout } from './common';

interface Props {
  /** 'page': one page fails and the sidebar keeps working; 'app': the whole window. */
  area: 'page' | 'app';
  /** Changing it (another page or character) clears the error. */
  resetKey?: string;
  children: ReactNode;
  /** Where "Go to Dashboard" leads (page guard only). */
  onHome?(): void;
}

interface State {
  error: Error | null;
  report: string | null;
  reportError: string | null;
  resetKey?: string;
}

/**
 * Crash guard (the owner, 2026-11-16): an error while drawing shows a message with recovery buttons instead of
 * a blank window, and writes a dated crash report beside the app (CZN-Optimizer-Crash-Reports).
 */
export class CrashGuard extends Component<Props, State> {
  override state: State = { error: null, report: null, reportError: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)), report: null, reportError: null };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    // Opening another page or character gives that page a fresh start.
    if (props.resetKey !== state.resetKey) return { resetKey: props.resetKey, error: null, report: null, reportError: null };
    return null;
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    disarmCrashTest();
    void window.czno?.app.log({ kind: 'crash', message: error instanceof Error ? error.message : String(error), details: `${error instanceof Error ? error.stack ?? '' : ''}\n${info.componentStack ?? ''}` }).catch(() => undefined);
    void reportCrash({ error, componentStack: info.componentStack ?? undefined, area: this.props.area }).then((r) => {
      if (!r) return;
      this.setState('name' in r ? { report: r.name, reportError: null } : { report: null, reportError: r.error });
    });
  }

  private retry = () => this.setState({ error: null, report: null, reportError: null });

  override render() {
    const { error, report, reportError } = this.state;
    if (!error) return this.props.children;
    const desktop = !!window.czno?.app.openCrashReports;
    const page = this.props.area === 'page';
    return (
      <div className="page" style={page ? { maxWidth: 820 } : { maxWidth: 820, margin: '40px auto' }} data-testid={page ? 'page-crash' : 'app-crash'} role="alert">
        <h1>{page ? 'This page stopped working' : 'The app hit an error'}</h1>
        <p>
          {page
            ? 'Something went wrong while drawing this page. The rest of the app still works, and your data is saved: nothing was changed or reset.'
            : 'Something went wrong while drawing the window. Your data is saved: nothing was changed or reset.'}
        </p>
        <Callout kind="bad" title="Error">
          <span className="mono small" style={{ whiteSpace: 'pre-wrap' }}>{error.name}: {error.message}</span>
        </Callout>
        {desktop && (
          <p className="small muted">
            {report
              ? <>A crash report was saved as <b>{report}</b> in the CZN-Optimizer-Crash-Reports folder beside the app. It lists the error, the page and the steps just before it, but none of your inventory or builds.</>
              : reportError
                ? <>The crash report could not be saved: {reportError}</>
                : 'Saving a crash report…'}
          </p>
        )}
        <div className="row wrap" style={{ marginTop: 12 }}>
          {page ? (
            <>
              <button className="btn primary" onClick={this.retry} data-testid="crash-retry">Try again</button>
              {this.props.onHome && <button className="btn" onClick={() => { this.retry(); this.props.onHome?.(); }}>Go to Dashboard</button>}
            </>
          ) : (
            <button className="btn primary" onClick={() => location.reload()} data-testid="crash-reload">Reload the app</button>
          )}
          {desktop && <button className="btn" onClick={() => void window.czno?.app.openCrashReports?.()} data-testid="crash-open-folder">Open crash reports folder</button>}
        </div>
      </div>
    );
  }
}

/** Test builds: throws while "Test the crash guard" is armed (see crash.ts). Renders nothing otherwise. */
export function CrashTestTrigger() {
  const [, bump] = useState(0);
  useEffect(() => onCrashTest(() => bump((n) => n + 1)), []);
  if (crashTestIsArmed()) throw new Error('Crash guard test: this error was started on purpose from Quick search (test builds only).');
  return null;
}
