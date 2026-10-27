export type AnnotationCategory =
  | 'rotors'
  | 'antenna'
  | 'solar'
  | 'batteries'
  | 'avionics'
  | 'legs'
  | 'cameras'

export type AnchorSource = 'mesh' | 'manual'

export type NormalizedPosition = readonly [number, number, number]

export interface AnnotationAnchor {
  id: string
  /** Short label used by the hotspot's accessible name. */
  label: string
  /** Position on the model bounding box, 0..1 on each axis. */
  position: NormalizedPosition
  anchorSource: AnchorSource
  /** One anchor stands in for a component or for internal hardware. */
  representative: boolean
  /** Present for mesh-based anchors; missing meshes fall back to the normalized position. */
  meshName?: string
}

export interface Annotation {
  id: string
  title: string
  category: AnnotationCategory
  description: string
  anchors: readonly AnnotationAnchor[]
  sourceUrls: readonly string[]
}

export const CATEGORY_LABELS: Record<AnnotationCategory, string> = {
  rotors: 'Rotor system',
  antenna: 'Communications',
  solar: 'Power',
  batteries: 'Power',
  avionics: 'Avionics & body',
  legs: 'Landing gear',
  cameras: 'Cameras & sensors',
}

const SOURCES = {
  quickFacts: 'https://www.jpl.nasa.gov/news/press_kits/ingenuity/landing/quick_facts',
  spacecraft: 'https://www.jpl.nasa.gov/news/press_kits/ingenuity/landing/mission/spacecraft',
  solarArray:
    'https://science.nasa.gov/photojournal/mars-helicopters-solar-array-as-seen-by-perseverances-mastcam-z/',
  buildHelicopter:
    'https://www.nasa.gov/wp-content/uploads/2020/06/build_your_own_mars_helicopter.pdf',
  flightSensors:
    'https://www.nasa.gov/missions/mars-2020-perseverance/ingenuity-helicopter/nasas-ingenuity-mars-helicopter-captures-video-of-record-flight/',
} as const

export const annotations: readonly Annotation[] = [
  {
    id: 'rotors',
    title: 'Rotor system',
    category: 'rotors',
    description:
      "Ingenuity's rotor system has four carbon-fiber blades arranged as two counter-rotating rotors. Each rotor spans about 4 feet (1.2 meters) and spins at roughly 2,400 rpm.",
    anchors: [
      {
        id: 'rotor-upper',
        label: 'upper rotor',
        position: [0.651, 0.799, 0.852],
        anchorSource: 'mesh',
        representative: false,
        meshName: 'rotors_01',
      },
      {
        id: 'rotor-lower',
        label: 'lower rotor',
        position: [0.303, 0.629, 0.641],
        anchorSource: 'mesh',
        representative: false,
        meshName: 'rotors_02',
      },
    ],
    sourceUrls: [SOURCES.spacecraft, SOURCES.quickFacts],
  },
  {
    id: 'antenna',
    title: 'Antenna',
    category: 'antenna',
    description:
      "A small antenna on top of the solar panel carried Ingenuity's UHF radio link to Perseverance, which relayed commands and data to Earth. This model omits the thin antenna mast, so the marker shows its mounting area.",
    anchors: [
      {
        id: 'antenna-mount',
        label: 'antenna mounting area',
        position: [0.442, 0.999, 0.652],
        anchorSource: 'manual',
        representative: true,
      },
    ],
    sourceUrls: [SOURCES.spacecraft, SOURCES.buildHelicopter],
  },
  {
    id: 'solar',
    title: 'Solar array',
    category: 'solar',
    description:
      'The solar array sits above the rotor system and charges six lithium-ion batteries. The panel is roughly 425 by 165 millimeters, and its cells were optimized for the Martian solar spectrum.',
    anchors: [
      {
        id: 'solar-panel',
        label: 'solar array',
        position: [0.562, 0.999, 0.389],
        anchorSource: 'mesh',
        representative: false,
        meshName: 'solar_panel',
      },
    ],
    sourceUrls: [SOURCES.spacecraft, SOURCES.solarArray],
  },
  {
    id: 'batteries',
    title: 'Battery pack',
    category: 'batteries',
    description:
      'Ingenuity carried six lithium-ion batteries inside its fuselage. The solar array recharged them daily; they powered heaters through cold Martian nights, and the helicopter used about 350 watts during flight.',
    anchors: [
      {
        id: 'battery-pack',
        label: 'battery pack location inside the fuselage',
        position: [0.589, 0.32, 0.466],
        anchorSource: 'manual',
        representative: true,
      },
    ],
    sourceUrls: [SOURCES.spacecraft, SOURCES.solarArray],
  },
  {
    id: 'avionics',
    title: 'Avionics & fuselage',
    category: 'avionics',
    description:
      'The fuselage is about 13.6 by 19.5 by 16.3 centimeters, roughly the size of a tissue box. It houses the computers, batteries, sensors, heaters, and telecommunications hardware.',
    anchors: [
      {
        id: 'fuselage',
        label: 'fuselage',
        position: [0.502, 0.474, 0.586],
        anchorSource: 'mesh',
        representative: false,
        meshName: 'bus',
      },
    ],
    sourceUrls: [SOURCES.spacecraft],
  },
  {
    id: 'legs',
    title: 'Landing legs',
    category: 'legs',
    description:
      'Four carbon-composite legs, each about 1.26 feet (0.384 meters) long, gave Ingenuity about 5.1 inches (0.13 meters) of clearance above the surface.',
    anchors: [
      {
        id: 'leg-front-right',
        label: 'front right landing leg',
        position: [0.75, 0.216, 0.712],
        anchorSource: 'mesh',
        representative: true,
        meshName: 'leg_03',
      },
    ],
    sourceUrls: [SOURCES.spacecraft],
  },
  {
    id: 'cameras',
    title: 'Cameras & navigation sensors',
    category: 'cameras',
    description:
      'A black-and-white 0.5-megapixel navigation camera looked downward from the fuselage bottom, while a color 13-megapixel terrain camera faced the horizon from a bottom edge. An inertial measurement unit and laser range finder also fed the navigation system. This marker sits on the lower front edge; the downward-facing camera is underneath.',
    anchors: [
      {
        id: 'camera-bay',
        label: 'camera and sensor bay on the lower front edge',
        position: [0.502, 0.268, 0.586],
        anchorSource: 'manual',
        representative: true,
      },
    ],
    sourceUrls: [SOURCES.spacecraft, SOURCES.flightSensors],
  },
]

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

