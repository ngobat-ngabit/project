import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  MathUtils,
  PerspectiveCamera,
  PMREMGenerator,
  Raycaster,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type Group,
  type WebGLRenderTarget,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { getFitDistance, placeCamera } from '../three/cameraFit'
import { getFocusDirection, getFocusDistance } from '../three/cameraFocus'
import { disposeObject3D } from '../three/dispose'
import { getViewerErrorInfo, ViewerError } from '../three/errors'
import { loadIngenuityModel } from '../three/loadIngenuityModel'
import type {
  CameraChangeListener,
  UseThreeViewerResult,
  ViewerErrorInfo,
  ViewerPhase,
  ViewerSceneHandle,
} from '../types/viewer'

const CAMERA_FOV = 40
const INITIAL_DIRECTION = new Vector3(0.62, 0.38, 1).normalize()
const BACKGROUND_COLOR = '#f1f3f5'
const DAMPING_FACTOR = 0.08
const MIN_DISTANCE_RATIO = 1.15
const MAX_DISTANCE_RATIO = 8
const PIXEL_RATIO_CAP = 2
const MIN_POLAR_ANGLE = 0.08
const MAX_POLAR_ANGLE = Math.PI - 0.08
const CAMERA_FOCUS_DURATION_MS = 520
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

interface ViewerController {
  resetCamera: () => void
  zoomBy: (factor: number) => void
  focusCamera: (worldPosition: Vector3) => void
}

interface CameraTransition {
  startedAt: number
  fromDirection: Vector3
  toDirection: Vector3
  fromDistance: number
  toDistance: number
}

interface ViewerState {
  phase: ViewerPhase
  error: ViewerErrorInfo | null
}

