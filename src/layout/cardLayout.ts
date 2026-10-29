export interface ScreenPoint {
  x: number
  y: number
}

export interface ScreenRect {
  x: number
  y: number
  width: number
  height: number
}

export interface CardLayoutItem {
  id: string
  anchor: ScreenPoint
  width: number
  height: number
}

export interface CardLayoutInput {
  cards: readonly CardLayoutItem[]
  viewport: { width: number; height: number }
  modelBounds: ScreenRect
}

export type CardSide = 'left' | 'right' | 'center'

export interface CardLayoutResult extends ScreenRect {
  id: string
  side: CardSide
  /** The anchor used for this placement, retained for connector-line checks. */
  anchor: ScreenPoint
  /** Preferred endpoint on the card edge, already checked against the other cards. */
  lineEnd: ScreenPoint
  /** False when the card or its connector had to overlap another card. */
  valid: boolean
}

const MARGIN = 24
const TOP_INSET = 132
const BOTTOM_INSET = 84
const CARD_GAP = 12
const MODEL_CLEARANCE = 12
const LINE_CLEARANCE = 3
const Y_GRID_STEP = 24
const EDGE_SAMPLES = 8

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function expandRect(rect: ScreenRect, amount: number): ScreenRect {
  return {
    x: rect.x - amount,
    y: rect.y - amount,
    width: rect.width + amount * 2,
    height: rect.height + amount * 2,
  }
}

function rectsOverlap(a: ScreenRect, b: ScreenRect): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0 &&
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0
  )
}

function overlapArea(a: ScreenRect, b: ScreenRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)

  return width > 0 && height > 0 ? width * height : 0
}

function pointInRect(point: ScreenPoint, rect: ScreenRect): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  )
}

function orientation(a: ScreenPoint, b: ScreenPoint, c: ScreenPoint): number {
  return (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y)
}

function pointOnSegment(a: ScreenPoint, b: ScreenPoint, point: ScreenPoint): boolean {
  return (
    point.x >= Math.min(a.x, b.x) &&
    point.x <= Math.max(a.x, b.x) &&
    point.y >= Math.min(a.y, b.y) &&
    point.y <= Math.max(a.y, b.y)
  )
}

function segmentsIntersect(
  a: ScreenPoint,
  b: ScreenPoint,
  c: ScreenPoint,
  d: ScreenPoint,
): boolean {
  const o1 = orientation(a, b, c)
  const o2 = orientation(a, b, d)
  const o3 = orientation(c, d, a)
  const o4 = orientation(c, d, b)

  if (o1 === 0 && pointOnSegment(a, b, c)) return true
  if (o2 === 0 && pointOnSegment(a, b, d)) return true
  if (o3 === 0 && pointOnSegment(c, d, a)) return true
  if (o4 === 0 && pointOnSegment(c, d, b)) return true

  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0)
}

export function segmentIntersectsRect(
  start: ScreenPoint,
  end: ScreenPoint,
  rect: ScreenRect,
): boolean {
  if (pointInRect(start, rect) || pointInRect(end, rect)) {
    return true
  }

  const topLeft = { x: rect.x, y: rect.y }
  const topRight = { x: rect.x + rect.width, y: rect.y }
  const bottomRight = { x: rect.x + rect.width, y: rect.y + rect.height }
  const bottomLeft = { x: rect.x, y: rect.y + rect.height }

  return (
    segmentsIntersect(start, end, topLeft, topRight) ||
    segmentsIntersect(start, end, topRight, bottomRight) ||
    segmentsIntersect(start, end, bottomRight, bottomLeft) ||
    segmentsIntersect(start, end, bottomLeft, topLeft)
  )
}

