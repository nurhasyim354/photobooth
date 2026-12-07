using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;

namespace Photobooth.CameraAgent;

[SupportedOSPlatform("windows")]
public sealed class EdsdkCamera : ICamera, IDisposable
{
    private readonly ILogger<EdsdkCamera> logger;
    private readonly BlockingCollection<Action> queue = new();
    private readonly Thread thread;
    private readonly EdsdkNative.ObjectEventHandler objectHandler;
    private readonly EdsdkNative.StateEventHandler stateHandler;
    private readonly List<IntPtr> extraItems = [];

    private IntPtr cameraRef;
    private IntPtr pendingItem;
    private uint captureError;
    private bool initialized;
    private bool sessionOpen;
    private bool evfRunning;
    private bool shutdownRequested;
    private bool disposed;
    private int viewers;
    private int reportedCount = -1;

    public EdsdkCamera(ILogger<EdsdkCamera> logger)
    {
        this.logger = logger;
        objectHandler = OnObjectEvent;
        stateHandler = OnStateEvent;
        thread = new Thread(Loop)
        {
            IsBackground = true,
            Name = "edsdk",
        };
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    public EdsdkCamera()
        : this(Microsoft.Extensions.Logging.Abstractions.NullLogger<EdsdkCamera>.Instance)
    {
    }

    public CameraPresence Health() => Run(Scan);

    public Task<CaptureOutcome> CaptureAsync(CancellationToken cancellationToken)
    {
        return RunAsync(() => CaptureOnThread(CameraFailures.CaptureBudget), CancellationToken.None);
    }

    public async IAsyncEnumerable<byte[]> LiveViewAsync([EnumeratorCancellation] CancellationToken cancellationToken)
    {
        Interlocked.Increment(ref viewers);
        try
        {
            while (!cancellationToken.IsCancellationRequested)
            {
                var frame = await RunAsync(() => DownloadEvf(), cancellationToken);
                if (frame is not null)
                {
                    yield return frame;
                }

                try
                {
                    await Task.Delay(40, cancellationToken);
                }
                catch (OperationCanceledException)
                {
                    yield break;
                }
            }
        }
        finally
        {
            if (Interlocked.Decrement(ref viewers) == 0)
            {
                try
                {
                    Run(() =>
                    {
                        StopEvf();
                        return 0;
                    });
                }
                catch (ObjectDisposedException)
                {
                    // Proses sedang berhenti.
                }
            }
        }
    }

    public void Dispose()
    {
        if (disposed)
        {
            return;
        }

        disposed = true;
        queue.CompleteAdding();
        thread.Join(TimeSpan.FromSeconds(5));
        queue.Dispose();
    }

    private void Loop()
    {
        try
        {
            var directory = Environment.GetEnvironmentVariable("EDSDK_DIR");
            if (EdsdkLibrary.TryLoad(directory))
            {
                var started = EdsdkNative.EdsInitializeSDK();
                initialized = started == EdsdkCodes.Ok;
                if (!initialized)
                {
                    logger.LogWarning("EdsInitializeSDK gagal dengan kode {Code:X8}", started);
                }
            }
            else
            {
                logger.LogWarning("EDSDK tidak dimuat. Set EDSDK_DIR ke folder yang berisi EDSDK.dll dan EdsImage.dll.");
            }

            while (!queue.IsCompleted)
            {
                if (queue.TryTake(out var work, 20))
                {
                    work();
                }

                if (initialized)
                {
                    EdsdkNative.EdsGetEvent();
                    ApplyShutdown();
                }
            }
        }
        finally
        {
            if (initialized)
            {
                try
                {
                    CloseSession();
                    EdsdkNative.EdsTerminateSDK();
                }
                catch (Exception exception)
                {
                    logger.LogWarning("EdsTerminateSDK gagal: {Message}", exception.Message);
                }

                initialized = false;
            }
        }
    }

    private CameraPresence Scan()
    {
        if (!initialized)
        {
            return CameraPresence.Missing;
        }

        ApplyShutdown();
        if (EdsdkNative.EdsGetCameraList(out var list) != EdsdkCodes.Ok || list == IntPtr.Zero)
        {
            CloseSession();
            return CameraPresence.Missing;
        }

        try
        {
            if (EdsdkNative.EdsGetChildCount(list, out var count) != EdsdkCodes.Ok)
            {
                CloseSession();
                return CameraPresence.Missing;
            }

            if (count != reportedCount)
            {
                reportedCount = (int)count;
                if (count == 0)
                {
                    logger.LogInformation("Kamera tidak terhubung.");
                }
                else if (count > 1)
                {
                    logger.LogInformation("Ditemukan {Count} kamera. Hubungkan tepat satu.", count);
                }
            }

            if (count != 1)
            {
                CloseSession();
                return CameraPresence.Missing;
            }

            if (sessionOpen)
            {
                return CameraPresence.Ready;
            }

            if (EdsdkNative.EdsGetChildAtIndex(list, 0, out var camera) != EdsdkCodes.Ok || camera == IntPtr.Zero)
            {
                return CameraPresence.Missing;
            }

            OpenSession(camera);
            return sessionOpen ? CameraPresence.Ready : CameraPresence.Missing;
        }
        finally
        {
            EdsdkNative.EdsRelease(list);
        }
    }

    private void OpenSession(IntPtr camera)
    {
        var opened = EdsdkNative.EdsOpenSession(camera);
        if (opened != EdsdkCodes.Ok)
        {
            EdsdkNative.EdsRelease(camera);
            logger.LogWarning("Sesi kamera gagal dibuka: {Code:X8}", opened);
            return;
        }

        cameraRef = camera;
        EdsdkNative.EdsSetObjectEventHandler(camera, EdsdkCodes.ObjectEventAll, objectHandler, IntPtr.Zero);
        EdsdkNative.EdsSetCameraStateEventHandler(camera, EdsdkCodes.StateEventAll, stateHandler, IntPtr.Zero);
        var saveTo = EdsdkCodes.SaveToHost;
        var saveError = EdsdkNative.EdsSetPropertyData(camera, EdsdkCodes.SaveTo, 0, sizeof(uint), ref saveTo);
        if (saveError != EdsdkCodes.Ok)
        {
            logger.LogWarning("Simpan ke host gagal: {Code:X8}", saveError);
        }

        var capacityError = EdsdkNative.EdsSetCapacity(camera, new EdsdkNative.Capacity
        {
            NumberOfFreeClusters = int.MaxValue,
            BytesPerSector = 512,
            Reset = 1,
        });
        if (capacityError != EdsdkCodes.Ok)
        {
            logger.LogWarning("Kapasitas host gagal dipasang: {Code:X8}", capacityError);
        }

        TrySetJpegQuality(camera);
        sessionOpen = true;
        if (EdsdkNative.EdsGetDeviceInfo(camera, out var info) == EdsdkCodes.Ok && !string.IsNullOrWhiteSpace(info.DeviceDescription))
        {
            logger.LogInformation("Kamera terhubung: {Model}", info.DeviceDescription.Trim());
        }
        else
        {
            logger.LogInformation("Kamera terhubung.");
        }
    }

    private void TrySetJpegQuality(IntPtr camera)
    {
        foreach (var quality in new[] { EdsdkCodes.LargeFineJpeg, EdsdkCodes.LargeJpeg })
        {
            var value = quality;
            var error = EdsdkNative.EdsSetPropertyData(camera, EdsdkCodes.ImageQuality, 0, sizeof(uint), ref value);
            if (error == EdsdkCodes.Ok || EdsdkCodes.IsIgnorableProperty(error))
            {
                return;
            }
        }
    }

    private void CloseSession()
    {
        if (cameraRef == IntPtr.Zero)
        {
            sessionOpen = false;
            evfRunning = false;
            return;
        }

        StopEvf();
        ReleasePending();
        EdsdkNative.EdsCloseSession(cameraRef);
        EdsdkNative.EdsRelease(cameraRef);
        cameraRef = IntPtr.Zero;
        sessionOpen = false;
        evfRunning = false;
    }

    private CaptureOutcome CaptureOnThread(TimeSpan budget)
    {
        if (Scan() != CameraPresence.Ready || cameraRef == IntPtr.Zero)
        {
            return CaptureOutcome.Fail(CameraFailures.NotFound);
        }

        var resumeEvf = evfRunning || Volatile.Read(ref viewers) > 0;
        StopEvf();
        pendingItem = IntPtr.Zero;
        captureError = 0;
        var pressed = false;
        try
        {
            EdsdkNative.EdsSendStatusCommand(cameraRef, EdsdkCodes.StatusUiLock, 0);
            var command = EdsdkNative.EdsSendCommand(cameraRef, EdsdkCodes.CommandTakePicture, 0);
            if (command == EdsdkCodes.NotSupported)
            {
                command = EdsdkNative.EdsSendCommand(cameraRef, EdsdkCodes.CommandPressShutter, EdsdkCodes.ShutterCompletely);
                pressed = command == EdsdkCodes.Ok;
            }

            if (EdsdkCodes.IsMissing(command))
            {
                CloseSession();
                return CaptureOutcome.Fail(CameraFailures.NotFound);
            }

            var immediate = FailureFrom(command);
            if (immediate is not null && (EdsdkCodes.IsFocus(command) || command == EdsdkCodes.DeviceBusy))
            {
                return immediate;
            }

            var deadline = Environment.TickCount64 + (long)budget.TotalMilliseconds;
            while (pendingItem == IntPtr.Zero && Environment.TickCount64 < deadline)
            {
                EdsdkNative.EdsGetEvent();
                ApplyShutdown();
                if (!sessionOpen)
                {
                    return CaptureOutcome.Fail(CameraFailures.NotFound);
                }

                if (EdsdkCodes.IsFocus(captureError))
                {
                    return CaptureOutcome.Fail(CameraFailures.Focus);
                }

                if (pendingItem != IntPtr.Zero)
                {
                    break;
                }

                Thread.Sleep(10);
            }

            if (pendingItem == IntPtr.Zero)
            {
                return CaptureOutcome.Fail(EdsdkCodes.IsFocus(captureError) ? CameraFailures.Focus : CameraFailures.Timeout);
            }

            var item = pendingItem;
            pendingItem = IntPtr.Zero;
            var jpeg = DownloadItem(item);
            if (jpeg is null || !CameraFailures.IsJpeg(jpeg))
            {
                return CaptureOutcome.Fail(CameraFailures.Timeout);
            }

            return CaptureOutcome.Ok(jpeg);
        }
        finally
        {
            foreach (var extra in extraItems)
            {
                DownloadItem(extra);
            }

            extraItems.Clear();
            if (pressed && cameraRef != IntPtr.Zero)
            {
                EdsdkNative.EdsSendCommand(cameraRef, EdsdkCodes.CommandPressShutter, EdsdkCodes.ShutterOff);
            }

            if (cameraRef != IntPtr.Zero)
            {
                EdsdkNative.EdsSendStatusCommand(cameraRef, EdsdkCodes.StatusUiUnlock, 0);
            }

            if (resumeEvf && sessionOpen)
            {
                StartEvf();
            }
        }
    }

    private byte[]? DownloadEvf()
    {
        if (!initialized || !sessionOpen)
        {
            return null;
        }

        if (!evfRunning)
        {
            StartEvf();
        }

        if (!evfRunning || cameraRef == IntPtr.Zero)
        {
            return null;
        }

        if (EdsdkNative.EdsCreateMemoryStream(0, out var stream) != EdsdkCodes.Ok || stream == IntPtr.Zero)
        {
            return null;
        }

        var evf = IntPtr.Zero;
        try
        {
            if (EdsdkNative.EdsCreateEvfImageRef(stream, out evf) != EdsdkCodes.Ok || evf == IntPtr.Zero)
            {
                return null;
            }

            var downloaded = EdsdkNative.EdsDownloadEvfImage(cameraRef, evf);
            if (downloaded == EdsdkCodes.DeviceBusy || downloaded != EdsdkCodes.Ok)
            {
                return null;
            }

            return ReadStream(stream, 8 * 1024 * 1024);
        }
        finally
        {
            if (evf != IntPtr.Zero)
            {
                EdsdkNative.EdsRelease(evf);
            }

            EdsdkNative.EdsRelease(stream);
        }
    }

    private void StartEvf()
    {
        if (!sessionOpen || evfRunning || cameraRef == IntPtr.Zero)
        {
            return;
        }

        var mode = 1u;
        var modeError = EdsdkNative.EdsSetPropertyData(cameraRef, EdsdkCodes.EvfMode, 0, sizeof(uint), ref mode);
        var device = 0u;
        EdsdkNative.EdsGetPropertyData(cameraRef, EdsdkCodes.EvfOutputDevice, 0, sizeof(uint), out device);
        device |= EdsdkCodes.EvfDevicePc;
        var outputError = EdsdkNative.EdsSetPropertyData(cameraRef, EdsdkCodes.EvfOutputDevice, 0, sizeof(uint), ref device);
        if (modeError != EdsdkCodes.Ok && outputError != EdsdkCodes.Ok)
        {
            return;
        }

        evfRunning = true;
    }

    private void StopEvf()
    {
        if (!evfRunning || cameraRef == IntPtr.Zero)
        {
            evfRunning = false;
            return;
        }

        var device = 0u;
        if (EdsdkNative.EdsGetPropertyData(cameraRef, EdsdkCodes.EvfOutputDevice, 0, sizeof(uint), out device) == EdsdkCodes.Ok)
        {
            device &= ~EdsdkCodes.EvfDevicePc;
            EdsdkNative.EdsSetPropertyData(cameraRef, EdsdkCodes.EvfOutputDevice, 0, sizeof(uint), ref device);
        }

        var mode = 0u;
        EdsdkNative.EdsSetPropertyData(cameraRef, EdsdkCodes.EvfMode, 0, sizeof(uint), ref mode);
        evfRunning = false;
    }

    private byte[]? DownloadItem(IntPtr item)
    {
        try
        {
            EdsdkNative.DirectoryItemInfo info = default;
            uint infoError = EdsdkCodes.ObjectNotReady;
            for (var attempt = 0; attempt < 20 && infoError != EdsdkCodes.Ok; attempt++)
            {
                infoError = EdsdkNative.EdsGetDirectoryItemInfo(item, out info);
                if (infoError == EdsdkCodes.ObjectNotReady || infoError == EdsdkCodes.DeviceBusy)
                {
                    EdsdkNative.EdsGetEvent();
                    Thread.Sleep(20);
                }
            }

            if (infoError != EdsdkCodes.Ok || info.Size == 0 || info.Size > 40L * 1024 * 1024)
            {
                return null;
            }

            if (EdsdkNative.EdsCreateMemoryStream(info.Size, out var stream) != EdsdkCodes.Ok || stream == IntPtr.Zero)
            {
                return null;
            }

            try
            {
                var downloaded = EdsdkCodes.ObjectNotReady;
                for (var attempt = 0; attempt < 20 && downloaded != EdsdkCodes.Ok; attempt++)
                {
                    downloaded = EdsdkNative.EdsDownload(item, info.Size, stream);
                    if (downloaded == EdsdkCodes.ObjectNotReady || downloaded == EdsdkCodes.DeviceBusy)
                    {
                        EdsdkNative.EdsGetEvent();
                        Thread.Sleep(20);
                    }
                }

                if (downloaded != EdsdkCodes.Ok)
                {
                    return null;
                }

                EdsdkNative.EdsDownloadComplete(item);
                return ReadStream(stream, (int)info.Size);
            }
            finally
            {
                EdsdkNative.EdsRelease(stream);
            }
        }
        finally
        {
            EdsdkNative.EdsRelease(item);
        }
    }

    private static byte[]? ReadStream(IntPtr stream, int maxLength)
    {
        if (EdsdkNative.EdsGetLength(stream, out var length) != EdsdkCodes.Ok || length < 4 || length > (ulong)maxLength)
        {
            return null;
        }

        if (EdsdkNative.EdsGetPointer(stream, out var pointer) != EdsdkCodes.Ok || pointer == IntPtr.Zero)
        {
            return null;
        }

        var bytes = new byte[length];
        Marshal.Copy(pointer, bytes, 0, (int)length);
        var start = IndexOfJpeg(bytes);
        if (start < 0)
        {
            return bytes;
        }

        if (start == 0)
        {
            return bytes;
        }

        var sliced = new byte[bytes.Length - start];
        Buffer.BlockCopy(bytes, start, sliced, 0, sliced.Length);
        return sliced;
    }

    private static int IndexOfJpeg(byte[] bytes)
    {
        var limit = Math.Min(bytes.Length - 1, 64);
        for (var index = 0; index < limit; index++)
        {
            if (bytes[index] == 0xff && bytes[index + 1] == 0xd8)
            {
                return index;
            }
        }

        return -1;
    }

    private void ReleasePending()
    {
        if (pendingItem != IntPtr.Zero)
        {
            EdsdkNative.EdsRelease(pendingItem);
            pendingItem = IntPtr.Zero;
        }

        foreach (var extra in extraItems)
        {
            EdsdkNative.EdsRelease(extra);
        }

        extraItems.Clear();
    }

    private void ApplyShutdown()
    {
        if (!shutdownRequested)
        {
            return;
        }

        shutdownRequested = false;
        CloseSession();
    }

    private uint OnObjectEvent(uint inEvent, IntPtr inRef, IntPtr inContext)
    {
        if (inEvent != EdsdkCodes.ObjectEventDirItemRequestTransfer || inRef == IntPtr.Zero)
        {
            return EdsdkCodes.Ok;
        }

        if (pendingItem == IntPtr.Zero)
        {
            pendingItem = inRef;
        }
        else
        {
            extraItems.Add(inRef);
        }

        return EdsdkCodes.Ok;
    }

    private uint OnStateEvent(uint inEvent, uint inEventData, IntPtr inContext)
    {
        if (inEvent == EdsdkCodes.StateEventShutdown)
        {
            shutdownRequested = true;
        }
        else if (inEvent == EdsdkCodes.StateEventCaptureError)
        {
            captureError = inEventData;
        }

        return EdsdkCodes.Ok;
    }

    private static CaptureOutcome? FailureFrom(uint code)
    {
        if (code == EdsdkCodes.Ok)
        {
            return null;
        }

        if (EdsdkCodes.IsMissing(code))
        {
            return CaptureOutcome.Fail(CameraFailures.NotFound);
        }

        var mapped = EdsdkCodes.Map(code);
        return mapped is null ? null : CaptureOutcome.Fail(mapped);
    }

    private T Run<T>(Func<T> action)
    {
        if (disposed)
        {
            throw new ObjectDisposedException(nameof(EdsdkCamera));
        }

        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        queue.Add(() =>
        {
            try
            {
                done.TrySetResult(action());
            }
            catch (Exception exception)
            {
                done.TrySetException(exception);
            }
        });
        return done.Task.GetAwaiter().GetResult();
    }

    private Task<T> RunAsync<T>(Func<T> action, CancellationToken cancellationToken)
    {
        if (disposed)
        {
            throw new ObjectDisposedException(nameof(EdsdkCamera));
        }

        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        queue.Add(() =>
        {
            try
            {
                done.TrySetResult(action());
            }
            catch (Exception exception)
            {
                done.TrySetException(exception);
            }
        }, cancellationToken);
        return done.Task;
    }
}
