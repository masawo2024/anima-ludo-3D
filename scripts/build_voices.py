"""
Generates cute mascot-style Japanese counting voice clips (いち, に, さん, し, ご, ろく)
using Windows Japanese TTS (Sayaka/Ayumi/Haruka) followed by:
  1. Precision silence trimming (zero leading lag!)
  2. Natural pitch+formant upshift via cubic resampling (shrinks vocal tract -> genuine cute tiny mascot voice!)
  3. Gentle brightening & soft fade-in/out + normalization
Outputs lightweight 22.05kHz mono 16-bit WAVs to public/voices/count_1.wav .. count_6.wav.
"""

import math
import os
import struct
import subprocess
import tempfile
import wave

PROJECT_DIR = r"e:\AntiGravity\Ludo-app"
OUT_DIR = os.path.join(PROJECT_DIR, "public", "voices")
os.makedirs(OUT_DIR, exist_ok=True)

# Use natural Japanese phrasing with gentle exclamation feel
# (Slightly slower TTS rate=-3, then resampled x1.36 -> crisp natural speed + cute +5.3 semitone mascot vocal tract!)
COUNTS = [
    (1, "いちっ"),
    (2, "にっ"),
    (3, "さんっ"),
    (4, "しっ"),
    (5, "ごっ"),
    (6, "ろくっ"),
]


def synthesize_raw_wav(text: str, out_wav: str):
    ps = rf"""
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$preferred = @('Microsoft Sayaka', 'Microsoft Ayumi', 'Microsoft Haruka', 'Microsoft Haruka Desktop')
$installed = $s.GetInstalledVoices() | ForEach-Object {{ $_.VoiceInfo.Name }}
foreach ($p in $preferred) {{
  if ($installed -contains $p) {{
    $s.SelectVoice($p)
    Write-Output "Selected voice: $p"
    break
  }}
}}
$s.Rate = -1
$s.Volume = 100
$s.SetOutputToWaveFile('{out_wav}')
$s.Speak('{text}')
$s.Dispose()
"""
    res = subprocess.run(
        ["pwsh", "-NoProfile", "-Command", ps],
        capture_output=True,
        text=True,
        check=True,
    )
    return res.stdout.strip()


def read_wav_mono(path: str):
    with wave.open(path, "rb") as wf:
        sr = wf.getframerate()
        nch = wf.getnchannels()
        sw = wf.getsampwidth()
        raw = wf.readframes(wf.getnframes())
    if sw != 2:
        raise ValueError(f"Expected 16-bit WAV, got {sw * 8}-bit")
    total = len(raw) // 2
    samples = struct.unpack(f"<{total}h", raw)
    if nch == 1:
        floats = [s / 32768.0 for s in samples]
    else:
        floats = [
            sum(samples[i + c] for c in range(nch)) / (nch * 32768.0)
            for i in range(0, total, nch)
        ]
    return sr, floats


def trim_silence(samples, sr, thresh=0.015, pad_start_ms=4, pad_end_ms=28):
    peak = max((abs(x) for x in samples), default=0.0)
    if peak < 1e-5:
        return samples
    cut = peak * thresh
    start = 0
    for i, x in enumerate(samples):
        if abs(x) >= cut:
            start = i
            break
    end = len(samples) - 1
    for i in range(len(samples) - 1, -1, -1):
        if abs(samples[i]) >= cut:
            end = i
            break
    start = max(0, start - int(sr * pad_start_ms / 1000.0))
    end = min(len(samples), end + int(sr * pad_end_ms / 1000.0))
    return samples[start:end]


def resample_cute_pitch(samples, src_sr, pitch_factor=1.36, dst_sr=22050):
    """
    Simultaneously upshift pitch & vocal-tract formants by `pitch_factor` using Catmull-Rom cubic interpolation,
    turning an adult female voice into a genuine tiny, adorable mascot character voice!
    """
    step = (src_sr / dst_sr) * pitch_factor
    n = len(samples)
    out_len = max(1, int((n - 1) / step))
    out = []
    for i in range(out_len):
        pos = i * step
        idx = int(pos)
        frac = pos - idx
        p0 = samples[max(0, idx - 1)]
        p1 = samples[min(n - 1, idx)]
        p2 = samples[min(n - 1, idx + 1)]
        p3 = samples[min(n - 1, idx + 2)]
        # Catmull-Rom spline interpolation for crystal-clear high frequencies
        val = 0.5 * (
            (2 * p1)
            + (-p0 + p2) * frac
            + (2 * p0 - 5 * p1 + 4 * p2 - p3) * (frac * frac)
            + (-p0 + 3 * p1 - 3 * p2 + p3) * (frac * frac * frac)
        )
        out.append(val)
    return out


def bright_polish_and_normalize(samples, sr):
    # Subtle high-shelf presence boost (+25% first-order difference mix) for sparkling cuteness
    polished = []
    prev = 0.0
    for x in samples:
        y = x + 0.16 * (x - prev)
        prev = x
        polished.append(y)

    # Smooth fade-in (5ms) & fade-out (22ms) to prevent any click
    fi = min(len(polished), int(sr * 0.005))
    fo = min(len(polished), int(sr * 0.022))
    for i in range(fi):
        polished[i] *= i / max(1, fi)
    for i in range(fo):
        polished[len(polished) - 1 - i] *= i / max(1, fo)

    # Peak normalize to 0.92
    peak = max((abs(x) for x in polished), default=1.0)
    scale = 0.92 / max(peak, 1e-5)
    return [max(-0.99, min(0.99, x * scale)) for x in polished]


def write_wav_mono(path: str, sr: int, samples):
    ints = [int(max(-32767, min(32767, round(x * 32767)))) for x in samples]
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(struct.pack(f"<{len(ints)}h", *ints))


def main():
    with tempfile.TemporaryDirectory() as tmp:
        for num, text in COUNTS:
            raw_path = os.path.join(tmp, f"raw_{num}.wav")
            info = synthesize_raw_wav(text, raw_path)
            sr, data = read_wav_mono(raw_path)
            trimmed = trim_silence(data, sr)
            # Extra-cute bright mascot pitch (+7 to +8.5 semitones) rising cheerfully 1 -> 6!
            pitch = 1.50 + (num - 1) * 0.028
            cute = resample_cute_pitch(trimmed, sr, pitch_factor=pitch, dst_sr=22050)
            final = bright_polish_and_normalize(cute, 22050)
            out_path = os.path.join(OUT_DIR, f"count_{num}.wav")
            write_wav_mono(out_path, 22050, final)
            dur_ms = len(final) * 1000.0 / 22050.0
            print(f"count_{num}.wav ({text}) -> {dur_ms:.0f}ms, pitch={pitch:.3f} [{info}]")


if __name__ == "__main__":
    main()
