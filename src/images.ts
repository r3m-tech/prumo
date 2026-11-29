import { readFileSync } from "node:fs";
import { imageSize } from "image-size";

/** [width, height] of an image file, or undefined when it can't be read. */
export function imageDims(file: string): [number, number] | undefined {
  try {
    const { width, height } = imageSize(readFileSync(file));
    return width && height ? [width, height] : undefined;
  } catch {
    return undefined;
  }
}
