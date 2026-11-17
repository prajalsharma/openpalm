# Third-party notices

OpenPalm's web front end uses or adapts the following open-source work. Full licence texts ship with each package in `node_modules/<package>/LICENSE`.

## Libraries (installed, exact versions pinned in package.json)

| Package | Version | Licence | Used for |
|---|---|---|---|
| motion (Motion, formerly Framer Motion) | 14.9.0 | MIT | Route transitions, layout and presence animations, scroll-linked values, SVG path drawing |
| gsap (GreenSock) with ScrollTrigger and ScrambleTextPlugin | 3.15.0 | GSAP "No Charge" standard licence (all plugins free for commercial use since 30 Apr 2025) | Pinned "How a pledge works" scene; donor-table scramble |
| lenis (Darkroom Engineering) | 1.3.27 | MIT | Smooth scrolling |
| @number-flow/react (Maxwell Barvian) | 0.6.2 | MIT | Rolling figures (sourced stats, pledge amount) |

## Patterns adapted (rebuilt in our own code; no code, assets or text copied)

- **Magic UI, Animated Beam** (MIT, https://magicui.design/docs/components/animated-beam): curvature and draw timing for the pledge lines in the hero scene. Copyright (c) 2023 Magic UI. Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files, to deal in the Software without restriction, subject to including this notice.
- **Codrops OnScrollTextHighlight and ScrollBlurTypography** (MIT, https://github.com/codrops/OnScrollTextHighlight, https://github.com/codrops/ScrollBlurTypography): marker highlight timing on the closing band. Codrops bundled images and fonts are not used.
- **Codrops OneElementScroll** (MIT, https://github.com/codrops/OneElementScroll): idea of one element carried through scroll steps.
- **Scrollama** (MIT, https://github.com/russellsamora/scrollama): the step-at-viewport-middle convention (offset 0.5), implemented with IntersectionObserver.
- **motion.dev "text scroll word reveal" example**: the word-opacity mapping (rebuilt; no code copied).
- **Aceternity "Compare"**: considered and not used; its licence is not MIT.

Inspiration only, nothing copied: The Pudding (sticky scrollytelling, footnotes), Our World in Data (source lines), Signal, Apple, Proton, Stripe and GiveDirectly (voice and sourcing patterns). See `docs/design/MOTION_REFERENCES.md`.

## Photographs

Illustrative photos of each demonstration campaign's region (real places, not the projects themselves). Files in `public/campaigns/`. Each licence was checked on the source page. Shown with a credit line wherever the photo appears.

| File | Subject | Author | Licence | Source | Changes |
|---|---|---|---|---|---|
| `demo-nepal-trishuli-footbridge.webp` | Trishuli River bridge at Malekhu, Nepal | Anup Sadi | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Trishuli_River_bridge_at_Malekhu.jpg) | Cropped (date stamp removed), resized to 1600px, converted to WebP |
| `demo-bhutan-haa-shelter-water.webp` | River in the Haa valley, Bhutan | Vinayaraj | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Haa_valley,_Ha_-_during_LGFC_-_Bhutan_2019_(18).jpg) | Resized to 1600px, converted to WebP |
| `demo-aceh-clean-water.webp` | Rice fields in Gayo Lues, Aceh, Indonesia | a_rabin (via Flickr) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Gayo_Lues_rice_fields.jpg) | Resized to 1600px, converted to WebP |

The two CC BY-SA images are adapted (cropped or resized); those adapted files are shared under the same licence, CC BY-SA 4.0.
