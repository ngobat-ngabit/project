import { describe, expect, it } from 'vitest'
import { Box3, PerspectiveCamera, Vector3 } from 'three'
import { projectModelBounds, projectWorldPoint } from './projection'

function makeCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(40, 1, 0.1, 100)
  camera.position.set(0, 0, 5)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  return camera
}

const viewport = { width: 100, height: 100 }
const viewPosition = new Vector3()
const projectedPosition = new Vector3()

describe('projectWorldPoint', () => {
  it('projects a point in front of the camera to the viewport center', () => {
    const result = projectWorldPoint(
      new Vector3(0, 0, 0),
      makeCamera(),
      viewport,
      viewPosition,
      projectedPosition,
    )

    expect(result.visible).toBe(true)
    expect(result.behindCamera).toBe(false)
    expect(result.offscreen).toBe(false)
    expect(result.x).toBeCloseTo(50)
    expect(result.y).toBeCloseTo(50)
  })

  it('hides points behind the camera', () => {
    const result = projectWorldPoint(
      new Vector3(0, 0, 10),
      makeCamera(),
      viewport,
      viewPosition,
      projectedPosition,
    )

    expect(result.visible).toBe(false)
    expect(result.behindCamera).toBe(true)
    expect(result.offscreen).toBe(true)
  })

  it('hides points outside the viewport', () => {
    const result = projectWorldPoint(
      new Vector3(10, 0, 0),
      makeCamera(),
      viewport,
      viewPosition,
      projectedPosition,
    )

    expect(result.visible).toBe(false)
    expect(result.behindCamera).toBe(false)
    expect(result.offscreen).toBe(true)
    expect(result.x).toBeGreaterThan(viewport.width)
  })
})

describe('projectModelBounds', () => {
  it('returns a clipped screen rectangle for a visible model', () => {
    const result = projectModelBounds(
      new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1)),
      makeCamera(),
      viewport,
      new Vector3(),
    )

    expect(result.width).toBeGreaterThan(0)
    expect(result.height).toBeGreaterThan(0)
    expect(result.x).toBeGreaterThanOrEqual(0)
    expect(result.y).toBeGreaterThanOrEqual(0)
    expect(result.x + result.width).toBeLessThanOrEqual(viewport.width)
    expect(result.y + result.height).toBeLessThanOrEqual(viewport.height)
  })

  it('falls back to the viewport when every corner is behind the camera', () => {
    const result = projectModelBounds(
      new Box3(new Vector3(-1, -1, 10), new Vector3(1, 1, 12)),
      makeCamera(),
      viewport,
      new Vector3(),
    )

    expect(result).toEqual({ x: 0, y: 0, width: 100, height: 100 })
  })
})
