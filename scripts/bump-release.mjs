#!/usr/bin/env node
/**
 * Safe release version bump helper for ScriptureShow.
 * Usage:
 *   npm run release -- patch         (1.0.0 -> 1.0.1)
 *   npm run release -- minor         (1.0.0 -> 1.1.0)
 *   npm run release -- major         (1.0.0 -> 2.0.0)
 *   npm run release -- 1.2.3         (explicit semver)
 *   npm run release -- --dry-run patch
 * Never pushes automatically; prints exact push command when done.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const noGit = args.includes('--no-git')
const target = args.find((a) => !a.startsWith('--'))

if (!target) {
  console.error('Usage: npm run release -- [--dry-run] [--no-git] <patch|minor|major|x.y.z>')
  process.exit(1)
}

const pkgPath = path.resolve(process.cwd(), 'package.json')
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
const cur = String(pkg.version || '1.0.0')
const parts = cur.split('.').map(Number)
if (parts.length !== 3 || parts.some((n) => !Number.isInteger(n) || n < 0)) {
  console.error(`Invalid current version in package.json: ${cur}`)
  process.exit(1)
}

let next = ''
if (target === 'patch') next = `${parts[0]}.${parts[1]}.${parts[2] + 1}`
else if (target === 'minor') next = `${parts[0]}.${parts[1] + 1}.0`
else if (target === 'major') next = `${parts[0] + 1}.0.0`
else if (/^\d+\.\d+\.\d+$/.test(target)) next = target
else {
  console.error(`Invalid release target: ${target}. Use patch, minor, major, or x.y.z`)
  process.exit(1)
}

console.log(`Release version: v${cur} -> v${next}${dryRun ? ' (dry-run)' : ''}`)
if (dryRun) process.exit(0)

pkg.version = next
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')

if (!noGit) {
  const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim()
  if (dirty.split(/\r?\n/).some((l) => !l.endsWith('package.json'))) {
    console.warn('Warning: other modified/untracked files exist; only staging package.json.')
  }
  execSync('git add package.json', { stdio: 'inherit' })
  execSync(`git commit -m "chore(release): v${next}"`, { stdio: 'inherit' })
  execSync(`git tag -a v${next} -m "Release v${next}"`, { stdio: 'inherit' })
}

console.log(`\nDone! Push when ready to trigger GitHub Release + Auto-Update:\n  git push origin main --tags`)
