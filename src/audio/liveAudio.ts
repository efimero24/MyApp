/**
 * Real-time dual-rate Web Audio engine for Gemini Live API.
 * - Input: 16 kHz mono 16-bit PCM capture + AnalyserNode
 * - Output: 24 kHz mono 16-bit PCM gapless playback + AnalyserNode
 */

export interface AudioBands {
  level: number;
  low: number;
  mid: number;
  high: number;
}

export interface SpeechViseme {
  jawOpen: number;    // 0..1 overall mouth opening (F1 + amplitude envelope)
  mouthWide: number;  // -1..1 lip rounding ("o"/"u" negative) vs spread ("e"/"i" positive)
  lipRound: number;   // 0..1 upper lip pucker/lift on rounded vowels
  sibilance: number;  // 0..1 crisp consonant/fricative closure ("s","t","f")
}

export interface AudioTelemetry {
  input: AudioBands;
  output: AudioBands;
  viseme: SpeechViseme;
  isOutputPlaying: boolean;
}

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const FFT_SIZE = 512;

function floatToInt16Base64(samples: Float32Array): string {
  const len = samples.length;
  const pcm = new Int16Array(len);
  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = input[idx] ?? 0;
    const b = input[Math.min(idx + 1, input.length - 1)] ?? a;
    out[i] = a + (b - a) * frac;
  }
  return out;
}

