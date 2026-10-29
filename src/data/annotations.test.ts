import { describe, expect, it } from 'vitest'
import {
  annotations,
  validateAnnotations,
  type Annotation,
  type AnnotationAnchor,
} from './annotations'

function makeAnchor(overrides: Partial<AnnotationAnchor> = {}): AnnotationAnchor {
  return {
    id: 'anchor',
    label: 'anchor label',
    position: [0.5, 0.5, 0.5],
    anchorSource: 'manual',
    representative: true,
    anchorNote: 'Representative marker.',
    ...overrides,
  }
}

function makeAnnotation(overrides: Partial<Annotation> = {}): Annotation {
  return {
    id: 'component',
    title: 'Component',
    category: 'avionics',
    description: 'A sourced description.',
    anchors: [makeAnchor()],
    sourceUrls: ['https://www.nasa.gov/example'],
    ...overrides,
  }
}

describe('annotation data', () => {
  it('keeps the shipped data valid', () => {
    expect(validateAnnotations()).toEqual([])
    expect(annotations).toHaveLength(7)
    expect(annotations.flatMap((annotation) => annotation.anchors)).toHaveLength(8)
  })

  it('requires an id, label, position, and anchor disclosure on every anchor', () => {
    const annotationsWithIssues = [
      makeAnnotation({
        anchors: [
          makeAnchor({
            id: '',
            label: '',
            position: [1.2, 0.5, 0.5],
            anchorNote: '',
          }),
        ],
      }),
    ]

    expect(validateAnnotations(annotationsWithIssues)).toEqual(
      expect.arrayContaining([
        'component: an anchor has an empty id.',
        ': anchor label is empty.',
        ': anchorNote is empty.',
        ': position must contain three numbers in the 0..1 range.',
      ]),
    )
  })

  it('rejects duplicate annotation and anchor ids', () => {
    const entry = makeAnnotation()
    const issues = validateAnnotations([entry, entry])

    expect(issues).toContain('Duplicate annotation id: component')
    expect(issues).toContain('Duplicate anchor id: anchor')
  })

  it('requires mesh anchors to name their mesh', () => {
    const entry = makeAnnotation({
      anchors: [
        makeAnchor({
          anchorSource: 'mesh',
          representative: false,
          meshName: '',
        }),
      ],
    })

    expect(validateAnnotations([entry])).toContain(
      'anchor: mesh anchors require a meshName.',
    )
  })

  it('requires at least one HTTP(S) source', () => {
    const entry = makeAnnotation({
      sourceUrls: ['mailto:team@example.com'],
    })

    expect(validateAnnotations([entry])).toContain(
      'component: invalid source URL: mailto:team@example.com',
    )
  })
})
