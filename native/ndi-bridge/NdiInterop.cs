using System.Runtime.InteropServices;

namespace NdiBridge;

internal static class NdiFourCC
{
    public const uint BGRA = 'B' | ('G' << 8) | ('R' << 16) | ((uint)'A' << 24);
    public const uint BGRX = 'B' | ('G' << 8) | ('R' << 16) | ((uint)'X' << 24);
}

internal enum NdiFrameFormatType
{
    Interleaved = 0,
    Progressive = 1
}

internal enum NdiFrameType
{
    None = 0,
    Video = 1,
    Audio = 2,
    Metadata = 3,
    Error = 4,
    StatusChange = 100
}

internal enum NdiRecvBandwidth
{
    MetadataOnly = -10,
    AudioOnly = 10,
    Lowest = 0,
    Highest = 100
}

internal enum NdiRecvColorFormat
{
    BgrxBgra = 0,
    UyvyBgra = 1,
    RgbxRgba = 2,
    UyvyRgba = 3,
    Fastest = 100
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiSource
{
    public IntPtr NdiName;
    public IntPtr UrlAddress;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiSendCreate
{
    public IntPtr NdiName;
    public IntPtr Groups;
    [MarshalAs(UnmanagedType.I1)] public bool ClockVideo;
    [MarshalAs(UnmanagedType.I1)] public bool ClockAudio;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiVideoFrameV2
{
    public int XRes;
    public int YRes;
    public uint FourCC;
    public int FrameRateN;
    public int FrameRateD;
    public float PictureAspectRatio;
    public NdiFrameFormatType FrameFormatType;
    public long Timecode;
    public IntPtr Data;
    public int LineStrideInBytes;
    public IntPtr Metadata;
    public long Timestamp;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiAudioFrameV3
{
    public int SampleRate;
    public int NoChannels;
    public int NoSamples;
    public long Timecode;
    public uint FourCC; // 'FLTp' = 0x70544c46
    public IntPtr Data;
    public int ChannelStrideInBytes;
    public IntPtr Metadata;
    public long Timestamp;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiMetadataFrame
{
    public int Length;
    public long Timecode;
    public IntPtr Data;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiTally
{
    [MarshalAs(UnmanagedType.I1)] public bool OnProgram;
    [MarshalAs(UnmanagedType.I1)] public bool OnPreview;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiFindCreate
{
    [MarshalAs(UnmanagedType.I1)] public bool ShowLocalSources;
    public IntPtr Groups;
    public IntPtr ExtraIps;
}

[StructLayout(LayoutKind.Sequential)]
internal struct NdiRecvCreateV3
{
    public NdiSource SourceToConnectTo;
    public NdiRecvColorFormat ColorFormat;
    public NdiRecvBandwidth Bandwidth;
    [MarshalAs(UnmanagedType.I1)] public bool AllowVideoFields;
    public IntPtr RecvName;
}

/// <summary>
/// Dynamic loader for official NDI 6/5 Runtime (Processing.NDI.Lib.x64.dll).
/// Never bundles proprietary NDI DLLs.
/// </summary>
internal sealed class NdiRuntime
{
    public IntPtr Handle { get; private set; }
    public string LoadedPath { get; private set; } = "";
    public string VersionLabel { get; private set; } = "";

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate bool InitFn();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void DestroyFn();
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate IntPtr VersionFn();

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate IntPtr SendCreateFn(ref NdiSendCreate settings);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void SendDestroyFn(IntPtr instance);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void SendVideoAsyncFn(IntPtr instance, ref NdiVideoFrameV2 frame);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void SendVideoAsyncNullFn(IntPtr instance, IntPtr frame);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate bool SendGetTallyFn(IntPtr instance, ref NdiTally tally, uint timeoutMs);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate IntPtr FindCreateFn(ref NdiFindCreate settings);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void FindDestroyFn(IntPtr instance);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate bool FindWaitFn(IntPtr instance, uint timeoutMs);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate IntPtr FindGetSourcesFn(IntPtr instance, out uint numSources);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate IntPtr RecvCreateV3Fn(ref NdiRecvCreateV3 settings);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void RecvDestroyFn(IntPtr instance);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate NdiFrameType RecvCaptureV3Fn(
        IntPtr instance,
        out NdiVideoFrameV2 video,
        out NdiAudioFrameV3 audio,
        out NdiMetadataFrame metadata,
        uint timeoutMs);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void RecvFreeVideoFn(IntPtr instance, ref NdiVideoFrameV2 video);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void RecvFreeAudioFn(IntPtr instance, ref NdiAudioFrameV3 audio);
    [UnmanagedFunctionPointer(CallingConvention.Cdecl)] public delegate void RecvFreeMetaFn(IntPtr instance, ref NdiMetadataFrame meta);

    public InitFn Initialize = null!;
    public DestroyFn Destroy = null!;
    public VersionFn GetVersion = null!;

    public SendCreateFn SendCreate = null!;
    public SendDestroyFn SendDestroy = null!;
    public SendVideoAsyncFn SendVideoAsync = null!;
    public SendVideoAsyncNullFn SendVideoAsyncNull = null!;
    public SendGetTallyFn SendGetTally = null!;

    public FindCreateFn FindCreate = null!;
    public FindDestroyFn FindDestroy = null!;
    public FindWaitFn FindWait = null!;
    public FindGetSourcesFn FindGetSources = null!;

    public RecvCreateV3Fn RecvCreate = null!;
    public RecvDestroyFn RecvDestroy = null!;
    public RecvCaptureV3Fn RecvCapture = null!;
    public RecvFreeVideoFn RecvFreeVideo = null!;
    public RecvFreeAudioFn RecvFreeAudio = null!;
    public RecvFreeMetaFn RecvFreeMeta = null!;

    private T GetProc<T>(string name) where T : Delegate
    {
        var ptr = NativeLibrary.GetExport(Handle, name);
        return Marshal.GetDelegateForFunctionPointer<T>(ptr);
    }

    public static NdiRuntime Load()
    {
        string?[] candidates =
        [
            Environment.GetEnvironmentVariable("NDI_RUNTIME_DIR_V6"),
            Environment.GetEnvironmentVariable("NDI_RUNTIME_DIR_V5"),
            Environment.GetEnvironmentVariable("NDI_RUNTIME_DIR_V4"),
            @"C:\Program Files\NDI\NDI 6 Runtime\v6",
            @"C:\Program Files\NDI\NDI 6 Tools\Runtime",
            @"C:\Program Files\NDI\NDI 5 Runtime\v5"
        ];

        string? dllPath = null;
        foreach (var dir in candidates)
        {
            if (string.IsNullOrWhiteSpace(dir)) continue;
            var p = Path.Combine(dir, "Processing.NDI.Lib.x64.dll");
            if (File.Exists(p))
            {
                dllPath = p;
                break;
            }
        }
        if (dllPath is null)
            throw new FileNotFoundException("NDI Runtime DLL (Processing.NDI.Lib.x64.dll) not found. Install NDI 6 Runtime.");

        var rt = new NdiRuntime
        {
            Handle = NativeLibrary.Load(dllPath),
            LoadedPath = dllPath
        };
        rt.Initialize = rt.GetProc<InitFn>("NDIlib_initialize");
        rt.Destroy = rt.GetProc<DestroyFn>("NDIlib_destroy");
        rt.GetVersion = rt.GetProc<VersionFn>("NDIlib_version");

        rt.SendCreate = rt.GetProc<SendCreateFn>("NDIlib_send_create");
        rt.SendDestroy = rt.GetProc<SendDestroyFn>("NDIlib_send_destroy");
        rt.SendVideoAsync = rt.GetProc<SendVideoAsyncFn>("NDIlib_send_send_video_async_v2");
        rt.SendVideoAsyncNull = rt.GetProc<SendVideoAsyncNullFn>("NDIlib_send_send_video_async_v2");
        rt.SendGetTally = rt.GetProc<SendGetTallyFn>("NDIlib_send_get_tally");

        rt.FindCreate = rt.GetProc<FindCreateFn>("NDIlib_find_create_v2");
        rt.FindDestroy = rt.GetProc<FindDestroyFn>("NDIlib_find_destroy");
        rt.FindWait = rt.GetProc<FindWaitFn>("NDIlib_find_wait_for_sources");
        rt.FindGetSources = rt.GetProc<FindGetSourcesFn>("NDIlib_find_get_current_sources");

        rt.RecvCreate = rt.GetProc<RecvCreateV3Fn>("NDIlib_recv_create_v3");
        rt.RecvDestroy = rt.GetProc<RecvDestroyFn>("NDIlib_recv_destroy");
        rt.RecvCapture = rt.GetProc<RecvCaptureV3Fn>("NDIlib_recv_capture_v3");
        rt.RecvFreeVideo = rt.GetProc<RecvFreeVideoFn>("NDIlib_recv_free_video_v2");
        rt.RecvFreeAudio = rt.GetProc<RecvFreeAudioFn>("NDIlib_recv_free_audio_v3");
        rt.RecvFreeMeta = rt.GetProc<RecvFreeMetaFn>("NDIlib_recv_free_metadata");

        var vp = rt.GetVersion();
        rt.VersionLabel = Marshal.PtrToStringAnsi(vp) ?? "NDI";
        return rt;
    }
}
