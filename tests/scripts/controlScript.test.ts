import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * Temp-folder tests of the Sync control script (2026-11-20). They run `account-sync/control.ps1` only in its test mode:
 * the hosts file is a file under the system temp folder (GHOSTLY_SYNC_TEST=1 and `-TestHosts`), the "app" folder is a
 * fresh temp folder with no certificate in it, so the script never reaches the Windows certificate store, the real
 * hosts file or the network. Skipped off Windows.
 */
const script = resolve(process.cwd(), 'account-sync', 'control.ps1');
const windows = process.platform === 'win32';
const made: string[] = [];
afterEach(() => {
  for (const d of made.splice(0)) {
    try {
      for (const f of ['hosts']) {
        try {
          chmodSync(join(d, f), 0o666);
        } catch {
          /* may not exist */
        }
      }
      rmSync(d, { recursive: true, force: true });
    } catch {
      /* temp folder cleanup is best effort */
    }
  }
});

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'czn-control-test-'));
  made.push(dir);
  mkdirSync(join(dir, 'ca'), { recursive: true });
  for (const f of ['mitmproxy-ca.pem', 'mitmproxy-ca.p12', 'mitmproxy-ca-cert.p12', 'mitmproxy-dhparam.pem', 'keep-me.txt']) writeFileSync(join(dir, 'ca', f), 'x');
  const hosts = join(dir, 'hosts');
  const before = '127.0.0.1 localhost\r\n10.0.0.5 something.example\r\n';
  writeFileSync(hosts, `${before}\r\n# GHOSTLY-CZN-SYNC START\r\n127.0.0.1 localhost\r\n# GHOSTLY-CZN-SYNC END\r\n`, 'latin1');
  return { dir, hosts, before };
}

function control(action: string, dir: string, hosts: string) {
  const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Action', action, '-Root', dir, '-TestHosts', hosts, '-TestUpstreamPort', '20000', '-TestListenPort', '20001'], {
    encoding: 'utf8',
    env: { ...process.env, GHOSTLY_SYNC_TEST: '1' },
    timeout: 60_000,
  });
  return { status: r.status, out: (r.stdout ?? '').trim(), err: r.stderr ?? '' };
}

describe.skipIf(!windows)('account-sync/control.ps1 in its test mode (temp files only)', () => {
  it('Remove: deletes the CA key files, restores the redirect and leaves other lines and files alone', () => {
    const f = fixture();
    const r = control('Remove', f.dir, f.hosts);
    expect(r.status, r.err).toBe(0);
    expect(JSON.parse(r.out)).toMatchObject({ ok: true, routing: 'removed' });
    for (const k of ['mitmproxy-ca.pem', 'mitmproxy-ca.p12', 'mitmproxy-ca-cert.p12', 'mitmproxy-dhparam.pem']) expect(existsSync(join(f.dir, 'ca', k)), k).toBe(false);
    expect(existsSync(join(f.dir, 'ca', 'keep-me.txt'))).toBe(true);
    const text = readFileSync(f.hosts, 'latin1');
    expect(text).not.toContain('GHOSTLY-CZN-SYNC');
    expect(text).toContain('10.0.0.5 something.example');
  });

  it('Remove: still removes the key files and reports needs-admin when the hosts file cannot be written', () => {
    const f = fixture();
    chmodSync(f.hosts, 0o444); // read-only: stands for "not administrator"
    const r = control('Remove', f.dir, f.hosts);
    expect(r.status, r.err).toBe(0);
    const answer = JSON.parse(r.out);
    expect(answer.ok).toBe(true);
    expect(String(answer.routing)).toMatch(/^needs-admin/);
    for (const k of ['mitmproxy-ca.pem', 'mitmproxy-ca.p12', 'mitmproxy-ca-cert.p12', 'mitmproxy-dhparam.pem']) expect(existsSync(join(f.dir, 'ca', k)), k).toBe(false);
    // The redirect is still there, untouched.
    expect(readFileSync(f.hosts, 'latin1')).toContain('GHOSTLY-CZN-SYNC START');
  });

  it('RestrictKeyFiles: leaves the key file readable by the current user only (function run alone on a temp file)', () => {
    const f = fixture();
    const pem = join(f.dir, 'ca', 'mitmproxy-ca.pem');
    // Pull the function out of the script (parse only) and run just that function against the temp folder.
    const ps = `
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile('${script.replace(/'/g, "''")}',[ref]$tokens,[ref]$errors)
$fn=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'RestrictKeyFiles'},$true)
$ca='${join(f.dir, 'ca').replace(/'/g, "''")}'
$keyFiles=@('mitmproxy-ca.pem')
Invoke-Expression $fn.Extent.Text
RestrictKeyFiles
$acl=Get-Acl -LiteralPath '${pem.replace(/'/g, "''")}'
$me=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$rules=@($acl.Access)
@{protected=$acl.AreAccessRulesProtected;count=$rules.Count;sids=@($rules|ForEach-Object{$_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value});me=$me}|ConvertTo-Json -Compress`;
    const r = spawnSync('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stderr).toBe(0);
    const acl = JSON.parse((r.stdout ?? '').trim());
    expect(acl.protected).toBe(true);
    expect(acl.count).toBe(1);
    expect(acl.sids).toEqual([acl.me]);
  });
});