function perimeterPoints(rect: ScreenRect): ScreenPoint[] {
  const points: ScreenPoint[] = [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x, y: rect.y + rect.height },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height / 2 },
    { x: rect.x + rect.width, y: rect.y + rect.height / 2 },
    { x: rect.x + rect.width / 2, y: rect.y },
    { x: rect.x + rect.width / 2, y: rect.y + rect.height },
  ]

  for (let index = 1; index < EDGE_SAMPLES; index += 1) {
    const ratio = index / EDGE_SAMPLES
    points.push(
      { x: rect.x + rect.width * ratio, y: rect.y },
      { x: rect.x + rect.width * ratio, y: rect.y + rect.height },
      { x: rect.x, y: rect.y + rect.height * ratio },
      { x: rect.x + rect.width, y: rect.y + rect.height * ratio },
    )
  }

  return points
}

function crossesAnyRect(
  start: ScreenPoint,
  end: ScreenPoint,
  obstacles: readonly ScreenRect[],
): boolean {
  return obstacles.some((obstacle) =>
    segmentIntersectsRect(start, end, expandRect(obstacle, LINE_CLEARANCE)),
  )
}

/**
 * The midpoint or edge point closest to a point. When obstacles are supplied,
 * points whose connector would cross another card are preferred.
 */
export function nearestEdgePoint(
  rect: ScreenRect,
  point: ScreenPoint,
  obstacles: readonly ScreenRect[] = [],
): ScreenPoint {
  const candidates = perimeterPoints(rect)
  const clearCandidates =
    obstacles.length > 0
      ? candidates.filter((candidate) => !crossesAnyRect(point, candidate, obstacles))
      : candidates
  const pool = clearCandidates.length > 0 ? clearCandidates : candidates

  let nearest = pool[0]
  let nearestDistance = Number.POSITIVE_INFINITY

  for (const candidate of pool) {
    const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y)

    if (distance < nearestDistance) {
      nearest = candidate
      nearestDistance = distance
    }
  }

  return nearest
}

interface Candidate {
  rect: ScreenRect
  side: CardSide
  lineEnd: ScreenPoint
  overlapsCard: boolean
  lineValid: boolean
}

interface ScoreInput {
  candidate: Candidate
  item: CardLayoutItem
  placed: readonly CardLayoutResult[]
  modelBounds: ScreenRect
  viewport: { width: number; height: number }
}

function scoreCandidate({
  candidate,
  item,
  placed,
  modelBounds,
  viewport,
}: ScoreInput): number {
  const expandedModel = expandRect(modelBounds, MODEL_CLEARANCE)
  let score = overlapArea(candidate.rect, expandedModel) * 4

  const centerX = candidate.rect.x + candidate.rect.width / 2
  const centerY = candidate.rect.y + candidate.rect.height / 2
  score += Math.hypot(item.anchor.x - centerX, item.anchor.y - centerY) * 0.2

  if (candidate.side !== 'center') {
    const anchorOnLeft = item.anchor.x < viewport.width / 2
    const cardOnLeft = candidate.side === 'left'

    if (anchorOnLeft !== cardOnLeft) {
      score += 50
    }
  }

  for (const other of placed) {
    if (rectsOverlap(candidate.rect, expandRect(other, CARD_GAP / 2))) {
      score += 100000
    }

    if (segmentIntersectsRect(item.anchor, candidate.lineEnd, expandRect(other, LINE_CLEARANCE))) {
      score += 12000
    }
  }

  if (!candidate.lineValid) {
    score += 20000
  }

  return score
}

function uniqueYValues(values: readonly number[], min: number, max: number): number[] {
  return [...new Set(values.map((value) => Math.round(clamp(value, min, max))))]
}

export function layoutHasOverlaps(results: readonly CardLayoutResult[]): boolean {
  for (let first = 0; first < results.length; first += 1) {
    for (let second = first + 1; second < results.length; second += 1) {
      if (rectsOverlap(results[first], results[second])) {
        return true
      }
    }
  }

  return false
}

export function layoutHasLineCrossings(results: readonly CardLayoutResult[]): boolean {
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index]
    const obstacles = results.filter((_, candidateIndex) => candidateIndex !== index)

    if (crossesAnyRect(result.anchor, result.lineEnd, obstacles)) {
      return true
    }
  }

  return false
}

