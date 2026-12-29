/** Tool metadata, without components. `description` is shown in lists, `lead` on the tool's own page. */
export const GROUPS = ['Solutions', 'Nucleic Acids', 'Sequences', 'PCR', 'Gels', 'Cells', 'Conversions']

export const TOOLS = [
  { id: 'molarity', name: 'Molarity', group: 'Solutions', icon: '⚗️', description: 'Mass, molecular weight, volume, concentration: any three give the fourth.', lead: 'Weigh out a solution, or find its concentration.', keywords: 'mass weigh grams molar mol' },
  { id: 'dilution', name: 'Dilution', group: 'Solutions', icon: '💧', description: 'C₁V₁ = C₂V₂ in molar, mass, %, or × units.', lead: 'Make a working solution from a stock, in any unit.', keywords: 'c1v1 stock working 10x 1000x antibiotic' },
  { id: 'serial', name: 'Serial Dilution', group: 'Solutions', icon: '🔬', description: 'Dilution series with a pipetting table.', lead: 'Plan a dilution series and get a pipetting table.', keywords: 'series standard curve tubes' },
  { id: 'reagents', name: 'Concentrated Reagents', group: 'Solutions', icon: '🧴', description: 'Molarity of concentrated acids and bases, and how to dilute them.', lead: 'Dilute a concentrated acid or base.', keywords: 'hcl acid base density percent ammonia naoh' },
  { id: 'buffers', name: 'Buffers', group: 'Solutions', icon: '🧪', description: 'PBS, TAE, TBE, TE, LB, TBS at any volume and strength.', lead: 'Pick a buffer, then set the volume and strength.', keywords: 'recipe pbs tae tbe tbs lb te' },
  { id: 'primers', name: 'Primer Resuspension', group: 'Nucleic Acids', icon: '🧵', description: 'Water to add for a 100 µM stock, and working dilutions.', lead: 'Resuspend a new oligo, then make a working dilution.', keywords: 'oligo nmol resuspend primer stock' },
  { id: 'nucleic', name: 'DNA Mass ↔ Moles', group: 'Nucleic Acids', icon: '🧮', description: 'ng, pmol, and copy number from length.', lead: 'Convert mass, moles and copies.', keywords: 'ng pmol fmol copies copy number plasmid' },
  { id: 'a260', name: 'A260 Quantification', group: 'Nucleic Acids', icon: '📈', description: 'Concentration and purity ratios from absorbance.', lead: 'Get concentration and purity from absorbance readings.', keywords: 'nanodrop absorbance 260 280 230 purity' },
  { id: 'ligation', name: 'Ligation', group: 'Nucleic Acids', icon: '🔗', description: 'Insert amount for a chosen insert:vector molar ratio.', lead: 'Find how much insert to add for a chosen molar ratio.', keywords: 'cloning insert vector ratio' },
  { id: 'seqtools', name: 'Sequence Tools', group: 'Sequences', icon: '🔁', description: 'Complement, reverse complement, RNA and cDNA forms of a DNA or RNA sequence.', lead: 'Flip, complement or transcribe DNA and RNA.', keywords: 'reverse complement revcomp transcribe reverse transcribe cdna rna dna fasta gc content strand' },
  { id: 'translate', name: 'Translate & ORFs', group: 'Sequences', icon: '🔠', description: 'Six-frame translation, open reading frames, and protein back-translation.', lead: 'Translate, find ORFs, or back-translate.', keywords: 'translate protein codon orf open reading frame genetic code custom codon table selenocysteine frame back translate reverse translate start stop' },
  { id: 'protein', name: 'Protein Properties', group: 'Sequences', icon: '⚖️', description: 'Mass, pI, charge, extinction coefficient and composition of a protein.', lead: 'Mass, pI, charge, and A₂₈₀ concentration.', keywords: 'protein molecular weight mass kda pi isoelectric charge extinction coefficient a280 gravy composition three letter amino acid' },
  { id: 'oligo', name: 'Oligo Check', group: 'Sequences', icon: '🎯', description: 'Tm, GC and 3′ end checks for a primer or a primer pair.', lead: 'Check Tm, GC, hairpins and dimers.', keywords: 'primer tm melting temperature gc clamp hairpin dimer oligo pcr design' },
  { id: 'mastermix', name: 'Master Mix', group: 'PCR', icon: '🧬', description: 'PCR, qPCR, and RT master mixes from templates or your own.', lead: 'Use a template or build your own mix.', keywords: 'pcr qpcr rt cdna master mix reactions' },
  { id: 'qpcr', name: 'qPCR Plate', group: 'PCR', icon: '📊', description: 'Plate layout and wells per target for samples, replicates, standards, and NTCs.', lead: 'Plan the plate layout, then open the matching master mix.', keywords: 'qpcr plate wells replicates ntc' },
  { id: 'ddcq', name: 'qPCR Results', group: 'PCR', icon: '📉', description: 'Fold change from Cq values, with standard curves and a plot.', lead: 'Enter Cq values and get fold changes against your control.', keywords: 'qpcr ddcq delta delta ct cq fold change expression efficiency pfaffl standard curve' },
  { id: 'agarose', name: 'Agarose Gel', group: 'Gels', icon: '🟦', description: 'Agarose and stain for any percentage and volume.', lead: 'Agarose and stain for any gel.', keywords: 'agarose gel electrophoresis tae tbe sybr' },
  { id: 'sdspage', name: 'SDS-PAGE Gel', group: 'Gels', icon: '🟪', description: 'Resolving and stacking gel recipes.', lead: 'Resolving and stacking gel recipes.', keywords: 'sds page acrylamide western protein gel' },
  { id: 'seeding', name: 'Cell Seeding', group: 'Cells', icon: '🧫', description: 'Hemocytometer count to cells and medium per plate.', lead: 'Turn a cell count into suspension and medium for a plate.', keywords: 'cells count hemocytometer seeding plate wells viability' },
  { id: 'units', name: 'Unit Converter', group: 'Conversions', icon: '🔄', description: 'Mass ↔ molar, length ↔ MW, OD₆₀₀ ↔ cells, RPM ↔ RCF.', lead: 'Select a conversion to begin.', keywords: 'convert rpm rcf g centrifuge od600 kda' },
]

/** Case-insensitive match on name, group, description, and keywords. */
export const matchTool = (tool, query) => {
  const q = query.trim().toLowerCase()
  return !q || `${tool.name} ${tool.group} ${tool.description} ${tool.keywords}`.toLowerCase().includes(q)
}
