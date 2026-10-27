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
import type { CameraChangeListener, ViewerSceneHandle } from '../types/viewer'

const CLICK_MOVEMENT_THRESHOLD_PX = 6
const HOTSPOT_HIT_RADIUS_PX = 26
const OCCLUSION_DEBOUNCE_MS = 140
const OCCLUSION_EPSILON_RATIO = 0.0015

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

export interface OpenAnnotationCard {
  annotation: Annotation
  anchorId: string
}

export interface InspectionController {
  openCards: readonly OpenAnnotationCard[]
  selectedAnchorIds: ReadonlySet<string>
  occludedAnchorIds: ReadonlySet<string>
  activeAnnotationId: string | null
  hasOpenCards: boolean
  selectAnchor: (annotationId: string, anchorId: string) => void
  closeCard: (annotationId: string) => void
  resetInspection: () => void
  refreshOverlay: () => void
  setHotspotRef: (anchorId: string, element: HTMLButtonElement | null) => void
  setCardRef: (annotationId: string, element: HTMLElement | null) => void
  setLineRef: (annotationId: string, element: SVGLineElement | null) => void
}

interface UseInspectionOptions {
  enabled: boolean
  getScene: () => ViewerSceneHandle | null
  subscribeCameraChange: (listener: CameraChangeListener) => () => void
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
  getScene,
  subscribeCameraChange,
  stageRef,
}: UseInspectionOptions): InspectionController {
  const [openCardsById, setOpenCardsById] = useState<Record<string, string>>({})
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null)
  const [occludedAnchorIds, setOccludedAnchorIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )

  const runtimeAnchorsRef = useRef<RuntimeAnchor[]>([])
  const hotspotElementsRef = useRef(new Map<string, HTMLButtonElement>())
  const cardElementsRef = useRef(new Map<string, HTMLElement>())
  const lineElementsRef = useRef(new Map<string, SVGLineElement>())
  const screenPositionsRef = useRef(new Map<string, ScreenPosition>())
  const openCardsRef = useRef<Record<string, string>>({})
  const overlayFrameRef = useRef<number | null>(null)
  const occlusionTimerRef = useRef<number | null>(null)
  const cardResizeObserverRef = useRef<ResizeObserver | null>(null)
  const raycasterRef = useRef(new Raycaster())
  const worldPositionRef = useRef(new Vector3())
  const viewPositionRef = useRef(new Vector3())
  const projectedPositionRef = useRef(new Vector3())
  const directionRef = useRef(new Vector3())

  const updateOverlay = useCallback(() => {
    overlayFrameRef.current = null
    const scene = getScene()
    const stage = stageRef.current

    if (!scene || !stage) {
      return
    }

    const stageRect = stage.getBoundingClientRect()
    const width = Math.max(stageRect.width, 1)
    const height = Math.max(stageRect.height, 1)
    const camera = scene.camera
    const worldPosition = worldPositionRef.current
    const viewPosition = viewPositionRef.current
    const projectedPosition = projectedPositionRef.current

    camera.updateMatrixWorld()

    const positions = screenPositionsRef.current
    positions.clear()

    for (const runtime of runtimeAnchorsRef.current) {
      const element = hotspotElementsRef.current.get(runtime.anchor.id)

      if (!element) {
        continue
      }

      runtime.object.getWorldPosition(worldPosition)
      viewPosition.copy(worldPosition).applyMatrix4(camera.matrixWorldInverse)

      if (viewPosition.z >= -camera.near) {
        element.style.visibility = 'hidden'
        positions.set(runtime.anchor.id, { x: 0, y: 0, visible: false })
        continue
      }

      projectedPosition.copy(viewPosition).applyMatrix4(camera.projectionMatrix)
      const x = (projectedPosition.x * 0.5 + 0.5) * width
      const y = (-projectedPosition.y * 0.5 + 0.5) * height

      element.style.visibility = 'visible'
      element.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`
      positions.set(runtime.anchor.id, { x, y, visible: true })
    }

    for (const [annotationId, anchorId] of Object.entries(openCardsRef.current)) {
      const line = lineElementsRef.current.get(annotationId)
      const anchorPosition = positions.get(anchorId)
      const card = cardElementsRef.current.get(annotationId)

      if (!line) {
        continue
      }

      if (!anchorPosition?.visible || !card) {
        line.style.display = 'none'
        continue
      }

      const cardRect = card.getBoundingClientRect()
      const cardLeft = cardRect.left - stageRect.left
      const cardTop = cardRect.top - stageRect.top
      const cardRight = cardLeft + cardRect.width
      const cardBottom = cardTop + cardRect.height

      const candidates = [
        { x: cardLeft, y: cardTop + cardRect.height / 2 },
        { x: cardRight, y: cardTop + cardRect.height / 2 },
        { x: cardLeft + cardRect.width / 2, y: cardTop },
        { x: cardLeft + cardRect.width / 2, y: cardBottom },
      ]
      let endpoint = candidates[0]
      let nearestDistance = Number.POSITIVE_INFINITY

      for (const candidate of candidates) {
        const distance = Math.hypot(
          candidate.x - anchorPosition.x,
          candidate.y - anchorPosition.y,
        )

        if (distance < nearestDistance) {
          nearestDistance = distance
          endpoint = candidate
        }
      }

      line.style.display = ''
      line.setAttribute('x1', anchorPosition.x.toFixed(1))
      line.setAttribute('y1', anchorPosition.y.toFixed(1))
      line.setAttribute('x2', endpoint.x.toFixed(1))
      line.setAttribute('y2', endpoint.y.toFixed(1))
    }
  }, [getScene, stageRef])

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
    openCardsRef.current = openCardsById
    scheduleOverlayUpdate()
  }, [openCardsById, scheduleOverlayUpdate])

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
        if (previous[annotationId] === anchorId) {
          return previous
        }

        return { ...previous, [annotationId]: anchorId }
      })
      setActiveAnnotationId(annotationId)

      window.requestAnimationFrame(() => {
        hotspotElementsRef.current
          .get(anchorId)
          ?.focus({ preventScroll: true })
        scheduleOverlayUpdate()
      })
    },
    [scheduleOverlayUpdate],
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
      const nextOpenCards = { ...openCardsRef.current }
      delete nextOpenCards[annotationId]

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
    [scheduleOverlayUpdate],
  )

  const resetInspection = useCallback(() => {
    setOpenCardsById({})
    setActiveAnnotationId(null)
    scheduleOverlayUpdate()
  }, [scheduleOverlayUpdate])

  useEffect(() => {
    if (!activeAnnotationId) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') {
        return
      }

      event.preventDefault()
      closeCard(activeAnnotationId)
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
      }

      scheduleOverlayUpdate()
    },
    [scheduleOverlayUpdate],
  )

  const openCards = useMemo<OpenAnnotationCard[]>(
    () =>
      annotations.flatMap((annotation) => {
        const anchorId = openCardsById[annotation.id]
        return anchorId ? [{ annotation, anchorId }] : []
      }),
    [openCardsById],
  )

  const selectedAnchorIds = useMemo(
    () => new Set(Object.values(openCardsById)),
    [openCardsById],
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
    selectAnchor,
    closeCard,
    resetInspection,
    refreshOverlay: scheduleOverlayUpdate,
    setHotspotRef,
    setCardRef,
    setLineRef,
  }
}
