param([int]$TargetProcessId,[string]$FilePath,[switch]$Cancel)
$ErrorActionPreference='Stop'
# Inspect only a top-level file dialog and controls owned by the specified test process.
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class TestDialogControl {
 delegate bool CB(IntPtr h,IntPtr p);
 [StructLayout(LayoutKind.Sequential)] struct Rect {public int Left,Top,Right,Bottom;}
 [StructLayout(LayoutKind.Sequential)] struct Point {public int X,Y;}
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32.dll")] static extern bool EnumWindows(CB c,IntPtr p);
 [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h,CB c,IntPtr p);
 [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder b,int n);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,string text);
 [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
 [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from,uint to,bool attach);
 [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h,out Rect r);
 [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h,ref Point p);
 static void Check(IntPtr h,int expected){uint pid;GetWindowThreadProcessId(h,out pid);if(h==IntPtr.Zero||pid!=expected)throw new Exception("Control is not owned by the test process");}
 public static IntPtr Find(int pid){IntPtr found=IntPtr.Zero;EnumWindows((h,p)=>{uint id;GetWindowThreadProcessId(h,out id);var b=new StringBuilder(100);GetClassName(h,b,100);if(id==pid&&b.ToString()=="#32770"){bool edit=false,button=false;EnumChildWindows(h,(c,q)=>{var cls=new StringBuilder(100);GetClassName(c,cls,100);if(cls.ToString()=="Edit"&&(GetDlgCtrlID(c)==1001||GetDlgCtrlID(c)==1148))edit=true;if(cls.ToString()=="Button"&&GetDlgCtrlID(c)==1)button=true;return true;},IntPtr.Zero);if(edit&&button)found=h;}return true;},IntPtr.Zero);return found;}
 public static string Prepare(IntPtr dialog,int pid,string path,bool cancel){
  Check(dialog,pid);
  uint foregroundPid,targetPid;
  uint current=GetCurrentThreadId(),foreground=GetWindowThreadProcessId(GetForegroundWindow(),out foregroundPid),target=GetWindowThreadProcessId(dialog,out targetPid);
  bool attachedForeground=foreground!=0&&foreground!=current&&AttachThreadInput(current,foreground,true);
  bool attachedTarget=target!=0&&target!=current&&target!=foreground&&AttachThreadInput(current,target,true);
  try { BringWindowToTop(dialog);SetForegroundWindow(dialog); }
  finally { if(attachedTarget)AttachThreadInput(current,target,false);if(attachedForeground)AttachThreadInput(current,foreground,false); }
  for(int attempt=0;attempt<20&&GetForegroundWindow()!=dialog;attempt++){SetForegroundWindow(dialog);System.Threading.Thread.Sleep(50);}
  if(GetForegroundWindow()!=dialog)throw new Exception("Owned dialog did not gain foreground: target="+dialog+", foreground="+GetForegroundWindow());
  IntPtr button=IntPtr.Zero,edit=IntPtr.Zero;
  EnumChildWindows(dialog,(h,p)=>{var b=new StringBuilder(100);GetClassName(h,b,100);if(b.ToString()=="Edit"&&(GetDlgCtrlID(h)==1001||GetDlgCtrlID(h)==1148))edit=h;if(b.ToString()=="Button"&&GetDlgCtrlID(h)==(cancel?2:1))button=h;return true;},IntPtr.Zero);
  if(!cancel){Check(edit,pid);SendMessage(edit,0x000C,IntPtr.Zero,path);}
  Check(button,pid);Rect br,cr;Point origin=new Point();GetWindowRect(button,out br);GetClientRect(dialog,out cr);ClientToScreen(dialog,ref origin);
  return dialog.ToInt64()+","+cr.Right+","+cr.Bottom+","+((br.Left+br.Right)/2-origin.X)+","+((br.Top+br.Bottom)/2-origin.Y);
 }
 public static string Describe(int pid){var result=new StringBuilder();EnumWindows((h,p)=>{uint id;GetWindowThreadProcessId(h,out id);if(id==pid){var b=new StringBuilder(100);GetClassName(h,b,100);result.Append(h+":"+b+";");if(b.ToString()=="#32770")EnumChildWindows(h,(c,q)=>{var cls=new StringBuilder(100);GetClassName(c,cls,100);result.Append(cls+"="+GetDlgCtrlID(c)+",");return true;},IntPtr.Zero);}return true;},IntPtr.Zero);return result.ToString();}
}
'@
$until=[DateTime]::UtcNow.AddSeconds(15)
$dialog=[IntPtr]::Zero
while([DateTime]::UtcNow -lt $until -and $dialog -eq [IntPtr]::Zero){
 $dialog=[TestDialogControl]::Find($TargetProcessId)
 if($dialog -eq [IntPtr]::Zero){Start-Sleep -Milliseconds 100}
}
if($dialog -eq [IntPtr]::Zero){throw ('Owned file dialog was not found: '+[TestDialogControl]::Describe($TargetProcessId))}
Start-Sleep -Milliseconds 700
[TestDialogControl]::Prepare($dialog,$TargetProcessId,$FilePath,[bool]$Cancel)
