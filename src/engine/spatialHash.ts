// 2D spatial hash for broad-phase collision queries. Partitions the XZ plane into
// cells of `cellSize`. Insert items each frame, then query a radius to get nearby
// candidates — O(1) per lookup vs O(n) brute force.
//
//   const hash = createSpatialHash(4)      // 4-unit cells
//   hash.clear()
//   for (const e of enemies) hash.insert(e.x, e.z, e)
//   const near = hash.query(player.x, player.z, 2)  // everything within r=2
//
// Works for bullets, enemies, pickups — anything with an XZ position.

export function createSpatialHash<T = any>(cellSize = 4) {
  const inv = 1 / cellSize
  const cells = new Map<number, T[]>()

  function _key(cx: number, cz: number): number {
    return (cx * 73856093) ^ (cz * 19349663)
  }

  function _cell(x: number, z: number): number {
    return _key(Math.floor(x * inv), Math.floor(z * inv))
  }

  function clear() {
    cells.clear()
  }

  function insert(x: number, z: number, item: T) {
    const k = _cell(x, z)
    let bucket = cells.get(k)
    if (!bucket) { bucket = []; cells.set(k, bucket) }
    bucket.push(item)
  }

  function query(x: number, z: number, radius: number): T[] {
    const r = Math.ceil(radius * inv)
    const cx0 = Math.floor(x * inv)
    const cz0 = Math.floor(z * inv)
    const out: T[] = []
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const bucket = cells.get(_key(cx0 + dx, cz0 + dz))
        if (bucket) {
          for (let i = 0; i < bucket.length; i++) out.push(bucket[i])
        }
      }
    }
    return out
  }

  return { clear, insert, query, get cellCount() { return cells.size } }
}
