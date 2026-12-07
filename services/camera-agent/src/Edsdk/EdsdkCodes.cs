namespace Photobooth.CameraAgent;

public static class EdsdkCodes
{
    public const uint Ok = 0x00000000;
    public const uint NotSupported = 0x00000007;
    public const uint DeviceNotFound = 0x00000080;
    public const uint DeviceBusy = 0x00000081;
    public const uint ObjectNotReady = 0x0000A102;
    public const uint CommDisconnected = 0x000000C1;
    public const uint WaitTimeout = 0x000000F4;
    public const uint SessionNotOpen = 0x00002003;
    public const uint DevicePropNotSupported = 0x0000201A;
    public const uint TakePictureAfNg = 0x00008D01;

    public const uint SaveTo = 0x0000000B;
    public const uint ImageQuality = 0x00000100;
    public const uint EvfOutputDevice = 0x00000500;
    public const uint EvfMode = 0x00000501;

    public const uint SaveToHost = 2;
    public const uint EvfDevicePc = 2;
    public const uint LargeFineJpeg = 0x0013FF0F;
    public const uint LargeJpeg = 0x0010FF0F;

    public const uint CommandTakePicture = 0x00000000;
    public const uint CommandPressShutter = 0x00000004;
    public const int ShutterOff = 0x00000000;
    public const int ShutterCompletely = 0x00000003;

    public const uint StatusUiLock = 0x00000000;
    public const uint StatusUiUnlock = 0x00000001;

    public const uint ObjectEventAll = 0x00000200;
    public const uint ObjectEventDirItemRequestTransfer = 0x00000201;
    public const uint StateEventAll = 0x00000300;
    public const uint StateEventShutdown = 0x00000301;
    public const uint StateEventCaptureError = 0x00000305;

    public static CameraFailure? Map(uint code) => code switch
    {
        Ok => null,
        DeviceBusy => CameraFailures.Busy,
        DeviceNotFound or CommDisconnected or SessionNotOpen => CameraFailures.NotFound,
        TakePictureAfNg => CameraFailures.Focus,
        WaitTimeout => CameraFailures.Timeout,
        _ => null,
    };

    public static bool IsFocus(uint code) => code == TakePictureAfNg;

    public static bool IsMissing(uint code) =>
        code is DeviceNotFound or CommDisconnected or SessionNotOpen;

    public static bool IsIgnorableProperty(uint code) =>
        code is NotSupported or DevicePropNotSupported;
}
