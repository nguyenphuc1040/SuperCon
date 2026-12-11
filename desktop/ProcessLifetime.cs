using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace SuperCon.Desktop;
// Windows closes this handle on crashes too: no invisible sharing process remains.
internal sealed class ProcessLifetime : IDisposable
{
    readonly SafeFileHandle job;
    [StructLayout(LayoutKind.Sequential)] struct Basic {public long Time1,Time2;public uint Flags;public UIntPtr Min,Max;public uint Count;public UIntPtr Affinity;public uint Priority,Scheduling;}
    [StructLayout(LayoutKind.Sequential)] struct Io {public ulong ReadOps,WriteOps,OtherOps,ReadBytes,WriteBytes,OtherBytes;}
    [StructLayout(LayoutKind.Sequential)] struct Extended {public Basic Basic;public Io Io;public UIntPtr ProcessMemory,JobMemory,PeakProcess,PeakJob;}
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern SafeFileHandle CreateJobObject(IntPtr attrs,string? name);
    [DllImport("kernel32.dll",SetLastError=true)]static extern bool SetInformationJobObject(SafeFileHandle job,int kind,ref Extended value,uint size);
    [DllImport("kernel32.dll",SetLastError=true)]static extern bool AssignProcessToJobObject(SafeFileHandle job,IntPtr process);
    public ProcessLifetime(){job=CreateJobObject(IntPtr.Zero,null);var value=new Extended();value.Basic.Flags=0x2000;if(job.IsInvalid||!SetInformationJobObject(job,9,ref value,(uint)Marshal.SizeOf<Extended>()))throw new Win32Exception();}
    public void Attach(Process process){if(!AssignProcessToJobObject(job,process.Handle))throw new Win32Exception();}
    public void Dispose()=>job.Dispose();
}
