# Household — game design (v1.6)

An isometric life simulation. You watch a family live in a fully furnished house: they get hungry, bored, tired and lonely, and each one decides for themself what to do about it. You are also the **Voice** in their heads: you can force them to do anything and tell them anything, true or not. The first version is one house and one family; the town grows around it later.

## 1. Core fun

Two things, in tension:

- **Watching.** Distinct personalities collide with limited resources (one TV, one console, one bathroom) and with each other. Nothing is scripted: stories emerge from needs, personality, memory and what each character believes.
- **Meddling.** The player has absolute power over what characters do and strong influence over what they believe. The power is free to use, but every use leaves a mark, and the family reacts to it. The fun is in the fallout.

**Three layers of play.** Each works without the next, so the game is easy to start and deep later.

| Layer | What the player does | Needs |
|---|---|---|
| Watch | Nothing. The household runs and is entertaining untouched | No input |
| Click | Select a character and right-click anything to command them; praise or scold; tamper with objects | Mouse only |
| Speak | Tell, ask and promise through the Voice bar | Keyboard |

**Everyone is someone.** There are no anonymous townspeople. Every character has a name, a home, a look, a voice and a history, and the player should come to love some of them and hate others (section 4.11).

**The test for every feature.** A feature belongs in the game only if it produces scenes the player can see: something to laugh at, argue about or meddle with. Numbers that only change other numbers do not belong. Section 19 lists what was cut by this test.

## 2. View and presentation

- **Isometric view** of a tile grid, rendered in 3D with a fixed-angle camera that rotates in 90° steps and zooms. A straight top-down three-quarter view is available as a setting.
- **Look:** warm and cosy: an earthy palette, textured floors and walls, soft shadows, chunky readable characters, buildings shown as open cutaways with no ceilings. Walls facing the camera are cut down to knee height.
- **Floors:** a house has at most three levels: cellar, ground floor, upstairs. The view stays calm: a floor switcher shows one level at a time. People on the other levels appear as **ghosts**: faint flat shapes in their own colour, standing where they really are, with a small arrow (up or down) and their initial in place of a thought bubble. Clicking a ghost picks that person. With **Follow** on, the view changes floor when the picked person does, and the camera moves only when they walk out of the middle of the screen. **Peek** (hold X) fades the floor on screen and shows the one below it underneath in muted colours, so one glance takes in two floors; letting go brings the plain view back.
- **Thought bubble** above the head: an icon for what the character is pursuing (fork, toilet, bed, gamepad, heart).
- **Speech bubble:** one short generated English sentence. The reply appears in the listener's own bubble.
- **Top bar:** weekday, season, year, clock and a running day count ("Monday · Spring · Year 1 · 06:00 · Day 1"); play, pause and speed buttons; and summary numbers: population, average Stress, household money.
- **Time:** 1 game minute = 1 real second at normal speed, so a day lasts 24 minutes. Speeds: pause, 1x, 5x, 30x. The game starts on a Monday in spring of year 1 at 06:00, as the household wakes up.
- **Night:** when everyone is asleep the game runs fast until someone wakes. Dream bubbles stay visible.
- **Drama:** the game drops to 1x when something big starts: an accusation, a confession, a meltdown. Both automatic speed changes can be switched off.
- **Chronicle:** a running log of notable events in generated sentences ("Tom told Hana that Ema broke the vase. Hana did not believe him."). It can be filtered by character, which gives each person's life story.
- **People list:** every named character with portrait and current activity, favourites first. Clicking one moves the camera to them. A small town map shows where everyone is.
- **First minutes:** the game opens on the Novaks' Monday morning, already running. Three hints appear one at a time, when each becomes useful: click a person, right-click a thing, press Enter to speak.

### 2.1 The Inspector

Clicking a character opens a side panel. The front page answers "what is going on with this person" at a glance; three tabs hold the detail.

| Part | Shows |
|---|---|
| Front page | Portrait, name, age, job, money in the pocket and in the bank, what they are carrying. A heart and a thumbs-down button to mark favourites and villains. What they are doing and why. One generated summary sentence ("Car mechanic. Suspects Ema of breaking his rocket."). Need bars. Mood and Stress with the reasons behind them. The three options they just weighed |
| Character tab | Attributes, personality, quirks, hobbies, tastes, skills, desires, fears, humour |
| People tab | Everyone they know: Affinity, Trust, a one-word attitude and the memory that explains it |
| Mind tab | Memories, beliefs, secrets, last night's dream, recent conversations in full, their photo album |

Every behaviour can be traced to a cause here.

## 3. The house

Every object **advertises** what it offers ("Hunger +40", "Fun +25 for gamers"). Adding a new object to the game is adding a new advert and a new concept (section 7).

| Room | Key objects |
|---|---|
| Kitchen | Fridge, stove, oven, microwave, sink, dishwasher, coffee machine, counter, bin |
| Dining room | Table, chairs, sideboard, liquor cabinet |
| Living room | Sofa, armchair, TV, game console, bookshelf, stereo |
| Bathroom, upstairs | Toilet, sink, shower, bathtub, mirror |
| Toilet, downstairs | Toilet, sink |
| Parents' bedroom | Double bed, wardrobe, dresser |
| Kids' bedrooms (2) | Bed, desk, computer, toys, posters |
| Study | Desk, computer, bookshelf |
| Cellar | Washing machine, workbench, storage shelves, weights, boiler |
| Garden | Bench, grill, flower beds, trampoline, rocket shed, path for jogging |

Objects can be **occupied** (one person in the bathroom), **dirty** (dishes, shower) or **broken** (needs repair). Characters queue, complain, give up or find an alternative.

**Mishaps.** Low skill, low Energy and high Stress cause visible accidents: a kitchen fire, a flooded bathroom, a burnt dinner, a dropped plate, a shock from a botched repair. Failure should be as entertaining as success.

**Bodily noises.** Burps and farts follow certain foods. Children find them hilarious, tidy adults do not, and the culprit may blame someone else.

**When nobody is watching.** A character who believes they are alone does private things: sings in the shower, dances in the kitchen, talks to the mirror, picks their nose, drinks from the carton. Being walked in on means Shame for one and joke material for the other.

**Surroundings.** Mess, noise and bad smells wear mood down; a tidy room or a favourite object lifts it. Each shows as a reason in the Inspector: "annoyed by the dirty dishes", "admired the new sofa".

## 4. Characters

### 4.1 Attributes (1–10, change slowly)

| Attribute | Effect |
|---|---|
| Strength | Speed of heavy chores, carrying, sports results, fights |
| Agility | Walking and running speed, fewer clumsy accidents, dancing, chases |
| Endurance | Energy drains slower, longer exercise and chases, gets over sickness faster |
| Intelligence | Learns skills faster, better at work and school, tells more plausible lies, bigger vocabulary |
| Charisma | Conversations go well more often, relationships grow faster, is believed more easily |
| Willpower | Tolerates low needs longer, does duties when they are not fun, builds Stress slower |
| Creativity | Better results from cooking, art and music; stranger desires; better jokes |
| Perception | Notices mess, burning food, other people's moods, eavesdroppers and lies |

### 4.2 Personality (0–100 sliders, fixed)

| Axis | Low end | High end |
|---|---|---|
| Extraversion | Loner | Social butterfly |
| Neatness | Slob | Tidy |
| Activity | Couch potato | Cannot sit still |
| Playfulness | Serious | Goofy |
| Kindness | Grumpy | Warm |
| Calm | Anxious, hot-headed | Unshakeable |
| Curiosity | Loves routine | Seeks novelty |

Characters judge each other by their own personality: a tidy person is annoyed by a slob, an active one by a couch potato. These clashes are the standing cause of arguments.

Each character also has one or two **quirks**. A quirk is a strong trait that produces events by itself:

| Quirk | What it causes |
|---|---|
| Night owl | Awake past midnight, useless in the morning |
| Glutton | Raids the fridge and eats what was saved for others |
| Sleepwalker | Wanders at night, wakes somewhere odd, remembers nothing |
| Prankster | Sets up pranks when bored |
| Abrasive | Blurts out insults without meaning to |
| Show-off | Needs an audience and sulks when ignored |
| Hoarder | Cannot throw anything away; the cellar fills up |
| Hypochondriac | Believes they are ill |
| Chatterbox | Talks to anyone, the fridge included |
| Grudge-holder | Never quite forgives |
| Daredevil | Tries risky things: the roof, the rocket |
| Snorer, light sleeper | A bad pairing in one bedroom |

### 4.3 Needs (0–100, decay over time)

| Need | Empties in about | Refilled by | When critical |
|---|---|---|---|
| Hunger | 8 h | Eating | Grumpy, raids the fridge, later loses Health |
| Thirst | 5 h | Drinking | Drops everything to drink |
| Bladder | 5 h, faster after drinking | Toilet | Accident: Shame, Hygiene crash |
| Bowel | 16 h, faster after eating | Toilet | Same, worse |
| Energy | 16 h awake | Sleep, nap, coffee (briefly) | Falls asleep on the spot |
| Hygiene | 24 h | Shower, bath, washing hands | Others comment and keep away |
| Fun | 8 h, faster if Playful | Hobbies and play | Bored, sulks, picks fights |
| Social | 12 h, faster if Extraverted | Talking, shared activities | Lonely, clingy, talks to objects |

**Health** is a slow meter, not a need. Neglect and accidents lower it; rest raises it. Health at zero means a collapse and a stay in hospital, never death.

**Energy at the extremes.** Energy shows in how a character moves.

