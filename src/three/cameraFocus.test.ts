import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { getFocusDirection, getFocusDistance } from './cameraFocus'

const TARGET = new Vector3(0, 0, 0)
const FALLBACK = new Vector3(0, 0, 1)

describe('getFocusDirection', () => {
  it('uses the anchor azimuth for a side-mounted component', () => {
    const direction = getFocusDirection(new Vector3(1, 0, 0), TARGET, FALLBACK)

    expect(direction.x).toBeCloseTo(1, 5)
    expect(direction.y).toBeCloseTo(0, 5)
    expect(direction.z).toBeCloseTo(0, 5)
  })

  it('clamps a top anchor away from a straight-down view', () => {
    const direction = getFocusDirection(new Vector3(0, 1, 0), TARGET, FALLBACK)

    expect(direction.y).toBeLessThan(1)
    expect(direction.y).toBeGreaterThan(0.8)
    expect(Math.hypot(direction.x, direction.y, direction.z)).toBeCloseTo(1, 5)
  })

  it('clamps a lower anchor so the camera does not swing far underneath', () => {
    const direction = getFocusDirection(new Vector3(0, -1, 0), TARGET, FALLBACK)

    expect(direction.y).toBeLessThan(0)
    expect(direction.y).toBeGreaterThan(-0.5)
    expect(Math.hypot(direction.x, direction.y, direction.z)).toBeCloseTo(1, 5)
  })

  it('falls back to the current direction for an anchor at the orbit target', () => {
    const direction = getFocusDirection(new Vector3(0, 0, 0), TARGET, FALLBACK)

    expect(direction.toArray()).toEqual(FALLBACK.toArray())
  })
})

describe('getFocusDistance', () => {
  it('zooms in slightly when the camera is at the fit distance', () => {
    expect(getFocusDistance(10, 10, 2)).toBeCloseTo(9, 5)
  })

  it('keeps a closer user framing', () => {
    expect(getFocusDistance(4, 10, 2)).toBeCloseTo(4, 5)
  })

  it('never goes closer than the orbit minimum', () => {
    expect(getFocusDistance(1, 10, 2)).toBeCloseTo(2, 5)
  })
})
