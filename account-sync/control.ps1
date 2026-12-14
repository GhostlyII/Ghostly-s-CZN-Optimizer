param(
 [Parameter(Mandatory=$true)][ValidateSet('Status','Install','Generate','Trust','Remove','Recover','Run','ForceEnd')][string]$Action,
 [Parameter(Mandatory=$true)][string]$Root,
 [ValidateSet('global','asia')][string]$Region='global',
 [int]$ParentId=0,
 [string]$TestHosts='', [int]$TestUpstreamPort=0, [int]$TestListenPort=0
)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
$Root=[IO.Path]::GetFullPath($Root)
# Rust canonical paths use extended syntax; Windows PowerShell 5 providers do not accept it.
if($Root.StartsWith('\\?\UNC\')){$Root='\\'+$Root.Substring(8)}elseif($Root.StartsWith('\\?\')){$Root=$Root.Substring(4)}
$ca=Join-Path $Root 'ca'
# Sync engine (2026-10-24): Windows' embeddable Python + mitmproxy from PyPI, without the WinDivert driver
# that Windows Defender flags in mitmproxy's own mitmdump.exe. The old engine\ folder is removed on install.
$engineDir=Join-Path $Root 'engine-py'
$python=Join-Path $engineDir 'python\python.exe'
$launcher=Join-Path $engineDir 'mitmdump.py'
$engineMark=Join-Path $engineDir 'engine-version.txt'
$oldEngine=Join-Path $Root 'engine\mitmdump.exe'
$manifestFile=Join-Path $Root 'engine-files\engine-manifest.json'
# Security refresh (2026-10-29): an engine installed from an older manifest counts as outdated, so the app
# offers Update sync component instead of running it. The certificate folder is kept on update.
function WantedVersion {if(Test-Path -LiteralPath $manifestFile){return (Get-Content -LiteralPath $manifestFile -Raw|ConvertFrom-Json).version};return ''}
function EngineInstalled {return ((Test-Path -LiteralPath $python) -and (Test-Path -LiteralPath $launcher) -and (Test-Path -LiteralPath $engineMark))}
function EngineReady {return ((EngineInstalled) -and ([IO.File]::ReadAllText($engineMark).Trim() -eq (WantedVersion)))}
$begin='# GHOSTLY-CZN-SYNC START'
$end='# GHOSTLY-CZN-SYNC END'
$hostsFile=Join-Path $env:WINDIR 'System32\drivers\etc\hosts'
if($TestHosts){
 if($env:GHOSTLY_SYNC_TEST -ne '1'){throw 'Test routing requires an explicit test environment.'}
 $hostsFile=[IO.Path]::GetFullPath($TestHosts)
 if(-not $hostsFile.StartsWith([IO.Path]::GetFullPath([IO.Path]::GetTempPath()),[StringComparison]::OrdinalIgnoreCase)){throw 'Test hosts must be in Temp.'}
}
$hostName=if($Region -eq 'global'){'live-g-czn-gamemjc2n1x.game.playstove.com'}else{'live-czn-gamelksj2nmf.game.playstove.com'}
$listenPort=13701
if($TestHosts){
 if($TestUpstreamPort -lt 1024 -or $TestListenPort -lt 1024 -or $TestUpstreamPort -gt 65535 -or $TestListenPort -gt 65535){if($Action -eq 'Run'){throw 'Invalid local fixture ports.'}}
 $hostName='localhost';$listenPort=$TestListenPort
}
New-Item -ItemType Directory -Path $Root -Force|Out-Null
function Emit($value){$value|ConvertTo-Json -Depth 8 -Compress}
function Quote([string]$text){if($text.Contains('"')){throw 'Invalid quoted argument'};return '"'+$text+'"'}
function OwnCert {
 $file=Join-Path $ca 'mitmproxy-ca-cert.cer'
 if(Test-Path -LiteralPath $file){return [Security.Cryptography.X509Certificates.X509Certificate2]::new($file)}
 return $null
}
function IsTrusted($cert){if(-not $cert){return $false};return ((Test-Path -LiteralPath ('Cert:\CurrentUser\Root\'+$cert.Thumbprint)) -or (Test-Path -LiteralPath ('Cert:\LocalMachine\Root\'+$cert.Thumbprint)))}
function StripBlock([string]$text){
 $a=$text.IndexOf($begin,[StringComparison]::Ordinal)
 $b=$text.IndexOf($end,[StringComparison]::Ordinal)
 if($a -lt 0 -and $b -lt 0){return $text}
 if($a -lt 0 -or $b -lt $a -or $text.IndexOf($begin,$a+$begin.Length,[StringComparison]::Ordinal) -ge 0){throw 'Routing markers are damaged. Inspect hosts manually; no file was changed.'}
 $b+=$end.Length
 if($text.Substring($b).StartsWith("`r`n")){$b+=2}elseif($text.Substring($b).StartsWith("`n")){$b++}
 if($a -ge 2 -and $text.Substring($a-2,2) -eq "`r`n"){$a-=2}
 return $text.Remove($a,$b-$a)
}
function RestoreRouting {
 $bytes=[IO.File]::ReadAllBytes($hostsFile)
 $encoding=[Text.Encoding]::GetEncoding(28591)
 $text=$encoding.GetString($bytes)
 $clean=StripBlock $text
 if($clean -ne $text){[IO.File]::WriteAllBytes($hostsFile,$encoding.GetBytes($clean));if(-not $TestHosts){& ipconfig.exe /flushdns|Out-Null}}
}
# The CA's private key files are readable only by the current Windows user (the owner, 2026-11-20): inherited access is removed
# and the current user gets full control. Failing to tighten a file is not an error (the key exists only between consent
# and the next removal, and nothing trusts the certificate outside a sync).
$keyFiles=@('mitmproxy-ca.pem','mitmproxy-ca.p12','mitmproxy-ca-cert.p12','mitmproxy-dhparam.pem')
function RestrictKeyFiles {
 foreach($name in $keyFiles){
  $file=Join-Path $ca $name
  if(-not (Test-Path -LiteralPath $file)){continue}
  try{
   $acl=Get-Acl -LiteralPath $file
   $acl.SetAccessRuleProtection($true,$false)
   foreach($rule in @($acl.Access)){[void]$acl.RemoveAccessRule($rule)}
   $me=[Security.Principal.WindowsIdentity]::GetCurrent().User
   $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me,'FullControl','Allow'))
   Set-Acl -LiteralPath $file -AclObject $acl
  }catch{}
 }
}
function GenerateCA {
 if(-not (EngineReady)){throw 'Install the optional sync component first.'}
 if((OwnCert) -and (Test-Path -LiteralPath (Join-Path $ca 'mitmproxy-ca.pem'))){RestrictKeyFiles;return}
 New-Item -ItemType Directory -Path $ca -Force|Out-Null
 # Initialization only: no listener, no trust change, no hosts edit.
 $proc=Start-Process -FilePath $python -ArgumentList @((Quote $launcher),'--set',(Quote ('confdir='+$ca)),'--set','server=false','-s',(Quote (Join-Path $Root 'init_ca.py')),'-q') -WindowStyle Hidden -PassThru
 if(-not $proc.WaitForExit(30000)){$proc.Kill();throw 'Certificate generation timed out.'}
 if($proc.ExitCode -ne 0 -or -not (OwnCert)){throw 'The component could not generate its own certificate.'}
 RestrictKeyFiles
}
if($Action -eq 'Status'){
 $cert=OwnCert
 $routes=([IO.File]::ReadAllText($hostsFile)).Contains($begin)
 Emit @{engine=(EngineReady);oldEngine=(Test-Path -LiteralPath $oldEngine);outdatedEngine=((EngineInstalled) -and -not (EngineReady));trusted=(IsTrusted $cert);thumbprint=$(if($cert){$cert.Thumbprint}else{''});routingPresent=$routes;caFolder=$ca;componentVersion=((WantedVersion) -replace ', ',' / ')}
 exit 0
}
if($Action -eq 'Generate'){GenerateCA;Emit @{ok=$true};exit 0}
if($Action -eq 'Install'){
 # Every download is checked against engine-manifest.json (pinned SHA-256); nothing unverified is kept.
 $manifest=Get-Content -LiteralPath $manifestFile -Raw|ConvertFrom-Json
 $work=Join-Path $Root 'engine-py.new'
 $cache=Join-Path $Root 'engine-download'
 if(Test-Path -LiteralPath $work){Remove-Item -LiteralPath $work -Recurse -Force}
 New-Item -ItemType Directory -Path $cache -Force|Out-Null
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 function Fetch($item){
  $file=Join-Path $cache ([IO.Path]::GetFileName(([Uri]$item.url).AbsolutePath))
  if(-not (Test-Path -LiteralPath $file) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $item.sha256.ToUpper()){
   Invoke-WebRequest -UseBasicParsing -Uri $item.url -OutFile $file
   if((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $item.sha256.ToUpper()){Remove-Item -LiteralPath $file;throw ('Checksum mismatch for '+[IO.Path]::GetFileName($file)+'. Nothing was installed.')}
  }
  return $file
 }
 try{
  $pyDir=Join-Path $work 'python'
  [IO.Compression.ZipFile]::ExtractToDirectory((Fetch $manifest.python),$pyDir)
  $site=Join-Path $pyDir 'Lib\site-packages'
  New-Item -ItemType Directory -Path $site -Force|Out-Null
  foreach($w in $manifest.wheels){[IO.Compression.ZipFile]::ExtractToDirectory((Fetch $w),$site)}
  $pth=Get-ChildItem -LiteralPath $pyDir -Filter '*._pth'|Select-Object -First 1
  Add-Content -LiteralPath $pth.FullName -Value 'Lib\site-packages' -Encoding ASCII
  $files=Join-Path $Root 'engine-files'
  New-Item -ItemType Directory -Path (Join-Path $site 'mitmproxy_windows') -Force|Out-Null
  Copy-Item -LiteralPath (Join-Path $files 'mitmproxy_windows.py') -Destination (Join-Path $site 'mitmproxy_windows\__init__.py')
  New-Item -ItemType Directory -Path (Join-Path $site 'pydivert') -Force|Out-Null
  $stub=[IO.File]::ReadAllText((Join-Path $files 'pydivert_stub.py'))
  [IO.File]::WriteAllText((Join-Path $site 'pydivert\consts.py'),$stub)
  [IO.File]::WriteAllText((Join-Path $site 'pydivert\__init__.py'),$stub+"`nfrom . import consts  # noqa: E402,F401`n")
  Copy-Item -LiteralPath (Join-Path $files 'mitmdump.py') -Destination (Join-Path $work 'mitmdump.py')
  $check=& (Join-Path $pyDir 'python.exe') (Join-Path $work 'mitmdump.py') --version 2>&1|Out-String
  $mitmVersion=[regex]::Match($manifest.version,'mitmproxy ([\d.]+)').Groups[1].Value
  if($check -notmatch ('Mitmproxy:\s*'+[regex]::Escape($mitmVersion))){throw ('The new sync engine did not start: '+$check.Trim())}
  [IO.File]::WriteAllText((Join-Path $work 'engine-version.txt'),$manifest.version)
  if(Test-Path -LiteralPath $engineDir){Remove-Item -LiteralPath $engineDir -Recurse -Force}
  Move-Item -LiteralPath $work -Destination $engineDir
  # The old engine (mitmproxy's own mitmdump.exe, flagged by Defender) is no longer used.
  $old=Join-Path $Root 'engine';if(Test-Path -LiteralPath $old){Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue}
 }finally{
  if(Test-Path -LiteralPath $work){Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue}
  if(Test-Path -LiteralPath $cache){Remove-Item -LiteralPath $cache -Recurse -Force -ErrorAction SilentlyContinue}
 }
 Emit @{ok=$true};exit 0
}
# Force end (2026-10-23): a sync controller or capture engine left running (for example after the app was
# killed mid-sync) holds the lock below, so nothing else can stop it. This ends ONLY this app's own sync
# processes, found by their exact paths in this folder, then restores routing and removes this app's
# certificate. It does not take the lock (that is what is stuck).
if($Action -eq 'ForceEnd'){
 # Any copy of this app (the lock below is shared by every copy on the PC, e.g. the test copy): its
 # controller (account-sync\control.ps1 in Run mode) and capture engine (account-sync\engine\mitmdump.exe
 # or its child in account-sync\engine-temp). Nothing else is matched.
 $enginePath='(?i)\\account-sync\\(engine\\mitmdump\.exe$|engine-py\\python\\python\.exe$|engine-temp\\)'
 $controlCmd='(?i)\\account-sync\\control\.ps1"?\s.*-Action\s+"?Run\b'
 $mine=@(Get-CimInstance Win32_Process | Where-Object {
  $_.ProcessId -ne $PID -and (
   ($_.ExecutablePath -and $_.ExecutablePath -match $enginePath) -or
   ($_.Name -ieq 'powershell.exe' -and $_.CommandLine -and $_.CommandLine -match $controlCmd)
  )
 })
 $ended=0
 foreach($p in $mine){try{Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop;$ended++}catch{}}
 if($ended){Start-Sleep -Milliseconds 700}
 $routing='removed'
 try{RestoreRouting}catch{$routing='Restart the app as administrator to remove the redirect: '+$_.Exception.Message}
 $cert=OwnCert
 if($cert){
  foreach($location in @('CurrentUser','LocalMachine')){
   if(Test-Path -LiteralPath ('Cert:\'+$location+'\Root\'+$cert.Thumbprint)){
    try{$store=[Security.Cryptography.X509Certificates.X509Store]::new('Root',$location);$store.Open('ReadWrite');foreach($found in $store.Certificates.Find('FindByThumbprint',$cert.Thumbprint,$false)){$store.Remove($found)};$store.Close()}catch{}
   }
  }
 }
 foreach($name in @('running.json','stop.flag')){$file=Join-Path $Root $name;if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue}}
 Emit @{ok=$true;ended=$ended;routing=$routing;certificateTrusted=(IsTrusted $cert)}
 exit 0
}
$mutex=[Threading.Mutex]::new($false,'Local\GhostlyCznAccountSync')
$held=$false
try{
 try{$held=$mutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$held=$true}
 if(-not $held){throw 'Another account sync is active. Stop it before changing its setup.'}
 if($Action -eq 'Trust'){
  GenerateCA
  $cert=OwnCert
  $store=[Security.Cryptography.X509Certificates.X509Store]::new('Root','CurrentUser')
  try{$store.Open('ReadWrite');$store.Add($cert)}finally{$store.Close()}
  Emit @{ok=$true;thumbprint=$cert.Thumbprint};exit 0
 }
 if($Action -eq 'Remove'){
  # The certificate comes out first and does not depend on the routing repair (the owner, 2026-11-20): without administrator
  # rights the hosts file cannot be written, and that must not keep the certificate in the Windows store.
  $cert=OwnCert
  if($cert){
   foreach($location in @('CurrentUser','LocalMachine')){
    if(Test-Path -LiteralPath ('Cert:\'+$location+'\Root\'+$cert.Thumbprint)){
     $store=[Security.Cryptography.X509Certificates.X509Store]::new('Root',$location)
     try{$store.Open('ReadWrite');foreach($found in $store.Certificates.Find('FindByThumbprint',$cert.Thumbprint,$false)){$store.Remove($found)}}finally{$store.Close()}
    }
   }
   if(IsTrusted $cert){throw 'Certificate removal could not be verified.'}
  }
  # Keep private files until trust removal succeeds. Delete only known files in this private CA folder.
  foreach($name in $keyFiles){
   $file=Join-Path $ca $name;if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}
  }
  # Then the redirect. When it cannot be removed (not administrator) the answer says so instead of failing.
  $routing='removed'
  try{RestoreRouting}catch{$routing='needs-admin: '+$_.Exception.Message}
  Emit @{ok=$true;routing=$routing};exit 0
 }
 if($Action -eq 'Recover'){RestoreRouting;Emit @{ok=$true};exit 0}
 if($Action -ne 'Run'){throw 'Unsupported operation'}
 if(-not $TestHosts -and -not (IsTrusted (OwnCert))){throw 'Review the disclaimer and install this app certificate first.'}
 $parent=Get-Process -Id $ParentId -ErrorAction Stop
 if(-not $TestHosts -and -not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)){throw 'Restart the app as administrator to redirect game traffic.'}
 RestoreRouting
 $probe=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,$listenPort)
 try{$probe.Start()}finally{$probe.Stop()}
 $address=if($TestHosts){[Net.IPAddress]::Loopback}else{@([Net.Dns]::GetHostAddresses($hostName)|Where-Object {$_.AddressFamily -eq 'InterNetwork'})[0]}
 if(-not $address -or (-not $TestHosts -and [Net.IPAddress]::IsLoopback($address))){throw 'Game server resolved to loopback. Stop other capture apps and repair routing first.'}
 $output=Join-Path $Root 'session'
 New-Item -ItemType Directory -Path $output -Force|Out-Null
 foreach($name in @('snapshot.json','status.json')){$file=Join-Path $output $name;if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}}
 $config=@{host=$hostName;upstream=$address.IPAddressToString;region=$Region;output=$output}
 if($TestHosts){$config.port=$TestUpstreamPort}
 [IO.File]::WriteAllText((Join-Path $Root 'session.json'),($config|ConvertTo-Json),[Text.UTF8Encoding]::new($false))
 $upstreamPort=if($TestHosts){$TestUpstreamPort}else{13701}
 $args=@('--mode',(Quote ('reverse:https://'+$hostName+':'+$upstreamPort+'/')),'--listen-host','127.0.0.1','--listen-port',"$listenPort",'--set',(Quote ('confdir='+$ca)),'--set','connection_strategy=lazy','--set','keep_host_header=true','--set','flow_detail=0','-q','-s',(Quote (Join-Path $Root 'account_addon.py')))
 if($TestHosts){$args+=@('--set',(Quote ('ssl_verify_upstream_trusted_ca='+(Join-Path $Root 'fixture-cert.pem'))))}
 # A private Job Object kills this engine and its PyInstaller child if the controller crashes.
 Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Diagnostics;
public static class SyncEngineJob {
 [StructLayout(LayoutKind.Sequential)] struct Basic {public long A,B;public uint Flags;public UIntPtr Min,Max;public uint Active;public UIntPtr Affinity;public uint Priority,Scheduling;}
 [StructLayout(LayoutKind.Sequential)] struct IO {public ulong A,B,C,D,E,F;}
 [StructLayout(LayoutKind.Sequential)] struct Extended {public Basic Basic;public IO IO;public UIntPtr A,B,C,D;}
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a,string n);
 [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr h,int c,ref Extended i,uint n);
 [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr h,IntPtr p);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
 public static IntPtr Attach(Process p){var h=CreateJobObject(IntPtr.Zero,null);var i=new Extended();i.Basic.Flags=0x2000;if(h==IntPtr.Zero||!SetInformationJobObject(h,9,ref i,(uint)Marshal.SizeOf(i))||!AssignProcessToJobObject(h,p.Handle)){if(h!=IntPtr.Zero)CloseHandle(h);throw new Exception("Cannot protect capture process lifecycle.");}return h;}
 public static void Close(IntPtr h){if(h!=IntPtr.Zero)CloseHandle(h);}
 public static System.Threading.Tasks.Task<string> StopSignal(){return System.Threading.Tasks.Task.Run(()=>Console.ReadLine());}
}
'@
 $child=$null
 $job=[IntPtr]::Zero
 $stopFlag=Join-Path $Root 'stop.flag'
 if(Test-Path -LiteralPath $stopFlag){Remove-Item -LiteralPath $stopFlag}
 try{
  $start=[Diagnostics.ProcessStartInfo]::new($python,((Quote $launcher)+' '+($args -join ' ')));$start.UseShellExecute=$false;$start.CreateNoWindow=$true
  $scratch=Join-Path $Root 'engine-temp';New-Item -ItemType Directory -Path $scratch -Force|Out-Null
  $start.EnvironmentVariables['TEMP']=$scratch;$start.EnvironmentVariables['TMP']=$scratch
  $child=[Diagnostics.Process]::Start($start)
  $job=[SyncEngineJob]::Attach($child)
  $ready=$false
  for($i=0;$i -lt 100;$i++){
   if($child.HasExited){throw 'Capture engine exited. Check that the game port is free.'}
   $client=[Net.Sockets.TcpClient]::new()
   try{$client.Connect('127.0.0.1',$listenPort);$ready=$true;break}catch{Start-Sleep -Milliseconds 100}finally{$client.Dispose()}
  }
  if(-not $ready){throw 'Capture engine did not become ready.'}
  # Append only our block, preserving the exact existing hosts bytes.
  $original=[IO.File]::ReadAllText($hostsFile)
  if($original -match '(?m)^\s*(127\.\S+|::1)\s+.*'+[regex]::Escape($hostName)){throw 'Another capture tool redirects this server. Stop that tool first.'}
  [IO.File]::AppendAllText($hostsFile,"`r`n"+$begin+"`r`n127.0.0.1 "+$hostName+"`r`n"+$end+"`r`n",[Text.UTF8Encoding]::new($false))
  if(-not $TestHosts){& ipconfig.exe /flushdns|Out-Null}
  [IO.File]::WriteAllText((Join-Path $Root 'running.json'),(@{pid=$PID;engine=$child.Id}|ConvertTo-Json))
  $stop=[SyncEngineJob]::StopSignal()
  while(-not $stop.IsCompleted -and -not $child.HasExited){$parent.Refresh();if($parent.HasExited){break};Start-Sleep -Milliseconds 100}
 }finally{
  if($child -and -not $child.HasExited){
   [IO.File]::WriteAllText($stopFlag,'stop')
   if(-not $child.WaitForExit(3000)){$child.Kill();$child.WaitForExit(3000)|Out-Null}
  }
  [SyncEngineJob]::Close($job)
  RestoreRouting
  $running=Join-Path $Root 'running.json';if(Test-Path -LiteralPath $running){Remove-Item -LiteralPath $running}
 }
}catch{
 [IO.File]::WriteAllText((Join-Path $Root 'last-error.txt'),$_.Exception.Message)
 Write-Error $_
 exit 1
}finally{if($held){$mutex.ReleaseMutex()};$mutex.Dispose()}
