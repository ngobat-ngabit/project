import type { Box3, Group, PerspectiveCamera, Vector3 } from 'three'

export type ViewerPhase = 'loading' | 'ready' | 'error'

export type ViewerErrorCode =
  | 'webgl-unavailable'
  | 'model-missing'
  | 'model-invalid'
  | 'model-parse-failed'
  | 'context-lost'
  | 'unknown'

export interface ViewerErrorInfo {
  code: ViewerErrorCode
  title: string
  detail: string
}

export type CameraChangeListener = () => void

export interface ViewerSceneHandle {
  camera: PerspectiveCamera
  modelRoot: Group
  canvas: HTMLCanvasElement
  /** Model bounds in the model root's local space, after centering. */
  bounds: Box3
}

export interface ViewerCameraApi {
  /** Return the camera to the initial view direction at the current viewport's fit distance. */
  resetCamera: () => void
  /** Multiply the camera distance to the orbit target. Values above 1 zoom out, below 1 zoom in. */
  zoomBy: (factor: number) => void
  /** Gently orbit toward a world-space anchor. Manual camera input cancels the motion. */
  focusCamera: (worldPosition: Vector3) => void
  /** Subscribe to camera and viewport changes. Returns an unsubscribe function. */
  subscribeCameraChange: (listener: CameraChangeListener) => () => void
}

export interface UseThreeViewerResult extends ViewerCameraApi {
  phase: ViewerPhase
  error: ViewerErrorInfo | null
  retry: () => void
  /** Returns the live scene objects while the viewer is ready, otherwise null. */
  getScene: () => ViewerSceneHandle | null
}
