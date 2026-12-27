import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const DIST_IMAGES = path.resolve(process.cwd(), 'docs/.vitepress/dist/images')

function hasWebpMagic(buf) {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
}

async function walk(dir) {
  const out = []
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...(await walk(full)))
    } else if (entry.name.toLowerCase().endsWith('.webp')) {
      out.push(full)
    }
  }
  return out
}

async function main() {
  const files = await walk(DIST_IMAGES)
  let cleaned = 0
  for (const file of files) {
    const raw = await fs.readFile(file)
    if (!hasWebpMagic(raw)) {
      throw new Error(`Invalid WebP signature in ${path.relative(process.cwd(), file)}`)
    }
    const meta = await sharp(raw).metadata()
    if (meta.format !== 'webp') {
      throw new Error(`Expected WebP image in ${path.relative(process.cwd(), file)}, got ${meta.format}`)
    }
    if (meta.exif || meta.xmp || meta.iptc || meta.icc || meta.hasProfile) {
      const out = await sharp(raw).webp({ quality: 84, effort: 5 }).toBuffer()
      await fs.writeFile(file, out)
      cleaned++
    }
  }
  if (cleaned > 0) {
    console.log(`Scrubbed metadata from ${cleaned} image(s) in dist/images/.`)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
