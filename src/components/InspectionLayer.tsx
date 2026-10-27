import { annotations, CATEGORY_LABELS } from '../data/annotations'
import type { InspectionController, OpenAnnotationCard } from '../hooks/useInspection'

interface HotspotLayerProps {
  inspection: InspectionController
}

interface AnnotationCardsProps {
  inspection: InspectionController
}

function AnnotationCard({
  card,
  index,
  active,
  inspection,
}: {
  card: OpenAnnotationCard
  index: number
  active: boolean
  inspection: InspectionController
}) {
  const { annotation } = card
  const titleId = `annotation-card-title-${annotation.id}`

  return (
    <article
      className={`annotation-card${active ? ' annotation-card--active' : ''}`}
      aria-labelledby={titleId}
      ref={(element) => {
        inspection.setCardRef(annotation.id, element)
      }}
    >
      <div className="annotation-card__topline">
        <p className="annotation-card__category">
          {CATEGORY_LABELS[annotation.category]}
        </p>
        <button
          type="button"
          className="annotation-card__close"
          aria-label={`Close ${annotation.title} card`}
          onClick={() => {
            inspection.closeCard(annotation.id)
          }}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>

      <h2 className="annotation-card__title" id={titleId}>
        {annotation.title}
      </h2>
      <p className="annotation-card__description">{annotation.description}</p>

      <p className="annotation-card__sources">
        Sources:{' '}
        {annotation.sourceUrls.map((sourceUrl, sourceIndex) => (
          <a
            key={sourceUrl}
            className="annotation-card__source-link"
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`NASA source ${sourceIndex + 1} for ${annotation.title} (opens in a new tab)`}
          >
            [{sourceIndex + 1}]
          </a>
        ))}
      </p>
      <span className="annotation-card__index" aria-hidden="true">
        {String(index + 1).padStart(2, '0')}
      </span>
    </article>
  )
}

export function HotspotLayer({ inspection }: HotspotLayerProps) {
  return (
    <div className="ingenuity-viewer__annotations">
      <svg
        className="ingenuity-viewer__connector-lines"
        aria-hidden="true"
        focusable="false"
      >
        {inspection.openCards.map(({ annotation }) => (
          <line
            key={annotation.id}
            className="ingenuity-viewer__connector-line"
            ref={(element) => {
              inspection.setLineRef(annotation.id, element)
            }}
          />
        ))}
      </svg>

      {annotations.flatMap((annotation) =>
        annotation.anchors.map((anchor) => {
          const selected = inspection.selectedAnchorIds.has(anchor.id)
          const occluded = inspection.occludedAnchorIds.has(anchor.id)
          const classNames = [
            'ingenuity-viewer__hotspot',
            selected ? 'ingenuity-viewer__hotspot--selected' : '',
            occluded ? 'ingenuity-viewer__hotspot--occluded' : '',
          ]
            .filter(Boolean)
            .join(' ')

          return (
            <button
              key={anchor.id}
              type="button"
              className={classNames}
              aria-label={`${annotation.title}: ${anchor.label}`}
              aria-pressed={selected}
              data-anchor-id={anchor.id}
              ref={(element) => {
                inspection.setHotspotRef(anchor.id, element)
              }}
              onClick={(event) => {
                // Pointer activation is handled after the controls' pointer
                // gesture settles. This path is for Enter/Space and assistive
                // technology, whose synthetic click has detail 0.
                if (event.detail === 0) {
                  inspection.selectAnchor(annotation.id, anchor.id)
                }
              }}
            >
              <span className="ingenuity-viewer__hotspot-dot" aria-hidden="true" />
              <span className="ingenuity-viewer__hotspot-label" aria-hidden="true">
                {annotation.title}
              </span>
            </button>
          )
        }),
      )}
    </div>
  )
}

export function AnnotationCards({ inspection }: AnnotationCardsProps) {
  if (!inspection.hasOpenCards) {
    return null
  }

  return (
    <div
      className="ingenuity-viewer__cards"
      role="region"
      aria-label="Component details"
      onScroll={() => {
        inspection.refreshOverlay()
      }}
    >
      {inspection.openCards.map((card, index) => (
        <AnnotationCard
          key={card.annotation.id}
          card={card}
          index={index}
          active={card.annotation.id === inspection.activeAnnotationId}
          inspection={inspection}
        />
      ))}
    </div>
  )
}
