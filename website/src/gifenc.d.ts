// the parts of gifenc in use, which ships no types
declare module "gifenc" {
  export type Palette = number[][];

  export function quantize(rgba: Uint8Array, maxColors: number): Palette;
  export function nearestColorIndex(palette: Palette, rgb: number[]): number;

  // `delay`: ms, written in 10 ms steps
  // `repeat`: -1 plays once, 0 loops
  // `dispose`: 1 keeps the frame under the next
  export function GIFEncoder(): {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: {
        palette?: Palette;
        delay?: number;
        repeat?: number;
        transparent?: boolean;
        transparentIndex?: number;
        dispose?: number;
      },
    ): void;
    finish(): void;
    bytes(): Uint8Array<ArrayBuffer>;
    // the bytes so far, without a copy
    bytesView(): Uint8Array;
  };
}
