using System.Collections.Concurrent;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace NdiBridge;

internal sealed class SenderSlot : IDisposable
{
    private readonly NdiRuntime _rt;
    public int DisplayId { get; }
    public string Name { get; }
    public int Fps { get; set; }
    public IntPtr Handle { get; }
    private readonly IntPtr[] _buffers = new IntPtr[3];
    private int _bufBytes;
    private int _activeBuf;
    private readonly object _lock = new();
    private NdiVideoFrameV2 _lastFrame;
    private bool _hasFrame;
    private long _lastSendMs;
    private long _framesSent;
    private long _fpsWindowStartMs;
    private long _fpsWindowFrames;
    private double _actualFps;

    // Precomputed 64 KB straight-alpha LUT: UnpremulLut[(alpha << 8) | channel] = clamp(round(channel * 255 / alpha))
    private static readonly byte[] UnpremulLut = BuildUnpremulLut();

    private static byte[] BuildUnpremulLut()
    {
        var lut = new byte[256 * 256];
        for (int a = 1; a < 256; a++)
        {
            int row = a << 8;
            for (int v = 0; v < 256; v++)
            {
                int val = (v * 255 + (a >> 1)) / a;
                lut[row + v] = val > 255 ? (byte)255 : (byte)val;
            }
        }
        return lut;
    }

    public long FramesSent => Interlocked.Read(ref _framesSent);
    public double ActualFps => Math.Round(Volatile.Read(ref _actualFps), 1);

    public SenderSlot(NdiRuntime rt, int displayId, string name, int fps)
    {
        _rt = rt;
        DisplayId = displayId;
        Name = name;
        Fps = Math.Clamp(fps, 1, 120);
        _fpsWindowStartMs = Environment.TickCount64;
        var namePtr = Marshal.StringToCoTaskMemUTF8(name);
        try
        {
            var cfg = new NdiSendCreate
            {
                NdiName = namePtr,
                Groups = IntPtr.Zero,
                ClockVideo = true, // Keep NDI source timing clocked for OBS DistroAV compatibility
                ClockAudio = false
            };
            Handle = rt.SendCreate(ref cfg);
            if (Handle == IntPtr.Zero)
                throw new InvalidOperationException($"Failed to create NDI sender '{name}'");
        }
        finally
        {
            Marshal.FreeCoTaskMem(namePtr);
        }
    }

