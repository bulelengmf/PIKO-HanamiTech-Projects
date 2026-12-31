# UI references and asset provenance

Piko identity remains DESIGN.md v0.2. Catalog review is not permission to copy an entire theme or claim accessibility compliance from a vendor.

| Source | Piko use | License/provenance handling |
|---|---|---|
| shadcn/ui | Adapted reusable primitives with existing Piko tokens | https://ui.shadcn.com ; component source and dependency licenses retained; no default-brand reset |
| Motion | Reduced-motion-aware drawer/panel and meaningful state transitions | https://motion.dev/docs/react-accessibility ; npm dependency license retained |
| Lucide React | One outline icon system with text for critical actions | https://lucide.dev/guide/react/ ; npm dependency license retained |
| JsBarcode | Generates the item's stable UUID as Code 128 for operational labels | https://github.com/lindell/JsBarcode ; MIT; scanner hardware still needs pilot verification |
| ZXing JS | Development-only independent Code 128 decoder in Playwright tests | https://github.com/zxing-js/library ; package metadata says MIT and its distribution includes an Apache-2.0 LICENSE notice; not shipped to users |
| Aceternity UI | Catalog reference for layered card hierarchy; no copied heavy effect/component | https://ui.aceternity.com/licence ; do not assume the entire catalog is MIT or redistribute Pro assets |
| Uiverse | Catalog reference for visible interaction feedback; no copied component | https://uiverse.io ; check the selected item's license before copying any future source |
| Component Gallery | UX comparison for buttons, dialogs, empty states and drawers | https://component.gallery ; referenced implementations have their own licenses |
| unDraw | Small decorative Empty illustration in operational empty states | https://undraw.co/illustration/empty_4zx0 ; https://undraw.co/license |
| Open Peeps | Evaluated as a character illustration catalog; not adopted alongside unDraw because a second character style adds no task value | https://www.openpeeps.com ; any future asset adoption must preserve its applicable license |

## Local illustration

`public/illustrations/empty.svg` downloaded from https://cdn.undraw.co/illustrations/empty_4zx0.svg on 14 November 2026. Only the accent `#6c63ff` was changed to Piko `#245b4b`. No script, foreignObject, event handler or external href was found in the SVG inspection. Use it as a static local product image with empty alt when adjacent text explains the state.

The unDraw license permits product/commercial use and modification, with restrictions including repackaging as an asset library and AI/ML development uses. This asset is not used as training data or as an image-generation input. Attribution is retained here for traceability; do not redistribute the illustration as a standalone catalog.
