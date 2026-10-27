import { MathUtils, type PerspectiveCamera, type Vector3 } from 'three'

const FIT_MARGIN = 1.15
const MIN_DIMENSION = 0.0001

/**
 * Distance from the orbit target that keeps the model's bounding sphere inside
 * both the vertical and horizontal fields of view.
 */
export function getFitDistance(camera: PerspectiveCamera, radius: number): number {
  const verticalFov = MathUtils.degToRad(camera.fov)
  const aspect = Math.max(camera.aspect, MIN_DIMENSION)
  const horizontalFov = 2 * Math.atan(Math.tan(verticalFov / 2) * aspect)
  const limitingFov = Math.min(verticalFov, horizontalFov)
  const denominator = Math.max(Math.sin(limitingFov / 2), MIN_DIMENSION)

  return (radius / denominator) * FIT_MARGIN
}

/** Place the camera along a normalized direction and look at the target. */
export function placeCamera(
  camera: PerspectiveCamera,
  target: Vector3,
  direction: Vector3,
  distance: number,
): void {
  camera.position.copy(direction).multiplyScalar(distance).add(target)
  camera.lookAt(target)
  camera.updateMatrixWorld()
}
