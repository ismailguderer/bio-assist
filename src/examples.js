import { toThreeLetter } from './seq.js'

const DNA = '>Example\nATGAGTAAAGGAGAAGAACTTTTCACTGGAGTTGTCCCAATTCTTGTTGAATTAGATGGTGATGTTAATGGGCACAAATTTTCTGTCAGTGGAGAGGGTGAAGGTGATGCAACATACGGAAAACTTACC'
const RESIDUES = 'MSKGEELFTGVVPILVELDGDVNGHKFSVSGEGEGDATYGKLT'
const PROTEIN = `>Example\n${RESIDUES}`

/** Values that fill an empty tool, by its storage key. A function gets the state, for tools with modes. */
const EXAMPLES = {
  molarity: { compound: '', mass: '', mw: '58.44', vol: '100', volUnit: 'mL', conc: '150', concUnit: 'mM', massUnit: 'mg' },
  dilution: { c1: '1000', c1Unit: 'mM', c2: '500', c2Unit: 'µM', v2: '10', v2Unit: 'mL', v1: '', v1Unit: 'µL' },
  reagents: { target: '1', targetUnit: 'M', volume: '100', volumeUnit: 'mL' },
  primers: { nmol: '25' },
  nucleic: { molecule: 'dsDNA', length: '3000', mass: '100', massUnit: 'ng', moles: '', copies: '' },
  a260: { molecule: 'dsDNA', a260: '0.5', a280: '0.27', a230: '0.24', elution: '50' },
  ligation: { vectorBp: '5000', insertBp: '1000' },
  seqtools: { text: DNA },
  translate: (s) => ({ text: s.mode === 'back' ? PROTEIN : DNA }),
  protein: (s) => ({ text: s.notation === 'three' ? `>Example\n${toThreeLetter(RESIDUES)}` : PROTEIN }),
  oligo: { fwd: 'GTAAAACGACGGCCAGT', rev: 'CAGGAAACAGCTATGAC' },
  qpcr: { samples: '6' },
  seeding: (s) => (s.method === 'counter' ? { density: '900000', perWell: '50000' } : { live: '180', dead: '12', perWell: '50000' }),
  units: (s) => ({
    conc: { mw: '150000', mass: '100', massUnit: 'µg/mL', molar: '' },
    size: { molecule: 'dsDNA', length: '3000', kda: '' },
    od: { od: '0.6', cells: '' },
    rcf: { radius: '8.4', rpm: '13000', rcf: '' },
  }[s.mode]),
}

/** The example for a tool, or null once anything it would overwrite has been typed. */
export function exampleFor(key, state, initial) {
  const entry = EXAMPLES[key]
  const patch = typeof entry === 'function' ? entry(state) : entry
  if (!patch) return null
  const untouched = Object.keys(patch).every((k) => !(k in initial) || state[k] === initial[k])
  return untouched ? patch : null
}