| State | When | Behaviour |
|---|---|---|
| Hyper | Energy and mood both high, high Activity, or a child after sweets | Runs instead of walking, skips, laughs for no reason, cannot sit still, talks fast. Delights other hyper people and wears out tired ones |
| Sleepy | Energy low | Yawns, shuffles, answers in one word, forgets what they came for |
| Exhausted | Energy nearly gone | Falls asleep wherever they are: on a park bench, on the bus, at the desk, face down in the soup |

**Being sick.** Sickness is short and loud, and nobody dies of it.

| Sickness | Caused by | What happens |
|---|---|---|
| Upset stomach | Food gone off, a dirty kitchen, a bad cook, eating from the bin, too much cake before the trampoline | Vomiting, sometimes without warning and not always in the toilet |
| The runs | The same causes | Sudden sprints to the toilet, long stays, a queue outside the only bathroom. Not making it in time is an accident |
| Stomach bug | Caught from someone who has it | Both of the above, passed through the whole household over a few days |
| Cold | Caught, or a night on a bench in the rain | Sneezing, bed, demands for tea; the less Willpower, the louder the complaints |
| Hangover | Last night | Headache, hates noise and light, may vomit |

Someone has to clean up, and who does is an argument. Kind family members look after the sick and the rest keep away. Food in the fridge goes off after a few days, so a forgetful shopper or a hoarder makes everyone ill.

### 4.4 Hobbies and tastes

Each character has two to four hobbies with an affinity from 0 to 100:

- **Common:** TV, video games, reading, cooking, jogging, weights, playing an instrument, gardening, board games, painting, tinkering at the workbench, dancing.
- **Crazy:** ghost hunting in the cellar, backyard rocketry, collecting garden gnomes, a conspiracy cork-board in the study, fermenting experiments, training for eating contests.

Affinity multiplies how much Fun an activity gives. A gamer gets Fun +40 from the console; their father gets +5 and wanders off.

**Tastes.** Each character has a favourite and a hated food, music style and TV genre, plus a few oddly specific likes and dislikes picked at random: loves the colour yellow and the smell of petrol, cannot stand cucumbers or the sound of the vacuum cleaner. A favourite gives a strong moodlet. A hated thing draws a complaint at the table or a fight over the remote.

### 4.5 Skills (0–10, grow with practice)

Cooking, Handiness, Fitness, Gaming, Music, and Driving once cars exist. Higher skill gives better results: tastier meals, fewer fires, repairs that hold.

### 4.6 Desires and fears

**Desires** are wants generated from hobbies, personality and recent events. Each character holds up to three:

- "Beat the final boss" (gamer)
- "Cook a three-course dinner for everyone" (cook with high Kindness)
- "Get even with Tom" (after a prank)
- "Win back Mom's trust" (after a discovered lie)
- "Launch a rocket that works" (a long-term one that can take years)

Fulfilling a desire gives a large, lasting mood boost. A desire ignored for too long expires with a small mood penalty.

**Fears.** Each character has one or two: Tom fears the cellar at night (and hunts ghosts there by day), Hana a filthy kitchen, Viktor dancing in front of people, Ema her school report being read. Characters avoid their fears on their own. Facing one gives a strong negative moodlet, and being commanded into one doubles the Stress. A fear faced several times fades and leaves a lasting mood boost.

### 4.7 Mood, Stress and Shame

- **Mood** (−100 to +100) is the average of needs plus temporary **moodlets** ("great meal +10 for 4 h", "argued with sister −15 for 6 h"). Low mood makes characters skip duties and argue more.
- **Stress** (0–100) is the pressure meter. It rises from being commanded against their will, work, quarrels, blocked goals, being mocked and unmet needs. It falls with fun, rest, a laugh, a hug and being left alone. Its effects are in the table below.
- **Shame** (0–100) rises from accidents, being caught and being laughed at, and fades in hours. An ashamed character avoids people and eye contact.

| Stress | Behaviour |
|---|---|
| 25+ | Does tasks sloppily: burnt dinner, half-washed dishes |
| 50+ | Mutters and complains, to others and about the Voice |
| 75+ | Acts out: slams doors, picks fights, plays pranks. Starts **coping** in their own way: overeating, drinking, shopping, long runs, hiding in their room |
| 100 | **Meltdown.** Cannot be commanded for a few hours, then Stress resets to 40 |

Meltdowns follow personality: low Calm rages and breaks something; a loner locks themself in the bathroom; a prankster causes chaos; a kind character cries on the sofa.

**Great days.** The good extreme: after a long stretch of high mood a character has a day on which everything succeeds: a superb dinner, a brilliant joke, a boiler fixed at last.

### 4.8 Relationships

Each pair has **Affinity** (−100 to +100), **Trust** (0–100) and a role (spouse, parent, child, sibling, friend, neighbour). Both numbers are running totals of the memories the two share (section 4.10). Together they give a one-word **attitude** that the Inspector shows and behaviour follows: friend, best friend, crush, wary, rival, resentful, afraid, nemesis.

### 4.9 Company: who likes doing what with whom

Every activity has a **company preference** that depends on the relationship, the life stage (child, teen, adult) and Affinity. It multiplies the activity's score up or down. Nothing is forbidden; characters are drawn toward some company and away from other.

