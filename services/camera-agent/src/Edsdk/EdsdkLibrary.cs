using System.Reflection;
using System.Runtime.InteropServices;

namespace Photobooth.CameraAgent;

public static class EdsdkLibrary
{
    private static IntPtr handle;
    private static string? dllPath;

    public static bool IsLoaded => handle != IntPtr.Zero;

    public static bool TryLoad(string? directory)
    {
        if (handle != IntPtr.Zero)
        {
            return true;
        }

        if (string.IsNullOrWhiteSpace(directory))
        {
            return false;
        }

        var candidate = Path.Combine(directory, "EDSDK.dll");
        if (!File.Exists(candidate))
        {
            return false;
        }

        try
        {
            dllPath = candidate;
            handle = NativeLibrary.Load(candidate);
            return handle != IntPtr.Zero;
        }
        catch (Exception)
        {
            handle = IntPtr.Zero;
            dllPath = null;
            return false;
        }
    }

    internal static IntPtr Resolve(string libraryName, Assembly assembly, DllImportSearchPath? searchPath)
    {
        if (!libraryName.StartsWith("EDSDK", StringComparison.OrdinalIgnoreCase))
        {
            return IntPtr.Zero;
        }

        if (handle != IntPtr.Zero)
        {
            return handle;
        }

        if (dllPath is null)
        {
            return IntPtr.Zero;
        }

        handle = NativeLibrary.Load(dllPath);
        return handle;
    }
}
