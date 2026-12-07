using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Runtime.CompilerServices;
using Microsoft.AspNetCore.Builder;
using Xunit;

namespace Photobooth.CameraAgent.Tests;

public sealed class CameraApiTests
{
    [Fact]
    public async Task Health_ready_dan_capture_mengembalikan_jpeg()
    {
        await using var host = await AgentHost.Start(new FakeCamera());
        var health = await host.Client.GetFromJsonAsync<HealthBody>("/health");
        Assert.Equal("ready", health!.Camera);

        var capture = await host.Client.PostAsync("/capture", null);
        Assert.Equal(HttpStatusCode.OK, capture.StatusCode);
        Assert.Equal("image/jpeg", capture.Content.Headers.ContentType?.MediaType);
        var body = await capture.Content.ReadAsByteArrayAsync();
        Assert.True(CameraFailures.IsJpeg(body));
    }

    [Fact]
    public async Task Capture_kedua_saat_sibuk_409_dan_health_busy()
    {
        var started = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var release = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var camera = new FakeCamera { Started = started, Release = release };
        await using var host = await AgentHost.Start(camera);

        var first = host.Client.PostAsync("/capture", null);
        await started.Task.WaitAsync(TimeSpan.FromSeconds(2));
        var health = await host.Client.GetFromJsonAsync<HealthBody>("/health");
        var second = await host.Client.PostAsync("/capture", null);

        Assert.Equal("busy", health!.Camera);
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        var error = await second.Content.ReadFromJsonAsync<ErrorBody>();
        Assert.Equal("CAMERA_BUSY", error!.Error.Code);

        release.TrySetResult();
        var done = await first.WaitAsync(TimeSpan.FromSeconds(2));
        Assert.Equal(HttpStatusCode.OK, done.StatusCode);
    }

    [Fact]
    public async Task Kegagalan_kamera_dipetakan_ke_kode_kontrak()
    {
        await using var missing = await AgentHost.Start(new FakeCamera
        {
            Presence = CameraPresence.Missing,
            Next = CaptureOutcome.Fail(CameraFailures.NotFound),
        });
        var health = await missing.Client.GetFromJsonAsync<HealthBody>("/health");
        Assert.Equal("missing", health!.Camera);
        var notFound = await missing.Client.PostAsync("/capture", null);
        Assert.Equal(HttpStatusCode.NotFound, notFound.StatusCode);

        await using var focus = await AgentHost.Start(new FakeCamera
        {
            Next = CaptureOutcome.Fail(CameraFailures.Focus),
        });
        var focusResponse = await focus.Client.PostAsync("/capture", null);
        Assert.Equal((HttpStatusCode)422, focusResponse.StatusCode);
        Assert.Equal("FOCUS_FAILED", (await focusResponse.Content.ReadFromJsonAsync<ErrorBody>())!.Error.Code);

        await using var timeout = await AgentHost.Start(new FakeCamera
        {
            Next = CaptureOutcome.Fail(CameraFailures.Timeout),
        });
        var timeoutResponse = await timeout.Client.PostAsync("/capture", null);
        Assert.Equal(HttpStatusCode.RequestTimeout, timeoutResponse.StatusCode);
        Assert.Equal("CAPTURE_TIMEOUT", (await timeoutResponse.Content.ReadFromJsonAsync<ErrorBody>())!.Error.Code);

        await using var garbage = await AgentHost.Start(new FakeCamera
        {
            Next = CaptureOutcome.Ok([1, 2, 3, 4]),
        });
        var garbageResponse = await garbage.Client.PostAsync("/capture", null);
        Assert.Equal(HttpStatusCode.RequestTimeout, garbageResponse.StatusCode);
    }

    [Fact]
    public async Task Liveview_adalah_stream_mjpeg()
    {
        await using var host = await AgentHost.Start(new FakeCamera());
        using var response = await host.Client.GetAsync("/liveview", HttpCompletionOption.ResponseHeadersRead);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("multipart/x-mixed-replace", response.Content.Headers.ContentType?.MediaType);
        var bytes = await response.Content.ReadAsByteArrayAsync();
        var text = System.Text.Encoding.ASCII.GetString(bytes);
        Assert.Contains("image/jpeg", text, StringComparison.Ordinal);
        Assert.Contains("--frame", text, StringComparison.Ordinal);
        Assert.True(Contains(bytes, [0xff, 0xd8, 0x00, 0x11]));
        Assert.True(Contains(bytes, [0xff, 0xd8, 0x00, 0x22]));
    }

