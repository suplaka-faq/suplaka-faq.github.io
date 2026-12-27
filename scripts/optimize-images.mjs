import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const IMAGES_DIR = path.resolve(process.cwd(), process.argv[2] || 'docs/public/images')
const RASTER_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

async function walk(dir) {
  const out = []
  const entries = await fs.readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlinks are not allowed in images directory: ${path.join(dir, entry.name)}`)
    }
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      out.push(...(await walk(full)))
    } else if (RASTER_EXTS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full)
    }
  }
  return out
}

async function main() {
  const files = await walk(IMAGES_DIR)
  let converted = 0
  let stripped = 0

  for (const file of files) {
    const ext = path.extname(file).toLowerCase()
    const raw = await fs.readFile(file)
    const meta = await sharp(raw).metadata()

    if (ext !== '.webp' || meta.format !== 'webp') {
      const target = file.slice(0, -ext.length) + '.webp'
      const out = await sharp(raw).rotate().webp({ quality: 84, effort: 5 }).toBuffer()
      await fs.writeFile(target, out)
      if (target !== file) await fs.unlink(file)
      converted++
      console.log(
        `  ✓ Converted ${path.relative(process.cwd(), file)} -> .webp (${(raw.length / 1024).toFixed(1)} KB -> ${(out.length / 1024).toFixed(1)} KB)`,
      )
    } else if (meta.exif || meta.xmp || meta.iptc || meta.icc || meta.hasProfile) {
      const out = await sharp(raw).rotate().webp({ quality: 84, effort: 5 }).toBuffer()
      await fs.writeFile(file, out)
      stripped++
      console.log(`  ✓ Stripped metadata from ${path.relative(process.cwd(), file)}`)
    }
  }

  console.log(`\nDone. Converted: ${converted}, metadata stripped: ${stripped}, checked total: ${files.length}.`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
