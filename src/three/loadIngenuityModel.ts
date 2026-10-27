import { Box3, Group, Sphere, Vector3 } from 'three'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { disposeObject3D } from './dispose'
import { ViewerError } from './errors'

const GLB_MAGIC = 0x46546c67
const GLB_JSON_CHUNK_TYPE = 0x4e4f534a
const DRACO_EXTENSION = 'KHR_draco_mesh_compression'
const MESHOPT_EXTENSION = 'EXT_meshopt_compression'

export interface LoadedIngenuityModel {
  object: Group
  size: Vector3
  radius: number
}

interface GlbExtensions {
  used: string[]
  required: string[]
}

function invalidModel(detail: string): ViewerError {
  return new ViewerError({
    code: 'model-invalid',
    title: 'The model file is not valid',
    detail,
  })
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : []
}

function readGlbExtensions(buffer: ArrayBuffer): GlbExtensions {
  if (buffer.byteLength < 20) {
    throw invalidModel('The file is too small to be a GLB model.')
  }

  const view = new DataView(buffer)

  if (view.getUint32(0, true) !== GLB_MAGIC) {
    throw invalidModel('The file does not start with a glTF binary header.')
  }

  if (view.getUint32(4, true) !== 2) {
    throw invalidModel('Only glTF 2.0 binary files are supported.')
  }

  const jsonLength = view.getUint32(12, true)
  const jsonType = view.getUint32(16, true)

  if (jsonType !== GLB_JSON_CHUNK_TYPE || jsonLength === 0 || 20 + jsonLength > buffer.byteLength) {
    throw invalidModel('The GLB file does not contain a readable JSON chunk.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)))
  } catch {
    throw invalidModel('The GLB file contains invalid JSON metadata.')
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw invalidModel('The GLB metadata is not a JSON object.')
  }

  const record = parsed as Record<string, unknown>
  const asset = record.asset

  if (
    typeof asset !== 'object' ||
    asset === null ||
    (asset as Record<string, unknown>).version !== '2.0'
  ) {
    throw invalidModel('The file is not a glTF 2.0 asset.')
  }

  return {
    used: readStringArray(record.extensionsUsed),
    required: readStringArray(record.extensionsRequired),
  }
}

async function fetchModelBuffer(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  let response: Response
  try {
    response = await fetch(url, { signal, cache: 'no-store' })
  } catch (error) {
    if (signal.aborted) {
      throw error
    }

    throw new ViewerError({
      code: 'model-missing',
      title: 'The model could not be loaded',
      detail: `The request for ${url} failed. Check that public/models/ingenuity.glb exists.`,
    })
  }

  if (!response.ok) {
    throw new ViewerError({
      code: 'model-missing',
      title: 'The model could not be loaded',
      detail: `The server returned HTTP ${response.status}. Check that public/models/ingenuity.glb exists.`,
    })
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  if (contentType.includes('text/html')) {
    throw new ViewerError({
      code: 'model-missing',
      title: 'The model file is missing',
      detail:
        'The server returned an HTML page instead of a 3D model. Make sure public/models/ingenuity.glb exists and restart the dev server.',
    })
  }

  let buffer: ArrayBuffer
  try {
    buffer = await response.arrayBuffer()
  } catch (error) {
    if (signal.aborted) {
      throw error
    }

    throw new ViewerError({
      code: 'model-missing',
      title: 'The model could not be read',
      detail: 'The download was interrupted before the model file was complete.',
    })
  }

  if (buffer.byteLength < 20) {
    throw invalidModel('The model file is empty or incomplete.')
  }

  return buffer
}

function usesExtension(extensions: GlbExtensions, name: string): boolean {
  return extensions.used.includes(name) || extensions.required.includes(name)
}

export async function loadIngenuityModel(
  url: string,
  signal: AbortSignal,
): Promise<LoadedIngenuityModel> {
  const buffer = await fetchModelBuffer(url, signal)
  const extensions = readGlbExtensions(buffer)
  const loader = new GLTFLoader()
  let dracoLoader: DRACOLoader | null = null

  if (usesExtension(extensions, DRACO_EXTENSION)) {
    dracoLoader = new DRACOLoader()
    dracoLoader.setDecoderPath(`${import.meta.env.BASE_URL}draco/`)
    loader.setDRACOLoader(dracoLoader)
  }

  if (usesExtension(extensions, MESHOPT_EXTENSION)) {
    const { MeshoptDecoder } = await import(
      'three/examples/jsm/libs/meshopt_decoder.module.js'
    )

    if (!MeshoptDecoder.supported) {
      throw new ViewerError({
        code: 'model-parse-failed',
        title: 'This model cannot be displayed',
        detail: 'The browser does not support Meshopt-compressed geometry.',
      })
    }

    loader.setMeshoptDecoder(MeshoptDecoder)
  }

  let gltf: GLTF
  try {
    gltf = await loader.parseAsync(buffer, `${import.meta.env.BASE_URL}models/`)
  } catch (error) {
    if (signal.aborted) {
      throw error
    }

    throw new ViewerError({
      code: 'model-parse-failed',
      title: 'The model could not be read',
      detail:
        error instanceof Error ? error.message : 'The 3D model could not be parsed.',
    })
  } finally {
    dracoLoader?.dispose()
  }

  if (signal.aborted) {
    disposeObject3D(gltf.scene)
    throw new DOMException('The model load was cancelled.', 'AbortError')
  }

  gltf.scene.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(gltf.scene)

  if (bounds.isEmpty()) {
    disposeObject3D(gltf.scene)
    throw invalidModel('The model contains no visible geometry.')
  }

  const size = bounds.getSize(new Vector3())
  const sphere = bounds.getBoundingSphere(new Sphere())

  if (!Number.isFinite(sphere.radius) || sphere.radius <= 0) {
    disposeObject3D(gltf.scene)
    throw invalidModel('The model has an invalid bounding volume.')
  }

  const model = new Group()
  model.name = 'IngenuityModel'
  model.add(gltf.scene)

  // Work in the wrapper's local space so centering does not depend on the
  // model's original transform.
  gltf.scene.position.sub(sphere.center)
  model.updateMatrixWorld(true)

  return {
    object: model,
    size,
    radius: sphere.radius,
  }
}
