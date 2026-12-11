using System.Runtime.InteropServices;

namespace SuperCon.Desktop;
internal sealed class KeyboardCapture : IDisposable
{
    delegate IntPtr Hook(int n,IntPtr message,IntPtr data);
    readonly Hook callback;
    readonly Func<bool> active;
    readonly Action<int,bool> key;
    readonly Action escape;
    readonly IntPtr window;
    IntPtr hook;
    [StructLayout(LayoutKind.Sequential)]struct Event {public uint Vk,Scan,Flags,Time;public UIntPtr Extra;}
    [DllImport("user32.dll",SetLastError=true)]static extern IntPtr SetWindowsHookEx(int type,Hook callback,IntPtr module,uint thread);
    [DllImport("user32.dll")]static extern bool UnhookWindowsHookEx(IntPtr handle);
    [DllImport("user32.dll")]static extern IntPtr CallNextHookEx(IntPtr handle,int code,IntPtr message,IntPtr data);
    [DllImport("user32.dll")]static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]static extern short GetAsyncKeyState(int key);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]static extern IntPtr GetModuleHandle(string? module);
    public KeyboardCapture(IntPtr owner,Func<bool> enabled,Action<int,bool> emit,Action cancel){window=owner;active=enabled;key=emit;escape=cancel;callback=Handle;hook=SetWindowsHookEx(13,callback,GetModuleHandle(null),0);if(hook==IntPtr.Zero)throw new System.ComponentModel.Win32Exception();}
    IntPtr Handle(int n,IntPtr message,IntPtr data){
        if(n>=0&&active()&&GetForegroundWindow()==window){
            var e=Marshal.PtrToStructure<Event>(data);
            // Ignore injected events, including loopback test input, to avoid recursion.
            if((e.Flags&16)==0){
                if(e.Vk==123&&(GetAsyncKeyState(17)&0x8000)!=0&&(GetAsyncKeyState(16)&0x8000)!=0){escape();return (IntPtr)1;}
                key((int)e.Vk,(e.Flags&128)!=0);return (IntPtr)1;
            }
        }
        return CallNextHookEx(hook,n,message,data);
    }
    public void Dispose(){if(hook!=IntPtr.Zero){UnhookWindowsHookEx(hook);hook=IntPtr.Zero;}}
}
