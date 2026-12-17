using System.Buffers.Binary;
using System.Runtime.InteropServices;
using System.Text.Json;
using Valve.VR;

const string overlayKey = "toys.osc.oscgoesbrrr.dashboard";
const string overlayName = "OscGoesBrrr";
const int maxTextureBytes = 1920 * 1080 * 4;

var initError = EVRInitError.None;
if (OpenVR.Init(ref initError, EVRApplicationType.VRApplication_Overlay) is null || initError != EVRInitError.None)
{
    Console.Error.WriteLine($"SteamVR is not available: {initError}");
    return 1;
}

if (args.Length >= 4 && args[3] == "1")
{
    var manifestPath = Path.GetFullPath(args[2]);
    Directory.CreateDirectory(Path.GetDirectoryName(manifestPath)!);
    var manifest = new
    {
        source = "builtin",
        applications = new[]
        {
            new
            {
                app_key = overlayKey,
                launch_type = "binary",
                binary_path_windows = Path.GetFullPath(args[0]),
                working_directory = Path.GetDirectoryName(Path.GetFullPath(args[0])),
                arguments = "--steamvr-dashboard",
                is_dashboard_overlay = true,
                strings = new Dictionary<string, object>
                {
                    ["en_us"] = new { name = overlayName, description = "OSCgoesbrr settings" },
                },
            },
        },
    };
    await File.WriteAllTextAsync(manifestPath, JsonSerializer.Serialize(manifest, new JsonSerializerOptions { WriteIndented = true }));
    var manifestError = OpenVR.Applications.AddApplicationManifest(manifestPath, false);
    if (manifestError != EVRApplicationError.None)
        Console.Error.WriteLine($"Could not register the SteamVR application: {manifestError}");
    var autoLaunchError = OpenVR.Applications.SetApplicationAutoLaunch(overlayKey, true);
    if (autoLaunchError != EVRApplicationError.None)
        Console.Error.WriteLine($"Could not enable SteamVR auto-launch: {autoLaunchError}");
}

ulong overlayHandle = 0;
ulong thumbnailHandle = 0;
var result = Valve.VR.OpenVR.Overlay.CreateDashboardOverlay(overlayKey, overlayName, ref overlayHandle, ref thumbnailHandle);
if (result != EVROverlayError.None)
{
    Console.Error.WriteLine($"Could not create the SteamVR dashboard panel: {result}");
    OpenVR.Shutdown();
    return 1;
}

const uint width = 1024;
const uint height = 768;
Valve.VR.OpenVR.Overlay.SetOverlayWidthInMeters(overlayHandle, 1.0f);
Valve.VR.OpenVR.Overlay.SetOverlayInputMethod(overlayHandle, VROverlayInputMethod.Mouse);
var mouseScale = new HmdVector2_t { v0 = width, v1 = height };
Valve.VR.OpenVR.Overlay.SetOverlayMouseScale(overlayHandle, ref mouseScale);
Valve.VR.OpenVR.Overlay.ShowDashboard(overlayKey);
Console.Error.WriteLine("OscGoesBrrr dashboard panel registered.");

using var shutdown = new ManualResetEventSlim();
byte[]? latestFrame = null;
var frameLock = new object();
var inputClosed = false;
Console.CancelKeyPress += (_, eventArgs) =>
{
    eventArgs.Cancel = true;
    shutdown.Set();
};

var inputTask = Task.Run(async () =>
{
    var input = Console.OpenStandardInput();
    var header = new byte[12];
    while (!shutdown.IsSet)
    {
        if (!await ReadExactlyAsync(input, header)) break;
        var frameWidth = BinaryPrimitives.ReadInt32LittleEndian(header.AsSpan(0, 4));
        var frameHeight = BinaryPrimitives.ReadInt32LittleEndian(header.AsSpan(4, 4));
        var frameLength = BinaryPrimitives.ReadInt32LittleEndian(header.AsSpan(8, 4));
        if (frameWidth != width || frameHeight != height || frameLength != width * height * 4 || frameLength > maxTextureBytes)
        {
            Console.Error.WriteLine("Ignored an invalid dashboard frame.");
            break;
        }

        var frame = new byte[frameLength];
        if (!await ReadExactlyAsync(input, frame)) break;
        lock (frameLock) latestFrame = frame;
    }

    inputClosed = true;
});

var lastSubmittedFrame = (byte[]?)null;
while (!shutdown.IsSet && !inputClosed)
{
    byte[]? frame;
    lock (frameLock) frame = latestFrame;
    if (frame is not null && !ReferenceEquals(frame, lastSubmittedFrame))
    {
        var pinned = GCHandle.Alloc(frame, GCHandleType.Pinned);
        try
        {
            var textureResult = Valve.VR.OpenVR.Overlay.SetOverlayRaw(overlayHandle, pinned.AddrOfPinnedObject(), width, height, 4);
            if (textureResult != EVROverlayError.None)
                Console.Error.WriteLine($"Could not update the SteamVR panel: {textureResult}");
        }
        finally
        {
            pinned.Free();
        }
        lastSubmittedFrame = frame;
    }

    var openVrEvent = default(VREvent_t);
    while (Valve.VR.OpenVR.Overlay.PollNextOverlayEvent(overlayHandle, ref openVrEvent, (uint)Marshal.SizeOf<VREvent_t>()))
    {
        var eventType = (EVREventType)openVrEvent.eventType;
        if (eventType is EVREventType.VREvent_MouseMove or EVREventType.VREvent_MouseButtonDown or EVREventType.VREvent_MouseButtonUp)
        {
            var mouse = openVrEvent.data.mouse;
            Console.Out.WriteLine(JsonSerializer.Serialize(new
            {
                type = "mouse",
                eventType = eventType.ToString(),
                x = mouse.x,
                y = mouse.y,
                button = mouse.button,
            }));
        }
        else if (eventType is EVREventType.VREvent_ScrollDiscrete or EVREventType.VREvent_ScrollSmooth)
        {
            var scroll = openVrEvent.data.scroll;
            Console.Out.WriteLine(JsonSerializer.Serialize(new { type = "scroll", x = scroll.xdelta, y = scroll.ydelta }));
        }
    }

    Thread.Sleep(8);
}

shutdown.Set();
await inputTask;

Valve.VR.OpenVR.Overlay.DestroyOverlay(overlayHandle);
OpenVR.Shutdown();
return 0;

static async Task<bool> ReadExactlyAsync(Stream stream, byte[] buffer)
{
    var offset = 0;
    while (offset < buffer.Length)
    {
        var read = await stream.ReadAsync(buffer.AsMemory(offset));
        if (read == 0) return false;
        offset += read;
    }
    return true;
}