    public unsafe void SendBgra(int width, int height, int fpsN, int fpsD, bool hasAlpha, bool premultiplied, byte[] data, int byteLen)
    {
        // Enforce even dimensions safely so NDI 6 4:2:2 internal encoding never silently crops or stalls
        int safeW = width & ~1;
        int safeH = height & ~1;
        if (safeW < 2 || safeH < 2) return;
        int srcStride = width * 4;
        int dstStride = safeW * 4;
        int dstLen = dstStride * safeH;
        if (byteLen < srcStride * safeH) return;

        lock (_lock)
        {
            if (_bufBytes < dstLen)
            {
                // Flush any in-flight async send before freeing old unmanaged buffers (prevents use-after-free on resolution change)
                if (_hasFrame && Handle != IntPtr.Zero)
                {
                    _rt.SendVideoAsyncNull(Handle, IntPtr.Zero);
                    _hasFrame = false;
                }
                for (int b = 0; b < _buffers.Length; b++)
                {
                    if (_buffers[b] != IntPtr.Zero) Marshal.FreeHGlobal(_buffers[b]);
                    _buffers[b] = Marshal.AllocHGlobal(dstLen);
                }
                _bufBytes = dstLen;
            }
            var idx = _activeBuf;
            _activeBuf = (_activeBuf + 1) % _buffers.Length;
            byte* dstBase = (byte*)_buffers[idx];

            fixed (byte* srcBase = data)
            fixed (byte* lut = UnpremulLut)
            {
                if (hasAlpha && premultiplied)
                {
                    for (int y = 0; y < safeH; y++)
                    {
                        byte* srcRow = srcBase + y * srcStride;
                        byte* dstRow = dstBase + y * dstStride;
                        for (int x = 0; x < dstStride; x += 4)
                        {
                            byte a = srcRow[x + 3];
                            if (a == 255)
                            {
                                *(uint*)(dstRow + x) = *(uint*)(srcRow + x);
                            }
                            else if (a == 0)
                            {
                                *(uint*)(dstRow + x) = 0;
                            }
                            else
                            {
                                int row = a << 8;
                                dstRow[x] = lut[row + srcRow[x]];
                                dstRow[x + 1] = lut[row + srcRow[x + 1]];
                                dstRow[x + 2] = lut[row + srcRow[x + 2]];
                                dstRow[x + 3] = a;
                            }
                        }
                    }
                }
                else if (srcStride == dstStride)
                {
                    Buffer.MemoryCopy(srcBase, dstBase, dstLen, dstLen);
                }
                else
                {
                    for (int y = 0; y < safeH; y++)
                    {
                        Buffer.MemoryCopy(srcBase + y * srcStride, dstBase + y * dstStride, dstStride, dstStride);
                    }
                }
            }

            var frame = new NdiVideoFrameV2
            {
                XRes = safeW,
                YRes = safeH,
                FourCC = hasAlpha ? NdiFourCC.BGRA : NdiFourCC.BGRX,
                FrameRateN = fpsN,
                FrameRateD = fpsD,
                PictureAspectRatio = safeW / (float)safeH,
                FrameFormatType = NdiFrameFormatType.Progressive,
                Timecode = long.MaxValue, // NDIlib_send_timecode_synthesize
                Data = _buffers[idx],
                LineStrideInBytes = dstStride,
                Metadata = IntPtr.Zero,
                Timestamp = 0
            };
            _lastFrame = frame;
            _hasFrame = true;
            long now = Environment.TickCount64;
            _lastSendMs = now;
            _rt.SendVideoAsync(Handle, ref frame);
            Interlocked.Increment(ref _framesSent);
            _fpsWindowFrames++;
            long elapsed = now - _fpsWindowStartMs;
            if (elapsed >= 1000)
            {
                Volatile.Write(ref _actualFps, (_fpsWindowFrames * 1000.0) / elapsed);
                _fpsWindowFrames = 0;
                _fpsWindowStartMs = now;
            }
        }
    }

    // Re-sends the last frame only when idle so late-joining NDI receivers appear quickly
    // without contending with live video frames.
    public void Heartbeat()
    {
        lock (_lock)
        {
            if (!_hasFrame) return;
            long idleThresholdMs = Math.Max(100, 1500L / Math.Max(1, Fps));
            long now = Environment.TickCount64;
            if (now - _lastSendMs >= idleThresholdMs)
            {
                _lastSendMs = now;
                _rt.SendVideoAsync(Handle, ref _lastFrame);
            }
        }
    }

    public NdiTally GetTally()
    {
        var t = new NdiTally();
        _rt.SendGetTally(Handle, ref t, 0);
        return t;
    }

    public void Dispose()
    {
        lock (_lock)
        {
            if (Handle != IntPtr.Zero) _rt.SendDestroy(Handle);
            for (int b = 0; b < _buffers.Length; b++)
            {
                if (_buffers[b] != IntPtr.Zero) Marshal.FreeHGlobal(_buffers[b]);
                _buffers[b] = IntPtr.Zero;
            }
            _hasFrame = false;
        }
    }
}

internal sealed class ReceiverSlot : IDisposable
{
    private readonly NdiRuntime _rt;
    private readonly string _id;
    private readonly bool _wantAudio;
    private readonly Action<object> _emit;
    private readonly CancellationTokenSource _cts = new();
    private readonly Task _loop;
    private readonly IntPtr _handle;
    private readonly ImageCodecInfo? _jpegCodec;
    private readonly EncoderParameters _jpegParams;
    private long _lastVideoEmitMs;
    private double _resamplePhase;