    [Fact]
    public async Task Liveview_tanpa_kamera_404()
    {
        await using var host = await AgentHost.Start(new FakeCamera { Presence = CameraPresence.Missing });
        var response = await host.Client.GetAsync("/liveview");
        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Hanya_mendengar_di_loopback()
    {
        await using var host = await AgentHost.Start(new FakeCamera());
        Assert.NotEmpty(host.App.Urls);
        Assert.All(host.App.Urls, url =>
        {
            Assert.StartsWith("http://127.0.0.1:", url, StringComparison.Ordinal);
            Assert.DoesNotContain("0.0.0.0", url, StringComparison.Ordinal);
        });
    }

    private static bool Contains(byte[] haystack, byte[] needle)
    {
        for (var index = 0; index <= haystack.Length - needle.Length; index++)
        {
            if (haystack.AsSpan(index, needle.Length).SequenceEqual(needle))
            {
                return true;
            }
        }

        return false;
    }
}

public sealed class EdsdkContractTests
{
    [Fact]
    public void Anggaran_rana_delapan_detik()
    {
        Assert.Equal(TimeSpan.FromSeconds(8), CameraFailures.CaptureBudget);
    }

    [Theory]
    [InlineData(EdsdkCodes.DeviceBusy, "CAMERA_BUSY")]
    [InlineData(EdsdkCodes.DeviceNotFound, "CAMERA_NOT_FOUND")]
    [InlineData(EdsdkCodes.CommDisconnected, "CAMERA_NOT_FOUND")]
    [InlineData(EdsdkCodes.TakePictureAfNg, "FOCUS_FAILED")]
    [InlineData(EdsdkCodes.WaitTimeout, "CAPTURE_TIMEOUT")]
    [InlineData(EdsdkCodes.Ok, null)]
    public void Kode_edsdk_dipetakan(uint code, string? expected)
    {
        Assert.Equal(expected, EdsdkCodes.Map(code)?.Code);
    }

    [Fact]
    public void Folder_tanpa_dll_tidak_memuat_sdk()
    {
        var directory = Path.Combine(Path.GetTempPath(), "photobooth-no-edsdk");
        Directory.CreateDirectory(directory);
        Assert.False(EdsdkLibrary.TryLoad(directory));
        Assert.False(EdsdkLibrary.TryLoad(null));
    }

    [Fact]
    public void Tanpa_sdk_health_missing()
    {
        var previous = Environment.GetEnvironmentVariable("EDSDK_DIR");
        Environment.SetEnvironmentVariable("EDSDK_DIR", Path.Combine(Path.GetTempPath(), "photobooth-no-edsdk"));
        try
        {
            using var camera = new EdsdkCamera();
            Assert.Equal(CameraPresence.Missing, camera.Health());
        }
        finally
        {
            Environment.SetEnvironmentVariable("EDSDK_DIR", previous);
        }
    }
}

internal sealed class FakeCamera : ICamera
{
    public CameraPresence Presence { get; set; } = CameraPresence.Ready;

    public CaptureOutcome Next { get; set; } = CaptureOutcome.Ok([0xff, 0xd8, 0xff, 0xd9]);

    public TaskCompletionSource? Started { get; init; }

    public TaskCompletionSource? Release { get; init; }

    public CameraPresence Health() => Presence;

    public async Task<CaptureOutcome> CaptureAsync(CancellationToken cancellationToken)
    {
        Started?.TrySetResult();
        if (Release is not null)
        {
            await Release.Task.WaitAsync(cancellationToken);
        }

        return Next;
    }

    public async IAsyncEnumerable<byte[]> LiveViewAsync([EnumeratorCancellation] CancellationToken cancellationToken)
    {
        yield return [0xff, 0xd8, 0x00, 0x11];
        yield return [0xff, 0xd8, 0x00, 0x22];
        await Task.CompletedTask;
        cancellationToken.ThrowIfCancellationRequested();
    }
}

internal sealed class AgentHost : IAsyncDisposable
{
    public required WebApplication App { get; init; }

    public required HttpClient Client { get; init; }

    public static async Task<AgentHost> Start(ICamera camera)
    {
        var port = FreePort();
        var app = CameraAgentHost.Create([], camera, port);
        await app.StartAsync();
        return new AgentHost
        {
            App = app,
            Client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}") },
        };
    }

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        await App.StopAsync();
        await App.DisposeAsync();
    }

    private static int FreePort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }
}

internal sealed class HealthBody
{
    public string Camera { get; set; } = "";
}

internal sealed class ErrorBody
{
    public ErrorDetail Error { get; set; } = new();
}

internal sealed class ErrorDetail
{
    public string Code { get; set; } = "";
}
