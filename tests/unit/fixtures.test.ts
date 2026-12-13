import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expandCycle } from '../../src/music/expand'
import { mustCompile } from './helpers'

type Fixture = { source: string; cycle: number; expected: [string, number, number][] }
const fixtures: Fixture[] = JSON.parse(readFileSync(resolve(__dirname, '../fixtures.json'), 'utf8'))

describe('fixtures.json (§9)', () => {
  it('có 8 fixture', () => expect(fixtures).toHaveLength(8))
  for (const f of fixtures) {
    it(`${f.source} @ ô ${f.cycle}`, () => {
      const p = mustCompile(f.source)
      const evs = expandCycle(p, f.cycle)
      // Với struct, token là tên hợp âm (span đầu tiên).
      const got = evs.map((e) => [f.source.slice(e.spans[0].from, e.spans[0].to), e.start, e.length])
      expect(got).toEqual(f.expected)
    })
  }
})
