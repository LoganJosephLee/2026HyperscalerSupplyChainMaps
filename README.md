# Who builds the AI cloud?

A 3D map of the companies behind AI data centers, from the materials that go into
a chip to the AI labs that rent the computing. It covers 157 companies and the
330 deals between them, and every connection links to the sentence that states
it: an SEC filing, a company announcement, a news report or shipping records.

**Live site: [loganjosephlee.github.io/2026HyperscalerSupplyChainMaps](https://loganjosephlee.github.io/2026HyperscalerSupplyChainMaps/)**

[![Tests](https://github.com/LoganJosephLee/2026HyperscalerSupplyChainMaps/actions/workflows/tests.yml/badge.svg)](https://github.com/LoganJosephLee/2026HyperscalerSupplyChainMaps/actions/workflows/tests.yml)

![The site opens on a 3D model of the AI supply chain drawn as a building, one floor per layer, with deals as threads between companies](docs/images/map.png)

## What it does

- **Draws the chain as a building.** Sixteen floors run from chip materials
  (floor 1) to the AI labs (floor 16), with side wings for freight, network
  carriers and other customers. Each pin is a company and each thread is a
  cited deal, coloured by kind: supplies or makes, rents out capacity, invests
  or buys, and partners.
- **Explains every company.** Choosing one opens a panel with what it makes,
  where it sits in the chain, who it sells to and buys from, and who it competes
  with. The map rings its competitors. Each line has its source one click away.
- **Teaches the industry.** Eleven guided tours move the camera stop by stop,
  following a chip from the factory to the cloud, the money, and the
  electricity. A floor directory and a glossary help people who are new to it.

![A company panel for NVIDIA: what it makes, where it sits in the chain, who it sells to and who it competes with](docs/images/company-panel.png)

## How it is sourced and checked

| | |
|---|---|
| Quoted sources | 465: 165 from SEC filings, 193 from company announcements, 103 from news reports, 4 from shipping records |
| SEC quotes | Matched against a cached copy of the filing on every build. A quote that is not in its filing stops the build. |
| Web quotes | Checked by fetching each page and searching for the exact words. All 358 were found when last checked. |
| Automated extraction | 186 of 187 sentences that a language model pulled from 43 annual reports matched their filing word for word. The one that did not was thrown out. |
| Competitors | 133 pairs, each named by a source; more than half come from the competition section of a company's own annual report |

The pipeline, in order:

```
SEC EDGAR          fetch 43 annual reports (10-K, 20-F) and cache them
  -> sections      business, risk factors, financial statements, customer concentration
  -> extract       Claude proposes relationships, each with its supporting sentence
  -> verify        the sentence must appear in the filing, word for word
  -> resolve       company names to SEC registrant numbers; uncertain ones reviewed by hand
  -> graph.json

sources/*.yaml     hand-curated quotes from announcements, news, shipping records,
                   competitors and product descriptions
  -> hscm learn    merges both, checks every rule, writes site/data/map.json
  -> site/         a static three.js site; no server, no framework

hscm verify-web    re-fetches every cited web page and confirms each quote is still there
```

What the map cannot show is written up on the site:
[How the data is built and checked](https://loganjosephlee.github.io/2026HyperscalerSupplyChainMaps/limitations.html).
In short, a missing connection is not a missing relationship: most business
between companies is never disclosed or announced.

## Built with

- **Python 3.11** with uv, requests, BeautifulSoup and lxml, PyYAML, and pytest
- **Claude** (Anthropic API) to extract relationships from filings, with every
  sentence verified against the source text
- **three.js** (WebGL) with plain JavaScript and CSS for the site
- **GitHub Actions** to run the tests on every push and publish the site to
  GitHub Pages
- **Neo4j**: the graph also exports as Cypher statements, with queries in
  `cypher/queries.cypher`

## Run it locally

```bash
git clone https://github.com/LoganJosephLee/2026HyperscalerSupplyChainMaps.git
cd 2026HyperscalerSupplyChainMaps
make setup     # installs the Python dependencies with uv
make serve     # then open http://localhost:8000
make test      # runs the test suite
```

The site in `site/` is static, so any web server can host it. Setting up a Mac
from nothing is written out step by step in [docs/macos-setup.md](docs/macos-setup.md).
On Windows, `.\run.ps1 <target>` stands in for `make <target>`.

To rebuild the data:

```bash
make learn        # rebuild site/data/map.json from sources/ (no API calls)
make verify-web   # re-check every web quote against its live page
make refresh      # the full SEC pipeline: fetch, extract, verify, build, learn
```

`make refresh` needs `HSCM_EDGAR_CONTACT` set to your email (the SEC's
fair-access policy asks for a contact), and `ANTHROPIC_API_KEY` with
`HSCM_EXTRACTOR=anthropic` to run the real extractor.

<details>
<summary>Every command</summary>

```bash
uv run hscm fetch                    # cache the latest 10-K for each seed company
uv run hscm fetch --form 20-F TSM    # any of 10-K / 20-F / 10-Q / 8-K, any ticker
uv run hscm sections                 # report what the section splitter found
uv run hscm extract                  # run the configured extractor
uv run hscm extract --estimate       # what it would cost, before it costs it
uv run hscm verify data/extractions.json --out data/verification-report.json
uv run hscm show --type unclear      # read the records a person still has to judge
uv run hscm review edit              # decide unresolved company names one at a time
uv run hscm review apply             # fold those decisions into aliases.yaml
uv run hscm lookup TSM AMKR          # find a CIK without typing one from memory
uv run hscm build                    # verify, resolve and export the SEC graph
uv run hscm learn                    # merge the graph with sources/ into the map
uv run hscm learn --strict           # ...and fail if any web quote lacks a passing check
uv run hscm verify-web               # re-check every web quote against its live page
uv run hscm neo4j-load --dry-run     # print the Cypher without a database
```

</details>

## Repository layout

```
src/hscm/              the Python package
  edgar.py             ticker -> CIK -> filing metadata -> cached document
  sections.py          HTML to text, Item splitting, concentration passages
  extract/             the extractor interface, a fixture extractor and the Anthropic one
  verify.py            structural checks and the word-for-word sentence check
  resolve.py           company name -> CIK, the review queue, aliases.yaml
  graph.py             companies and edges, JSON and CSV export, Cypher statements
  learn.py             merges the SEC graph with sources/ into the site's data; web checks
sources/               hand-curated companies, claims, competitors, corrections, layers and tours
site/                  the website: index.html, map3d.js (the 3D map), learn.js, learn.css
tests/                 pytest suite
data/                  extracted records and the verification report
cypher/queries.cypher  queries for the Neo4j export
aliases.yaml           entity-resolution decisions made by hand
```

| Source file | What it holds |
|---|---|
| `sources/companies.yaml` | Every company's floor, a one-line summary, what it makes, listing details, and the quotes behind them |
| `sources/claims.yaml` | Relationships from outside the SEC pipeline, each with one or more quotes |
| `sources/competitors.yaml` | Who competes with whom, each entry with the quote that names the competitors |
| `sources/corrections.yaml` | Hand fixes to SEC records, matched by filing and sentence |
| `sources/layers.yaml` | The floors, guided tours and glossary |
| `sources/web_checks.json` | When each web quote was last found on its page, and how |

The build refuses to run when a rule is broken: an SEC quote that is not in its
filing, a tour step along an uncited connection, a correction that no longer
matches a record, a company with no quote and no cited connection, a product
list without support, or a competitor entry without a quote. To add a
relationship, copy the sentence exactly into `sources/claims.yaml`, then run
`make learn` and `make verify-web`.

## Engineering notes

**What reading the records by hand caught.** Verification proves that a quoted
sentence is really in the filing. It cannot prove that the model drew the right
relationship out of it. Four problems only a human read found:

1. **Backwards verbs.** The roles were right but the edge printed as "TSMC
   purchases_from Broadcom" on about forty of fifty-six records. Every verb now
   takes the supplier as its subject.
2. **One sentence counted as several.** A second pass re-read text already in
   Item 1 and worded the product differently each time, so deduplication missed
   it and the map claimed independent sources that did not exist.
3. **A number the schema threw away.** "Approximately 95% of the wafers
   manufactured by our CMs were produced by TSMC" is a share of units, which the
   schema had no slot for, so the most valuable number in the batch was dropped.
4. **An edge with nobody on one end.** "Most of our products are manufactured by
   third-party foundries located in Taiwan" is a real dependency but not a
   relationship between two companies.

**Design decisions.**

- The model is never asked for a URL, form type or filing date. Those are facts
  about the fetched filing, so the code stamps them; a model asked for a URL
  eventually invents a plausible one.
- A near match counts as a failure. A paraphrase is exactly what an invented
  claim looks like, so the closest passage is reported for debugging and never
  accepted as evidence.
- No inferred numbers. A percentage or dollar figure appears only if a quote
  states it.
- Sources beyond EDGAR, with labels. Buyers rarely name their suppliers in
  filings, so the SEC-only rule left the biggest deals off the map. Company
  announcements and major news reports are allowed, quoted exactly and labelled,
  and deals the companies have not confirmed are marked as reported.
- The 3D map is a building, not a free-floating network. Height always means
  the same thing, a deterministic layout keeps the picture identical on every
  load, and colour encodes one thing only, the kind of deal. The three deal
  colours were checked together for colour-blind separation; partnerships are a
  neutral dashed line instead of a fourth colour.
- Competitors are named only when a source names them. A company listing its
  rivals is read as a star: each rival competes with that company, and nothing
  is claimed about how the rivals relate to each other.

**Known defects.** ASML's 20-F follows its own layout and the section splitter
reads the wrong part of it, so `extract` skips filings where it would read less
than a tenth of the text; run `hscm diagnose ASML` to see the heading candidates.
Lumen's Item 7A runs straight through its financial statements, so Item 8 is
lost; the concentration sweep covers the whole document, so little is missed.

## Data and licensing

The code is released under the [MIT License](LICENSE). SEC filings are US
government works in the public domain. Quotes from company releases and news
reports are short excerpts used to cite a source, each with a link to the
original, and belong to their publishers. No commercial supply chain database
is used.

`site/vendor/three-bundle.js` is a vendored build of the parts of three.js (MIT)
the map uses, so the site depends on no CDN; the rebuild command is at the top
of `site/vendor/three-bundle.entry.js`. The Archivo typeface in `site/fonts/` is
under the SIL Open Font License.

The data was last rebuilt in December 2026. SEC filings were read up to August
2026, and the newest source is from September 2026.

## Author

Built by [Logan Lee](https://github.com/LoganJosephLee).
