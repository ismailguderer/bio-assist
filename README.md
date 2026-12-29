# 🧫 BIO-ASSIST: Wet Lab Toolkit

<p>
  <a href="https://ismailguderer.github.io/bio-assist/">
    <strong>🔗 Try the live app</strong>
  </a>
</p>

Your assistant for everyday bench work. From dilutions to primers, BIO-ASSIST is a free toolkit that runs entirely in the browser. The live app also works offline.

## Tools

| Group | Tools |
|---|---|
| Solutions | Molarity (any three of mass, MW, volume, concentration), Dilution (C₁V₁ = C₂V₂ in molar, mass, %, × units), Serial Dilution, Concentrated Reagents, Buffers |
| Nucleic Acids | Primer Resuspension, DNA Mass ↔ Moles ↔ Copies, A260 Quantification, Ligation |
| Sequences | Sequence Tools (complement, reverse complement, RNA, cDNA; FASTQ and FASTA), Translate & ORFs (six frames, custom genetic codes, ORFs, back-translation), Protein Properties (mass, pI, charge, ε₂₈₀), Oligo Check (Tm, GC, hairpins, dimers) |
| PCR | Master Mix (templates for PCR, qPCR, RT, or your own), qPCR Plate, qPCR Results (fold change from Cq values, standard curves, plots) |
| Gels | Agarose Gel, SDS-PAGE Gel |
| Cells | Cell Seeding |
| Conversions | Unit Converter (mass ↔ molar, length ↔ MW, OD₆₀₀ ↔ cells, RPM ↔ RCF ↔ rotor radius) |

Inputs accept decimal commas and carry units. Values are kept in the browser between visits, and **Copy Link** shares a tool with its current values.

## Quick Start

```bash
npm install
npm run dev
npm test    # unit tests for the calculations, file reading, charts and links
```

## How It Is Published

The app is served as part of [ismailguderer.github.io/bio-assist](https://ismailguderer.github.io/bio-assist/): the site's build checks out this repo and renders each tool on its own page with `ToolHost` from `src/lib.js`. Each push here runs the tests and a build check, and then triggers a site rebuild, using the `SITE_DISPATCH_TOKEN` secret (a fine-grained token with Contents: Read and write on the site repo).

`npm run dev` runs the standalone version of the app for development.

## Use It in Your Own Account

Forks deploy the standalone app to their own GitHub Pages; the site rebuild step only runs in this repo.

1. Fork this repo.
2. In your fork: Settings → Pages → Source: **GitHub Actions**.
3. Actions tab → enable workflows → run **Build and Deploy**.
4. The app is live at `https://<username>.github.io/<repo-name>/`; the build sets the path from the repo name. It needs a connection to open: only the site has the offline copy.

## Structure

| Path | Contents |
|---|---|
| `src/tools.js` | Tool list: ids, names, groups, search keywords |
| `src/registry.js` | Tool id → component |
| `src/ToolHost.jsx` | Renders one tool; used by the site and by the standalone app |
| `src/components/` | One file per tool |
| `src/shared.jsx`, `src/links.js` | Inputs, unit pickers, results, saved state, share links, copied tables |
| `src/AnswerBar.jsx` | The answer at the foot of the screen on phones |
| `src/examples.js` | Example values for an empty tool |
| `src/units.js`, `src/data.js` | Unit tables, reagent data, templates |
| `src/seq.js` | Sequence maths: parsing, translation, ORFs, protein properties, oligo Tm |
| `src/seqparts.jsx` | Shared parts of the sequence tools |
| `src/seqchart.js`, `src/orfchart.js` | Charts along a sequence and the ORF map, as SVG text |
| `src/ddcq.js`, `src/ddcqexample.js` | qPCR Results: reading Cq files, fold change, standard curves, example data |
| `src/foldchart.js` | Fold-change chart and figure legend, as SVG text |
| `src/figures.jsx` | Saving charts as PNG or SVG |
| `src/ba.css` | Tool styles, scoped to `.ba` |

## Tech Stack

- React 19
- Vite 8
- Self-hosted fonts (Fontsource), no external requests

## License

Copyright (c) 2026 İsmail Güderer

BIO-ASSIST is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License, version 3 or (at your option) any later version. It is distributed without any warranty. See [LICENSE](LICENSE).

Third-party components keep their own licenses: React (MIT), IBM Plex Sans and JetBrains Mono (SIL Open Font License 1.1).