    public ReceiverSlot(
        NdiRuntime rt,
        string id,
        string sourceName,
        string? urlAddress,
        string bandwidth,
        bool wantAudio,
        Action<object> emit)
    {
        _rt = rt;
        _id = id;
        _wantAudio = wantAudio;
        _emit = emit;
        _jpegCodec = ImageCodecInfo.GetImageEncoders().FirstOrDefault(c => c.FormatID == ImageFormat.Jpeg.Guid);
        _jpegParams = new EncoderParameters(1);
        _jpegParams.Param[0] = new EncoderParameter(Encoder.Quality, 72L);

        var bw = bandwidth switch
        {
            "lowest" => NdiRecvBandwidth.Lowest,
            "audioOnly" => NdiRecvBandwidth.AudioOnly,
            _ => NdiRecvBandwidth.Highest
        };

        var srcPtr = Marshal.StringToCoTaskMemUTF8(sourceName);
        var urlPtr = !string.IsNullOrWhiteSpace(urlAddress) ? Marshal.StringToCoTaskMemUTF8(urlAddress) : IntPtr.Zero;
        var namePtr = Marshal.StringToCoTaskMemUTF8($"ScriptureShow-Recv-{id}");
        try
        {
            var cfg = new NdiRecvCreateV3
            {
                SourceToConnectTo = new NdiSource { NdiName = srcPtr, UrlAddress = urlPtr },
                ColorFormat = NdiRecvColorFormat.BgrxBgra,
                Bandwidth = bw,
                AllowVideoFields = true,
                RecvName = namePtr
            };
            _handle = rt.RecvCreate(ref cfg);
            if (_handle == IntPtr.Zero)
                throw new InvalidOperationException($"Failed to create NDI receiver for '{sourceName}'");
        }
        finally
        {
            Marshal.FreeCoTaskMem(srcPtr);
            if (urlPtr != IntPtr.Zero) Marshal.FreeCoTaskMem(urlPtr);
            Marshal.FreeCoTaskMem(namePtr);
        }

        _loop = Task.Run(() => CaptureLoop(_cts.Token));
    }

    private void CaptureLoop(CancellationToken ct)
    {
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var type = _rt.RecvCapture(_handle, out var v, out var a, out var m, 250);
                switch (type)
                {
                    case NdiFrameType.Video:
                        try
                        {
                            var now = Environment.TickCount64;
                            if (v.Data != IntPtr.Zero && v.XRes > 0 && v.YRes > 0 && now - _lastVideoEmitMs >= 33)
                            {
                                _lastVideoEmitMs = now;
                                EmitJpegFrame(v);
                            }
                        }
                        finally
                        {
                            _rt.RecvFreeVideo(_handle, ref v);
                        }
                        break;

                    case NdiFrameType.Audio:
                        try
                        {
                            if (_wantAudio && a.Data != IntPtr.Zero && a.NoSamples > 0 && a.NoChannels > 0 && a.SampleRate > 0)
                            {
                                EmitAudio16k(a);
                            }
                        }
                        finally
                        {
                            _rt.RecvFreeAudio(_handle, ref a);
                        }
                        break;

                    case NdiFrameType.Metadata:
                        _rt.RecvFreeMeta(_handle, ref m);
                        break;
                }
            }
        }
        catch (Exception ex)
        {
            if (!ct.IsCancellationRequested)
            {
                _emit(new { type = "error", message = $"NDI receiver '{_id}' error: {ex.Message}" });
            }
        }
    }

    private void EmitJpegFrame(NdiVideoFrameV2 v)
    {
        if (_jpegCodec is null) return;
        using var bmp = new Bitmap(v.XRes, v.YRes, v.LineStrideInBytes, PixelFormat.Format32bppRgb, v.Data);
        using var ms = new MemoryStream();
        if (v.XRes > 960)
        {
            int targetW = 960;
            int targetH = Math.Max(1, (int)Math.Round(v.YRes * (960.0 / v.XRes)));
            using var scaled = new Bitmap(bmp, new Size(targetW, targetH));
            scaled.Save(ms, _jpegCodec, _jpegParams);
        }
        else
        {
            bmp.Save(ms, _jpegCodec, _jpegParams);
        }
        _emit(new { type = "recvFrame", id = _id, width = v.XRes, height = v.YRes, jpegBase64 = Convert.ToBase64String(ms.ToArray()) });
    }

    // Mixes planar float32 NDI audio to mono and resamples to 16 kHz Int16 PCM for Voice-to-Verse
    private unsafe void EmitAudio16k(NdiAudioFrameV3 a)
    {
        int ch = a.NoChannels;
        int n = a.NoSamples;
        int strideFloats = a.ChannelStrideInBytes / 4;
        float* basePtr = (float*)a.Data;
        var mono = new float[n];
        float invCh = 1f / MathF.Sqrt(ch);
        for (int i = 0; i < n; i++)
        {
            float acc = 0f;
            for (int c = 0; c < ch; c++)
                acc += basePtr[c * strideFloats + i];
            mono[i] = Math.Clamp(acc * invCh, -1f, 1f);
        }

        double ratio = a.SampleRate / 16000.0;
        var outList = new List<short>((int)(n / ratio) + 4);
        double pos = _resamplePhase;
        while (pos < n - 1)
        {
            int idx = (int)pos;
            double frac = pos - idx;
            float s = (float)(mono[idx] + (mono[idx + 1] - mono[idx]) * frac);
            outList.Add((short)Math.Clamp(s * 32767f, short.MinValue, short.MaxValue));
            pos += ratio;
        }
        _resamplePhase = Math.Max(0, pos - n);

        if (outList.Count > 0)
        {
            var bytes = new byte[outList.Count * 2];
            Buffer.BlockCopy(outList.ToArray(), 0, bytes, 0, bytes.Length);
            _emit(new { type = "recvAudio", id = _id, sampleRate = 16000, pcmBase64 = Convert.ToBase64String(bytes) });
        }
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _loop.Wait(1000); } catch { }
        _rt.RecvDestroy(_handle);
        _cts.Dispose();
        _jpegParams.Dispose();
    }
}

