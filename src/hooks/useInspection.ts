import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react'
import {
  Group,
  Object3D,
  Raycaster,
  Vector3,
} from 'three'
import {
  annotations,
  type Annotation,
  type AnnotationAnchor,
} from '../data/annotations'
import {
  layoutCards,
  layoutHasLineCrossings,
  layoutHasOverlaps,
  type CardLayoutItem,
  type CardLayoutResult,
} from '../layout/cardLayout'
import { projectModelBounds, projectWorldPoint } from '../three/projection'
import type { CameraChangeListener, ViewerSceneHandle } from '../types/viewer'

const CLICK_MOVEMENT_THRESHOLD_PX = 6
const HOTSPOT_HIT_RADIUS_PX = 26
const OCCLUSION_DEBOUNCE_MS = 140
const OCCLUSION_EPSILON_RATIO = 0.0015
const MAX_FLOATING_CARDS = 4
const POSITION_EPSILON_PX = 0.1

interface RuntimeAnchor {
  annotation: Annotation
  anchor: AnnotationAnchor
  object: Object3D
}

interface ScreenPosition {
  x: number
  y: number
  visible: boolean
}

interface HotspotStyleState {
  element: HTMLButtonElement
  x: number
  y: number
  visible: boolean
}

interface CardStyleState {
  element: HTMLElement
  transform: string
  visible: boolean
}

interface LineStyleState {
  element: SVGLineElement
  display: string
  x1: string
  y1: string
  x2: string
  y2: string
}

