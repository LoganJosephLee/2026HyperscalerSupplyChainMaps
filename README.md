# Who builds the AI cloud?

A 3D map of the companies behind AI data centers, from the materials that go into
a chip to the AI labs that rent the computing. It covers 157 companies and the
330 deals between them, and every connection links to the sentence that states it.

**[Open the live map](https://loganjosephlee.github.io/2026HyperscalerSupplyChainMaps/)**

![The map: the AI supply chain drawn as a building, one floor per layer, with deals as threads between companies](docs/images/map.png)

## What you can do on it

- **Explore the chain as a building.** Sixteen floors run from chip materials at
  the bottom to the AI labs at the top. Each pin is a company and each thread is a
  deal, coloured by kind: supplies, rents out computing capacity, invests, or
  partners.
- **Click any company** to see what it makes, where it sits in the chain, who it
  sells to and buys from, and who it competes with.
- **Take a guided tour** that follows a chip from the factory to the cloud, the
  money, or the electricity.

![A company panel for NVIDIA: what it makes, where it sits in the chain, who it sells to and who it competes with](docs/images/company-panel.png)

## How the data is checked

Every connection is quoted word for word from an SEC filing, a company
announcement, a news report or shipping records, 465 sources in all, and every
quote is checked against its source:

- Quotes from SEC filings are matched against the filing each time the map is
  rebuilt.
- Quotes from web pages are re-checked by fetching the page and searching for the
  exact words.
- Relationships that a language model pulled from 43 annual reports were kept
  only if their sentence appears in the filing word for word (186 of 187 did).

What the map covers and leaves out is explained on the site:
[How the data is built and checked](https://loganjosephlee.github.io/2026HyperscalerSupplyChainMaps/limitations.html).

## Built with

Python, the Claude API, three.js and GitHub Pages. The code is under the
[MIT License](LICENSE); quotes belong to their publishers and link to the original.

Built by [Logan Lee](https://github.com/LoganJosephLee).
