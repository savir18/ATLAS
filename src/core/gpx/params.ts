/** All GPX processing thresholds, in one place. Bump STATS_VERSION when any change. */
export const STATS_VERSION = 1;
export const PARAMS = {
  /** Points closer than this (metres) to the previous one are duplicates. */
  minStepM: 0.5,
  /** Implied speed above this (km/h) between points marks a GPS spike (when timestamps exist). */
  spikeKmh: 250,
  /** Without timestamps: a jump this far (m) that returns next point is a spike. */
  spikeJumpM: 2000,
  /** Elevation smoothing window (points). */
  smoothWindow: 5,
  /** Ascent/descent only count once elevation has moved this much (m) in one direction. */
  climbThresholdM: 4,
  /** Moving if speed between points is at least this (km/h). */
  movingKmh: 1.0,
  /** Douglas-Peucker tolerance for the display geometry (metres). */
  simplifyM: 8,
  /** Peak detection: horizontal radius (m) and vertical tolerance (m). */
  peakRadiusM: 100,
  peakVerticalM: 50,
};
