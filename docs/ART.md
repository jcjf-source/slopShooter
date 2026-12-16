# Game artwork

Original backgrounds generated with the built-in image generation tool and encoded at source resolution as WebP for delivery. The 3D bridge, portal, fog, lights, HUD, icons and lettering are drawn by the game.

## Reward gates

The steel posts share the instanced armour material. A second instanced draw covers the glass and floor lights for every gate. The hit flash, charge segments and colour come from per-gate data. Reward symbols and text are drawn in screen space so their size stays readable at distance. Narrow landscape views with a single combat lane use the space beside the conveyor.

## Codex

The five enemy portraits in `assets/kits/` are transparent renders of the original models in `src/legion.js`. The portrait script uses the in-game colours, scales and material tint masks. The soundtrack player reuses the seven sector panoramas and draws its spectrum from the music bus.

## Title art

`assets/vanguard.webp`

Use case: stylized-concept
Asset type: original full bleed, ultrawide 16:9 high-budget action video game title-screen background illustration. Pure artwork, NO WORDS, no typography whatsoever, no border, no interface.
Primary request: a defiant futuristic armoured trooper facing an impossible rising tide of mechanical monsters on a broken elevated steel highway over a luminous teal abyss. Sweeping epic scale, immediately readable silhouettes and one powerful focal point. One striking, chunky, visor-helmeted vanguard character framed from upper thighs up on the RIGHT third at x=73%, face at y=33%, seen in profile from slightly behind, braced against the onslaught and looking over their left shoulder towards the centre-left. Oversized chipped ivory ceramic armour over black flexible joints, distinctive orange industrial shoulder plates and orange racing stripe on the cheek, intensely glowing ice-blue horizontal visor, little cyan lights on their pack, torn vermilion scarf trailing to the right. Holding a large chunky fictional energy blaster diagonally forward down left across their body. Confident heroic stance. Behind, an IMMENSE menacing titan robot with angular swept horns and a blazing single fiery orange eye rises from the bright volcanic clouds, facing us at x=56%, y=30%, surrounded by swarms of smaller black and red glowing-eyed snarling metal knights charging up the bridge towards the hero, some clambering over the right edge. A distant circular solar eclipse in glowing vermilion sunset haze and monumental brutalist spires. Flecks of flying hot sparks, orange tracer streaks, deep oceanic blue teal atmospheric mist, broad rays of light. Expressive high end painterly graphic sci-fi game cover art with very crisp graphic silhouettes, sophisticated hard-surface detail, large confident brushwork, charcoal-black shadow masses and strong fiery edge highlights. Impactful colour contrast between luminous hot orange, cool mint cyan and near-black petroleum blues. Cinematic, not photographic.
Composition: Keep the entire left 37 percent of the picture as quiet, DARK, open deep blue smoky negative space with only vague architectural shapes and very few embers, for the game menu we add later. Contain all exciting bright action in the right 60% of the composition. One seamless image. No hard transition, no simple flat color fill. No lettering, no logos, no watermarks, no floating HUD graphics, no frame or lines. Landscape widescreen.

## Industrial city

`assets/textures/foundry.webp`

Use case: stylized-concept
Asset type: a high quality original game background matte painting. A single widescreen 16:9 landscape image with no text, symbols or user interface.
Look from very high up between monolithic heavy industrial science fiction skyscrapers DOWN towards a yawning foggy chasm. Perfectly straight vertical composition with ONE vanishing point at 50% across and ONLY 13% down the frame. The horizon is almost at top edge. Strong sense of vertigo and altitude. The entire middle of the picture is open space, beckoning into the abyss of clouds. Only along the outer left and right edges of the frame are towering serrated futuristic armored industrial city high rises with hundreds of tiny illuminated windows and enormous pipes and glowing orange aviation warning lights, descending into aqua teal mist below. Distant tiny silhouettes of cranes, brutalist towers and tall cylindrical factory stacks poking through layers of clouds, industrial greebles and neon pin lights create a sense of scale. High above the mist a luminous peach gold sky through smoky clouds hugs the very top edge of the image. At the bottom edges the closest structures are almost silhouette, very dark petroleum blue metal in rich shadows with little golden glowing windows and occasional cyan running lights. Central pit and bottom filled with deep glacial turquoise moody volumetric clouds lit by streaks of light from above. Grand futuristic industrial dystopia. AAA environmental game concept art, detailed painterly photoreal, atmospheric perspective, atmospheric chiaroscuro, softly desaturated, moody diffused light through a sea of haze and epic god rays. No people, no robots, no ships, no foreground platform, no road, NO BRIDGE or walkway of any sort, no floor, nothing crossing the empty central space. No text, no logos, no watermarks or layout.

## Sector panoramas

These original background paintings use the built-in image generation tool. Each prompt concatenates the shared opening, one scene paragraph and the shared closing. The WebP encodes retain the source framing. Only the active landscape needs to be resident in GPU memory.

### Shared opening

