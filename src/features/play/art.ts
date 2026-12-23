/** The Play tab's drawings (PlayArt.tsx) and which one each idea has. A new idea needs a line here (a test checks). */
export type ArtName =
  | 'talk' | 'sounds' | 'music' | 'book' | 'hug' | 'face' | 'mirror' | 'rattle' | 'toes' | 'dance' | 'look' | 'point' | 'tummy' | 'eyelevel' | 'reach' | 'move'
  | 'bounce' | 'peekaboo' | 'name' | 'toy' | 'outofreach' | 'sit' | 'stand' | 'wave' | 'blocks' | 'bucket' | 'blanket' | 'feelings' | 'drum' | 'push' | 'walk'
  | 'helper' | 'hat' | 'hide' | 'tidy' | 'bubbles' | 'spoon' | 'question' | 'body' | 'car' | 'ball' | 'buttons' | 'dressup' | 'crayon' | 'puzzle' | 'explore'
  | 'door' | 'box' | 'friends' | 'shapes' | 'slide' | 'follow' | 'count' | 'steps' | 'dough' | 'opposites' | 'match' | 'outside' | 'places' | 'lights'
  | 'tictactoe' | 'time' | 'rhyme' | 'dice' | 'duck'

/** Each stage's ideas in the order of their drawings, so the list reads beside play-data.ts. */
const BY_ART: Record<ArtName, string> = {
  talk: 'm2-talk-when-they-make-sounds m4-talk-when-they-make-sounds m9-describe-what-they-re-looking-at m12-build-on-what-they-say m15-add-to-what-they-say m15-talk-read-sing m18-talk-at-their-eye-level m18-add-to-their-words m24-how-words-sound m36-longer-sentences-than-theirs m48-speaking-in-complete-sentences m48-skills-to-play-with-others',
  duck: 'm0-change-words m2-talk-while-feeding-dressing-bathing m12-talk-about-what-you-re-doing',
  sounds: 'm0-answer m2-copy-your-baby-s-sounds m4-copy-your-baby-s-sounds m6-different-sounds-and-voices m9-repeat-your-baby-s-sounds',
  music: 'm0-feed-talk m0-same-songs m2-talk-read-and-sing m4-talk-read-and-sing m6-sing-and-play-music m15-songs-with-gestures m36-simple-songs-and-rhymes',
  book: 'm0-read m0-textures m2-pictures-with-bright-colors m4-quiet-play-times m6-read-every-day m9-read-to-your-baby m12-read-books-with-your-baby m15-make-a-book-with-pictures m15-new-book-after-a-favorite m18-talk-about-the-pictures m30-questions-about-books-and-stories m30-read-and-visit-the-library m30-turn-pages-in-a-book m36-read-with-your-child m48-read-with-your-child m48-trips-to-the-library m60-pictures-and-telling-the-story m60-read-to-your-child',
  hug: 'm2-cuddling-and-holding m4-hold-talk-and-smile',
  face: 'm0-face m0-copy-me m6-back-and-forth-play',
  mirror: 'm2-baby-safe-mirror',
  rattle: 'm2-rattle-off-to-one-side m4-toys-easy-to-hold',
  toes: 'm0-fingers-toes',
  dance: 'm0-dance m15-sing-songs-and-dance m48-dance-with-your-child',
  look: 'm4-move-a-bright-colored-toy',
  point: 'm0-point-name m6-point-out-and-name-things m6-point-to-it-and-talk m12-respond-when-your-baby-points m12-point-to-interesting-things m15-name-objects-they-point-to',
  tummy: 'm0-tummy-chest m4-playing-on-the-floor m6-playing-on-the-floor',
  eyelevel: 'm0-tummy-help m2-toys-at-eye-level',
  reach: 'm4-reach-and-kick-at-toys',
  move: 'm4-time-to-move-and-interact m4-move-their-arms-and-legs',
  bounce: 'm4-bounce-on-your-lap',
  peekaboo: 'm4-peek-a-boo m9-play-peek-a-boo',
  name: 'm4-call-your-baby-by-name m36-their-name-and-age',
  toy: 'm4-safe-things-to-explore m6-give-the-toy-back m15-pretend-talk m18-take-turns-pretending m18-doll-and-baby-blanket m48-join-them-in-pretend-play',
  outofreach: 'm6-toys-just-out-of-reach m9-toys-out-of-reach',
  sit: 'm6-hold-up-while-they-sit',
  stand: 'm6-let-them-stand m9-things-to-pull-up-on',
  wave: 'm9-wave-bye-bye m15-simple-gestures-and-sign-language',
  blocks: 'm12-play-together-with-blocks m15-stack-blocks-knock-them-down m24-take-turns-building-towers',
  bucket: 'm9-dumping-blocks-from-a-container m24-sand-toys-and-containers',
  blanket: 'm9-a-toy-under-a-blanket',
  feelings: 'm9-what-your-baby-is-feeling m15-say-what-they-are-feeling m18-learn-about-others-feelings m36-talk-about-emotions m48-learn-about-others-feelings m60-talk-about-and-label-feelings',
  drum: 'm12-pots-and-pans',
  push: 'm12-push-things-around m18-toys-to-push-or-pull',
  walk: 'm12-practice-walking-on-their-own m24-ready-set-go m30-ready-set-go m48-active-play-each-day m60-active-play-each-day',
  helper: 'm15-help-with-everyday-activities m24-help-with-simple-chores m48-help-with-simple-chores',
  hat: 'm15-a-hat-on-your-head',
  hide: 'm15-hide-and-seek',
  tidy: 'm15-cleanup-song',
  bubbles: 'm15-blow-bubbles m18-blow-bubbles',
  spoon: 'm24-help-get-ready-for-mealtime m30-pretend-to-cook m36-help-with-making-meals',
  question: 'm18-ask-simple-questions m48-answer-why-questions m60-ask-what-they-are-playing',
  body: 'm18-names-for-body-parts m24-sing-names-of-body-parts',
  car: 'm18-balls-toy-cars-and-blocks',
  ball: 'm9-drop-it-again m9-my-turn-your-turn m24-kick-roll-and-throw-balls m30-kick-a-ball',
  buttons: 'm24-push-a-button-toys',
  dressup: 'm24-play-dress-up m60-pretend-play',
  crayon: 'm24-simple-art-projects m30-draw-with-crayons-or-chalk m36-activity-box m60-draw-and-make-art-projects',
  puzzle: 'm24-simple-puzzles m30-simple-puzzles m60-puzzles-and-building-blocks',
  explore: 'm24-explore-new-things m30-free-play m60-explore-things-your-child-likes',
  door: 'm24-open-the-drawer-or-door',
  box: 'm30-large-boxes',
  friends: 'm30-share-and-take-turns m30-play-with-other-children m36-play-with-other-children m48-play-with-other-children m60-play-with-other-children',
  shapes: 'm30-name-colors-and-body-parts m48-colors-shapes-and-sizes',
  slide: 'm30-climb-and-run-outside m60-playground-swing-and-monkey-bars',
  follow: 'm30-follow-the-leader m48-outdoor-games-with-friends',
  count: 'm36-counting-games m48-count-simple-things',
  steps: 'm36-instructions-2-or-3-steps m48-ask-what-comes-next',
  dough: 'm36-play-with-playdough',
  opposites: 'm30-words-to-describe-things m36-games-to-teach-opposites',
  match: 'm36-matching-games m60-memory-and-attention-games',
  outside: 'm36-play-outside',
  places: 'm36-ready-for-new-places m48-ready-for-new-places m60-ready-for-new-places',
  lights: 'm48-red-light-green-light',
  tictactoe: 'm48-tic-tac-toe-or-matching-games',
  time: 'm60-words-about-time',
  rhyme: 'm60-rhyming-games',
  dice: 'm60-follow-rules-in-games',
}

export const ART_OF: ReadonlyMap<string, ArtName> = new Map((Object.entries(BY_ART) as [ArtName, string][]).flatMap(([art, ids]) => ids.split(' ').map((id) => [id, art] as const)))

/** The drawing for an idea; a building block for one that has none yet. */
export const artOf = (id: string): ArtName => ART_OF.get(id) ?? 'blocks'