export function useThreeViewer(
  containerRef: RefObject<HTMLDivElement | null>,
  modelUrl: string,
): UseThreeViewerResult {
  const [viewerState, setViewerState] = useState<ViewerState>({
    phase: 'loading',
    error: null,
  })
  const [attempt, setAttempt] = useState(0)
  const controllerRef = useRef<ViewerController | null>(null)
  const sceneHandleRef = useRef<ViewerSceneHandle | null>(null)
  const listenersRef = useRef(new Set<CameraChangeListener>())

  const getScene = useCallback(() => sceneHandleRef.current, [])

  const subscribeCameraChange = useCallback((listener: CameraChangeListener) => {
    listenersRef.current.add(listener)

    return () => {
      listenersRef.current.delete(listener)
    }
  }, [])

  const resetCamera = useCallback(() => {
    controllerRef.current?.resetCamera()
  }, [])

  const zoomBy = useCallback((factor: number) => {
    controllerRef.current?.zoomBy(factor)
  }, [])

  const focusCamera = useCallback((worldPosition: Vector3) => {
    controllerRef.current?.focusCamera(worldPosition)
  }, [])

  const retry = useCallback(() => {
    setViewerState({ phase: 'loading', error: null })
    setAttempt((current) => current + 1)
  }, [])

  useEffect(() => {
    const currentContainer = containerRef.current
    if (!currentContainer) {
      return
    }

    const container: HTMLDivElement = currentContainer
    const abortController = new AbortController()
    let disposed = false
    let renderer: WebGLRenderer | null = null
    let camera: PerspectiveCamera | null = null
    let controls: OrbitControls | null = null
    let scene: Scene | null = null
    let environmentTarget: WebGLRenderTarget | null = null
    let modelRoot: Group | null = null
    let frameId = 0
    let resizeObserver: ResizeObserver | null = null
    let intersectionObserver: IntersectionObserver | null = null
    let ready = false
    let contextLost = false
    let documentVisible = !document.hidden
    let stageVisible = true
    let modelRadius = 0
    let cameraTransition: CameraTransition | null = null
    const transitionDirection = new Vector3()

    function canRender(): boolean {
      return !disposed && !contextLost && documentVisible && stageVisible
    }

    function cancelFrame(): void {
      if (frameId !== 0) {
        window.cancelAnimationFrame(frameId)
        frameId = 0
      }
    }

    function emitCameraChange(): void {
      for (const listener of listenersRef.current) {
        listener()
      }
    }

    function renderFrame(): void {
      frameId = 0
      if (!canRender() || !renderer || !camera || !controls || !scene) {
        return
      }

      let transitionActive = false

      if (cameraTransition) {
        const progress = MathUtils.smoothstep(
          (performance.now() - cameraTransition.startedAt) /
            CAMERA_FOCUS_DURATION_MS,
          0,
          1,
        )
        const direction = transitionDirection
          .copy(cameraTransition.fromDirection)
          .lerp(cameraTransition.toDirection, progress)
          .normalize()
        const distance = MathUtils.lerp(
          cameraTransition.fromDistance,
          cameraTransition.toDistance,
          progress,
        )

        placeCamera(camera, controls.target, direction, distance)
        transitionActive = progress < 1

        if (!transitionActive) {
          cameraTransition = null
        }

        emitCameraChange()
      }

      const dampingActive = controls.update()
      renderer.render(scene, camera)

      if (dampingActive || transitionActive) {
        requestFrame()
      }
    }

    function requestFrame(): void {
      if (!canRender() || frameId !== 0) {
        return
      }

      frameId = window.requestAnimationFrame(renderFrame)
    }

    function handleVisibilityChange(): void {
      documentVisible = !document.hidden

      if (documentVisible) {
        requestFrame()
      } else {
        cameraTransition = null
        cancelFrame()
      }
    }

    function handleControlsChange(): void {
      emitCameraChange()
      requestFrame()
    }

    function handleContextLost(event: Event): void {
      event.preventDefault()
      if (disposed) {
        return
      }

      contextLost = true
      cameraTransition = null
      cancelFrame()
      setViewerState({
        phase: 'error',
        error: {
          code: 'context-lost',
          title: 'The 3D view stopped',
          detail: 'The browser lost the WebGL context. Choose Retry to rebuild the viewer.',
        },
      })
    }

    function handleContextRestored(): void {
      if (disposed) {
        return
      }

      contextLost = false

      if (ready) {
        setViewerState({ phase: 'ready', error: null })
        requestFrame()
      }
    }

    function showError(info: ViewerErrorInfo): void {
      if (!disposed) {
        setViewerState({ phase: 'error', error: info })
      }
    }

    function cancelCameraTransition(): void {
      cameraTransition = null
    }

    function applyCameraDistance(direction: Vector3, distance: number): void {
      if (!camera || !controls) {
        return
      }

      const dampingEnabled = controls.enableDamping
      controls.enableDamping = false
      // Flush any residual damping from a prior drag before applying the new
      // camera transform; otherwise the first reset can drift by a subpixel.
      controls.update()
      placeCamera(camera, controls.target, direction, distance)
      controls.update()
      controls.enableDamping = dampingEnabled
    }

    function focusCameraOn(worldPosition: Vector3): void {
      if (!ready || !canRender() || !camera || !controls) {
        return
      }

      if (window.matchMedia(REDUCED_MOTION_QUERY).matches) {
        return
      }

      cancelCameraTransition()

      const dampingEnabled = controls.enableDamping
      controls.enableDamping = false
      controls.update()
      controls.enableDamping = dampingEnabled

      const offset = camera.position.clone().sub(controls.target)
      const currentDistance = offset.length()

      if (currentDistance <= 0.000001) {
        return
      }

      const fromDirection = offset.multiplyScalar(1 / currentDistance)
      const toDirection = getFocusDirection(
        worldPosition,
        controls.target,
        fromDirection,
      )
      const toDistance = getFocusDistance(
        currentDistance,
        getFitDistance(camera, modelRadius),
        controls.minDistance,
      )

      if (
        toDirection.distanceToSquared(fromDirection) < 0.00000001 &&
        Math.abs(toDistance - currentDistance) < 0.0001
      ) {
        return
      }

      cameraTransition = {
        startedAt: performance.now(),
        fromDirection: fromDirection.clone(),
        toDirection,
        fromDistance: currentDistance,
        toDistance,
      }
      requestFrame()
    }

    function ensureVisible(): void {
      if (!ready || !camera || !controls || modelRadius <= 0) {
        return
      }

      const fitDistance = getFitDistance(camera, modelRadius)
      controls.minDistance = modelRadius * MIN_DISTANCE_RATIO
      controls.maxDistance = Math.max(fitDistance * 2, modelRadius * MAX_DISTANCE_RATIO)

      const offset = camera.position.clone().sub(controls.target)
      const currentDistance = offset.length()
      const nextDistance = Math.min(
        Math.max(currentDistance, fitDistance),
        controls.maxDistance,
      )

      if (Math.abs(nextDistance - currentDistance) > 0.000001) {
        const direction =
          currentDistance > 0.000001
            ? offset.multiplyScalar(1 / currentDistance)
            : INITIAL_DIRECTION.clone()
        applyCameraDistance(direction, nextDistance)
      }
    }

    function resize(): void {
      if (!renderer || !camera) {
        return
      }

      cancelCameraTransition()

      const width = Math.max(container.clientWidth, 1)
      const height = Math.max(container.clientHeight, 1)

      renderer.setPixelRatio(Math.min(window.devicePixelRatio, PIXEL_RATIO_CAP))
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()

      ensureVisible()
      emitCameraChange()
      requestFrame()
    }

    function resetCameraView(): void {
      if (!ready || !camera || !controls) {
        return
      }

      cancelCameraTransition()
      applyCameraDistance(INITIAL_DIRECTION.clone(), getFitDistance(camera, modelRadius))
      emitCameraChange()
      requestFrame()
    }

    function zoomCameraBy(factor: number): void {
      if (!ready || !camera || !controls) {
        return
      }

      if (!Number.isFinite(factor) || factor <= 0) {
        return
      }

      cancelCameraTransition()

      const offset = camera.position.clone().sub(controls.target)
      const currentDistance = offset.length()

      if (currentDistance <= 0.000001) {
        return
      }

      const nextDistance = MathUtils.clamp(
        currentDistance * factor,
        controls.minDistance,
        controls.maxDistance,
      )

      if (Math.abs(nextDistance - currentDistance) < 0.000001) {
        return
      }

      applyCameraDistance(offset.multiplyScalar(1 / currentDistance), nextDistance)
      emitCameraChange()
      requestFrame()
    }

    async function initialise(): Promise<void> {
      try {
        const canvas = document.createElement('canvas')
        const contextAttributes: WebGLContextAttributes = {
          alpha: false,
          antialias: true,
          depth: true,
          powerPreference: 'high-performance',
          stencil: false,
        }
        const context =
          canvas.getContext('webgl2', contextAttributes) ??
          canvas.getContext('webgl', contextAttributes)

        if (!context) {
          throw new ViewerError({
            code: 'webgl-unavailable',
            title: 'WebGL is not available',
            detail:
              'This browser could not create a WebGL context. Enable hardware acceleration or try a newer browser.',
          })
        }

        let createdRenderer: WebGLRenderer
        try {
          createdRenderer = new WebGLRenderer({
            canvas,
            // three's typings only declare WebGLRenderingContext, but a WebGL2 context is supported.
            context: context as unknown as WebGLRenderingContext,
            antialias: true,
            powerPreference: 'high-performance',
          })
        } catch {
          throw new ViewerError({
            code: 'webgl-unavailable',
            title: 'WebGL is not available',
            detail:
              'This browser could not create a WebGL context. Enable hardware acceleration or try a newer browser.',
          })
        }

        if (disposed) {
          createdRenderer.dispose()
          return
        }

        renderer = createdRenderer
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, PIXEL_RATIO_CAP))
        renderer.outputColorSpace = SRGBColorSpace
        renderer.toneMapping = ACESFilmicToneMapping
        renderer.toneMappingExposure = 1
        renderer.domElement.className = 'ingenuity-viewer__canvas'
        renderer.domElement.setAttribute('role', 'img')
        renderer.domElement.setAttribute(
          'aria-label',
          "3D model of NASA's Ingenuity Mars Helicopter. Drag to rotate; scroll or pinch to zoom.",
        )
        container.appendChild(renderer.domElement)
        renderer.domElement.addEventListener('webglcontextlost', handleContextLost)
        renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored)

        scene = new Scene()
        scene.background = new Color(BACKGROUND_COLOR)
        scene.environmentIntensity = 1

        camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.01, 1000)
        camera.position.copy(INITIAL_DIRECTION).multiplyScalar(3)

        const pmremGenerator = new PMREMGenerator(renderer)
        const roomEnvironment = new RoomEnvironment()
        const checkShaderErrors = renderer.debug.checkShaderErrors

        try {
          // Some ANGLE drivers emit benign precision warnings for the PMREM
          // shaders. Keep shader checks for the model materials, but not this
          // one-time environment pass.
          renderer.debug.checkShaderErrors = false
          environmentTarget = pmremGenerator.fromScene(roomEnvironment, 0.04)
        } finally {
          renderer.debug.checkShaderErrors = checkShaderErrors
          disposeObject3D(roomEnvironment)
          pmremGenerator.dispose()
        }
        scene.environment = environmentTarget.texture

        const ambientLight = new AmbientLight(0xffffff, 0.35)
        scene.add(ambientLight)

        const keyLight = new DirectionalLight(0xffffff, 2.1)
        keyLight.position.set(3, 5, 4)
        scene.add(keyLight)
        scene.add(keyLight.target)

        // Listen on the stage, not just the canvas, so drags that begin on an
        // annotation hotspot still rotate the model. Cards sit outside the stage.
        controls = new OrbitControls(camera, container)
        controls.enableDamping = true
        controls.dampingFactor = DAMPING_FACTOR
        controls.enablePan = false
        controls.rotateSpeed = 0.85
        controls.zoomSpeed = 0.9
        controls.minPolarAngle = MIN_POLAR_ANGLE
        controls.maxPolarAngle = MAX_POLAR_ANGLE
        controls.target.set(0, 0, 0)
        controls.addEventListener('change', handleControlsChange)
        controls.addEventListener('start', cancelCameraTransition)

        resizeObserver = new ResizeObserver(resize)
        resizeObserver.observe(container)
        resize()

        const loadedModel = await loadIngenuityModel(modelUrl, abortController.signal)

        if (disposed || contextLost) {
          disposeObject3D(loadedModel.object)
          return
        }

        modelRoot = loadedModel.object
        modelRadius = loadedModel.radius
        scene.add(modelRoot)

        keyLight.position.set(modelRadius * 3, modelRadius * 5, modelRadius * 4)
        camera.near = Math.max(modelRadius / 100, 0.0001)
        camera.far = Math.max(modelRadius * 100, 100)
        camera.updateProjectionMatrix()

        controls.minDistance = modelRadius * MIN_DISTANCE_RATIO
        const fitDistance = getFitDistance(camera, modelRadius)
        controls.maxDistance = Math.max(fitDistance * 2, modelRadius * MAX_DISTANCE_RATIO)
        controls.target.set(0, 0, 0)
        applyCameraDistance(INITIAL_DIRECTION.clone(), fitDistance)

        ready = true
        controllerRef.current = {
          resetCamera: resetCameraView,
          zoomBy: zoomCameraBy,
          focusCamera: focusCameraOn,
        }
        sceneHandleRef.current = {
          camera,
          modelRoot,
          canvas: renderer.domElement,
          bounds: new Box3().setFromObject(modelRoot),
        }

        if (import.meta.env.DEV) {
          Object.assign(window, {
            __ingenuityDebug: {
              handle: sceneHandleRef.current,
              Raycaster,
              Vector3,
            },
          })
        }

        resize()
        setViewerState({ phase: 'ready', error: null })
        requestFrame()
      } catch (error) {
        if (disposed || contextLost || abortController.signal.aborted) {
          return
        }

        showError(getViewerErrorInfo(error))
      }
    }

    void initialise()

    document.addEventListener('visibilitychange', handleVisibilityChange)

    if ('IntersectionObserver' in window) {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          if (disposed) {
            return
          }

          stageVisible = entries[0]?.isIntersecting ?? true

          if (stageVisible) {
            requestFrame()
          } else {
            cameraTransition = null
            cancelFrame()
          }
        },
        { threshold: 0.01 },
      )
      intersectionObserver.observe(container)
    }

    return () => {
      disposed = true
      abortController.abort()
      controllerRef.current = null
      sceneHandleRef.current = null
      cameraTransition = null

      document.removeEventListener('visibilitychange', handleVisibilityChange)
      intersectionObserver?.disconnect()

      cancelFrame()

      resizeObserver?.disconnect()

      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost)
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored)
      }

      controls?.removeEventListener('change', handleControlsChange)
      controls?.removeEventListener('start', cancelCameraTransition)
      controls?.dispose()

      if (modelRoot) {
        disposeObject3D(modelRoot)
      }

      scene?.clear()
      environmentTarget?.dispose()
      renderer?.dispose()
      renderer?.domElement.remove()
    }
  }, [attempt, containerRef, modelUrl])

  return {
    phase: viewerState.phase,
    error: viewerState.error,
    retry,
    resetCamera,
    zoomBy,
    focusCamera,
    subscribeCameraChange,
    getScene,
  }
}
