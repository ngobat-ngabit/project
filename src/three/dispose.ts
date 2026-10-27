import { Material, Texture, type Object3D } from 'three'

interface RenderableObject extends Object3D {
  geometry?: { dispose: () => void }
  material?: Material | Material[]
}

function disposeMaterial(material: Material, disposedTextures: Set<Texture>): void {
  for (const value of Object.values(material) as unknown[]) {
    if (value instanceof Texture && !disposedTextures.has(value)) {
      disposedTextures.add(value)
      value.dispose()
    }
  }

  material.dispose()
}

/** Dispose every geometry, material, and texture reachable from the object. */
export function disposeObject3D(root: Object3D): void {
  const disposedMaterials = new Set<Material>()
  const disposedTextures = new Set<Texture>()

  root.traverse((object) => {
    const renderable = object as RenderableObject
    renderable.geometry?.dispose()

    const material = renderable.material
    if (Array.isArray(material)) {
      for (const entry of material) {
        if (!disposedMaterials.has(entry)) {
          disposedMaterials.add(entry)
          disposeMaterial(entry, disposedTextures)
        }
      }
    } else if (material instanceof Material && !disposedMaterials.has(material)) {
      disposedMaterials.add(material)
      disposeMaterial(material, disposedTextures)
    }
  })
}
