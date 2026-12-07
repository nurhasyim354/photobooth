namespace Photobooth.CameraAgent;

public enum CameraPresence
{
    Ready,
    Missing,
    Busy,
}

public sealed record CameraFailure(string Code, string Message, int StatusCode);

public sealed record CaptureOutcome(byte[]? Jpeg, CameraFailure? Failure)
{
    public static CaptureOutcome Ok(byte[] jpeg) => new(jpeg, null);

    public static CaptureOutcome Fail(CameraFailure failure) => new(null, failure);
}

public static class CameraFailures
{
    public static readonly TimeSpan CaptureBudget = TimeSpan.FromSeconds(8);

    public static CameraFailure NotFound { get; } = new(
        "CAMERA_NOT_FOUND",
        "Kamera tidak ditemukan. Hubungkan tepat satu kamera.",
        StatusCodes.Status404NotFound);

    public static CameraFailure Busy { get; } = new(
        "CAMERA_BUSY",
        "Kamera sibuk.",
        StatusCodes.Status409Conflict);

    public static CameraFailure Timeout { get; } = new(
        "CAPTURE_TIMEOUT",
        "Rana tidak selesai dalam 8 detik.",
        StatusCodes.Status408RequestTimeout);

    public static CameraFailure Focus { get; } = new(
        "FOCUS_FAILED",
        "Lensa tidak dapat fokus.",
        StatusCodes.Status422UnprocessableEntity);

    public static bool IsJpeg(ReadOnlySpan<byte> bytes) =>
        bytes.Length >= 4 && bytes[0] == 0xff && bytes[1] == 0xd8;
}

public interface ICamera
{
    CameraPresence Health();

    Task<CaptureOutcome> CaptureAsync(CancellationToken cancellationToken);

    IAsyncEnumerable<byte[]> LiveViewAsync(CancellationToken cancellationToken);
}