internal static class Program
{
    private static readonly ConcurrentDictionary<int, SenderSlot> Senders = new();
    private static readonly ConcurrentDictionary<string, ReceiverSlot> Receivers = new();
    private static readonly ConcurrentDictionary<string, string> SourceUrls = new();
    private static readonly object StdoutLock = new();
    private static readonly object FinderLock = new();
    private static readonly CancellationTokenSource ShutdownCts = new();
    private static NdiRuntime? _rt;
    private static IntPtr _finder = IntPtr.Zero;

    private static void Emit(object payload)
    {
        lock (StdoutLock)
        {
            Console.Out.WriteLine(JsonSerializer.Serialize(payload));
            Console.Out.Flush();
        }
    }

    public static async Task<int> Main(string[] args)
    {
        if (args.Contains("--self-test"))
        {
            try
            {
                var rt = NdiRuntime.Load();
                var ok = rt.Initialize();
                Emit(new { type = "selfTest", ok, version = rt.VersionLabel, dll = rt.LoadedPath });
                if (ok) rt.Destroy();
                return ok ? 0 : 1;
            }
            catch (Exception ex)
            {
                Emit(new { type = "selfTest", ok = false, error = ex.Message });
                return 0;
            }
        }

        string pipeName = "scripture-show-ndi";
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == "--pipe") pipeName = args[i + 1].Replace(@"\\.\pipe\", "");
        }

        try
        {
            _rt = NdiRuntime.Load();
            if (!_rt.Initialize())
            {
                Emit(new { type = "error", message = "NDIlib_initialize() returned false." });
                return 1;
            }
            var fc = new NdiFindCreate { ShowLocalSources = true, Groups = IntPtr.Zero, ExtraIps = IntPtr.Zero };
            _finder = _rt.FindCreate(ref fc);
        }
        catch (Exception ex)
        {
            Emit(new { type = "error", message = ex.Message });
            return 1;
        }