| Activity | Default preference |
|---|---|
| Sleeping | Spouses strongly prefer to share a bed; after a quarrel one of them takes the sofa. Children and teens want their own bed. A young child sometimes creeps into the parents' bed or a sibling's room: after a nightmare, during a storm, or when afraid |
| Bathroom | Everyone wants privacy, and being walked in on embarrasses both. A young child accepts a parent's help with the bath |
| Meals | Better together for most. A teen in a low mood takes the plate to their room |
| TV and console | Siblings enjoy playing together but fight over turns and the remote. Parents enjoy watching as a couple |
| Hugs and kisses | Spouses seek them. Young children seek them from parents. Teens are embarrassed by them in front of others |
| Homework | A young child wants a parent beside them. A teen wants to be left alone |
| Hobbies | Loners guard their hobby (Viktor's cellar); extraverts want an audience |
| Jogging and walks | Better with a partner of similar Agility; a slow partner annoys |

High Extraversion raises these defaults, and low Affinity after a quarrel reverses them. The preferences are a data table, so a new rule costs one line.

### 4.10 Memory

Characters remember for years. Memory is what turns a single moment into a relationship.

**What a memory is.** `(when, what happened, who did it, to whom, where, weight, source)`. Weight runs from −100 (humiliated in front of everyone) to +100 (cared for while ill). The source is own experience, witnessed, or told by someone.

**What is kept.**

- Significant memories, with a weight beyond ±20, are kept for life. Their sting or warmth fades slowly and never reaches zero.
- Routine events merge into counts: "had dinner with Hana 212 times", "lost to Tom at the console 31 times".
- Each character holds a few hundred significant memories.

**Meeting again.** When a character sees someone, the strongest memories about that person come back.

- Mood shifts at once: joy at seeing a friend; anger or Shame at seeing someone who wronged or embarrassed them.
- Behaviour follows the attitude: greet warmly, greet coldly, leave the room, confront, thank, or bring the old matter up ("You lied to me about the cake").
- A wrong stays **open** until the offender apologises, makes up for it or is paid back. Kind characters forgive quickly; a grudge-holder never quite does. A settled wrong stays in memory but no longer stings.

**Second-hand memory.** What a character is told about someone is remembered too, marked with who said it. A person's reputation is what people who have never met them remember hearing.

Memories also feed conversation ("Remember when…"), jokes, dreams and the Chronicle.

### 4.11 Characters worth caring about

The game works only if the player knows every character and feels something about each one. These rules serve that.

**Told apart at a glance.**

| Signal | How |
|---|---|
| Silhouette | Height, build and hair differ clearly; no two people in town share a shape |
| Signature colour | One colour per character, used on their clothes, name tag, speech bubble and Chronicle entries |
| Signature item | Viktor's oily overalls, Hana's running shoes, Ema's headphones, Tom's cape |
| Walk | A gait that follows personality: bouncy, slouching, marching, shuffling |
| Voice | A pitch and rhythm of their own, a register, pet words and a catchphrase |
| Face | A portrait whose expression follows mood, Stress and Shame |

**No bland people.** Every generated character must have at least one personality slider at an extreme, one quirk, one flaw that annoys and one habit that endears. A new character who resembles anyone already in town is rejected and rolled again. Each gets a one-line hook built from their strongest traits: "The tidy nurse who cannot stop laughing at farts."

**Reasons to love and to hate.**

- Everyone has wants, fears and sore spots, and the player sees them when nobody else does: the private singing, the failed attempts, the secret kept out of Shame.
- Underdogs are easy to love: a character whose desire keeps failing and who keeps trying.
- Some characters are built to be disliked: the bully, the nosy neighbour, the smug rich family, the salesperson who cheats. They wrong the people the player likes.
- Nobody is only one thing. Each villain has one fact that explains them, found by watching or asking: the bully eats lunch alone. The player's opinion can turn.
- Personality never changes, so the player can come to know someone and predict them. What changes is their history.

**The player's own history with each character.** Each character remembers what the Voice did to them: the lies, the kept promises, the humiliating commands, the praise. It shows in how they address the player, from "Thank you, Voice" to "Leave me alone." A character can adore the Voice or dread it.

**Favourites and villains.** The player marks any character with a heart or a thumbs-down. Marked characters get alerts when something happens to them ("Tom is about to light the rocket"), a camera that can follow them, and a little more of the Director's attention.

**The photo album.** The game takes a snapshot at each character's big moments (the first step, the flood, the first kiss, the bar fight) and captions it from the Chronicle. Looking back through an album shows the player how much they have been through together.

**Meeting people slowly.** The player spends hours with one family before anyone else appears. New people then arrive one at a time, each with a short introduction: name, hook and a first scene. The town stays small enough to know: sixty to a hundred people, every one of them named.

## 5. How characters decide

A utility system. Whenever a character finishes an action, or a need turns critical, they score every advert they know about:

```
score = Σ over needs ( urgency(need) × amount the advert restores )
        × hobby affinity, personality, habit and company multipliers
        + bonus if it advances a current desire
        + bonus if it is a duty that is due (work, school, chores, bedtime)
        − walking distance cost
        + small random noise
```

- `urgency` is non-linear: a need at 80 barely matters; at 15 it dominates everything.
- The character picks randomly among the top three scores, weighted by score. This prevents robotic behaviour.
- **Decisions use beliefs, not the real world.** A character who believes there is cake in the fridge walks to the fridge, whether or not the cake exists.
- **Duties** have time windows. Whether a character honours them depends on Willpower, Neatness and mood.
- **Variety:** an activity repeated too often gives less Fun each time, so characters tire of the same game or show.
- **Idle behaviour:** when nothing scores high, characters wander, look out of the window, go for a walk or a jog (high Activity).

## 6. Getting around

- A* pathfinding on the tile grid, across doors and stairs, always the shortest route.
- Speed comes from Agility; jogging is faster and drains Energy.
- Characters reserve the object they are heading for. If it is taken they queue, complain or re-plan.
- Characters step around each other in corridors.

### 6.1 Doors

- A door is **open**, **closed** or **locked**. Opening a closed door takes a moment. Tidy characters close doors behind them; slobs leave them open.
- Bathroom and bedroom doors are closed while in use, and the bathroom locks from inside. A polite character knocks and waits. A young child or an unobservant adult walks straight in.
- A locked door stops anyone without the key. They knock, ring, call through the door, wait, look for the key or give up.
- Cupboards, drawers and the liquor cabinet use the same locks.

### 6.2 Keys

- Every lock has a key. A key is an object that can be carried, left somewhere, lent, hidden, lost or stolen.
- Characters hold **beliefs about where keys are** ("the cellar key is in Dad's coat"). To find one they look where they believe it is, ask others, then search room by room. Perception decides how fast.
- Being locked out is a small drama: ring the bell, wait on the step, phone someone, climb in through a window (Agility decides how that ends) or sleep on the garden bench.
- The player can hide or move keys by tampering, and lie about where they are.

### 6.3 Places you are not supposed to go

Every room, building area and container has an access rule:

| Rule | Examples |
|---|---|
| Public | The street, a shop floor, the pub |
| Household | The family's own house |
| Private | Someone's bedroom, Ema's diary, Viktor's workbench |
| Staff only | A shop storeroom, the pub cellar, the office after hours |
| Forbidden to some | The liquor cabinet and the rocket shed, for the children |

- Going where you are not allowed is **trespass**. Unseen, it becomes a secret. Seen, it becomes a wrong: Shame for the culprit and a punishment from the owner, such as grounding or no console for a week.
- Characters trespass on their own when a desire or Curiosity outweighs the risk. They plan it: first get the key (borrow it, find it, take it from a coat pocket), then wait until the owner is asleep or out.
- A command sends a character anywhere, but a locked door still needs its key. The character has to find it, or the player unlocks the door.

### 6.4 Stairs and floors

- Stairs join the cellar, the ground floor and upstairs. They are slower than flat floor, and the route planner counts that.
- Small children and elders take stairs slowly. Carrying something heavy slows everyone.
- A drunk, exhausted or hurrying character can fall, which is a mishap.

## 7. What characters know

Two layers. Both are plain data, with no neural network.

**Concepts** are shared common sense, the same for everyone. Each concept has a kind (person, object, room, food, activity, need, state), the words for it, and links to other concepts:

```
fridge   —is in→   kitchen        eat    —fixes→   Hunger
fridge   —holds→   food           TV     —allows→  watch
food     —allows→  eat            watch  —fixes→   Fun
```

This one table drives three things: what objects advertise, how characters reason, and which words they use.

**Beliefs** are private. Each character keeps a list of facts they hold to be true:

```
(subject, relation, object, confidence, source, when)
(fridge, holds, cake, 70, told by Tom, today 14:05)
```

- Beliefs come from **seeing** (confidence 100), from **being told** (confidence = Trust in the speaker), or from the **Voice**.
- Beliefs go stale and can be wrong. When a character sees something that contradicts a belief, the belief is corrected, and they remember who told them.
- Reasoning is a short chain over concepts and beliefs: "I am hungry → eating fixes Hunger → food allows eating → the fridge holds food → the fridge is in the kitchen → go". If they believe the fridge is empty, the chain finds another route: ask Mom to shop, or raid Tom's sweets.

### 7.1 Dreams

- **What a dream is.** A sleeping character shows a dream bubble. The dream mixes two or three things from the day's strongest memories, fears, desires and beliefs, and swaps who did what. The grammar that builds speech describes it, so dreams come out absurd: "The fridge was chasing me and Mom was a cake."
- **The night.** A nightmare gives poor sleep and a bad morning. A good dream gives a better one.
- **Partly remembered.** On waking, the character keeps only a fragment, and only sometimes. Vivid dreams are remembered more often; most are gone by breakfast. The fragment is stored as a memory marked as a dream, fuzzier than a real one.
- **Talking about it.** A remembered dream is a breakfast topic. A dream about a crush gives the others something to tease about.
- **Talking in their sleep.** A sleeper sometimes says a piece of the dream aloud, or a secret. Whoever hears it now knows.
- **Dream or real?** A young child, or anyone already half-convinced, may take a dream for real. Tom dreams of a ghost in the cellar and now weakly believes there is one.
- **Whispering to sleepers.** A sentence the Voice tells a sleeping character becomes part of the dream. If remembered, it is a weak belief, and it costs no Trust when it proves false.

## 8. Talking

Characters speak in sentences **assembled at run time** from what they need, want, believe, feel and remember. No line is written in advance. The same system lets the player speak to them (section 9.2).

### 8.1 From thought to sentence

Every utterance starts as a **thought**: a small structure that belongs to no particular language.

```
act:      Complain
content:  (I, feel, Hunger 88)
reason:   (fridge, is, empty)     ← the real cause, taken from the simulation
tone:     irritated
```

| Part of a thought | Options |
|---|---|
| Act | Greet, Inform, Ask, Propose, Request, Offer, Promise, Threaten, Complain, Praise, Thank, Apologise, Accuse, Deny, Confess, Tease, Comfort, Remind, Agree, Disagree, Refuse, Farewell |
| Content | Who does what to whom, with what, where and when |
| Mode | Is, is not, wants, can, must, might |
| Time | Past, now, future, usually |
| Links | because, but, and, so, if … then |
| Report | "I think that …", "Mom said that …", "I saw that …" |

The simulation records causes: every moodlet knows the event behind it. Reasons are therefore real. "I am angry because you ate my cake" is assembled from an actual moodlet and its actual source.

Four steps turn a thought into words:

1. **Choose** the act and content (section 8.4).
2. **Pick a sentence pattern** that fits the act, for example `{subject} {be} {state} because {clause}`.
3. **Pick the words.** Each concept has several, tagged by strength and register (section 8.2).
4. **Apply the speaker's voice** (section 8.3) and tidy the grammar: "I am / she is", "a / an", tenses, plurals, pronouns.

The same thought therefore sounds different from each character:

| Thought | Hana (kind, calm) | Ema (teen, low mood) | Tom (8, playful) |
|---|---|---|---|
| Complain(Hunger) because (fridge, empty) | "I am really hungry, and the fridge is empty." | "Ugh. Starving. The fridge is empty again." | "I'm sooo hungry! There is no food!" |
| Propose(watch, TV) | "Would you like to watch TV with me?" | "TV?" | "Come watch TV with me! Please!" |

Words, patterns and grammar rules live in an English **language pack**, separate from the thoughts.

### 8.2 The word set

About 1,500 words for the house, growing past 2,500 with the town, and about 150 sentence patterns.

| Part | Size | Examples |
|---|---|---|
| Things and places | ~400 | fridge, cake, cellar, remote, rocket, garden |
| People words | ~80 | names, Mom, sister, pronouns, pet names and mild insults (sweetie, squirt, grump) |
| Actions | ~200 | eat, want, see, break, hide, promise, borrow, tidy |
| Qualities and states | ~250 | empty, broken, tasty, loud, clean, boring |
| Feelings | ~60 | glad, cross, furious, ashamed, lonely, proud |
| Time, place and manner | ~100 | yesterday, always, never, upstairs, quickly, again |
| Function words | ~100 | I, you, the, in, with, not, because, if, but |
| Voice words | ~200 | Openers (Hey, Ugh, Honestly, Listen), strengtheners (really, so, totally), softeners (please, maybe, a bit), exclamations |
| Set phrases | ~100 | Good morning. No way. Fine. Whatever. Never mind. Me too. |
| Sentence patterns | ~150 | Several per act |

Each word carries three tags:

- **Meaning:** the concept it stands for. Several words share one meaning.
- **Strength:** words sit on scales, and the real number picks the word. Hunger 40 is "peckish", 70 is "hungry", 90 is "starving". Annoyed, cross, angry, furious. Fine, good, great, amazing.
- **Register:** neutral, childish, teen, formal or rough. "Meal", "din-dins", "grub".

A pattern is grammar, not a finished line: each slot takes any concept of the right kind. A hundred and fifty patterns over hundreds of concepts, several strengths and several voices give millions of possible sentences, and each one reflects the speaker's real state. A new object brings its own words, so characters can talk about it at once.

### 8.3 Personal voice

Each character has a speech profile, so the player can tell who is talking without looking.

| Setting | Comes from | Effect |
|---|---|---|
| Vocabulary size | Age, Intelligence | Tom (8) knows about 500 words and says "sooo tired". Hana knows them all and says "exhausted" |
| Register | Age, personality | Childish, teen, neutral, formal, rough |
| Length | Extraversion | Terse ("TV?") to rambling, with reasons and asides |
| Politeness | Kindness, attitude to the listener | "Could you please move?" or "Move." |
| Heat | Calm, mood, Stress | Exclamations, stronger words, mild swearing |
| State | Tired, half asleep, drunk | Shorter, mumbled, or far too honest |
| Sarcasm | Low Kindness, teens | A bad fact with a good word: "Oh great. The fridge is empty." |
| Favourites | Chosen at creation | Two or three pet words and one catchphrase |

Children speak in their own ways:

- **"Why?"** A young child answers an explanation with "Why?", following the chain of reasons until the adult runs out: "Because I said so."
- **Unknown words.** A child who hears a word outside their vocabulary asks about it: "What is a mortgage?"
- **Picking words up.** Children learn the words they overhear, rough ones included, and repeat them at the worst moment.
- **Sarcasm taken literally.** Tom hears "Oh great, the fridge is empty" and believes it is great.

### 8.4 How a conversation runs

**Starting.** Two characters are near each other and one wants Social or has something to say: news, a request, an open wrong. Sharing an activity (dinner, the sofa) also starts talk. The opening line is a greeting shaped by attitude and by how long since they last met: "Morning!", "Oh. It's you.", or silence.

**Intention.** The speaker enters with a goal. The conversation lasts until the goal is reached or given up.

| Goal | Typical acts |
|---|---|
| Bond | Small talk, Praise, Tease, Remind of a good memory |
| Share news | Inform, gossip |
| Vent | Complain |
| Get help or permission | Request, Offer, Promise |
| Find out | Ask |
| Settle a wrong | Accuse, Remind, Apologise |
| Deceive | Inform falsely, Deny |
| Pick a fight | Tease hard, Accuse |

**Choosing what to say.** Candidate topics are scored by:

- urgency of the speaker's own need or feeling;
- news value: a memory this listener has not heard yet. Each memory records who has been told, so nobody repeats the same gossip to the same person;
- shared interest in the topic;
- open business with the listener: a wrong, a deal, a favour owed;
- small talk as the fallback: the weather, food, what is on TV.

**Answering.** Each act has a small set of fitting answers, and the listener picks one from their own state:

| Opening | Possible answers |
|---|---|
| Greet | Greet back warmly, greet coldly, ignore |
| Ask | Answer, Do not know, Lie, Refuse to say |
| Propose, Request | Accept, Refuse with a reason, Counter-propose, Ask why |
| Complain | Comfort, Advise, Dismiss, Complain back |
| Inform | Agree, Doubt, Disagree with own belief, Ask more |
| Accuse | Deny, Confess, Apologise, Blame someone else |
| Praise, Tease | Thank, Tease back, Take offence |
| Apologise | Forgive, Refuse to forgive, Demand amends |

A refusal carries the listener's real reason: "Not now. I need the toilet."

**Persuasion and deals.** A refused request can escalate. The speaker may give a reason, offer a trade, plead, threaten or give up; personality decides the order. An accepted trade is a **deal** that both remember. Keeping it raises Trust. Breaking it becomes an open wrong.

**Topic drift.** The next topic is found by following a link in the concept table from the current one (fridge → food → dinner → cooking), so talk drifts the way real talk does.

**Groups and eavesdropping.** Up to four characters take part. Anyone within earshot hears what is said and stores it as a belief. Secrets leak this way. A character with something to hide waits until they are alone with the listener, if their Perception notices the others.

**Muttering.** A character alone mutters what is on their mind: "Where is that key…" It keeps solitary behaviour readable.

**Sounding natural.** Something just mentioned becomes "it", "he" or "she". Answers can be short: "Me too." "No, I didn't." Each character avoids the patterns and words of their last few sentences. A laugh, eye-roll, blush, sigh or shrug shows as a small icon beside the bubble.

**Ending.** The goal is reached, the topic runs dry, a need interrupts, or tempers rise and someone storms off.

Sentences stay plain. Characters do not tell stories or use metaphor. A language model could later rephrase the same thoughts without changing the system.

### 8.5 Truth, lies and gossip

**Understanding is exact.** The listener receives the thought, not the text; the sentence is only what the player reads. A told fact becomes a belief in the listener, who may act on it at once.

**Lying.** A character may assert something they do not believe when the truth would cost them: to dodge blame ("Tom broke the vase"), skip a chore ("I already did my homework") or get something ("Mom said I can play"). Low Kindness and the prankster quirk make lying likelier; Intelligence makes the lie more plausible.

- The listener accepts it according to Trust in the speaker and the speaker's Charisma. Perception gives a chance to spot the lie outright. A claim that contradicts what the listener saw is rejected.
- A discovered lie lowers Trust sharply, becomes an open wrong and becomes gossip.

**Secrets.** A character who does something they would be blamed for (ate the cake, broke the vase, skipped school) holds a secret. Others learn it by seeing it, overhearing it or being told. Someone who knows may use it: "Do my dishes or I tell Mom." The player sees every secret and can reveal it.

**Gossip drifts.** Each retelling may change a detail: exaggerate it (a flooded bathroom becomes a flooded house), swap who did it, or drop the reason. Careless and playful tellers distort more. The Chronicle lets the player follow a rumour from mouth to mouth.

**Investigations.** A character who finds something broken, missing or eaten asks around. They check the answers against what they believe about who was where and when, then accuse whoever fits best, rightly or wrongly.

**Taking sides.** Witnesses to an argument join the side they have more Affinity with. Quarrels therefore form alliances: the kids against the parents, or one parent and one child against the rest.

**Outcome of any exchange:** Social rises for both, Affinity and Trust move, and strong exchanges create moodlets and memories.

### 8.6 Humour, teasing and offence

Some characters are funny, some love a joke, and some cannot take one. Humour adds no new sliders; it is read from what a character already has.

| Trait | Comes from | Meaning |
|---|---|---|
| Wit | Playfulness, Intelligence, Creativity | How good their jokes are, and how much they enjoy other people's |
| Thick skin | Calm, mood, attitude to the joker | How well they take being the target |
| Style | Chosen at creation | Silly, teasing, sarcastic, dry, pranks, self-mocking, mean, or dad jokes |
| Sore spots | One or two per character | Topics that always hurt: grades, a bald patch, a fear, an old failure |

**Where jokes come from.** No joke is written in advance. A joke is built from material about its target:

- **Callback:** an embarrassing memory. "Careful, do not flood it again."
- **Exaggeration:** a real trait pushed too far. "You sleep more than the sofa."
- **Comparison:** the target linked to a concept that shares a quality. "You eat like the bin."
- **Mimicry:** the target's catchphrase repeated in a mocking tone.
- **Nickname:** a name earned from a deed, such as "Captain Flood". A nickname that gets laughs sticks, and the Chronicle records who coined it.
- **Self-mockery:** the joker as their own target, which offends nobody.

How funny a joke is depends on Wit, on how fresh the material is (a repeated joke goes stale) and on the audience.

**The audience.** Each listener laughs, groans or stays silent according to their own Wit, their taste in style, and how they feel about the joker and the target. A laugh gives Fun, lowers Stress and raises Affinity for the joker. A joke that falls flat embarrasses the joker.

**The target.**

| Reaction | When | Result |
|---|---|---|
| Laughs along | Thick skin, good mood, likes the joker | Both gain Affinity: teasing between friends is bonding |
| Teases back | Has Wit of their own | Banter: a duel of jokes that the audience judges |
| Is hurt | Thin skin, bad mood, a sore spot, or an audience | Shame and lost Affinity; a harsh joke becomes an open wrong |
| Explodes | Low Calm, high Stress | A quarrel or a meltdown |
| Cries or sulks | A child, or a kind character | Others comfort them and turn on the joker |

**Laughing with and laughing at.** The same joke bonds friends and wounds rivals. An audience multiplies both the laughter and the Shame. Kind characters steer away from sore spots; mean ones aim for them once they have learnt where they are.

**Running jokes.** A joke that landed well returns for weeks as a family gag. It keeps the others amused until the target either embraces it or snaps.

**The funny one.** A witty character lowers Stress in the whole room and is popular. One who tries too hard collects groans. Dad jokes earn a groan and a little Affinity anyway.

**Pranks** are jokes done with objects: salt in the sugar bowl, a bucket over the door, a hidden remote. They follow the same rules, and a prank answered with a prank starts a prank war.

### 8.7 On screen

- A bubble holds up to about twelve words; a longer sentence is split across two bubbles. At 1x it stays long enough to read.
- At 5x and 30x a bubble shrinks to a topic icon and a tone icon, because text cannot be read at that speed.
- The Inspector's Mind tab keeps the selected character's recent conversations in full. The Chronicle keeps the notable ones.

### 8.8 Worked examples

**A planted lie.** Tom is hungry. Earlier the player told him, falsely, that there is a cake in the fridge.

| Speaker | State behind the turn | Thought | Sentence |
|---|---|---|---|
| Tom | Belief (fridge, holds, cake) from the Voice; playful child | Inform(fridge, holds, cake) | "Hey! There is a cake in the fridge!" |
| Ema | Saw the fridge an hour ago: belief (fridge, is, empty); low mood | Disagree(fridge, is, empty), report: seen | "No. It is empty. I looked." |
| Tom | Trusts the Voice (80) more than Ema (60), so keeps his belief | Disagree, report: the Voice | "The Voice said there is a cake!" |
| Tom, at the fridge | Sees no cake: belief corrected, Trust in the Voice drops | Complain(cake, missing) + Accuse(Voice, lie) | "There is no cake. The Voice lied!" |

**A negotiation that memory decides.**

| Speaker | State behind the turn | Thought | Sentence |
|---|---|---|---|
| Ema | Fun at 20; desire: beat the final boss | Request(play, console) | "Mom, can I play the console?" |
| Hana | Believes Ema's homework is not done | Refuse because (homework, not done) | "No. You have not done your homework." |
| Ema | Low Willpower, so escalates with a trade | Offer(if play one hour, then homework) + Promise | "If I play for one hour, I will do it after. I promise." |
| Hana | Trust in Ema 45; remembers a broken deal from last week | Refuse + Remind(deal, broken, last week) | "You promised last week too. Homework first." |
| Ema | Stress rises; teen register | Complain(unfair), then leaves | "Ugh. This is so unfair." *(eye-roll, storms off)* |

**A joke that goes wrong.**

| Speaker | State behind the turn | Thought | Sentence |
|---|---|---|---|
| Ema | Bored; teasing style; remembers Tom flooding the bathroom | Tease(Tom), callback | "Going for a bath, Captain Flood?" |
| Viktor | Likes Ema's jokes; was there for the flood | Laughs | *(laughs)* |
| Tom | Thin skin today; an audience; the flood is a sore spot | Take offence | "Stop it! It was not my fault!" |
| Hana | Kind; sees Tom's Shame | Comfort(Tom) + Request(Ema, apologise) | "Enough, Ema. Say sorry to your brother." |

Nothing here is a stored line. Change a belief, a mood, a memory or the Trust between them and the exchange comes out differently.

## 9. The Voice: the player's power

Characters experience the player as a voice in their head. They talk about it ("The Voice told me to sleep in the bathtub").

### 9.1 Clicking

The whole game can be played with the mouse.

- **Command:** select a character, then right-click any object, place or person. A small menu lists what can be done there.
- **Praise or scold:** two buttons appear beside a character who has just finished an action.
- **Tamper:** click an object with nobody selected to act on the object itself.

### 9.2 Speaking: the Voice bar

For anything a menu cannot express, the player speaks by **guided typing**: a text line that accepts only sentences the characters can understand.

1. Select one or more characters and press Enter. The Voice bar opens at the bottom of the screen.
2. Start typing. A list shows the words that can come next, narrowed by the letters typed, likeliest first. Tab or a click accepts a word, and it becomes a chip with its icon.
3. Click anything in the world (a person, an object, a room) to insert it into the sentence.
4. A preview line under the bar says how the sentence will be understood and hints at the reaction: "Tom will believe this." "Viktor will hate this."
5. Enter sends it. The character answers in a bubble: "Okay…", "Really?", "Do I have to?", "I don't believe you."

The same line can be filled by typing, by picking suggested words, or by clicking the world. The up arrow recalls earlier sentences.

**Why not free writing.** Without a language model, free text would be misunderstood or rejected most of the time. Guided typing feels like writing, cannot produce a sentence the game does not understand, and shows the player what can be said. Synonyms are mapped: typing "refrigerator" offers "fridge".

**Why not icons alone.** Icons are slow for longer sentences and ambiguous for words like "because" or "yesterday". They appear on the chips as a reading aid.

The opening word sets the kind of sentence. There are four:

| Kind | Starts with | Examples | Effect |
|---|---|---|---|
| Command | A verb | "Sleep in the bathtub." "Tell Ema that Tom broke the vase." "Make fun of Ema." | Always obeyed; may add Stress |
| Tell | A thing or person | "There is a cake in the fridge." "Ema broke your rocket." | Becomes a belief |
| Ask | A question word | "Who broke the vase?" "Why are you sad?" "What do you think of Ema?" | Answered from their own beliefs and memories |
| Promise | "If" | "If you tidy your room, there will be cake." | A deal with the Voice |

### 9.3 Command

- **The character always obeys**, except during a meltdown.
- Besides normal object actions there are generic verbs that work on almost anything: sit on, lie on, kick, stare at, hug, talk to, hide behind, eat. Social commands target another character: hug, insult, apologise to, accuse, make fun of, tell (any sentence).
- Each command has a **Dislike**: how far it scores below what the character wanted, plus personality clashes (a slob told to scrub the toilet, a loner told to dance in front of everyone).
- Dislike adds **Stress** (section 4.7). Willpower slows the build-up. Commanding something they love, such as ordering Ema to play the console, lowers it.
- Stress has other sources too. A character who came home from a bad day at work has little patience left for the Voice, so it pays to look before commanding.
- A command the character is bad at gets done badly. A character with little Wit told to tell a joke will tell one, and nobody will laugh.

**Witnesses react.** Others see the odd behaviour, remember it, worry and gossip ("Dad slept in the bathtub again").

### 9.4 Tell

- A statement becomes a belief in the listener. Confidence = their **Trust in the Voice** (starts at 80).
- They act on it through normal decision-making. Told about cake while hungry, they head for the fridge. Told Ema broke the rocket, Viktor confronts her; she denies it; he weighs his Trust in Ema against his Trust in the Voice.
- When a told fact proves false, Trust in the Voice drops. Below 30 the character ignores the Voice's statements; a grumpy one assumes the opposite. True tips rebuild Trust.

Lying is therefore a resource: the player spends Trust to cause chaos and earns it back with honesty. Commands still work at zero Trust; only belief is lost.

### 9.5 Ask

- A character can be asked what they know, feel, want and remember, and what they think of anyone.
- They answer from their own beliefs, so the answer can be wrong.
- They may lie to the Voice when ashamed, when hiding a secret, or when their Trust in the Voice is low. The Inspector shows the truth, so the player can catch them.

### 9.6 Promise

"If you tidy your room, there will be cake." The reward's value, scaled by Trust in the Voice, is added to the action. The player then has to deliver: put a cake in the fridge by tampering, or command someone to bake one. A kept promise raises Trust. A broken one is an open wrong against the Voice.

### 9.7 Praise and scold

Each use shifts that character's **habit** for the action they just finished by a few percent, up to ±30%, and the habit feeds into every later decision. Praise Tom each time he washes his hands and he starts doing it unprompted. Praise gives a small moodlet if the character trusts the Voice; scolding adds a little Stress.

### 9.8 Tamper and build

The player can act on the house directly: lock or unlock a door, break or repair an object, cut the power to a room, fill or empty the fridge, hide an item (the remote, the car keys, a favourite toy) or move furniture. Characters never see the cause. They see the result and look for someone to blame.

Later the player can also add rooms and buy furniture with the family's money. A second TV ends one feud; a second bathroom ends another.

### 9.9 Appeals

Sometimes a character addresses the Voice:

- **When stuck:** "Voice, where are my keys?" "Voice, who ate my cake?"
- **When torn:** they offer their two best options. "Should I tell Mom, or keep Ema's secret?"

The player may answer truthfully, lie or stay silent. Silence costs a little Trust.

## 10. Family life

- Adults have a **job** with a schedule and a wage. In the first versions they walk off the edge of the lot and return hours later with money, lower Energy and whatever the day gave them: a row with the boss, a bonus, a promotion, a rumour of lay-offs.
- Children go to **school** the same way and bring home grades, friends and letters to the parents.
- Money buys groceries and pays bills. An empty fridge is a real problem.
- **Chores** (cooking, dishes, laundry, repairs) are duties the parents hand out. An unfair split is a standing grievance.
- **Rituals** are recurring family events: dinner at 18:30, Saturday film night, Sunday breakfast. Full attendance gives everyone a strong moodlet and raises Affinity. A missing member causes resentment and gives the others something to talk about.
- **House rules** are set by the parents: a bedtime for children, a curfew for teens, the front door locked at 23:00. Ema can ask for a later curfew, lie about where she was, or climb out of the window.

### 10.1 The week

A week has the seven usual days, and each feels different. Characters know what day it is, and it shows in mood and talk: lighter on Friday afternoon, heavier on Sunday evening.

| When | What happens |
|---|---|
| Weekday morning | Alarm clocks, a queue for the bathroom, a rushed breakfast. Adults leave for work and children for school |
| Weekday daytime | The house is quiet, and whoever is at home has it to themselves. Shift workers sleep while the others are out |
| Weekday evening | Everyone comes back tired. Homework, dinner at 18:30, TV, hobbies, an early night |
| Friday night | Late bedtimes, a film, and the pub or the club for the adults and for the teen who talked her way out |
| Saturday | Sleeping in, the market, shopping, sport, gardening, repairs, washing the car, a night out |
| Sunday | A long breakfast, a visit to the grandparents, a walk; shops closed and streets quiet. In the evening: unfinished homework and Monday on everyone's mind |

A season lasts one week, so a year is four weeks. Each season has a holiday on its Saturday: the spring fair, the summer festival, the harvest market and the winter holiday with presents.

### 10.2 Belongings and money

**Inventory.** Every character carries a few things in pockets and a bag: keys, phone, wallet, a snack, a toy, a tool, the shopping. Space is limited. A bag or rucksack adds room, and heavy things need Strength.

- Every item has an **owner**. Using someone else's thing without asking is borrowing if they like you and theft if they do not.
- Items can be given, lent, swapped, dropped, lost, found, hidden and stolen. A lent item that never comes back becomes an open wrong.
- Things fall out of pockets when a character runs, fights or is drunk. Whoever finds a wallet returns it or keeps it, according to Kindness, and keeping it is a secret.
- Characters hold beliefs about where their things are, so they search for them: "Where is my phone?"
- Forgetting matters. No keys means locked out. No wallet means standing at the till with nothing to pay with.
- At home each person has private places (their drawers, their wardrobe, under the bed) and the family has shared ones (the fridge, the cupboards, the cash jar).
- The Inspector shows what a character is carrying. The player can slip an item into a pocket or take one out by tampering, and can command "Give the key to Tom."

**Money in the pocket.** Cash is carried in a wallet or loose. It pays at stalls, the market and the pub. It can be lent, handed out as pocket money, lost, found, bet at cards and stolen.

**Money in the bank.** Each adult has an account. Wages are paid into it and bills come out of it. It is safe from pickpockets and burglars.

- Cash comes from the bank counter during opening hours, or from a cash machine at any time. The machine is sometimes empty and sometimes keeps the card.
- Big shops take a card. A card refused at the till because the account is empty is a moment of Shame.
- A couple may share an account, and then each sees what the other spends.
- Children have pocket money, paid on Saturday and docked as a punishment, and a piggy bank that a sibling can raid. A teen saves up for a guitar.
- Some elders trust no bank and keep their savings under the mattress, which burglars know.
- People lend each other money. A debt is a deal: paid back, it builds Trust; forgotten, it is a wrong.

The top bar shows the household's total, cash and accounts together.

## 11. Starter family: the Novaks

| Member | Standout stats | Hobbies | Hook |
|---|---|---|---|
| Viktor, 42, dad, mechanic | Strength 8, Handiness 7, Extraversion 30 | Tinkering, TV, backyard rocketry | Disappears into the cellar for hours; tells dad jokes |
| Hana, 40, mom, nurse | Charisma 8, Willpower 8, Neatness 85 | Jogging, cooking, reading | Works shifts; hates the mess she comes home to |
| Ema, 15, daughter | Intelligence 8, Playfulness 70, Willpower 3 | Video games, guitar | Night owl; sarcastic; fights over the console; lies well |
| Tom, 8, son | Agility 8, Activity 95, Curiosity 90 | Trampoline, ghost hunting, toys | Prankster; believes almost anything; asks "Why?" |

The player can also build their own family in an editor: names, looks, attributes, personality, quirks, hobbies and humour.

## 12. Pacing

**The Director** is a background system that paces the story. It tracks household tension: average mood, total Stress and open quarrels. When life has been calm for too long it injects an event; during a crisis it holds back. One slider sets how often it acts, from calm to chaotic.

Events: the fridge breaks down, a pipe bursts, the power goes out, grandma visits unannounced, a letter arrives from school, a stray cat moves into the garden, a storm keeps everyone indoors. An event only changes the world. How the family reacts is not scripted.

**Chain reactions.** Meltdowns are contagious: witnessing one lowers mood and adds Stress, most of all for characters with low Calm. One bad evening can cascade through the family. The Director adds nothing while this happens, so the household can always recover.

**Trouble budget.** Fights, fires, robberies, sickness and pranks all draw on one budget of tension. When the household or the street is already in trouble, the chance of fresh trouble starting by itself drops. Disasters therefore come one after another, not all in one evening. The slider moves this budget too.

**No game over.** There is nothing to win or lose. A burnt kitchen, a feud or a failed exam is the next chapter of the story.

**Challenges** are optional goal cards for players who want a target:

- Get the whole family to dinner at the same time without a single command.
- Reconcile Viktor and Ema using only true statements.
- Get Tom to tidy his room through praise alone.
- Cause a meltdown using only lies.

## 13. Trouble

**Nobody dies.** Fights, fires, crashes and chases are slapstick. The worst outcomes are a black eye, singed eyebrows, a bandaged night in hospital or a night in a cell. The only death in the game is old age.

**No real guns.** Anything that looks like a gun fires water, foam darts, paint or a net.

### 13.1 Fights

A quarrel climbs a ladder: argue, shout, shove, fight. How far it climbs depends on Calm, Stress, drink and what lies between the two: an open wrong, an insult on a sore spot, a rivalry.

- **Who wins** depends on Strength, Agility, Endurance and how angry or drunk each one is. A fight lasts seconds and ends when one gives up, falls over or is pulled away.
- **Marks.** A black eye, a split lip, a limp or torn clothes stay visible for days and are joke material.
- **Afterwards.** The loser feels Shame. For a hot-headed character a fight releases Stress. Affinity usually crashes, but two who fought evenly sometimes come out of it as friends.
- **Witnesses** cheer, pull the fighters apart, call the police or join in on the side they like. That is how two people become a brawl.
- **Kinds.** Siblings scuffle until a parent separates them and grounds both. Children have pillow fights and wrestle, which is Fun and not a fight. A **bar fight** spreads through the pub: mugs fly, chairs break, and the landlord throws everyone out and bans the ones who started it.
- **The player** can command a punch. Kind characters hate it.

### 13.2 Chases

Someone runs and someone follows: a shoplifter, a prankster, a child who broke a window, a drunk who did not pay, a dog with a string of sausages.

- Speed comes from Agility and staying power from Endurance. The runner takes shortcuts, climbs fences, ducks into crowds and hides in bins and bushes. The chaser's Perception decides whether hiding works.
- A chase ends with a tackle, an escape, a successful hide, or both sides stopping to get their breath back.
- Bystanders get knocked over, market stalls go flying, and everyone who saw it talks about it.

### 13.3 Police and petty crime

- **Crime is petty:** shoplifting, graffiti, a broken window, an unpaid bill, being drunk and loud, a prank that went too far, and robberies (section 13.4).
- **Officers** are characters with their own personality: a keen one chases everything, a lazy one finishes the doughnut first. They patrol, and they come when a witness phones.
- **What they do:** warn, fine, break up fights, chase and arrest. Their kit is a whistle, handcuffs and a net launcher.
- **A night in a cell.** An arrested character sleeps at the station and is released in the morning with a fine and Shame. A teen has to be fetched by a parent at three in the morning, which is its own conversation.
- The player can report, cover for or frame anyone by telling an officer something, true or not.

### 13.4 Robberies

A robber is never a stranger. It is someone from town: a neighbour short of money, a daredevil teen, the local crook everyone half suspects. "Get money fast" appears as a desire when money is low and Kindness is lower. The player can also command anyone to rob.

| Kind | How it goes |
|---|---|
| Shoplifting | Something slipped into a pocket or a bag. The Perception of the shopkeeper and the other customers decides whether anyone sees |
| Taking from each other | Money from Mom's purse, a sibling's sweets, a colleague's lunch, a neighbour's garden gnome. Small, personal and remembered |
| Burglary | Into a house at night or while it is empty: through a window, with a picked lock or with a stolen key. Takes the TV, the console, the cash jar, the gnome collection |
| Hold-up | Into a shop or the bank in a mask, with a water pistol or a banana in a coat pocket. The shopkeeper hands over the till, laughs, presses the alarm or comes round the counter with a broom |
| Snatch | A bag grabbed in the street or a pocket picked at the market, then a chase |
| Till raid | The pub or a shop after closing time, by someone who knows where the key is kept |
| Joyride | A car taken for the night, usually by a teen, usually returned with a dent |

- **Planning.** A robber learns the target first: when the house is empty, where the key is, what is worth taking. Much of it comes from gossip, so a chatterbox who tells everyone about the holiday is helping.
- **Getting in and out.** Stealth is the robber's Agility against the Perception of whoever is inside. Light sleepers, creaking floors, a barking dog and a toddler who will not sleep all work against the robber.
- **Things go wrong.** The robber trips over a toy, sticks in the window, eats from the fridge and is sick, or sits down for a moment and falls asleep on the sofa.
- **Caught in the act.** The owner appears in pyjamas with a frying pan. Then it is a chase, a fight, a dropped bag or a long wait inside a wardrobe.
- **Anyone can catch a thief.** Whoever sees a theft decides what to do: shout "Thief!", block the door, grab the thief, give chase, or say nothing and tell the owner or the police later. Brave and strong characters step in. Timid ones look away and gossip about it. A friend of the thief may keep quiet, which makes it a shared secret.
- **Inside a family** it is settled at home: a telling-off, grounding, paying it back out of pocket money. Trust still drops.
- **The mask.** It hides the face but not the walk, the voice or the signature item. A perceptive victim says, "I know that walk."
- **The loot is real.** Stolen things stay in the world. The robber hides them in a cellar, uses them or sells them at the market, and each of these can give them away. Loot that is found goes back to its owner.
- **Afterwards.** The victims are shaken: Stress, bad sleep, every door locked. They and the police ask around and follow what they find: a witness, a dropped item, a new TV in the wrong house, a boast in the pub. The wrong person may be accused.
- **Police and jail.** A caught thief is handed to the police or arrested by them. A first small theft means a warning, a fine and the goods returned. A robbery or a repeat means **jail**: one to several days in a cell at the station, with a cellmate, bad food, nothing to do and visiting hours. The family copes without them and the town talks. After release they sweep the street where everyone can watch. Trust in them falls across town, and winning it back takes a long time.
- **The player** can tip off the victims or the police, leave a door unlocked, or move the loot to someone else's house.

Nobody is hurt beyond a bruise, and nothing that looks like a gun is one.

### 13.5 Fire

- **Causes:** cooking, a botched repair, candles, the grill, the rocket.
- **Spread.** Fire moves from tile to tile through things that burn, and smoke fills the room. A fire extinguisher or a quick bucket stops a small one.
- **Panic follows personality:** run outside, freeze, shout for help, throw a glass of water at it, save the console first, go back in for the cat.
- **The fire brigade** comes when phoned. How soon depends on distance and traffic.
- **Afterwards.** Burnt objects and blackened rooms need repair. People are sooty, coughing and missing their eyebrows for a few days. Whoever caused it hears about it for years.

## 14. Long-term life

- **Life stages.** Characters age from baby to elder (sections 14.1 and 14.2). A game year is 28 days, one week per season. The game continues across generations, and the house, the grudges and the family stories pass on. Ageing speed is a setting: off, normal (one year of age per game year) or fast (one year of age per week). The town starts with elders in it, so old age is part of the game from the first day.
- **Romance and jealousy.** Attraction grows from Affinity and shared hobbies: teen crushes, dating, break-ups, weddings. An affair is a secret like any other. Seeing a partner flirt causes jealousy.
- **Pets.** A dog or cat is a simple character with needs and no speech. It has to be fed and walked, which is one more chore to argue over. It comforts lonely characters, wrecks things and gets blamed for what it did not do.
- **Obsessions and keepsakes.** Now and then a creative character is seized by a project (a rocket, a mural on the cellar wall, a song) and neglects every need until it is finished or they collapse. The result stays in the house with a generated description that names a real memory: "A painting of the day Tom flooded the bathroom." Others stop to look and are reminded.
- **Birthdays and parties.** A birthday is an event with guests, a cake and presents chosen from what each giver believes the person likes. A party succeeds or flops, and people remember which.
- **Visitors.** Grandma who stays too long, friends, door-to-door sellers.
- **Ghosts.** Now and then someone who died in the house is seen there at night. Tom's ghost hunting finally pays off.

### 14.1 Birth and growing up

New people enter the town by being born, so the population renews itself as elders die.

| Stage | Age | What defines it |
|---|---|---|
| Baby | 0 | Cannot act. Cries, and someone has to work out why |
| Toddler | 1–4 | Walks, gets into everything, says "No!" |
| Child | 5–12 | School, play, pranks, endless questions |
| Teen | 13–19 | Wants freedom, tests the rules, is embarrassed by the parents |
| Adult | 20–64 | Work, partner, a household of their own |
| Elder | 65+ | Section 14.2 |

**Having a baby.** A couple who are close and both want a child may have one; "have a baby" appears as a desire. Pregnancy lasts one week and shows: a growing belly, tiredness, mood swings and cravings for odd food at midnight, when the shop is closed. The birth is a dash to the hospital, with the car, the traffic and the hour all against it.

**The name.** The parents choose from a pool of several hundred names, avoiding ones already in use nearby. They may disagree, and a grandparent pushes for a family name, sometimes that of someone who has died. The player can tell them a name.

**Heredity.** Looks, attributes and personality are a mix of both parents' with some chance, and a quirk may be passed on.

**Babies.** A baby has needs but cannot meet them: milk, sleep, a clean nappy, a bath and being held.

- It signals everything by crying. The carer has to guess the cause; perceptive and experienced carers guess right, new parents try the bottle when it is the nappy.
- A baby is never left to suffer. When a need turns critical the nearest adult drops everything, and if nobody is home a neighbour hears the crying and comes.
- Crying at night wakes the house. Who gets up is an argument, the parents become exhausted, and exhausted parents fall asleep in the soup.
- Nappies are the chore nobody wants, and they have accidents of their own.
- The first smile, word and step are strong memories for whoever is there, and a regret for whoever was at work.
- An older sibling may turn jealous and act up to win the attention back.

**Toddlers.** A toddler can walk and has no sense.

- They open cupboards, draw on walls, eat things off the floor, flush keys down the toilet and hide the remote where nobody will look.
- They need someone watching. An unwatched toddler is a mishap about to happen, and stairs need a gate.
- They repeat every word they hear, answer "No!" to everything for a while, and have tantrums in shops, to the parent's Shame.
- Potty training brings accidents. Bedtime needs the same story every night.
- They adore an older sibling or the dog and follow them everywhere.

**Who looks after them.** A parent stays home from work, a grandparent comes and hands out sweets, the teen babysits for pocket money and plays the console, or the child goes to the nursery at the school. Each choice has its own trouble.

**Upbringing.** Parents praise and scold their children, which shapes habits in the same way as the player's praise. Children also copy what they see: a father who burps at the table raises a child who burps at the table.

**Growing up and leaving.** A teen who becomes an adult finds a job, moves into a flat or house in town and may start a family there. The player can keep following them.

**The Voice and the very young.** Babies do not understand the Voice. Toddlers understand only short, simple sentences and take them literally.

**Balance.** The Director keeps the town's size steady: when it shrinks, more couples want children and more newcomers arrive by train; when it is full, fewer do.

### 14.2 Old age and death

Death comes only from old age, never from the player, an accident or neglect. It is gentle and expected, and it leaves things behind.

**Growing old.** From about 65 a character is an elder: slower, napping more, forgetful, hard of hearing, full of stories. Later they become **frail**: they use a stick, avoid stairs, tire quickly and need help with shopping and meals. Falls and illness now mean stays in hospital, with the family visiting.

**The last weeks.** The Inspector marks a character as near the end, so nothing comes as a shock. In this time the elder:

- tells old stories, which pass into the family's memory;
- gives away keepsakes and decides who inherits what;
- tries to settle open wrongs, their own and other people's;
- has a **last wish**: to taste a certain cake again, to make peace with a brother, to see the rocket fly. The player can help it come true.

**The end.** An elder dies peacefully: asleep in their own bed if the family looked after them, in a hospital bed after a stay, or in the retirement home. Whoever is close sits with them.

**Mourning.** Everyone who knew them grieves in proportion to Affinity, for weeks. People comfort each other, cope in their own ways and talk about the dead. A child keeps asking where grandpa is. Someone who left a wrong unsettled carries a lasting regret, which is a reason to make peace while there is time.

**The funeral.** The town gathers at the graveyard chapel. Speeches are built from the speakers' real memories of the person, the fond ones and the funny ones: "He fixed my boiler in the middle of winter." Afterwards there is food and drink, and people notice who did not come.

**The graveyard.** Each grave has a headstone with the name, the years and an epitaph generated from the life: "Viktor Novak. His rocket finally worked." Clicking a headstone opens the life story. Family visit on Sundays and anniversaries, bring flowers and tell the grave the news. At night the graveyard belongs to teenagers on a dare and to Tom with his ghost detector.

**What is left.** The will divides the house, the money and the keepsakes by how close the elder felt to each heir, which can start an argument between siblings. Nobody sits in grandpa's chair for a while. An empty house is sold and a new family moves in. Now and then the dead are seen again as ghosts.

**Pets** grow old and die too, and are buried in the garden.

## 15. The town

Every building is a lot like the house: rooms, objects with adverts, and people. A business also has opening hours and staff, who are characters with a job there. Characters travel between lots along streets.

| Group | Building | What happens there | What it adds |
|---|---|---|---|
| Homes | Family houses | Other families with their own stats and secrets | Neighbours, friendships, feuds, envy |
| | Block of flats | Singles, couples and pensioners in small flats | Noise through thin walls; many people in little space |
| | Old houses | Elders among creaking floors, steep stairs and things that break | Nobody sneaks on a creaky floor; nosy neighbours; stories about the old days |
| | Designer houses | A wealthy family behind glass walls, with smart gadgets | No privacy; gadgets that lock the owners out; envy from the street |
| | The crooked house | The town's eccentrics under one odd roof | Extreme quirks; children dare each other to ring the bell |
| | Retirement home | Elders living together: cards, gossip, visiting hours | The best-informed place in town; an elder slipping out to the pub |
| Shopping | Grocery shop | Daily food | Someone has to restock the fridge |
| | Market | Stalls on certain mornings; haggling by Charisma | A weekly meeting point and gossip hub |
| | Shopping mall | Clothes, electronics, toys, furniture, food court | Desires for things; a money sink; where teens hang out |
| | Street stalls | Hot dogs, ice cream, flowers, newspapers; a busker; a child's lemonade stand | Lunch queues; a bad hot dog makes people ill |
| Work | Office | Desk jobs, meetings, a boss | Stress carried home; promotions; work friends |
| | Factory | Shift work using Strength and Endurance | Night shifts; accidents; lay-offs |
| | Workshop and garage | Repairs cars and appliances | Viktor's workplace; fixes what breaks at home |
| Transport | Car dealership | New and used cars; a salesperson who persuades and may lie | A big purchase, status, regret |
| | Petrol station | Fuel and snacks, open at night | A late-night stop |
| | Bus line and stops | Buses run a route on a timetable; slow and cheap | Lets children and teens travel alone; missed buses |
| | Train station | Commuters leave for the big city and return; newcomers arrive | Long workdays away; late trains; new families moving in |
| | Taxis and bicycles | Fast and costly, or free and slow | The ride home from the pub |
| Going out | Pub | Drinks, darts, gossip | Nights out; drunk talk; bar fights; hangovers |
| | Restaurant and café | Meals out, dates | Rituals outside the home; romance |
| | Music club | Dancing, live bands, late nights | Teens sneaking out; exhaustion the next day |
| | Theatre and cinema | Shows at fixed times | Shared talk topics; dates |
| | Park, sports field and pool | Jogging, play, matches | Children's friendships; Fitness; people asleep on benches |
| | Fairground | Fairs, concerts, matches on special days | The whole town in one place |
| Services | School and nursery | Lessons, grades, friends, bullies; day care for toddlers | The children's second life; letters home |
| | Hospital | Treats injuries and illness; births; the last days of some elders | Health matters; Hana's workplace |
| | Police station and jail | Responds to fights, theft and break-ins; holds prisoners in its cells | Consequences beyond the family; visiting someone in jail |
| | Fire station | Responds to fires | Kitchen fires get put out, or not in time |
| | Newspaper and radio | Report town events, sometimes wrongly | News reaches everyone as a belief |
| | Graveyard and chapel | Funerals, weddings, visits to graves | The town's memory; dares at night |
| | Bank and cash machines | Accounts, deposits and withdrawals at a counter; machines in the street | A queue on payday; a machine that keeps the card; a hold-up with a banana |

**Street life.** Going to work is something the player watches. On a weekday morning doors open along the street and people set off on foot, by bus or by car. They can be followed into the office, the factory or the shop, where they work at desks, machines and counters. At noon they queue at the hot-dog stall. At five the flow reverses. In between, the street has a life of its own: stalls, a busker, dog walkers, joggers, children playing ball too near a window, an old man asleep on a bench.

**Old people.** Elders move slowly, rise early and nap often, on the sofa or on a park bench. They talk about the past and repeat the same stories. They mishear what is said to them, and so believe things nobody said. They watch the street from the window and know everybody's business. They hand out sweets, complain about noise and are hard to budge.

**House styles.** A house's style changes life inside it. An old house creaks, so nobody sneaks anywhere, and its appliances break often. A designer house has glass walls, so everyone sees everything, and a smart home that mishears its owners. The thin walls of the flats pass every quarrel to the neighbours.

**The crooked house.** Its residents have personality sliders at the extremes and two quirks each: an inventor whose machines explode, a retired circus performer, a collector with fourteen cats, a man with a theory about everything. The house matches them: a slide beside the stairs, doors that open onto walls, a kitchen in the cellar.

**Drunk.** Drink makes a character cheerful, clumsy and far too honest: secrets slip out and feelings get declared. The next morning brings a hangover and, sometimes, Shame.

**Opening hours.** Every business keeps hours, and its doors are locked outside them.

| Place | Open |
|---|---|
| Grocery shop | 07:00–20:00 |
| Market | Wednesday and Saturday, 06:00–13:00 |
| Street stalls | Daytime; the hot-dog stall stays until the pub closes |
| Shopping mall | 09:00–21:00 |
| Office | Weekdays, 08:00–17:00 |
| Bank | Weekdays, 09:00–16:00; cash machines always |
| School | Weekdays, 08:00–15:00 |
| Factory | Three shifts around the clock |
| Café | 07:00–19:00 |
| Restaurant | 11:00–23:00 |
| Pub | 16:00–midnight |
| Music club | Thursday to Saturday, 21:00–04:00 |
| Cinema, theatre | Afternoon and evening shows |
| Hospital, police, fire station, petrol station | Always |
| Buses and trains | 05:00–midnight, then one night bus an hour |

- **Closing time.** Staff call last orders, customers finish and leave, and stragglers are shown out by the landlord or the bouncer. Staff lock up and carry the keys.
- **The night moves on.** When the pub closes at midnight, some go home and some go on to the club. At 04:00 the club empties into the street, and noisy walkers wake light sleepers.
- **Hours are beliefs.** A character who has the hours wrong walks to a locked door, gets annoyed and learns. The player can lie about them.
- **After hours.** Staff with keys can get in and may let friends in. Anyone else is breaking in, which is a matter for the police.
- Sundays and holidays change the hours.

**Cars.** A household owns any number of cars, including none. A car cuts travel time and carries the family, but costs fuel and repairs. Only adults drive, and Driving is a skill. A car is also a status object: it creates desires ("buy a sports car"), envy next door and arguments over who gets it tonight. Bad driving causes accidents, which bring in the hospital, the garage and the police.

**Traffic.** Each stretch of road has a capacity, and speed falls as it fills, so jams form by themselves: at rush hour, at the school gate, behind an accident. Drivers take the route that is fastest right now. Perceptive drivers re-route around a jam; the rest sit in it. Being stuck adds Stress, low Calm produces horn-blowing and road rage, and arriving late angers the boss.

**Town life.**

- **Seasons and weather:** rain, snow and heat waves change what people want to do. The ice-cream cart gives way to roast chestnuts.
- **Phones:** characters call and message each other, so news and gossip cross town without anyone walking.
- **News:** the newspaper and radio broadcast events to everyone as beliefs. They can be wrong, and the player can plant a story.
- **Newcomers:** new families arrive by train and move into empty houses.
- **The Voice across town:** commanding, telling and tampering work on anyone, in any building.

**Scale.** Whatever the camera shows runs in full, streets included. The rest of the town runs a coarse version with needs, schedules and conversation outcomes but no walking, so a town of a hundred people stays fast.

## 16. Where the ideas come from

| Game | What made it fun | What we take |
|---|---|---|
| The Sims | Autonomous people with needs; comic failure; sabotaging the house; families that age; parties | Needs and adverts; mishaps; fears; surroundings; tampering and building; life stages; pets; birthdays; the family editor; ghosts |
| RimWorld | A storyteller that paces disasters; a mood you can read line by line; mental breaks and inspirations; strong traits; art that depicts real events | The Director; the Inspector's reasons; meltdowns and great days; quirks; variety; keepsakes |
| Dwarf Fortress | Deep personalities with odd preferences; a recorded history of everyone; tantrum spirals; obsessive creative moods; no way to win | The Chronicle and life stories; odd likes; chain reactions; obsessions; nicknames; no game over |
| Crusader Kings | Stress and ways of coping with it; secrets used as leverage; rivals and lovers; raising heirs; choices at turning points | Stress and coping; secrets and blackmail; attitudes; romance and jealousy; heredity; appeals |
| Black & White | Training a creature with reward and punishment | Praise and scold; habits |
| Tomodachi Life | Absurd humour, dreams, strong likes and dislikes, characters who ask the player for help | Dreams; appeals; tastes; silly generic verbs |
| Prom Week, Façade | Social moves with visible reasons and effects on bystanders | Speech acts; taking sides |
| Animal Crossing, Stardew Valley | Daily rhythm, small rituals, verbal tics, babbling voices, neighbours you get to know one by one | Rituals; catchphrases; voice blips; meeting people slowly |
| Social deduction games | Lies, alibis and accusations | Investigations |
| City-building games | Rush hour and traffic jams | Traffic |

Only mechanics are borrowed. Setting, characters, look and content are our own.

## 17. Technical approach

| Area | Choice |
|---|---|
| Language | TypeScript, running in the browser, built with Vite |
| Rendering | Three.js: a real 3D scene viewed through an orthographic camera at an isometric angle, drawn smooth at full resolution, with textures painted in code and soft shadows |
| Models | Low-poly meshes built in code from boxes, cylinders and spheres; flat colours, no textures. Free glTF model packs can replace them later |
| Characters | Capsule body, sphere head, box limbs. They differ in height, build and hair shape, and each has a signature colour, a signature item and a walk of their own |
| Animation | Procedural: limbs swing while walking; fixed poses for sitting, lying and using objects |
| Sound | Each character speaks in short voice blips with their own pitch and speed, so they can be recognised by ear |
| Bubbles and panels | HTML laid over the 3D canvas, positioned by projecting the head position to the screen |
| Simulation | Separate from rendering. Fixed 20 ticks per real second at 1x; faster speeds run more ticks per frame. Seeded random numbers. Runs without graphics for tests |
| Pathfinding | A* on the tile grid in 8 directions with no corner cutting. Walls sit on tile edges. Stairs link floors. A door is an edge with a state; a locked door is passable only for a character holding its key, so each character gets their own route. Paths are straightened by line-of-sight checks. The town adds a street graph above the per-building grids |
| Data | Concepts, objects and the lexicon are data files. A save is the simulation state as JSON |
| Speech | Thoughts are plain data. The language pack holds the lexicon, the sentence patterns and the word-form rules. The Voice bar runs the same patterns in reverse: from the words typed so far it works out which patterns still fit and offers the words that can come next |
| Memory | A few hundred significant memories per character plus counters, indexed by person, so recalling a history at a meeting is one lookup |

**Time compression.** Walking runs on screen time, not game time: at 1 game minute per second a realistic walker would cross the house in a blink. Characters walk about three tiles per real second, so a trip to the kitchen costs a few game minutes. Need decay rates are tuned with this in mind.

## 18. Roadmap

The build order, with the tasks and a test for each step, is in [implementation.md](implementation.md). In short:

| Phase | Steps | Result |
|---|---|---|
| A. The house | Skeleton; house and walking; one living character; the family; minds; speech; truth, lies and humour; the Voice; things and access; a full life | The complete single-house game |
| B. The town | A street; getting around; work and services; trouble; going out; long-term life; a living town | A town of sixty to a hundred named people |

Phase A is the game. Each step of phase B adds to it and can be left out.

## 19. Left out on purpose

Each of these added numbers or menus without adding scenes to watch.

| Cut | Why |
|---|---|
| A Comfort need | Nobody laughs at a chair. Surroundings cover it |
| Separate Strain and Frustration meters | Merged into Stress: one pressure meter the player can read |
| A Familiarity number | The count of shared memories says the same |
| Values as a separate list | Personality clashes already cause the same arguments |
| Personality drifting over the years | Invisible to the player, and it blurs who a character is |
| Schemes as a system | Desires about people do the same with no extra machinery |
| "Suggest" and "threaten" sentences | Four sentence kinds are enough to learn; a promise covers both |
| Timed and repeating commands | Chores and house rules already repeat |
| An editable chore rota, a hidden-information mode, Director styles | Settings screens, not play |
| Town hall, post office, kindergarten, library, hotel, farm, car parks | Buildings with errands and no stories |
| Loans and interest | Arithmetic nobody watches. Debts between people stay, because they are personal |
| Power plant, waterworks, rubbish depot, districts, a supply chain | City-builder upkeep; a power cut works better as a Director event |
| Traffic lights and level crossings | Jams already form from road capacity alone |
