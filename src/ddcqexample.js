// Made-up run: four groups of three, two reference and two target genes, standards, NTCs,
// one well without a Cq and one replicate that strays.

const GROUPS = ['WT', 'WT LPS', 'KO', 'KO LPS']
// mean Cq per group, and the efficiency of the primer pair
const GENES = {
  GAPDH: { cq: [18.1, 18.2, 18.0, 18.2], e: 0.98 },
  ACTB: { cq: [19.6, 19.5, 19.7, 19.6], e: 1.01 },
  IL6: { cq: [29.0, 26.2, 29.2, 27.6], e: 0.94 },
  IL10: { cq: [29.3, 28.0, 29.1, 27.1], e: 0.92 },
}
const LOADING = [0, 0.35, -0.3]   // cDNA input of each biological replicate
const BIOLOGY = [[0.05, -0.2, 0.15], [-0.25, 0.1, 0.2], [0.2, -0.05, -0.15], [-0.1, 0.3, -0.2]]
const NOISE = [-0.07, 0.05, 0.09, -0.03, 0.02, -0.08]
// how far each standard of a gene lies from its line, in cycles
const SCATTER = { GAPDH: [-0.08, 0.14, -0.05, -0.02], ACTB: [0.12, -0.2, 0.03, 0.08], IL6: [-0.15, 0.1, 0.19, -0.12], IL10: [0.2, -0.13, -0.22, 0.16] }

export function exampleData() {
  const lines = ['Sample\tTarget\tCq']
  let well = 0
  const add = (sample, target, cq) => lines.push(`${sample}\t${target}\t${cq === null ? 'Undetermined' : cq.toFixed(2)}`)
  GROUPS.forEach((group, g) => LOADING.forEach((load, r) => {
    Object.entries(GENES).forEach(([gene, { cq }], t) => {
      for (let rep = 0; rep < 2; rep++) {
        const own = cq[g] + load + (t > 1 ? BIOLOGY[g][r] * (t === 2 ? 1 : -0.8) : 0) + NOISE[well++ % NOISE.length]
        const sample = `${group}_${r + 1}`
        const lost = sample === 'WT_3' && gene === 'IL6' && rep === 1
        const stray = sample === 'KO LPS_2' && gene === 'IL6' && rep === 1
        add(sample, gene, lost ? null : own + (stray ? 1.1 : 0))
      }
    })
  }))
  for (const [gene, { cq, e }] of Object.entries(GENES)) {
    ;[100, 10, 1, 0.1].forEach((q, i) => add(`STD ${q}`, gene, Math.min(...cq) - 2 - Math.log10(q / 10) / Math.log10(1 + e) + SCATTER[gene][i]))
    add('NTC', gene, null)
  }
  return lines.join('\n')
}
