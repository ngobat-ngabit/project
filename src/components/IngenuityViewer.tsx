import { useRef, type ReactNode } from 'react'
import { useInspection } from '../hooks/useInspection'
import { useMediaQuery } from '../hooks/useMediaQuery'
import { useThreeViewer } from '../hooks/useThreeViewer'
import { AnnotationCards, HotspotLayer } from './InspectionLayer'
import './IngenuityViewer.css'

const DEFAULT_MODEL_URL = `${import.meta.env.BASE_URL}models/ingenuity.glb`
const COMPACT_QUERY = '(max-width: 1100px)'
const ZOOM_IN_FACTOR = 0.86
const ZOOM_OUT_FACTOR = 1.16

export interface IngenuityViewerProps {
  modelUrl?: string
  className?: string
}

function ViewerIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

function ResetCameraIcon() {
  return (
    <ViewerIcon>
      <path d="M4 4v6h6" />
      <path d="M4.7 14a8 8 0 1 0 .8-6.1L4 10" />
    </ViewerIcon>
  )
}

function ZoomInIcon() {
  return (
    <ViewerIcon>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6" />
    </ViewerIcon>
  )
}

function ZoomOutIcon() {
  return (
    <ViewerIcon>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5M7.5 10.5h6" />
    </ViewerIcon>
  )
}

function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <ViewerIcon>
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="3" />
      {hidden ? <path d="m4 4 16 16" /> : null}
    </ViewerIcon>
  )
}

function ResetInspectionIcon() {
  return (
    <ViewerIcon>
      <path d="M4 6h16M9 6V4h6v2M7 6l1 14h8l1-14M10 10v6M14 10v6" />
    </ViewerIcon>
  )
}

function ToolbarButton({
  label,
  onClick,
  disabled = false,
  pressed,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="viewer-toolbar__button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}

function formatProgress(value: number): string {
  return String(value).padStart(2, '0')
}

export function IngenuityViewer({
  modelUrl = DEFAULT_MODEL_URL,
  className,
}: IngenuityViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const compact = useMediaQuery(COMPACT_QUERY)
  const {
    phase,
    error,
    retry,
    resetCamera,
    zoomBy,
    focusCamera,
    subscribeCameraChange,
    getScene,
  } = useThreeViewer(containerRef, modelUrl)
  const inspection = useInspection({
    enabled: phase === 'ready',
    compact,
    getScene,
    subscribeCameraChange,
    focusCamera,
    stageRef: containerRef,
  })
  const rootClassName = className
    ? `ingenuity-viewer ${className}`
    : 'ingenuity-viewer'
  const canResetInspection =
    inspection.hasOpenCards || inspection.exploredCount > 0
  const activeCard = inspection.openCards.find(
    (card) => card.annotation.id === inspection.activeAnnotationId,
  )

  return (
    <section className={rootClassName} aria-label="Ingenuity Mars Helicopter 3D viewer">
      {phase === 'ready' ? (
        <>
          <div className="viewer-toolbar" role="toolbar" aria-label="Viewer controls">
            <ToolbarButton label="Reset camera" onClick={resetCamera}>
              <ResetCameraIcon />
            </ToolbarButton>
            <ToolbarButton
              label="Zoom in"
              onClick={() => {
                zoomBy(ZOOM_IN_FACTOR)
              }}
            >
              <ZoomInIcon />
            </ToolbarButton>
            <ToolbarButton
              label="Zoom out"
              onClick={() => {
                zoomBy(ZOOM_OUT_FACTOR)
              }}
            >
              <ZoomOutIcon />
            </ToolbarButton>
            <ToolbarButton
              label={
                inspection.annotationsVisible
                  ? 'Hide annotations'
                  : 'Show annotations'
              }
              onClick={inspection.toggleAnnotations}
              pressed={inspection.annotationsVisible}
            >
              <EyeIcon hidden={!inspection.annotationsVisible} />
            </ToolbarButton>
            <ToolbarButton
              label="Reset inspection"
              onClick={inspection.resetInspection}
              disabled={!canResetInspection}
            >
              <ResetInspectionIcon />
            </ToolbarButton>
          </div>

          <div
            className="explorer-progress"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <span className="explorer-progress__value" aria-hidden="true">
              {formatProgress(inspection.exploredCount)} /{' '}
              {formatProgress(inspection.totalCount)}
            </span>
            <span className="explorer-progress__label" aria-hidden="true">
              Components explored
            </span>
            <span className="sr-only">
              {inspection.exploredCount} of {inspection.totalCount} components
              explored
            </span>
          </div>

          <p
            className="sr-only"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {activeCard
              ? `${activeCard.annotation.title}. ${activeCard.annotation.description}`
              : ''}
          </p>
        </>
      ) : null}

      <div ref={containerRef} className="ingenuity-viewer__stage">
        {phase === 'ready' && inspection.annotationsVisible ? (
          <HotspotLayer inspection={inspection} compact={compact} />
        ) : null}
      </div>

      {phase === 'ready' && inspection.annotationsVisible ? (
        <AnnotationCards inspection={inspection} compact={compact} />
      ) : null}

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
    </section>
  )
}