Use case: stylized-concept
Asset type: ultra-detailed original full-bleed WIDESCREEN 16:9 video game environment background matte painting, a single landscape with no border and no UI. A futuristic fantasy setting with monumental scale, sweeping atmospheric chiaroscuro, painterly realism, dark intricate foreground shapes, fine crisp detail in the structures and soft atmospheric falloff with distance. Cinematic, premium sci-fi key art.
Composition: We are suspended in mid-air at dizzying height, looking DOWN through a vast chasm at a sea of fog a thousand feet below. One vanishing point on the centre line, horizon almost out of the frame at the very top, 12 percent down. The centre 50 percent of the frame and the entire bottom centre are very quiet negative space filled with open air and clouds, descending into a dark abyss. Keep distinctive detailed scenery on the OUTER LEFT and OUTER RIGHT of the frame, from 10% to 90% of the picture height. Think giant silhouettes extending down into the void. A narrow band of sky only across the very top. Strong perspective and great depth, many levels of atmospheric haze, diffused light shafts cutting through mist.
Scene:

### `assets/textures/bay.webp`

SYNTHWAVE BAY. A dense neon coastal metropolis on a blue hour planet, towering luxurious art-deco futuristic skyscrapers rising like needles on both sides, vertical streaks of pink and cool blue window strips. Geometric black glass skyscrapers in near silhouette, high-end aerodynamic architecture, long glowing vertical neon spines, rows of tiny warm windows, antennae and red pin lights. Rain-slick glossy surfaces. Way down between the skyscrapers the deep blue bay reflects the glowing skyline through layers of ground fog. A sliver of spectacular hot peach-pink sunset dissolves into an ultramarine cloudbank at the very top, distant tiny city silhouettes and mountainous islands. Outdoors after rain, atmospheric and moody. Ink-blue shadows and wonderful electric pink rim light.

### `assets/textures/toxic.webp`

TOXIC SECTOR. A beautiful deadly bio-industrial jungle has consumed a huge abandoned floating alien reactor complex. Colossal ruined cylindrical processing towers and spiked stacks on the edges, dark and rusted, ancient vents emitting acid-green vapour, massive pipelines hanging over the sides, jungle tree canopies and dangling vine roots of a toxic rainforest engulfing the structures. Enormous clusters of very tiny chartreuse bioluminescent plants and a few warm amber service lights. Plumes of emerald mist in the void. A sharp lime ray of sunlight through storm clouds high above. Lush, deep petroleum and malachite shadows. Epic, awe-inspiring, potent story of wild nature taking over abandoned industrial technology.

### `assets/textures/solar.webp`

SOLAR FOUNDRY. A titanic, hellish automated steel foundry deep in a black volcanic caldera. The sheer monolithic walls of an alien iron refinery at the edges are layered with colossal ceramic furnaces, ribbed armour, heat fins, arrays of machinery, chimneys with thick billowing smoke, scaffolding, incandescent glowing orange slits and countless flickering sparks. Bright streams of molten gold and lava pour down the sides into the smoky abyss below like waterfalls. Distant ash peaks and a sliver of pale sun in a fiery cloudbank across the top. Sharp shafts of sunlight break into heavy ochre smoke. Hard obsidian blue-black graphite shadow shapes contrast with the blazing yellow molten light. Bold, epic, monumental silhouettes.

### `assets/textures/void.webp`

VOID NEXUS. A cosmic chasm in the upper atmosphere of a purple gas giant. Gigantic, mysterious hovering monoliths of dark crystalline basalt, colossal faceted alien obelisks and pieces of floating eroded rock hang along the two sides with streaks of violet bioluminescence along their angular seams. Rich edges of glowing lavender. A belt of distant stars and one immense crescent planet partially hidden behind the towers in the upper left, the thin limb of the planet arching along the top edge and extending up off the canvas. Dense low wisps of indigo and amethyst nebulae recede toward the dark bottom centre. Very deep, almost black clifftop silhouettes, alien serenity and menace. Deep space navy, saturated violets, bright silver starlight cutting into the mist.

### `assets/textures/core.webp`

CRIMSON CORE. The colossal inner chamber of a wicked ancient alien megastructure at night under a dark bloody crimson sky. Jagged towering citadel spires in the outer edges like serrated black fangs and massive vertical factory cathedral walls made of dark iron and deep vermilion metal, rib-like structures, red-hot illuminated vertical circuit lines and vents, many tiny red lights, sharp silhouettes, menacing alien ceremonial architecture. On the far sides of the chasm colossal chains dangle downwards into black fog, thin streaks of scarlet glowing embers and smoke. A distant field of dark spires piercing red clouds just below the top edge. Oppressive, huge, imposing, rich and dark. One ray of golden light on the top-right spire, sharp scarlet specular edges, blood red and coal.

### `assets/textures/ice.webp`

PRISMATIC RIFT. Majestic outer-planet polar canyon of towering blue ice cliffs made of colossal fractured crystal, iridescent razor-sharp mineral formations, soaring turquoise and white vertical plates of faceted ice on both edges, wind-blown snow frozen along the ledges. Deep shadowed crevices. Intricate high-tech Antarctic research complexes cling to the sides among blue ice on either edge of the canvas, suspended radar dishes and slender industrial arrays, tiny warm gold windows to give scale. One distant mountain crown along the top and just above a glowing mint northern lights curtain in a twilight sky. Radiant white glacial mist, indigo and cobalt shadows, deep almost black ice, shimmering cyan highlights and small accents of prismatic pink light dispersion. Serene and awe-inspiring.

### Shared closing

No text, no words, no letters or symbols of any kind, no signs, no interface, no logos, no watermarks. No people, no creatures, no robots, no vehicles, no foreground platform, NO BRIDGE, no walkway, no road, no path, no floor, no structure crossing the empty centre, no framing device.
