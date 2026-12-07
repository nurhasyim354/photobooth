using System.Text;
using Microsoft.AspNetCore.Server.Kestrel.Core.Features;

namespace Photobooth.CameraAgent;

public static class CameraAgentHost
{
    public const int DefaultPort = 4777;

    public static WebApplication Create(string[] args, ICamera? camera = null, int port = DefaultPort)
    {
        var builder = WebApplication.CreateBuilder(args);
        builder.WebHost.UseUrls($"http://127.0.0.1:{port}");
        if (camera is null)
        {
            builder.Services.AddSingleton<EdsdkCamera>();
            builder.Services.AddSingleton<ICamera>(services => services.GetRequiredService<EdsdkCamera>());
        }
        else
        {
            builder.Services.AddSingleton(camera);
        }
        var app = builder.Build();
        var gate = 0;

        app.MapGet("/health", (ICamera body) =>
        {
            if (Volatile.Read(ref gate) == 1)
            {
                return Results.Json(new { camera = "busy" });
            }

            var presence = SafeHealth(body);
            var name = presence switch
            {
                CameraPresence.Ready => "ready",
                CameraPresence.Busy => "busy",
                _ => "missing",
            };
            return Results.Json(new { camera = name });
        });

        app.MapPost("/capture", async (ICamera body, CancellationToken cancellationToken) =>
        {
            if (Interlocked.CompareExchange(ref gate, 1, 0) != 0)
            {
                return Error(CameraFailures.Busy);
            }

            try
            {
                CaptureOutcome outcome;
                try
                {
                    outcome = await body.CaptureAsync(cancellationToken);
                }
                catch (OperationCanceledException)
                {
                    return Error(CameraFailures.Timeout);
                }
                catch (Exception exception)
                {
                    app.Logger.LogWarning("Gagal memotret: {Message}", exception.Message);
                    return Error(CameraFailures.Timeout);
                }

                if (outcome.Failure is { } failure)
                {
                    return Error(failure);
                }

                if (outcome.Jpeg is null || !CameraFailures.IsJpeg(outcome.Jpeg))
                {
                    return Error(CameraFailures.Timeout);
                }

                return Results.Bytes(outcome.Jpeg, "image/jpeg");
            }
            finally
            {
                Interlocked.Exchange(ref gate, 0);
            }
        });

        app.MapGet("/liveview", async (HttpContext context, ICamera body, CancellationToken cancellationToken) =>
        {
            if (Volatile.Read(ref gate) == 0 && SafeHealth(body) == CameraPresence.Missing)
            {
                context.Response.StatusCode = StatusCodes.Status404NotFound;
                await context.Response.WriteAsJsonAsync(new
                {
                    error = new { code = CameraFailures.NotFound.Code, message = CameraFailures.NotFound.Message },
                }, cancellationToken);
                return;
            }

            var minRate = context.Features.Get<IHttpMinResponseDataRateFeature>();
            if (minRate is not null)
            {
                minRate.MinDataRate = null;
            }

            context.Response.StatusCode = StatusCodes.Status200OK;
            context.Response.ContentType = "multipart/x-mixed-replace; boundary=frame";
            context.Response.Headers.CacheControl = "no-store";
            await context.Response.StartAsync(cancellationToken);
            try
            {
                await foreach (var frame in body.LiveViewAsync(cancellationToken))
                {
                    if (!CameraFailures.IsJpeg(frame))
                    {
                        continue;
                    }

                    var header = Encoding.ASCII.GetBytes(
                        $"--frame\r\nContent-Type: image/jpeg\r\nContent-Length: {frame.Length}\r\n\r\n");
                    await context.Response.Body.WriteAsync(header, cancellationToken);
                    await context.Response.Body.WriteAsync(frame, cancellationToken);
                    await context.Response.Body.WriteAsync("\r\n"u8.ToArray(), cancellationToken);
                    await context.Response.Body.FlushAsync(cancellationToken);
                }
            }
            catch (OperationCanceledException)
            {
                // Klien menutup stream.
            }
            catch (IOException)
            {
                // Klien menutup stream.
            }
        });

        return app;
    }

    private static CameraPresence SafeHealth(ICamera camera)
    {
        try
        {
            return camera.Health();
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine($"Status kamera gagal dibaca: {exception.Message}");
            return CameraPresence.Missing;
        }
    }

    private static IResult Error(CameraFailure failure) =>
        Results.Json(new { error = new { code = failure.Code, message = failure.Message } }, statusCode: failure.StatusCode);
}
