# OpenPalm motion and visual references (research, 2026-11-17)

## Shortlist (open = opened this session)
1. Lenis https://github.com/darkroomengineering/lenis + Motion×Lenis https://motion.dev/examples/react-lenis-smooth-scroll (MIT). lerp 0.1, duration 1.2, smoothWheel, wheel/touch multiplier 1, autoRaf false when synced. Motion sync: `<ReactLenis root options={{autoRaf:false}} ref>` + `frame.setup(({timestamp})=>lenis.raf(timestamp), true)`, cancel on unmount. GSAP sync: `lenis.on('scroll', ScrollTrigger.update); gsap.ticker.add(t=>lenis.raf(t*1000)); gsap.ticker.lagSmoothing(0)`. CSS `html.lenis{height:auto}` etc. Destroy under reduced motion.
2. GSAP ScrollTrigger https://gsap.com/docs/v3/Plugins/ScrollTrigger/ + useGSAP https://gsap.com/resources/React/. pin:true, scrub 0.6–1, anticipatePin:1, snap:{snapTo:'labels', ease:'power3'}, clamp() starts. Use gsap.matchMedia(). React: useGSAP({scope}), contextSafe, "use client". GSAP incl. ScrollTrigger/SplitText/ScrambleText/DrawSVG is free for commercial use since 30 Apr 2025.
3. Motion scroll word reveal https://motion.dev/examples/react-text-scroll-word-reveal: section 220vh, sticky 100vh stage, useScroll offset ["start start","end end"], word starts over first 80% (SPREAD 0.8), WORD_DURATION 0.2, opacity 0.15→1. Rebuild, don't paste (no licence stated).
4. Pudding sticky scrollytelling https://pudding.cool/process/scrollytelling-sticky/ + Scrollama (MIT) https://github.com/russellsamora/scrollama: CSS sticky graphic, steps fire at offset 0.5.
5. Sourcing pattern: Pudding footnotes (bracketed markers → end list with ⏎ back-link; "Methods & Notes" with question headings) https://pudding.cool/2026/07/essential-words/ ; Our World in Data "Data source: Org (Year)" line under every figure https://ourworldindata.org/
6. Magic UI Animated Beam (MIT) https://magicui.design/docs/components/animated-beam: containerRef/fromRef/toRef, curvature ±40, start/endYOffset ±10, duration 3. Make both gradient stops forest green (solid line). Do NOT use its infinite loop.
7. NumberFlow (MIT) https://number-flow.barvian.me/ : `<NumberFlow value format={{notation:'compact'}} />`, transformTiming/spinTiming ~750ms, opacityTiming 350ms ease-out. Change value per step; never scrub raw digits.
8. Motion AnimatePresence https://motion.dev/docs/react-animate-presence : mode="popLayout" with motion.tr layout exit; parent not position:static; mode="wait" to swap table → empty state.
9. GSAP ScrambleText https://gsap.com/docs/v3/Plugins/ScrambleTextPlugin/ : scrambleText:{text:'', chars:'•', speed:0.3, revealDelay:0.1}.
10. Aceternity Compare https://ui.aceternity.com/components/compare : rebuild as clip-path: inset(0 X% 0 0) over two live DOM panels with a drag divider (don't install; licence is non-MIT).
11. Codrops OneElementScroll (MIT) https://github.com/codrops/OneElementScroll : Flip.getState per step; timeline scrollTrigger {start:'clamp(center center)', endTrigger:lastStep, end:'clamp(center center)', scrub:true, immediateRender:false}; Flip.fit(el,state,{duration:1, ease:'sine.inOut'}) with '+=0.5' gaps.
12. Codrops OnScrollTextHighlight / ScrollBlurTypography (MIT) https://github.com/codrops/OnScrollTextHighlight https://github.com/codrops/ScrollBlurTypography : highlight duration 0.8, power2, start 'top bottom', stagger 0.04. Blur: from blur(4px) opacity 0.2 → clear, stagger 0.05, start 'top bottom-=15%', end 'bottom center+=15%', scrub, ease none.
13. SVG self-drawing: Motion pathLength https://motion.dev/docs/react-svg-animation ; GSAP DrawSVG; Codrops OnScrollPathAnimations (MIT). initial pathLength 0 → whileInView 1, once, amount 0.6.
14. d3-contour (ISC) https://github.com/d3/d3-contour : seeded noise grid → d3.contours().thresholds(8–12) → geoPath → SVG, 1px sage strokes. Pre-render at build time; ship no d3 to the client.
15. Signal https://signal.org/bigbrother/ (voice only): "We cannot turn over information that we never had access to in the first place." Calm, factual.
16. Apple Privacy https://www.apple.com/privacy/ (pattern only): declarative "X knows A, not B" headlines; yes/no comparison table; three-step numbered explainer.
17. Proton https://proton.me/mail/security (pattern only): absolute statements; state explicitly what the operator CAN see (Proton doesn't; we should).
18. Stripe https://stripe.com/ + GiveDirectly https://www.givedirectly.org/ (pattern only): every stat links to its evidence; superscript footnotes.
Secondary: Aceternity Tracing Beam (left rail), Magic UI Marquee, CSS stacking cards https://scroll-driven-animations.style/demos/stacking-cards/css/ (progressive enhancement), Emil Kowalski skills (MIT) https://github.com/emilkowalski/skills (easing source).