function setHotspotStyle(
  cache: Map<string, HotspotStyleState>,
  anchorId: string,
  element: HTMLButtonElement,
  x: number,
  y: number,
  visible: boolean,
): void {
  const previous = cache.get(anchorId)
  const sameElement = previous?.element === element

  if (!visible) {
    if (!sameElement || previous.visible) {
      element.style.visibility = 'hidden'
      cache.set(anchorId, { element, x, y, visible })
    }
    return
  }

  if (!sameElement || !previous.visible) {
    element.style.visibility = 'visible'
  }

  if (
    !sameElement ||
    Math.abs(previous.x - x) >= POSITION_EPSILON_PX ||
    Math.abs(previous.y - y) >= POSITION_EPSILON_PX
  ) {
    element.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`
  }

  cache.set(anchorId, { element, x, y, visible })
}

function setCardStyle(
  cache: Map<string, CardStyleState>,
  annotationId: string,
  element: HTMLElement,
  transform: string,
  visible: boolean,
): void {
  const previous = cache.get(annotationId)
  const sameElement = previous?.element === element

  if (!sameElement || previous.visible !== visible) {
    element.style.visibility = visible ? 'visible' : 'hidden'
  }

  if (!sameElement || previous.transform !== transform) {
    element.style.transform = transform
  }

  cache.set(annotationId, { element, transform, visible })
}

function setLineStyle(
  cache: Map<string, LineStyleState>,
  annotationId: string,
  element: SVGLineElement,
  x1: number | null,
  y1: number,
  x2: number,
  y2: number,
): void {
  const previous = cache.get(annotationId)
  const sameElement = previous?.element === element

  if (x1 === null) {
    if (!sameElement || previous.display !== 'none') {
      element.style.display = 'none'
      cache.set(annotationId, {
        element,
        display: 'none',
        x1: '',
        y1: '',
        x2: '',
        y2: '',
      })
    }
    return
  }

  const next = {
    display: '',
    x1: x1.toFixed(1),
    y1: y1.toFixed(1),
    x2: x2.toFixed(1),
    y2: y2.toFixed(1),
  }

  if (!sameElement || previous.display !== next.display) {
    element.style.display = next.display
  }

  if (!sameElement || previous.x1 !== next.x1) element.setAttribute('x1', next.x1)
  if (!sameElement || previous.y1 !== next.y1) element.setAttribute('y1', next.y1)
  if (!sameElement || previous.x2 !== next.x2) element.setAttribute('x2', next.x2)
  if (!sameElement || previous.y2 !== next.y2) element.setAttribute('y2', next.y2)

  cache.set(annotationId, { element, ...next })
}

export interface OpenAnnotationCard {
  annotation: Annotation
  anchor: AnnotationAnchor
  anchorId: string
}

export interface InspectionController {
  openCards: readonly OpenAnnotationCard[]
  selectedAnchorIds: ReadonlySet<string>
  occludedAnchorIds: ReadonlySet<string>
  activeAnnotationId: string | null
  hasOpenCards: boolean
  exploredCount: number
  totalCount: number
  annotationsVisible: boolean
  cardOverflow: boolean
  selectAnchor: (annotationId: string, anchorId: string) => void
  closeCard: (annotationId: string) => void
  resetInspection: () => void
  toggleAnnotations: () => void
  refreshOverlay: () => void
  setHotspotRef: (anchorId: string, element: HTMLButtonElement | null) => void
  setCardRef: (annotationId: string, element: HTMLElement | null) => void
  setLineRef: (annotationId: string, element: SVGLineElement | null) => void
}

interface UseInspectionOptions {
  enabled: boolean
  compact: boolean
  getScene: () => ViewerSceneHandle | null
  subscribeCameraChange: (listener: CameraChangeListener) => () => void
  focusCamera: (worldPosition: Vector3) => void
  stageRef: RefObject<HTMLDivElement | null>
}

function normalizedToLocal(
  position: AnnotationAnchor['position'],
  scene: ViewerSceneHandle,
  target: Vector3,
): Vector3 {
  const { min, max } = scene.bounds
  return target.set(
    min.x + position[0] * (max.x - min.x),
    min.y + position[1] * (max.y - min.y),
    min.z + position[2] * (max.z - min.z),
  )
}

export function useInspection({
  enabled,
  compact,
  getScene,
  subscribeCameraChange,
  focusCamera,
  stageRef,
}: UseInspectionOptions): InspectionController {
  const [openCardsById, setOpenCardsById] = useState<Record<string, string>>({})
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null)
  const [occludedAnchorIds, setOccludedAnchorIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [exploredAnnotationIds, setExploredAnnotationIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [annotationsVisible, setAnnotationsVisible] = useState(true)
  const [layoutFallback, setLayoutFallback] = useState(false)

  const runtimeAnchorsRef = useRef<RuntimeAnchor[]>([])
  const hotspotElementsRef = useRef(new Map<string, HTMLButtonElement>())
  const cardElementsRef = useRef(new Map<string, HTMLElement>())
  const lineElementsRef = useRef(new Map<string, SVGLineElement>())
  const screenPositionsRef = useRef(new Map<string, ScreenPosition>())
  const placementsRef = useRef(new Map<string, CardLayoutResult>())
  const hotspotStylesRef = useRef(new Map<string, HotspotStyleState>())
  const cardStylesRef = useRef(new Map<string, CardStyleState>())
  const lineStylesRef = useRef(new Map<string, LineStyleState>())
  const openCardsRef = useRef<Record<string, string>>({})
  const overlayFrameRef = useRef<number | null>(null)
  const occlusionTimerRef = useRef<number | null>(null)
  const cardResizeObserverRef = useRef<ResizeObserver | null>(null)
  const raycasterRef = useRef(new Raycaster())
  const worldPositionRef = useRef(new Vector3())
  const focusPositionRef = useRef(new Vector3())
  const viewPositionRef = useRef(new Vector3())
  const projectedPositionRef = useRef(new Vector3())
  const directionRef = useRef(new Vector3())
  const modelCornerRef = useRef(new Vector3())

  const visibleOpenCardsById = useMemo<Record<string, string>>(() => {
    if (!compact) {
      return openCardsById
    }

    if (!activeAnnotationId) {
      return {}
    }

    const anchorId = openCardsById[activeAnnotationId]

    return anchorId ? { [activeAnnotationId]: anchorId } : {}
  }, [activeAnnotationId, compact, openCardsById])

  const cardOverflow =
    !compact &&
    (layoutFallback ||
      Object.keys(visibleOpenCardsById).length > MAX_FLOATING_CARDS)

  const updateOverlay = useCallback(() => {
    overlayFrameRef.current = null
    const scene = getScene()
    const stage = stageRef.current

    if (!scene || !stage) {
      return
    }

    const width = Math.max(stage.clientWidth, 1)
    const height = Math.max(stage.clientHeight, 1)
    const camera = scene.camera
    const worldPosition = worldPositionRef.current
    const viewPosition = viewPositionRef.current
    const projectedPosition = projectedPositionRef.current
    const openEntries = Object.entries(openCardsRef.current).sort(
      ([firstId], [secondId]) => {
        if (firstId === activeAnnotationId) return -1
        if (secondId === activeAnnotationId) return 1
        return 0
      },
    )

    camera.updateMatrixWorld()

    const positions = screenPositionsRef.current
    positions.clear()

    for (const runtime of runtimeAnchorsRef.current) {
      const element = hotspotElementsRef.current.get(runtime.anchor.id)

      if (!element) {
        continue
      }

      runtime.object.getWorldPosition(worldPosition)
      const projected = projectWorldPoint(
        worldPosition,
        camera,
        { width, height },
        viewPosition,
        projectedPosition,
      )

      setHotspotStyle(
        hotspotStylesRef.current,
        runtime.anchor.id,
        element,
        projected.x,
        projected.y,
        projected.visible,
      )
      positions.set(runtime.anchor.id, {
        x: projected.x,
        y: projected.y,
        visible: projected.visible,
      })
    }

    if (compact || openEntries.length > MAX_FLOATING_CARDS) {
      placementsRef.current.clear()

      for (const [annotationId] of openEntries) {
        const card = cardElementsRef.current.get(annotationId)

        if (!card) {
          continue
        }

        setCardStyle(cardStylesRef.current, annotationId, card, '', true)
      }
    } else {
      const modelBounds = projectModelBounds(
        scene.bounds,
        camera,
        { width, height },
        modelCornerRef.current,
      )
      const layoutItems: CardLayoutItem[] = []

      for (const [annotationId, anchorId] of openEntries) {
        const card = cardElementsRef.current.get(annotationId)
        const anchorPosition = positions.get(anchorId)

        if (
          !card ||
          !anchorPosition?.visible ||
          card.offsetWidth <= 0 ||
          card.offsetHeight <= 0
        ) {
          continue
        }

        layoutItems.push({
          id: annotationId,
          anchor: { x: anchorPosition.x, y: anchorPosition.y },
          width: card.offsetWidth,
          height: card.offsetHeight,
        })
      }

      const placements = layoutCards({
        cards: layoutItems,
        viewport: { width, height },
        modelBounds,
      })
      const invalidLayout =
        placements.length !== openEntries.length ||
        placements.some((placement) => !placement.valid) ||
        layoutHasOverlaps(placements) ||
        layoutHasLineCrossings(placements)

      setLayoutFallback(invalidLayout)

      if (invalidLayout) {
        placementsRef.current.clear()

        for (const [annotationId] of openEntries) {
          const card = cardElementsRef.current.get(annotationId)

          if (!card) {
            continue
          }

          // The rail class takes over on the next render. Keep the cards
          // hidden in the meantime instead of flashing an overlapping layout.
          setCardStyle(cardStylesRef.current, annotationId, card, '', false)
        }
      } else {
        placementsRef.current = new Map(
          placements.map((placement) => [placement.id, placement]),
        )

        for (const placement of placements) {
          const card = cardElementsRef.current.get(placement.id)

          if (!card) {
            continue
          }

          setCardStyle(
            cardStylesRef.current,
            placement.id,
            card,
            `translate3d(${placement.x}px, ${placement.y}px, 0)`,
            true,
          )
        }
      }
    }

    if (!compact && openEntries.length <= MAX_FLOATING_CARDS) {
      for (const [annotationId, anchorId] of openEntries) {
        const line = lineElementsRef.current.get(annotationId)
        const anchorPosition = positions.get(anchorId)
        const placement = placementsRef.current.get(annotationId)

        if (!line) {
          continue
        }

        if (!anchorPosition?.visible || !placement) {
          setLineStyle(lineStylesRef.current, annotationId, line, null, 0, 0, 0)
          continue
        }

        setLineStyle(
          lineStylesRef.current,
          annotationId,
          line,
          anchorPosition.x,
          anchorPosition.y,
          placement.lineEnd.x,
          placement.lineEnd.y,
        )
      }
    } else {
      for (const [annotationId, line] of lineElementsRef.current) {
        setLineStyle(lineStylesRef.current, annotationId, line, null, 0, 0, 0)
      }
    }
  }, [activeAnnotationId, compact, getScene, stageRef])

  const scheduleOverlayUpdate = useCallback(() => {
    if (overlayFrameRef.current !== null) {
      return
    }

    overlayFrameRef.current = window.requestAnimationFrame(updateOverlay)
  }, [updateOverlay])

  const updateOcclusion = useCallback(() => {
    occlusionTimerRef.current = null
    const scene = getScene()

    if (!scene) {
      return
    }

    const camera = scene.camera
    const worldPosition = worldPositionRef.current
    const direction = directionRef.current
    const raycaster = raycasterRef.current
    const nextOccluded = new Set<string>()

    camera.updateMatrixWorld()

    for (const runtime of runtimeAnchorsRef.current) {
      runtime.object.getWorldPosition(worldPosition)
      direction.copy(worldPosition).sub(camera.position)

      const distance = direction.length()

      if (distance <= 0.000001) {
        continue
      }

      direction.multiplyScalar(1 / distance)
      raycaster.set(camera.position, direction)
      raycaster.near = 0
      raycaster.far = Math.max(
        distance - Math.max(distance * OCCLUSION_EPSILON_RATIO, 0.0005),
        0,
      )

      const intersections = raycaster.intersectObject(scene.modelRoot, true)

      if (intersections.length > 0) {
        nextOccluded.add(runtime.anchor.id)
      }
    }

    setOccludedAnchorIds((previous) => {
      if (
        previous.size === nextOccluded.size &&
        [...nextOccluded].every((id) => previous.has(id))
      ) {
        return previous
      }

      return nextOccluded
    })
  }, [getScene])

  const scheduleOcclusion = useCallback(
    (delay = OCCLUSION_DEBOUNCE_MS) => {
      if (occlusionTimerRef.current !== null) {
        window.clearTimeout(occlusionTimerRef.current)
      }

      occlusionTimerRef.current = window.setTimeout(updateOcclusion, delay)
    },
    [updateOcclusion],
  )

  useEffect(() => {
    if (!enabled) {
      return
    }

    const scene = getScene()

    if (!scene) {
      return
    }

    const anchorGroup = new Group()
    anchorGroup.name = 'AnnotationAnchors'
    scene.modelRoot.add(anchorGroup)
    scene.modelRoot.updateWorldMatrix(true, true)

    const runtimeAnchors: RuntimeAnchor[] = []
    const localPosition = new Vector3()
    const worldPosition = new Vector3()

    for (const annotation of annotations) {
      for (const anchor of annotation.anchors) {
        const object = new Object3D()
        object.name = `AnnotationAnchor:${anchor.id}`
        normalizedToLocal(anchor.position, scene, localPosition)

        const mesh =
          anchor.anchorSource === 'mesh' && anchor.meshName
            ? scene.modelRoot.getObjectByName(anchor.meshName)
            : null

        if (mesh) {
          worldPosition.copy(localPosition)
          scene.modelRoot.localToWorld(worldPosition)
          mesh.updateWorldMatrix(true, false)
          mesh.worldToLocal(worldPosition)
          object.position.copy(worldPosition)
          mesh.add(object)
        } else {
          object.position.copy(localPosition)
          anchorGroup.add(object)
        }

        runtimeAnchors.push({ annotation, anchor, object })
      }
    }

    runtimeAnchorsRef.current = runtimeAnchors
    scheduleOverlayUpdate()
    scheduleOcclusion(0)

    return () => {
      for (const runtime of runtimeAnchors) {
        runtime.object.removeFromParent()
      }
      anchorGroup.removeFromParent()

      if (runtimeAnchorsRef.current === runtimeAnchors) {
        runtimeAnchorsRef.current = []
      }

      if (occlusionTimerRef.current !== null) {
        window.clearTimeout(occlusionTimerRef.current)
        occlusionTimerRef.current = null
      }
    }
  }, [enabled, getScene, scheduleOcclusion, scheduleOverlayUpdate])

  useEffect(() => {
    if (!enabled) {
      return
    }

    return subscribeCameraChange(() => {
      scheduleOverlayUpdate()
      scheduleOcclusion()
    })
  }, [enabled, scheduleOcclusion, scheduleOverlayUpdate, subscribeCameraChange])

  useEffect(() => {
    if (!enabled) {
      return
    }

    const stage = stageRef.current

    if (!stage) {
      return
    }

    const observer = new ResizeObserver(() => {
      scheduleOverlayUpdate()
    })
    observer.observe(stage)

    return () => {
      observer.disconnect()
    }
  }, [enabled, scheduleOverlayUpdate, stageRef])

  useEffect(() => {
    const handleViewportChange = () => {
      if (!document.hidden) {
        scheduleOverlayUpdate()
      }
    }

    document.addEventListener('visibilitychange', handleViewportChange)
    window.addEventListener('orientationchange', handleViewportChange)

    return () => {
      document.removeEventListener('visibilitychange', handleViewportChange)
      window.removeEventListener('orientationchange', handleViewportChange)
    }
  }, [scheduleOverlayUpdate])

  useEffect(() => {
    openCardsRef.current = visibleOpenCardsById
    scheduleOverlayUpdate()
  }, [scheduleOverlayUpdate, visibleOpenCardsById])

  useEffect(() => {
    scheduleOverlayUpdate()
  }, [annotationsVisible, cardOverflow, compact, scheduleOverlayUpdate])

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      scheduleOverlayUpdate()
    })
    cardResizeObserverRef.current = observer

    for (const card of cardElementsRef.current.values()) {
      observer.observe(card)
    }

    return () => {
      observer.disconnect()
      cardResizeObserverRef.current = null
    }
  }, [scheduleOverlayUpdate])

  const selectAnchor = useCallback(
    (annotationId: string, anchorId: string) => {
      setOpenCardsById((previous) => {
        if (compact) {
          const entries = Object.entries(previous)

          if (entries.length === 1 && previous[annotationId] === anchorId) {
            return previous
          }

          return { [annotationId]: anchorId }
        }

        if (previous[annotationId] === anchorId) {
          return previous
        }

        return { ...previous, [annotationId]: anchorId }
      })
      setActiveAnnotationId(annotationId)
      setExploredAnnotationIds((previous) => {
        if (previous.has(annotationId)) {
          return previous
        }

        const next = new Set(previous)
        next.add(annotationId)
        return next
      })

      const runtime = runtimeAnchorsRef.current.find(
        (entry) => entry.anchor.id === anchorId,
      )

      if (runtime) {
        runtime.object.getWorldPosition(focusPositionRef.current)
        focusCamera(focusPositionRef.current)
      }

      window.requestAnimationFrame(() => {
        hotspotElementsRef.current
          .get(anchorId)
          ?.focus({ preventScroll: true })
        scheduleOverlayUpdate()
      })
    },
    [compact, focusCamera, scheduleOverlayUpdate],
  )

  useEffect(() => {
    if (!enabled) {
      return
    }

    const stage = stageRef.current

    if (!stage) {
      return
    }

    const activePointers = new Set<number>()
    let pointerId: number | null = null
    let startX = 0
    let startY = 0
    let moved = false
    let cancelled = false

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return
      }

      activePointers.add(event.pointerId)

      if (activePointers.size > 1 || !event.isPrimary) {
        cancelled = true
        return
      }

      pointerId = event.pointerId
      startX = event.clientX
      startY = event.clientY
      moved = false
      cancelled = false
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) {
        return
      }

      if (
        Math.hypot(event.clientX - startX, event.clientY - startY) >
        CLICK_MOVEMENT_THRESHOLD_PX
      ) {
        moved = true
      }
    }

    const handlePointerUp = (event: PointerEvent) => {
      activePointers.delete(event.pointerId)

      if (event.pointerId !== pointerId) {
        return
      }

      const wasClick = !moved && !cancelled
      pointerId = null

      if (!wasClick) {
        return
      }

      const stageRect = stage.getBoundingClientRect()
      const x = event.clientX - stageRect.left
      const y = event.clientY - stageRect.top
      let nearest: { annotationId: string; anchorId: string; distance: number } | null =
        null

      for (const annotation of annotations) {
        for (const anchor of annotation.anchors) {
          const position = screenPositionsRef.current.get(anchor.id)

          if (!position?.visible) {
            continue
          }

          const distance = Math.hypot(position.x - x, position.y - y)

          if (
            distance <= HOTSPOT_HIT_RADIUS_PX &&
            (nearest === null || distance < nearest.distance)
          ) {
            nearest = {
              annotationId: annotation.id,
              anchorId: anchor.id,
              distance,
            }
          }
        }
      }

      if (nearest) {
        selectAnchor(nearest.annotationId, nearest.anchorId)
      }
    }

    const handlePointerCancel = (event: PointerEvent) => {
      activePointers.delete(event.pointerId)

      if (event.pointerId === pointerId) {
        pointerId = null
      }
    }

    stage.addEventListener('pointerdown', handlePointerDown)
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)

    return () => {
      stage.removeEventListener('pointerdown', handlePointerDown)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
    }
  }, [enabled, selectAnchor, stageRef])

  const closeCard = useCallback(
    (annotationId: string) => {
      const anchorId = openCardsRef.current[annotationId]
      const nextOpenCards = compact ? {} : { ...openCardsRef.current }

      if (!compact) {
        delete nextOpenCards[annotationId]
      }

      setOpenCardsById(nextOpenCards)
      setActiveAnnotationId((current) => {
        if (current !== annotationId) {
          return current
        }

        const remaining = Object.keys(nextOpenCards)
        return remaining.length > 0 ? remaining[remaining.length - 1] : null
      })

      if (anchorId) {
        window.requestAnimationFrame(() => {
          hotspotElementsRef.current
            .get(anchorId)
            ?.focus({ preventScroll: true })
        })
      }

      scheduleOverlayUpdate()
    },
    [compact, scheduleOverlayUpdate],
  )

  const resetInspection = useCallback(() => {
    setOpenCardsById({})
    setActiveAnnotationId(null)
    setExploredAnnotationIds(new Set())
    scheduleOverlayUpdate()
  }, [scheduleOverlayUpdate])

  const toggleAnnotations = useCallback(() => {
    setAnnotationsVisible((current) => !current)
  }, [])

  useEffect(() => {
    if (!activeAnnotationId) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return
      }

      event.preventDefault()

      const focusedCardId =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>('.annotation-card')?.dataset.annotationId
          : undefined
      const annotationId =
        focusedCardId && openCardsRef.current[focusedCardId]
          ? focusedCardId
          : activeAnnotationId

      if (annotationId) {
        closeCard(annotationId)
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [activeAnnotationId, closeCard])

  const setHotspotRef = useCallback(
    (anchorId: string, element: HTMLButtonElement | null) => {
      if (element) {
        hotspotElementsRef.current.set(anchorId, element)
      } else {
        hotspotElementsRef.current.delete(anchorId)
        hotspotStylesRef.current.delete(anchorId)
      }

      scheduleOverlayUpdate()
    },
    [scheduleOverlayUpdate],
  )

  const setCardRef = useCallback(
    (annotationId: string, element: HTMLElement | null) => {
      const existing = cardElementsRef.current.get(annotationId)

      if (existing === element) {
        return
      }

      if (existing) {
        cardResizeObserverRef.current?.unobserve(existing)
      }

      if (element) {
        cardElementsRef.current.set(annotationId, element)
        cardResizeObserverRef.current?.observe(element)
      } else {
        cardElementsRef.current.delete(annotationId)
        cardStylesRef.current.delete(annotationId)
      }

      scheduleOverlayUpdate()
    },
    [scheduleOverlayUpdate],
  )

  const setLineRef = useCallback(
    (annotationId: string, element: SVGLineElement | null) => {
      if (element) {
        lineElementsRef.current.set(annotationId, element)
      } else {
        lineElementsRef.current.delete(annotationId)
        lineStylesRef.current.delete(annotationId)
      }

      scheduleOverlayUpdate()
    },
    [scheduleOverlayUpdate],
  )

  const openCards = useMemo<OpenAnnotationCard[]>(
    () =>
      annotations.flatMap((annotation) => {
        const anchorId = visibleOpenCardsById[annotation.id]

        if (!anchorId) {
          return []
        }

        const anchor = annotation.anchors.find((entry) => entry.id === anchorId)

        return anchor ? [{ annotation, anchor, anchorId }] : []
      }),
    [visibleOpenCardsById],
  )

  const selectedAnchorIds = useMemo(
    () => new Set(Object.values(visibleOpenCardsById)),
    [visibleOpenCardsById],
  )

  useEffect(() => {
    return () => {
      if (overlayFrameRef.current !== null) {
        window.cancelAnimationFrame(overlayFrameRef.current)
        overlayFrameRef.current = null
      }

      if (occlusionTimerRef.current !== null) {
        window.clearTimeout(occlusionTimerRef.current)
        occlusionTimerRef.current = null
      }
    }
  }, [])

  return {
    openCards,
    selectedAnchorIds,
    occludedAnchorIds,
    activeAnnotationId,
    hasOpenCards: openCards.length > 0,
    exploredCount: exploredAnnotationIds.size,
    totalCount: annotations.length,
    annotationsVisible,
    cardOverflow,
    selectAnchor,
    closeCard,
    resetInspection,
    toggleAnnotations,
    refreshOverlay: scheduleOverlayUpdate,
    setHotspotRef,
    setCardRef,
    setLineRef,
  }
}