function base64ToFloat32Pcm(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLength = binary.length;
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleCount = Math.floor(byteLength / 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export class LiveAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private inputAnalyser: AnalyserNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private inputMuteGain: GainNode | null = null;

  private outputGain: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;

  // Pre-allocated analysis buffers for zero-GC render-loop polling
  private readonly inBins = new Uint8Array(FFT_SIZE / 2);
  private readonly outBins = new Uint8Array(FFT_SIZE / 2);
  private readonly outTime = new Uint8Array(FFT_SIZE);
  private readonly telemetry: AudioTelemetry = {
    input: { level: 0, low: 0, mid: 0, high: 0 },
    output: { level: 0, low: 0, mid: 0, high: 0 },
    viseme: { jawOpen: 0, mouthWide: 0, lipRound: 0, sibilance: 0 },
    isOutputPlaying: false,
  };

  private isCapturing = false;
  private onPcmChunk: ((base64: string) => void) | null = null;
  private onOutputStateChange: ((playing: boolean) => void) | null = null;
  private lastOutputPlaying = false;

  public async startCapture(
    onPcmChunk: (base64: string) => void,
    onOutputStateChange?: (playing: boolean) => void,
  ): Promise<void> {
    this.onPcmChunk = onPcmChunk;
    this.onOutputStateChange = onOutputStateChange ?? null;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Microphone access is not supported in this browser.");
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    // Output context at 24 kHz for Gemini Live spoken responses
    if (!this.outputCtx) {
      this.outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
      this.outputGain = this.outputCtx.createGain();
      this.outputGain.gain.value = 1.0;
      this.outputAnalyser = this.outputCtx.createAnalyser();
      this.outputAnalyser.fftSize = FFT_SIZE;
      this.outputAnalyser.smoothingTimeConstant = 0.72;
      this.outputGain.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.outputCtx.destination);
    }
    if (this.outputCtx.state === "suspended") {
      await this.outputCtx.resume();
    }

    // Input context at 16 kHz for microphone capture
    if (!this.inputCtx) {
      this.inputCtx = new AudioCtx({ sampleRate: INPUT_SAMPLE_RATE });
    }
    if (this.inputCtx.state === "suspended") {
      await this.inputCtx.resume();
    }

    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.inputSource = this.inputCtx.createMediaStreamSource(this.mediaStream);
    this.inputAnalyser = this.inputCtx.createAnalyser();
    this.inputAnalyser.fftSize = FFT_SIZE;
    this.inputAnalyser.smoothingTimeConstant = 0.74;

    this.processorNode = this.inputCtx.createScriptProcessor(4096, 1, 1);
    this.inputMuteGain = this.inputCtx.createGain();
    this.inputMuteGain.gain.value = 0;

    this.inputSource.connect(this.inputAnalyser);
    this.inputAnalyser.connect(this.processorNode);
    this.processorNode.connect(this.inputMuteGain);
    this.inputMuteGain.connect(this.inputCtx.destination);

    this.isCapturing = true;
    const actualRate = this.inputCtx.sampleRate;

    this.processorNode.onaudioprocess = (event) => {
      if (!this.isCapturing || !this.onPcmChunk) return;
      const channelData = event.inputBuffer.getChannelData(0);
      const resampled = resampleLinear(channelData, actualRate, INPUT_SAMPLE_RATE);
      const base64 = floatToInt16Base64(resampled);
      this.onPcmChunk(base64);
    };
  }

  public enqueueOutputPcm(base64: string): void {
    const ctx = this.outputCtx;
    const gain = this.outputGain;
    if (!ctx || !gain) return;

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const pcm = base64ToFloat32Pcm(base64);
    if (pcm.length === 0) return;

    const buffer = ctx.createBuffer(1, pcm.length, OUTPUT_SAMPLE_RATE);
    buffer.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);

    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.02) {
      this.nextStartTime = now + 0.035;
    }

    const startAt = this.nextStartTime;
    this.nextStartTime += buffer.duration;

    this.activeSources.add(source);
    if (!this.lastOutputPlaying) {
      this.lastOutputPlaying = true;
      this.onOutputStateChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && this.lastOutputPlaying) {
        this.lastOutputPlaying = false;
        this.onOutputStateChange?.(false);
      }
    };

    source.start(startAt);
  }

  public interruptOutput(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    if (this.lastOutputPlaying) {
      this.lastOutputPlaying = false;
      this.onOutputStateChange?.(false);
    }
  }

  public sampleTelemetry(): AudioTelemetry {
    const outActive = this.activeSources.size > 0;
    this.fillBands(this.inputAnalyser, this.inBins, this.telemetry.input, this.isCapturing);
    this.fillBands(this.outputAnalyser, this.outBins, this.telemetry.output, outActive);
    this.fillViseme(this.outputAnalyser, this.outBins, this.outTime, this.telemetry.viseme, outActive);
    this.telemetry.isOutputPlaying = outActive;
    return this.telemetry;
  }

  private fillViseme(
    analyser: AnalyserNode | null,
    bins: Uint8Array<ArrayBuffer>,
    timeBuf: Uint8Array<ArrayBuffer>,
    target: SpeechViseme,
    active: boolean,
  ): void {
    if (!analyser || !active) {
      target.jawOpen = 0;
      target.mouthWide = 0;
      target.lipRound = 0;
      target.sibilance = 0;
      return;
    }

    // 24 kHz / 512 FFT => ~46.875 Hz per bin
    analyser.getByteTimeDomainData(timeBuf);
    let sumSq = 0;
    for (let i = 0; i < timeBuf.length; i++) {
      const v = (timeBuf[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / timeBuf.length);

    // Pitch fundamental (140-330 Hz)
    const f0 = this.bandAverage(bins, 3, 8);
    // F1 vowel openness (330-940 Hz: "a", "o", "e")
    const f1 = this.bandAverage(bins, 8, 21);
    // F2 front/spread vowels (940-2250 Hz: "i", "e")
    const f2 = this.bandAverage(bins, 21, 49);
    // Sibilants & consonants (2250-5600 Hz: "s", "t", "c", "f")
    const sib = this.bandAverage(bins, 49, 120);

    // Gate quiet breath / pauses cleanly so mouth closes naturally between words
    const speechGate = Math.max(0, Math.min(1, (rms - 0.014) / 0.14));
    const voicedDrive = Math.min(1, f1 * 1.15 + f0 * 0.45 + speechGate * 0.65);

    // Crisp sibilants slightly pinch jaw closed for natural consonant articulation
    const consonantPinch = Math.max(0, sib - f1 * 0.72) * 0.85;
    const rawOpen = Math.max(0, Math.min(1, (voicedDrive - consonantPinch) * speechGate * 1.45));
    // Non-linear curve makes syllables articulate distinctly (closed pauses, clear vowels)
    target.jawOpen = Math.pow(rawOpen, 0.82);

    // Spread ("e"/"i") when F2 dominates F1; rounded ("o"/"u") when F1/F0 dominate F2
    const balance = (f2 - f1 * 0.78) * 2.2;
    target.mouthWide = Math.max(-1, Math.min(1, balance * speechGate));
    target.lipRound = Math.max(0, Math.min(1, (f0 * 0.65 + f1 * 0.55 - f2 * 0.85) * 1.8 * speechGate));
    target.sibilance = Math.max(0, Math.min(1, sib * 1.6 * speechGate));
  }

  private bandAverage(bins: Uint8Array<ArrayBuffer>, start: number, end: number): number {
    const safeEnd = Math.min(end, bins.length);
    if (safeEnd <= start) return 0;
    let sum = 0;
    for (let i = start; i < safeEnd; i++) sum += bins[i];
    return sum / ((safeEnd - start) * 255);
  }

  private fillBands(
    analyser: AnalyserNode | null,
    bins: Uint8Array<ArrayBuffer>,
    target: AudioBands,
    active: boolean,
  ): void {
    if (!analyser || !active) {
      target.level = 0;
      target.low = 0;
      target.mid = 0;
      target.high = 0;
      return;
    }

    analyser.getByteFrequencyData(bins);
    const low = this.bandAverage(bins, 1, 16);
    const mid = this.bandAverage(bins, 16, 72);
    const high = this.bandAverage(bins, 72, 160);

    // Subtle soft noise-floor gating so ambient hiss doesn't jitter the orb
    target.low = Math.max(0, (low - 0.04) / 0.96);
    target.mid = Math.max(0, (mid - 0.03) / 0.97);
    target.high = Math.max(0, (high - 0.02) / 0.98);
    target.level = Math.min(1, target.low * 0.42 + target.mid * 0.44 + target.high * 0.14);
  }

  public stop(): void {
    this.isCapturing = false;
    this.onPcmChunk = null;
    this.interruptOutput();

    if (this.processorNode) {
      this.processorNode.onaudioprocess = null;
      try {
        this.processorNode.disconnect();
      } catch {
        // ignore
      }
      this.processorNode = null;
    }
    if (this.inputSource) {
      try {
        this.inputSource.disconnect();
      } catch {
        // ignore
      }
      this.inputSource = null;
    }
    if (this.inputAnalyser) {
      try {
        this.inputAnalyser.disconnect();
      } catch {
        // ignore
      }
      this.inputAnalyser = null;
    }
    if (this.inputMuteGain) {
      try {
        this.inputMuteGain.disconnect();
      } catch {
        // ignore
      }
      this.inputMuteGain = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
  }

  public dispose(): void {
    this.stop();
    if (this.inputCtx) {
      this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
    this.outputGain = null;
    this.outputAnalyser = null;
  }
}
