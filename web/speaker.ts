// The AudioWorklet processor that plays one `host audio` output. It receives the output's samples at the declared
// sample rate and plays them at the audio context's rate, interpolating linearly between samples when the two
// rates differ. When it has no samples it plays silence; when samples pile up past MAX_SECONDS it drops the
// oldest down to KEEP_SECONDS, so that sound stays close to the picture.

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}

const MAX_SECONDS = 0.25;
const KEEP_SECONDS = 0.08;

class Speaker extends AudioWorkletProcessor {
  private readonly step: number; // source samples per context sample
  private readonly capacity: number;
  private readonly keep: number;
  private readonly buffers: Float32Array[];
  private start = 0; // index of the oldest buffered sample
  private count = 0; // buffered samples
  private pos = 0; // fraction of the way from the oldest sample to the next one

  constructor(options: { processorOptions: { rate: number; channels: number } }) {
    super(options);
    const { rate, channels } = options.processorOptions;
    this.step = rate / sampleRate;
    this.capacity = Math.ceil(rate * MAX_SECONDS) + 2;
    this.keep = Math.ceil(rate * KEEP_SECONDS);
    this.buffers = Array.from({ length: channels }, () => new Float32Array(this.capacity));
    this.port.onmessage = (e: MessageEvent<Float32Array[]>) => this.push(e.data);
  }

  private push(channels: Float32Array[]): void {
    const n = channels[0].length;
    for (let i = 0; i < n; i++) {
      if (this.count === this.capacity) {
        const drop = this.count - this.keep;
        this.start = (this.start + drop) % this.capacity;
        this.count -= drop;
      }
      const at = (this.start + this.count) % this.capacity;
      for (let c = 0; c < this.buffers.length; c++) this.buffers[c][at] = channels[c][i];
      this.count++;
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const frames = out[0].length;
    for (let i = 0; i < frames; i++) {
      if (this.count < 2) {
        for (const ch of out) ch[i] = 0;
        continue;
      }
      const a = this.start;
      const b = (this.start + 1) % this.capacity;
      for (let c = 0; c < out.length; c++) {
        const buf = this.buffers[Math.min(c, this.buffers.length - 1)];
        out[c][i] = buf[a] + (buf[b] - buf[a]) * this.pos;
      }
      this.pos += this.step;
      while (this.pos >= 1 && this.count >= 2) {
        this.pos -= 1;
        this.start = (this.start + 1) % this.capacity;
        this.count--;
      }
    }
    return true;
  }
}

registerProcessor('ugm-speaker', Speaker);

export {};
