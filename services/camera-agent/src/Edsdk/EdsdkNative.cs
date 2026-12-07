using System.Runtime.InteropServices;

namespace Photobooth.CameraAgent;

internal static class EdsdkNative
{
    static EdsdkNative()
    {
        NativeLibrary.SetDllImportResolver(typeof(EdsdkNative).Assembly, EdsdkLibrary.Resolve);
    }

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    public delegate uint ObjectEventHandler(uint inEvent, IntPtr inRef, IntPtr inContext);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    public delegate uint StateEventHandler(uint inEvent, uint inEventData, IntPtr inContext);

    [StructLayout(LayoutKind.Sequential)]
    public struct Capacity
    {
        public int NumberOfFreeClusters;
        public int BytesPerSector;
        public int Reset;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public struct DeviceInfo
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string PortName;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string DeviceDescription;

        public uint DeviceSubType;
        public uint Reserved;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Ansi)]
    public struct DirectoryItemInfo
    {
        public ulong Size;
        public int IsFolder;
        public uint GroupId;
        public uint Option;

        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)]
        public string FileName;

        public uint Format;
        public uint DateTime;
    }

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsInitializeSDK();

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsTerminateSDK();

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetEvent();

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetCameraList(out IntPtr outCameraListRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetChildCount(IntPtr inRef, out uint outCount);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetChildAtIndex(IntPtr inRef, int inIndex, out IntPtr outRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetDeviceInfo(IntPtr inCameraRef, out DeviceInfo outDeviceInfo);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsOpenSession(IntPtr inCameraRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsCloseSession(IntPtr inCameraRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsRetain(IntPtr inRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsRelease(IntPtr inRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetPropertyData(IntPtr inRef, uint inPropertyId, int inParam, int inPropertySize, out uint outPropertyData);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsSetPropertyData(IntPtr inRef, uint inPropertyId, int inParam, int inPropertySize, ref uint inPropertyData);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsSetCapacity(IntPtr inCameraRef, Capacity inCapacity);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsSendCommand(IntPtr inCameraRef, uint inCommand, int inParameter);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsSendStatusCommand(IntPtr inCameraRef, uint inStatusCommand, int inParameter);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsSetObjectEventHandler(IntPtr inCameraRef, uint inEvent, ObjectEventHandler inHandler, IntPtr inContext);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsSetCameraStateEventHandler(IntPtr inCameraRef, uint inEvent, StateEventHandler inHandler, IntPtr inContext);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetDirectoryItemInfo(IntPtr inDirItemRef, out DirectoryItemInfo outDirItemInfo);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsCreateMemoryStream(ulong inBufferSize, out IntPtr outStream);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetPointer(IntPtr inStreamRef, out IntPtr outPointer);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsGetLength(IntPtr inStreamRef, out ulong outLength);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsDownload(IntPtr inDirItemRef, ulong inReadSize, IntPtr outStream);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsDownloadComplete(IntPtr inDirItemRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsCreateEvfImageRef(IntPtr inStreamRef, out IntPtr outEvfImageRef);

    [DllImport("EDSDK.dll", CallingConvention = CallingConvention.StdCall)]
    public static extern uint EdsDownloadEvfImage(IntPtr inCameraRef, IntPtr inEvfImageRef);
}
