import { useRef } from 'react'
import { useInspection } from '../hooks/useInspection'
import { useThreeViewer } from '../hooks/useThreeViewer'
import { AnnotationCards, HotspotLayer } from './InspectionLayer'
import './IngenuityViewer.css'

const DEFAULT_MODEL_URL = `${import.meta.env.BASE_URL}models/ingenuity.glb`

export interface IngenuityViewerProps {
  modelUrl?: string
  className?: string
}

export function IngenuityViewer({
  modelUrl = DEFAULT_MODEL_URL,
  className,
}: IngenuityViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { phase, error, retry, resetCamera, subscribeCameraChange, getScene } =
    useThreeViewer(containerRef, modelUrl)
  const inspection = useInspection({
    enabled: phase === 'ready',
    getScene,
    subscribeCameraChange,
    stageRef: containerRef,
  })
  const rootClassName = className
    ? `ingenuity-viewer ${className}`
    : 'ingenuity-viewer'

  return (
    <section className={rootClassName} aria-label="Ingenuity Mars Helicopter 3D viewer">
      <div ref={containerRef} className="ingenuity-viewer__stage">
        {phase === 'ready' ? <HotspotLayer inspection={inspection} /> : null}
      </div>

      {phase === 'ready' ? <AnnotationCards inspection={inspection} /> : null}

      {phase === 'loading' ? (
        <div className="ingenuity-viewer__overlay" role="status" aria-live="polite">
          <span className="ingenuity-viewer__spinner" aria-hidden="true" />
          <p className="ingenuity-viewer__overlay-title">Loading Ingenuity</p>
          <p className="ingenuity-viewer__overlay-detail">Preparing the 3D model…</p>
        </div>
      ) : null}

      {phase === 'error' && error ? (
        <div className="ingenuity-viewer__overlay" role="alert">
          <div className="ingenuity-viewer__error-panel">
            <p className="ingenuity-viewer__overlay-title">{error.title}</p>
            <p className="ingenuity-viewer__overlay-detail">{error.detail}</p>
            <button
              type="button"
              className="ingenuity-viewer__button"
              onClick={retry}
            >
              Retry
            </button>
          </div>
        </div>
      ) : null}

      <button
        type="button"
        className="ingenuity-viewer__reset-inspection"
        onClick={inspection.resetInspection}
        disabled={phase !== 'ready' || !inspection.hasOpenCards}
      >
        Reset inspection
      </button>

      <button
        type="button"
        className="ingenuity-viewer__reset"
        onClick={resetCamera}
        disabled={phase !== 'ready'}
      >
        Reset camera
      </button>
    </section>
  )
}
