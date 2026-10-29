import { describe, expect, it } from 'vitest'
import {
  layoutCards,
  layoutHasLineCrossings,
  layoutHasOverlaps,
  nearestEdgePoint,
  segmentIntersectsRect,
  type CardLayoutResult,
} from './cardLayout'

const VIEWPORT = { width: 1280, height: 800 }
const MODEL_BOUNDS = { x: 390, y: 230, width: 500, height: 340 }

function makeCard(
  id: string,
  anchor: { x: number; y: number },
  width = 286,
  height = 194,
) {
  return { id, anchor, width, height }
}

function makeResult(
  overrides: Partial<CardLayoutResult> & Pick<CardLayoutResult, 'id' | 'anchor' | 'lineEnd'>,
): CardLayoutResult {
  return {
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    side: 'left',
    valid: true,
    ...overrides,
  }
}

describe('nearestEdgePoint', () => {
  const rect = { x: 100, y: 100, width: 200, height: 100 }

  it('selects the closest edge midpoint', () => {
    expect(nearestEdgePoint(rect, { x: 10, y: 150 })).toEqual({ x: 100, y: 150 })
    expect(nearestEdgePoint(rect, { x: 400, y: 150 })).toEqual({ x: 300, y: 150 })
    expect(nearestEdgePoint(rect, { x: 200, y: 20 })).toEqual({ x: 200, y: 100 })
  })

  it('chooses an edge point that avoids another card', () => {
    const obstacle = { x: 40, y: 140, width: 40, height: 20 }
    const endpoint = nearestEdgePoint(rect, { x: 10, y: 150 }, [obstacle])

    expect(segmentIntersectsRect({ x: 10, y: 150 }, endpoint, obstacle)).toBe(false)
  })
})

describe('segmentIntersectsRect', () => {
  it('detects a segment crossing a rectangle', () => {
    expect(
      segmentIntersectsRect(
        { x: 0, y: 50 },
        { x: 200, y: 50 },
        { x: 80, y: 20, width: 40, height: 60 },
      ),
    ).toBe(true)
  })

  it('rejects a segment outside a rectangle', () => {
    expect(
      segmentIntersectsRect(
        { x: 0, y: 10 },
        { x: 200, y: 10 },
        { x: 80, y: 20, width: 40, height: 60 },
      ),
    ).toBe(false)
  })
})

describe('layoutCards', () => {
  it('places four cards without overlaps or connector crossings', () => {
    const placements = layoutCards({
      cards: [
        makeCard('rotor', { x: 620, y: 260 }),
        makeCard('solar', { x: 660, y: 130 }),
        makeCard('leg', { x: 450, y: 620 }),
        makeCard('camera', { x: 810, y: 610 }),
      ],
      viewport: VIEWPORT,
      modelBounds: MODEL_BOUNDS,
    })

    expect(placements).toHaveLength(4)
    expect(layoutHasOverlaps(placements)).toBe(false)
    expect(layoutHasLineCrossings(placements)).toBe(false)
    expect(placements.every((placement) => placement.valid)).toBe(true)

    for (const placement of placements) {
      expect(placement.x).toBeGreaterThanOrEqual(0)
      expect(placement.y).toBeGreaterThanOrEqual(0)
      expect(placement.x + placement.width).toBeLessThanOrEqual(VIEWPORT.width)
      expect(placement.y + placement.height).toBeLessThanOrEqual(VIEWPORT.height)
    }
  })

  it('marks a layout invalid when the cards cannot fit', () => {
    const placements = layoutCards({
      cards: [
        makeCard('one', { x: 160, y: 120 }, 280, 180),
        makeCard('two', { x: 160, y: 120 }, 280, 180),
        makeCard('three', { x: 160, y: 120 }, 280, 180),
        makeCard('four', { x: 160, y: 120 }, 280, 180),
      ],
      viewport: { width: 320, height: 240 },
      modelBounds: { x: 40, y: 60, width: 240, height: 120 },
    })

    expect(placements).toHaveLength(4)
    expect(
      layoutHasOverlaps(placements) || placements.some((placement) => !placement.valid),
    ).toBe(true)
  })

  it('returns an empty array for an empty card list', () => {
    expect(
      layoutCards({
        cards: [],
        viewport: VIEWPORT,
        modelBounds: MODEL_BOUNDS,
      }),
    ).toEqual([])
  })
})

describe('layout validation helpers', () => {
  it('detects overlapping placements', () => {
    expect(
      layoutHasOverlaps([
        makeResult({
          id: 'a',
          anchor: { x: 0, y: 0 },
          lineEnd: { x: 10, y: 10 },
          x: 10,
          y: 10,
        }),
        makeResult({
          id: 'b',
          anchor: { x: 0, y: 0 },
          lineEnd: { x: 10, y: 10 },
          x: 50,
          y: 50,
        }),
      ]),
    ).toBe(true)
  })

  it('detects a connector crossing an unrelated card', () => {
    expect(
      layoutHasLineCrossings([
        makeResult({
          id: 'a',
          anchor: { x: 0, y: 150 },
          lineEnd: { x: 350, y: 150 },
        }),
        makeResult({
          id: 'b',
          anchor: { x: 0, y: 0 },
          lineEnd: { x: 0, y: 0 },
          x: 200,
          y: 100,
        }),
      ]),
    ).toBe(true)
  })
})
