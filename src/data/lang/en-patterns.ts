/**
 * English sentence patterns (docs/design.md sections 8.1 and 8.2), one per
 * line: `Act | tags | text`.
 *
 * A pattern is grammar, not a finished line. Its slots take whatever the
 * thought holds:
 *
 *   {C}  the content as a clause        {R}  the reason as a clause
 *   {Q}  the content as a question      {State}  the one word for how they feel
 *   {vp} the bare verb phrase           {ving} {rving} {rpart}  its -ing and -ed forms (r: of the reason)
 *   {Topic}  what it is about, in a word
 *   {opener}  an opening word in the tone of the thought
 *   {to,} {,to}  the listener's name, if the speaker cares to use it    {to!}  always
 *   {report}  how they know, in short   {reported}  the content as something seen or said
 *   {p:x}  a set phrase                 {e:x}  an exclamation
 *
 * Tags say when a pattern fits: what the thought holds (feel, world, you,
 * self, reason, report), the voice (terse, chatty, polite, rude, hot, child,
 * teen, adult, sarcastic), the tone, and `k:<kind>` for one particular kind
 * of thought. `!tag` means "not".
 */
export const EN_PATTERNS: readonly string[] = [
  // --- Greet and Farewell
  'Greet | k:morning !cold | {p:greet.morning}{,to}.',
  'Greet | k:morning !cold child | {p:greet.morning}{,to}!',
  'Greet | k:day !cold | {p:greet.day}{,to}.',
  'Greet | k:day !cold hot | {p:greet.day}{,to}!',
  'Greet | k:day !cold child | {p:greet.day}{,to}!',
  'Greet | k:evening !cold | {p:greet.evening}{,to}.',
  'Greet | k:night !cold | {p:greet.night}{,to}.',
  'Greet | cold | {p:greet.cold}.',
  'Farewell | !k:storm | {p:farewell}{,to}.',
  'Farewell | !k:storm child | {p:farewell}{,to}!',
  'Farewell | k:storm | {p:storm-off}.',
  'Farewell | k:storm hot | {p:storm-off}!',

  // --- Inform
  'Inform | | {C}.',
  'Inform | !terse !excited !sad | {opener}, {C}.',
  'Inform | excited | {opener}! {C}!',
  'Inform | excited | {C}!',
  'Inform | sad | {opener}. {C}.',
  'Inform | world sarcastic irritated !child !report | Oh great. {C}.',
  'Inform | world sarcastic irritated !child !report | Lovely. {C}.',
  'Inform | world sarcastic irritated !child !report | Brilliant. {C}.',
  'Inform | report !terse | {reported}.',
  'Inform | report | {C}. {report}.',
  'Inform | k:answer feel terse | {State}.',
  'Inform | k:answer feel | {C}.',
  'Inform | k:answer feel chatty | {opener}, {C}.',
  'Inform | k:define | It means {means}.',
  'Inform | k:define | {quote} means {means}.',
  'Inform | k:because reason | Because {R}.',
  'Inform | k:because reason hot | Because {R}!',
  'Inform | k:said-so | {p:said-so}.',
  'Inform | k:catch | {catch}.',
  'Inform | k:catch child | {catch}!',

  // --- Ask
  'Ask | k:how | {p:how-are-you}{,to}?',
  'Ask | k:wrong | {p:whats-wrong}{,to}?',
  'Ask | k:doing | What are you doing{,to}?',
  'Ask | k:doing | What are you up to?',
  'Ask | k:why | {p:why}?',
  'Ask | k:word | What does {quote} mean?',
  'Ask | k:word | What is {quote}?',
  'Ask | k:is | {Q}?',
  'Ask | k:is !terse | {to,}{Q}?',
  'Ask | k:your-turn | {p:your-turn}?',
  'Ask | k:really | {p:really}?',

  // --- Propose
  'Propose | k:together polite | Would you like to {vp} with me{,to}?',
  'Propose | k:together terse !child | {Topic}?',
  'Propose | k:together child | Come {vp} with me! {p:please}!',
  'Propose | k:together child | {to,}do you want to {vp} with me?',
  'Propose | k:together !child | Shall we {vp}?',
  'Propose | k:together !child | Do you want to {vp} with me?',
  'Propose | k:together teen | Want to {vp}?',
  'Propose | k:together adult | Let us {vp}{,to}.',
  'Propose | k:advise | You should {vp}.',
  'Propose | k:advise polite | You could {vp}{,to}.',
  'Propose | k:advise terse | {Vp}.',
  'Propose | k:advise polite | Why not {vp}{,to}?',
  'Propose | k:counter | How about we {vp} instead?',
  'Propose | k:counter | I would rather {vp}.',
  'Propose | k:counter terse | {Topic}?',

  // --- Request
  'Request | k:permission | {to!}, can I {vp}?',
  'Request | k:permission polite | {to!}, may I {vp}?',
  'Request | k:permission child | {to!}, can I {vp}? {p:please}!',
  'Request | k:permission terse | Can I {vp}?',
  'Request | k:favour | {to,}can you {vp}?',
  'Request | k:favour polite | {to,}could you {vp}, please?',
  'Request | k:favour rude | {Vp}{,to}.',
  'Request | k:favour child | {to,}can you {vp}? {p:please}!',
  'Request | k:hurry | {p:hurry}!',
  'Request | k:hurry polite | {p:hurry}{,to}.',
  'Request | k:stop | {p:stop}{,to}!',
  'Request | k:plead | {p:please}!',
  'Request | k:plead | {p:please}{,to}!',

  // --- Offer, Promise, Threaten
  'Offer | reason | If {R}, {C}.',
  'Offer | reason | {C} if {R}.',
  'Offer | reason chatty | {opener}, if {R}, {C}.',
  'Promise | !k:will | {p:promise}.',
  'Promise | !k:will hot | {p:promise}!',
  'Promise | k:will | {C}. {p:promise}.',
  'Promise | k:will | {p:will-do}. {C}.',
  'Promise | k:will terse | {C}.',
  'Threaten | !reason | {Vp}, or else.',
  'Threaten | reason | {Vp}, or {R}.',

  // --- Complain
  'Complain | feel reason !terse !child | {C}, and {R}.',
  'Complain | feel reason !child | {opener}. {State}. {R}.',
  'Complain | feel reason !polite !child | {C}. {R}.',
  'Complain | feel reason child | {C}! {R}!',
  'Complain | feel reason child | {opener}! {C}! {R}!',
  'Complain | feel !reason | {C}.',
  'Complain | feel !reason hot | {opener}, {C}!',
  'Complain | feel !reason child | {C}!',
  'Complain | feel !reason terse | {opener}. {State}.',
  'Complain | world | {C}.',
  'Complain | world | {opener}. {C}.',
  'Complain | world hot | {C}!',
  'Complain | world | {e:bad}. {C}.',
  'Complain | world sarcastic !child | Oh great. {C}.',
  'Complain | world sarcastic !child | Lovely. {C}.',
  'Complain | you | {C}!',
  'Complain | you cold | {C}.',
  'Complain | you !terse | {opener}! {C}!',
  'Complain | k:enough | {p:storm-off}!',
  'Complain | k:fed-up | {p:fed-up}!',

  // --- Praise, Thank, Apologise
  'Praise | you | {C}{,to}.',
  'Praise | you chatty | {opener}, {C}.',
  'Praise | you child | {C}!',
  'Praise | world | {C}.',
  'Praise | world !terse | {e:good}. {C}!',
  'Praise | k:cheer | You can do it{,to}!',
  'Praise | k:cheer | Good luck{,to}.',
  'Praise | k:cheer child | Go for it!',
  'Thank | !reason | {p:thanks}{,to}.',
  'Thank | !reason child | {p:thanks}{,to}!',
  'Thank | reason | {p:thanks} for {rving}{,to}.',
  'Thank | reason terse | {p:thanks}.',
  'Apologise | | {p:sorry}{,to}.',
  'Apologise | reason | I am sorry for {rving}.',
  'Apologise | reason !terse | {p:sorry}. I should not have {rpart}.',

  // --- Accuse, Deny, Confess
  'Accuse | !cold | {C}!',
  'Accuse | cold | {C}.',
  'Accuse | !terse !cold | {opener}! {C}!',
  'Accuse | k:admit | {p:admit-it}!',
  'Deny | | {p:it-was-not-me}!',
  'Deny | | {p:disagree}! {p:it-was-not-me}!',
  'Deny | reason | {p:disagree}. {R}.',
  'Confess | | {p:it-was-me}.',
  'Confess | polite | {p:it-was-me}. {p:sorry}.',

  // --- Tease, Comfort, Remind
  'Tease | | {C}{,insult}.',
  'Tease | playful | {opener}, {C}!',
  'Tease | !polite | You are such {an:insult}.',
  'Tease | child | {C}! {p:laugh}!',
  'Comfort | | {p:comfort}{,to}.',
  'Comfort | chatty | {opener}. {p:comfort}{,to}.',
  'Comfort | child | {p:comfort}!',
  'Remind | | {C}.',
  'Remind | chatty | Remember, {C}.',
  'Remind | hot | {C}!',

  // --- Agree
  'Agree | | {p:agree}.',
  'Agree | child | {p:agree}!',
  'Agree | k:accept | {p:accept}.',
  'Agree | k:accept child | {p:accept}!',
  'Agree | k:know | {p:i-know}.',
  'Agree | k:me-too !feel | {p:me-too}.',
  'Agree | k:so-do-i | {p:so-do-i}.',
  'Agree | k:me-too feel | {p:me-too}. {C}.',
  'Agree | k:yield | {p:yield}.',
  'Agree | k:oh-no | {p:oh-no}.',
  'Agree | k:oh-no hot | {p:oh-no}!',
  'Agree | k:good | {e:good}.',
  'Agree | k:good child | {e:good}!',
  'Agree | k:laugh | {p:laugh}!',
  'Agree | k:forgive | {p:forgive}.',
  'Agree | k:welcome | {p:welcome}.',
  'Agree | k:nothing | {p:nothing}.',

  // --- Disagree
  'Disagree | report !k:insist | {p:disagree}. {C}. {report}.',
  'Disagree | !report | {p:disagree}. {C}.',
  'Disagree | !report hot | {p:disagree}! {C}!',
  'Disagree | k:insist report | {reported}!',
  'Disagree | k:insist report !terse | {p:disagree}! {reported}!',
  'Disagree | k:insist !report | {C}! {p:i-looked}!',
  'Disagree | k:doubt | {p:really}?',
  'Disagree | k:not-true | {p:disagree}!',
  'Disagree | k:dismiss | {p:dismiss}.',
  'Disagree | k:stand | {p:stand}.',
  'Disagree | k:meant-not | {p:meant-not}.',
  'Disagree | k:unforgive | {p:unforgive}.',
  'Disagree | k:offence | {p:stop}!',
  'Disagree | k:offence | {p:stop}! {p:groan}.',
  'Disagree | k:groan | {p:groan}.',
  'Disagree | k:dunno | {p:dunno}.',

  // --- Refuse
  'Refuse | reason !k:first | {p:refuse}. {R}.',
  'Refuse | reason hot !k:first | {p:refuse}! {R}!',
  'Refuse | reason polite !k:first | {p:sorry}{,to}. {R}.',
  'Refuse | !reason !k:first | {p:refuse}.',
  'Refuse | !reason !k:first hot | {p:refuse}!',
  'Refuse | k:first | {Topic} first.',
  'Refuse | k:first hot | {Topic} first!',
];
