/**
 * Same width cutoff as the province-pages layout (760px), plus short
 * landscape phones. The landscape clause also requires a coarse pointer so a
 * short desktop window stays on the desktop layout.
 */
export const PHONE_MEDIA =
  "(max-width: 760px), (max-height: 500px) and (orientation: landscape) and (pointer: coarse)";

/** Landscape phones collapse the dock and the sheet until they are tapped. */
export const LANDSCAPE_PHONE_MEDIA =
  "(max-height: 500px) and (orientation: landscape) and (pointer: coarse)";
