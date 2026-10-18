/**
 * Terrarium bytes store elevation as (R * 256 + G + B / 256) - 32768.
 * Values below sea level are the ocean floor. Flatten those pixels to 0 m
 * so the East Sea does not rise into a hillshade swirl. Land, including
 * the island groups, keeps its height.
 */
export function flattenTerrariumSea(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const raw = pixels[i] * 256 + pixels[i + 1] + pixels[i + 2] / 256;
    if (raw < 32768) {
      pixels[i] = 128;
      pixels[i + 1] = 0;
      pixels[i + 2] = 0;
      pixels[i + 3] = 255;
    }
  }
}