/**
 * Place annotation cards around the model without overlapping other cards.
 *
 * The function is intentionally independent of React and the DOM: it takes
 * screen-space anchors, measured card sizes, the viewport, and the projected
 * model bounds. The caller applies the returned rectangles to the cards.
 */
export function layoutCards({
  cards,
  viewport,
  modelBounds,
}: CardLayoutInput): CardLayoutResult[] {
  const width = Math.max(viewport.width, 1)
  const height = Math.max(viewport.height, 1)
  const placed: CardLayoutResult[] = []

  for (const item of cards) {
    if (item.width <= 0 || item.height <= 0) {
      continue
    }

    const cardWidth = Math.min(item.width, Math.max(width - MARGIN * 2, 1))
    const cardHeight = Math.min(item.height, Math.max(height - TOP_INSET - BOTTOM_INSET, 1))
    const leftX = MARGIN
    const rightX = Math.max(width - MARGIN - cardWidth, MARGIN)
    const centerX = Math.max((width - cardWidth) / 2, 0)
    const minY = Math.min(TOP_INSET, Math.max(height - BOTTOM_INSET - cardHeight, 0))
    const maxY = Math.max(height - BOTTOM_INSET - cardHeight, minY)

    const preferredY = clamp(item.anchor.y - cardHeight / 2, minY, maxY)
    const yValues = uniqueYValues(
      [
        preferredY,
        minY,
        maxY,
        modelBounds.y - cardHeight - CARD_GAP,
        modelBounds.y + modelBounds.height + CARD_GAP,
        ...placed.flatMap((other) => [
          other.y + other.height + CARD_GAP,
          other.y - cardHeight - CARD_GAP,
        ]),
        ...Array.from(
          { length: Math.floor((maxY - minY) / Y_GRID_STEP) + 1 },
          (_, index) => minY + index * Y_GRID_STEP,
        ),
      ],
      minY,
      maxY,
    )

    const rawCandidates: Array<{ rect: ScreenRect; side: CardSide }> = []

    for (const y of yValues) {
      rawCandidates.push({
        rect: { x: leftX, y, width: cardWidth, height: cardHeight },
        side: 'left',
      })

      if (rightX > leftX) {
        rawCandidates.push({
          rect: { x: rightX, y, width: cardWidth, height: cardHeight },
          side: 'right',
        })
      }

      // When both side columns are full, a center card is preferable to
      // allowing two readable cards to overlap.
      if (centerX !== leftX && centerX !== rightX) {
        rawCandidates.push({
          rect: { x: centerX, y, width: cardWidth, height: cardHeight },
          side: 'center',
        })
      }
    }

    if (rawCandidates.length === 0) {
      rawCandidates.push({
        rect: { x: leftX, y: minY, width: cardWidth, height: cardHeight },
        side: 'left',
      })
    }

    const candidates: Candidate[] = rawCandidates.map((candidate) => {
      const lineEnd = nearestEdgePoint(candidate.rect, item.anchor, placed)
      const overlapsCard = placed.some((other) =>
        rectsOverlap(candidate.rect, expandRect(other, CARD_GAP / 2)),
      )

      return {
        ...candidate,
        lineEnd,
        overlapsCard,
        lineValid: !crossesAnyRect(item.anchor, lineEnd, placed),
      }
    })

    const validCandidates = candidates.filter(
      (candidate) => !candidate.overlapsCard && candidate.lineValid,
    )
    const pool = validCandidates.length > 0 ? validCandidates : candidates

    let best = pool[0]
    let bestScore = Number.POSITIVE_INFINITY

    for (const candidate of pool) {
      const score = scoreCandidate({
        candidate,
        item,
        placed,
        modelBounds,
        viewport: { width, height },
      })

      if (score < bestScore) {
        best = candidate
        bestScore = score
      }
    }

    placed.push({
      id: item.id,
      x: Math.round(best.rect.x),
      y: Math.round(best.rect.y),
      width: cardWidth,
      height: cardHeight,
      side: best.side,
      anchor: item.anchor,
      lineEnd: best.lineEnd,
      valid: !best.overlapsCard && best.lineValid,
    })
  }

  return placed
}