        // Create the Named Pipe server BEFORE emitting "ready" so Electron's first connect never hits ENOENT
        var ct = ShutdownCts.Token;
        using var pipeReady = new ManualResetEventSlim(false);
        var pipeTask = Task.Run(() => RunPipeServer(pipeName, pipeReady, ct));
        pipeReady.Wait(TimeSpan.FromSeconds(2));

        Emit(new { type = "ready", version = _rt.VersionLabel, dll = _rt.LoadedPath, fastBgra = true });

        var pollTask = Task.Run(() => PollSourcesAndTally(ct));
        var heartbeatTask = Task.Run(() => RunSenderHeartbeats(ct));

        string? line;
        while (!ct.IsCancellationRequested && (line = await Console.In.ReadLineAsync()) != null)
        {
            if (string.IsNullOrWhiteSpace(line)) continue;
            try
            {
                using var doc = JsonDocument.Parse(line);
                var root = doc.RootElement;
                var cmd = root.GetProperty("cmd").GetString();
                switch (cmd)
                {
                    case "setSender":
                    {
                        int id = root.GetProperty("displayId").GetInt32();
                        bool enabled = root.GetProperty("enabled").GetBoolean();
                        string name = root.GetProperty("name").GetString() ?? $"ScriptureShow - Display {id}";
                        int fps = root.TryGetProperty("fps", out var f) ? f.GetInt32() : 30;
                        if (enabled)
                        {
                            if (!Senders.TryGetValue(id, out var slot))
                            {
                                Senders[id] = new SenderSlot(_rt!, id, name, fps);
                            }
                            else slot.Fps = fps;
                        }
                        else if (Senders.TryRemove(id, out var old)) old.Dispose();
                        break;
                    }
                    case "setReceiver":
                    {
                        string id = root.GetProperty("id").GetString() ?? "default";
                        string sourceName = root.GetProperty("sourceName").GetString() ?? "";
                        string bw = root.TryGetProperty("bandwidth", out var b) ? b.GetString() ?? "highest" : "highest";
                        bool wantAudio = root.TryGetProperty("wantAudio", out var wa) && wa.GetBoolean();
                        if (Receivers.TryRemove(id, out var old)) old.Dispose();
                        if (!string.IsNullOrWhiteSpace(sourceName))
                        {
                            SourceUrls.TryGetValue(sourceName, out var urlAddr);
                            Receivers[id] = new ReceiverSlot(_rt!, id, sourceName, urlAddr, bw, wantAudio, Emit);
                        }
                        break;
                    }
                    case "stopReceiver":
                    {
                        string id = root.GetProperty("id").GetString() ?? "default";
                        if (Receivers.TryRemove(id, out var old)) old.Dispose();
                        break;
                    }
                    case "refreshSources":
                        PublishSources(ct);
                        break;
                    case "quit":
                        ShutdownCts.Cancel();
                        break;
                }
            }
            catch (Exception ex)
            {
                Emit(new { type = "error", message = ex.Message });
            }
        }

        // Wait for ALL background tasks BEFORE freeing native NDI handles (eliminates AccessViolationException!)
        ShutdownCts.Cancel();
        try
        {
            await Task.WhenAll(pipeTask, pollTask, heartbeatTask).WaitAsync(TimeSpan.FromSeconds(2));
        }
        catch { }