/**
 * Returns human-readable problems, or an empty array when the annotation data
 * satisfies the Phase 2 data requirements.
 */
export function validateAnnotations(entries: readonly Annotation[] = annotations): string[] {
  const issues: string[] = []
  const seenAnnotationIds = new Set<string>()
  const seenAnchorIds = new Set<string>()

  for (const entry of entries) {
    if (!entry.id.trim()) {
      issues.push('An annotation has an empty id.')
    } else if (seenAnnotationIds.has(entry.id)) {
      issues.push(`Duplicate annotation id: ${entry.id}`)
    }
    seenAnnotationIds.add(entry.id)

    if (!entry.title.trim()) {
      issues.push(`${entry.id}: title is empty.`)
    }

    if (!entry.description.trim()) {
      issues.push(`${entry.id}: description is empty.`)
    }

    if (entry.anchors.length === 0) {
      issues.push(`${entry.id}: at least one anchor is required.`)
    }

    if (entry.sourceUrls.length === 0) {
      issues.push(`${entry.id}: at least one source URL is required.`)
    }

    for (const sourceUrl of entry.sourceUrls) {
      if (!isHttpUrl(sourceUrl)) {
        issues.push(`${entry.id}: invalid source URL: ${sourceUrl}`)
      }
    }

    for (const anchor of entry.anchors) {
      if (!anchor.id.trim()) {
        issues.push(`${entry.id}: an anchor has an empty id.`)
      } else if (seenAnchorIds.has(anchor.id)) {
        issues.push(`Duplicate anchor id: ${anchor.id}`)
      }
      seenAnchorIds.add(anchor.id)

      if (!anchor.label.trim()) {
        issues.push(`${anchor.id}: anchor label is empty.`)
      }

      if (
        anchor.position.length !== 3 ||
        anchor.position.some((coordinate) => !Number.isFinite(coordinate)) ||
        anchor.position.some((coordinate) => coordinate < 0 || coordinate > 1)
      ) {
        issues.push(`${anchor.id}: position must contain three numbers in the 0..1 range.`)
      }

      if (anchor.anchorSource === 'mesh' && !anchor.meshName?.trim()) {
        issues.push(`${anchor.id}: mesh anchors require a meshName.`)
      }
    }
  }

  return issues
}
