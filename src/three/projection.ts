import type { Box3, PerspectiveCamera, Vector3 } from 'three'
import type { ScreenPoint, ScreenRect } from '../layout/cardLayout'

export interface ProjectedPoint extends ScreenPoint {
  /** True only when the point is in front of the camera and inside the viewport. */
  visible: boolean
  behindCamera: boolean
  offscreen: boolean
}

/**
 * Project a world-space point into CSS pixels relative to the viewer stage.
 *
 * The caller owns the scratch vectors so a projection pass can reuse them. The
 * camera matrices must already be current; callers batch that update before
 * projecting all anchors.
 */
export function projectWorldPoint(
  worldPosition: Vector3,
  camera: PerspectiveCamera,
  viewport: { width: number; height: number },
  viewPosition: Vector3,
  projectedPosition: Vector3,
): ProjectedPoint {
  const width = Math.max(viewport.width, 1)
  const height = Math.max(viewport.height, 1)

  viewPosition.copy(worldPosition).applyMatrix4(camera.matrixWorldInverse)

  if (viewPosition.z >= -camera.near) {
    return {
      x: 0,
      y: 0,
      visible: false,
      behindCamera: true,
      offscreen: true,
    }
  }

  projectedPosition.copy(viewPosition).applyMatrix4(camera.projectionMatrix)

  const x = (projectedPosition.x * 0.5 + 0.5) * width
  const y = (-projectedPosition.y * 0.5 + 0.5) * height
  const offscreen = x < 0 || x > width || y < 0 || y > height

  return {
    x,
    y,
    visible: !offscreen,
    behindCamera: false,
    offscreen,
  }
}

/**
 * Project the visible corners of the model bounding box. Corners behind the
 * camera are ignored; if every corner is behind it, the viewport is returned as
 * a conservative model region.
 */
export function projectModelBounds(
  bounds: Box3,
  camera: PerspectiveCamera,
  viewport: { width: number; height: number },
  corner: Vector3,
): ScreenRect {
  const width = Math.max(viewport.width, 1)
  const height = Math.max(viewport.height, 1)
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let hasFrontCorner = false

  for (let index = 0; index < 8; index += 1) {
    corner.set(
      index & 1 ? bounds.max.x : bounds.min.x,
      index & 2 ? bounds.max.y : bounds.min.y,
      index & 4 ? bounds.max.z : bounds.min.z,
    )
    corner.applyMatrix4(camera.matrixWorldInverse)

    if (corner.z >= -camera.near) {
      continue
    }

    corner.applyMatrix4(camera.projectionMatrix)
    const x = (corner.x * 0.5 + 0.5) * width
    const y = (-corner.y * 0.5 + 0.5) * height

    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    hasFrontCorner = true
  }

  if (!hasFrontCorner) {
    return { x: 0, y: 0, width, height }
  }

  const left = Math.max(0, Math.min(minX, width))
  const top = Math.max(0, Math.min(minY, height))
  const right = Math.min(width, Math.max(maxX, 0))
  const bottom = Math.min(height, Math.max(maxY, 0))

  return {
    x: left,
    y: top,
    width: Math.max(right - left, 1),
    height: Math.max(bottom - top, 1),
  }
}
