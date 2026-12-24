// The AudioWorklet processor that plays one `host audio` output. The runner sends it the output's samples, at the
// declared sample rate, through a port of their own ({ from }), so that nothing that the page is busy with holds the sound
// up. stretch.ts keeps the sound whole whatever the machine's speed; this plays what it gives, without its steady part (steady.ts), at the
// audio context's rate, interpolating linearly between samples when the two rates differ.

import { Steady } from './steady.ts';
import { Stretch } from './stretch.ts';

declare const sampleRate: number;
declare function registerProcessor(name: string, processor: unknown): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}

class Speaker extends AudioWorkletProcessor {
  private readonly step: number; // source samples per context sample
  private readonly stretch: Stretch;
  private piece: Float32Array[]; // the piece being played, and the last sample of the one before it at its start
  private readonly steady: Steady[]; // of each channel
  private at = 1; // the place in `piece`, of which the whole part is a sample

  constructor(options: { processorOptions: { rate: number; channels: number } }) {
    super(options);
    const { rate, channels } = options.processorOptions;
    this.step = rate / sampleRate;
    this.stretch = new Stretch(rate, channels);
    this.piece = Array.from({ length: channels }, () => new Float32Array(this.stretch.piece + 1));
    this.steady = this.piece.map(() => new Steady(sampleRate));
    this.at = this.stretch.piece;
    this.port.onmessage = (e: MessageEvent<{ from: MessagePort }>) => {
      e.data.from.onmessage = (m: MessageEvent<Float32Array[]>) => this.stretch.push(m.data);
    };
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0];
    const { piece } = this.stretch;
    for (let i = 0; i < out[0].length; i++) {
      if (this.at >= piece) {
        this.at -= piece;
        for (const p of this.piece) p[0] = p[piece];
        this.stretch.next(this.piece.map((p) => p.subarray(1)));
      }
      const a = Math.floor(this.at);
      const part = this.at - a;
      for (let c = 0; c < out.length; c++) {
        const p = this.piece[Math.min(c, this.piece.length - 1)];
        out[c][i] = this.steady[c].without(p[a] + (p[a + 1] - p[a]) * part);
      }
      this.at += this.step;
    }
    return true;
  }
}

registerProcessor('ugm-speaker', Speaker);