## Section mapping
- Hero: Animated Beam (#6) from one flat SVG disc to three cause cards, curvature -40/0/40, as a ONE-SHOT timeline (#13 pathLength): paths draw 0.9s stagger 0.15s → at 1.6s the settling path goes solid forest with a stroke-drawn check and "Settled" → other two retract (pathOffset 0→1, 0.8s), cards to 60% opacity, label "Ended on its own · funds stayed with the giver" (funds never moved; do not say "returned"). Replay button, no infinite loop.
- Problem chapters: Pudding sticky stage (#4) or GSAP pin (scrub 0.8, anticipatePin 1, snap labels) + word reveal (#3); NumberFlow per step (#7); OWID-style "Source: Org (Year) ↗" + footnote marker with ⏎ (#5). Pins ≤ 200–250vh.
- Breach toggle: segmented control "Typical platform | OpenPalm"; ScrambleText names/amounts to '•' (0.5s, stagger 0.03/row) → rows exit popLayout (opacity 0, y -4, blur 2px, 0.24s, stagger 0.04) → mode="wait" single centred line "No donor list exists." in Signal's voice; optional yes/no evidence table (#16).
- Donor vs reviewer: clip-path drag divider (#10) or two columns with sage redaction bars for hidden fields; labels like "Reviewers see the proof, not the person."; 0.2s crossfade with blur(2px) bridge.
- How a pledge works: OneElementScroll Flip (#11), one pledge token through 3–4 numbered steps, sine.inOut, scrub; optional Tracing Beam rail.
- Trust band: pathLength 0→1, 0.9s, ease-calm, stagger 0.12, whileInView once amount 0.6; 1.5px stroke, round caps/joins (matches the logo).
- Campaign cards: d3-contour covers pre-rendered with fixed seed; hover: contours shift 4px over 0.4s, border sage→forest, translateY(-2px); progress fills once in view (0.8s). No spotlight radial gradients.
- Verify page: calm document column, footnoted claims, "Methods & Notes" with question headings, source line under every figure, dated verification log (Signal style); only a check-stroke draw and NumberFlow; no scroll effects.
- Closing CTA: text highlight (#12, 0.8s power2 stagger 0.04) on one phrase over Deep Forest; button press scale(0.97) 160ms.

## Global motion language
- Easing: --ease-out cubic-bezier(0.23,1,0.32,1) (UI/entrances); --ease-in-out cubic-bezier(0.77,0,0.175,1) (on-screen movement); --ease-calm cubic-bezier(0.22,1,0.36,1) (section reveals). GSAP: power2.out / sine.inOut; scrubbed tweens ease 'none'. Never ease-in for UI.
- Durations: press 120–160ms; hover 150–200ms; toggles 200–260ms; section reveals 500–700ms; stroke draws 800–1000ms; hero ≤ 2.4s.
- Stagger: words 0.03–0.05; rows 0.04; cards 0.08; icons 0.12; cap chains at ~0.6s.
- Entrances: opacity 0 + y 12–16px or scale 0.96 (never scale 0); blur ≤ 4px, text only.
- Avoid: infinite ambient loops, glow, shimmer, parallax on body text, scrubbing raw digits, 3D tilt, cursor followers, mobile scroll-jacking snap, animating the pinned element itself, transition: all.
- Reduced motion: final states instantly; fades ≤ 150ms; Lenis destroyed.

## Licensing
- MIT/ISC, adapt freely with notices: Codrops repos (not their bundled images/fonts), Lenis, Magic UI, NumberFlow, Motion, Scrollama, Emil's skills, d3-contour.
- GSAP (all plugins): free "No Charge" licence since 30 Apr 2025.
- Aceternity: own licence; fine inside the app, not for re-publishing as components. Prefer rebuilding.
- Inspiration only (recreate the pattern, copy no code/assets/text/branding): Apple, Signal, Proton, Stripe, GiveDirectly, charity: water, Pudding articles, OWID, motion.dev example pages, Dribbble/Awwwards.
