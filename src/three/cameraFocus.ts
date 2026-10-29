import { MathUtils, Vector3 } from 'three'

const MIN_FOCUS_ELEVATION = MathUtils.degToRad(-22)
const MAX_FOCUS_ELEVATION = MathUtils.degToRad(55)
const FOCUS_DISTANCE_RATIO = 0.9
const MIN_ANCHOR_OFFSET = 0.000001

/**
 * Returns a camera direction that looks toward an anchor while keeping the
 * orbit target fixed. Elevation is clamped so a top-of-model anchor does not
 * push the camera straight overhead, and a lower anchor cannot swing the
 * camera far underneath the model.
 */
export function getFocusDirection(
  anchor: Vector3,
  target: Vector3,
  fallbackDirection: Vector3,
): Vector3 {
  const offset = anchor.clone().sub(target)
  const distance = offset.length()

  if (distance <= MIN_ANCHOR_OFFSET) {
    return fallbackDirection.clone()
  }

  const azimuth = Math.atan2(offset.x, offset.z)
  const elevation = MathUtils.clamp(
    Math.asin(offset.y / distance),
    MIN_FOCUS_ELEVATION,
    MAX_FOCUS_ELEVATION,
  )
  const cosElevation = Math.cos(elevation)

  return new Vector3(
    Math.sin(azimuth) * cosElevation,
    Math.sin(elevation),
    Math.cos(azimuth) * cosElevation,
  )
}

/**
 * Never zooms out during a focus transition. When the user is already closer
 * than the focus distance, that closer framing is preserved.
 */
export function getFocusDistance(
  currentDistance: number,
  fitDistance: number,
  minDistance: number,
): number {
  return Math.max(
    minDistance,
    Math.min(currentDistance, fitDistance * FOCUS_DISTANCE_RATIO),
  )
}
