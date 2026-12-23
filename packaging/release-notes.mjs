import fs from 'node:fs'
import path from 'node:path'
import { projectRoot } from '../src/config.mjs'

const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME
if (!tag) throw new Error('tag is required (argument or GITHUB_REF_NAME)')
const version = tag.replace(/^v/, '')
const changelog = fs.readFileSync(path.join(projectRoot, 'CHANGELOG.md'), 'utf8')
const lines = changelog.split('\n')
const start = lines.findIndex((line) => new RegExp(`^## \\[?${version.replaceAll('.', '\\.')}\\]?`).test(line))
if (start < 0) throw new Error(`CHANGELOG.md has no section for ${version}`)
let end = lines.length
for (let i = start + 1; i < lines.length; i += 1) {
  if (/^## /.test(lines[i])) {
    end = i
    break
  }
}
const body = lines.slice(start + 1, end).join('\n').trim()
if (!body) throw new Error(`CHANGELOG.md section for ${version} is empty`)
const output = path.join(projectRoot, 'release-notes.md')
fs.writeFileSync(output, `${body}\n`)
console.log(`wrote ${output} for ${tag}`)