        foreach (var r in Receivers.Values) r.Dispose();
        Receivers.Clear();
        foreach (var s in Senders.Values) s.Dispose();
        Senders.Clear();
        lock (FinderLock)
        {
            if (_finder != IntPtr.Zero)
            {
                _rt.FindDestroy(_finder);
                _finder = IntPtr.Zero;
            }
        }
        _rt.Destroy();
        ShutdownCts.Dispose();
        return 0;
    }

    private static async Task RunSenderHeartbeats(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                foreach (var kv in Senders) kv.Value.Heartbeat();
                await Task.Delay(50, ct);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch { }
        }
    }

    private static void PublishSources(CancellationToken ct)
    {
        if (ct.IsCancellationRequested || _rt is null) return;
        List<string> list;
        lock (FinderLock)
        {
            if (ct.IsCancellationRequested || _finder == IntPtr.Zero) return;
            _rt.FindWait(_finder, 250);
            if (ct.IsCancellationRequested) return;
            var ptr = _rt.FindGetSources(_finder, out uint count);
            list = new List<string>((int)count);
            int structSize = Marshal.SizeOf<NdiSource>();
            for (int i = 0; i < count; i++)
            {
                var src = Marshal.PtrToStructure<NdiSource>(ptr + i * structSize);
                var name = Marshal.PtrToStringUTF8(src.NdiName);
                var url = Marshal.PtrToStringUTF8(src.UrlAddress);
                if (!string.IsNullOrEmpty(name))
                {
                    list.Add(name);
                    if (!string.IsNullOrEmpty(url)) SourceUrls[name] = url;
                }
            }
        }
        Emit(new { type = "sources", sources = list });
    }

    private static async Task PollSourcesAndTally(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try
            {
                PublishSources(ct);
                if (ct.IsCancellationRequested) break;
                foreach (var kv in Senders)
                {
                    var t = kv.Value.GetTally();
                    Emit(new
                    {
                        type = "tally",
                        displayId = kv.Key,
                        onProgram = t.OnProgram,
                        onPreview = t.OnPreview,
                        framesSent = kv.Value.FramesSent,
                        actualFps = kv.Value.ActualFps
                    });
                }
                await Task.Delay(2000, ct);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch { }
        }
    }

    private static NamedPipeServerStream CreatePipeServer(string pipeName)
    {
        // PipeDirection.InOut prevents Node.js net.createConnection from receiving instant server->client EOF/close!
        // Size input buffer to hold a full 1440p BGRA frame cleanly without unnecessary split buffering.
        return new NamedPipeServerStream(
            pipeName,
            PipeDirection.InOut,
            1,
            PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous,
            2560 * 1440 * 4,
            1024);
    }

    private static async Task RunPipeServer(string pipeName, ManualResetEventSlim pipeReady, CancellationToken ct)
    {
        var header = new byte[16];
        var frameBuf = new byte[1920 * 1080 * 4];
        bool signaled = false;

        while (!ct.IsCancellationRequested)
        {
            NamedPipeServerStream? pipe = null;
            try
            {
                pipe = CreatePipeServer(pipeName);
                if (!signaled)
                {
                    signaled = true;
                    pipeReady.Set();
                }
                await pipe.WaitForConnectionAsync(ct);
                while (!ct.IsCancellationRequested && pipe.IsConnected)
                {
                    if (!await ReadExactAsync(pipe, header, 16, ct)) break;
                    int dispId = header[0];
                    byte flags = header[1];
                    bool alpha = (flags & 1) != 0;
                    bool premultiplied = (flags & 2) != 0;
                    int fpsN = BitConverter.ToUInt16(header, 2);
                    int w = BitConverter.ToUInt16(header, 4);
                    int h = BitConverter.ToUInt16(header, 6);
                    int fpsD = BitConverter.ToUInt16(header, 8);
                    int byteLen = BitConverter.ToInt32(header, 12);
                    if (byteLen <= 0 || byteLen > 3840 * 2160 * 4) break;
                    if (frameBuf.Length < byteLen) frameBuf = new byte[byteLen];
                    if (!await ReadExactAsync(pipe, frameBuf, byteLen, ct)) break;
                    if (Senders.TryGetValue(dispId, out var slot))
                    {
                        slot.SendBgra(w, h, Math.Max(1, fpsN), Math.Max(1, fpsD), alpha, premultiplied, frameBuf, byteLen);
                    }
                }
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch { }
            finally
            {
                if (!signaled)
                {
                    signaled = true;
                    pipeReady.Set();
                }
                pipe?.Dispose();
            }
        }
    }

    private static async Task<bool> ReadExactAsync(Stream s, byte[] buf, int count, CancellationToken ct)
    {
        int read = 0;
        while (read < count)
        {
            int n = await s.ReadAsync(buf.AsMemory(read, count - read), ct);
            if (n <= 0) return false;
            read += n;
        }
        return true;
    }
}
