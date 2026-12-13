/**
 * The English word set (docs/design.md section 8.2). One line per meaning:
 *
 *   meaning kind: word@strength/register^level; word; ...
 *
 * - `@n`   where the word sits on its scale, 0–100: hunger 40 is "peckish", 90 is "starving".
 * - `/r`   register: childish, teen, formal or rough. Without it the word is neutral.
 * - `^n`   how hard the word is: 1 a small child knows it (the default), 2 a teen, 3 a grown-up.
 * - `!`    the word is a verb phrase of its own ("need the toilet"), not something one "is".
 *
 * Things, rooms, foods and activities are not listed here: they bring their
 * own words from the object, map and action data, so a new object can be
 * talked about at once.
 */
export const EN_WORDS = `
# --- Needs; as how it feels when they are low. Strength is how low.
hunger adj: peckish@40^2; hungry@65; starving@88; famished@93/formal^3; ravenous@97/formal^3; hungry@65/childish; starving@85/teen
thirst adj: thirsty@60; parched@88^2; gasping@90/rough
bladder adj: need the toilet@60!; bursting@90; need a wee@70/childish!; need the loo@60/formal!; desperate for the toilet@95^2
bowel adj: need the toilet@60!; need a poo@70/childish!; need the loo@60/formal!; desperate for the toilet@95^2
energy adj: tired@55; sleepy@68; worn out@78; exhausted@90^2; shattered@92/rough; knackered@88/rough; wiped out@85/teen; drained@80/formal^3
hygiene adj: grubby@50^2; dirty@68; filthy@88^2; stinky@75/childish; gross@80/teen; unwashed@60/formal^3
fun adj: bored@62; fed up@75; bored stiff@88^2; bored to death@92/teen; restless@50/formal^3
social adj: lonely@70; a bit lonely@48; all alone@82/childish; left out@60

# --- Feelings.
anger adj: annoyed@35^2; cross@50; angry@70; furious@90^2; mad@68/childish; livid@94/formal^3; fuming@85/rough; irritated@40/formal^3; so done@60/teen
gladness adj: okay@30; fine@38; all right@45; good@55; happy@72; great@84; delighted@92/formal^3; over the moon@96^2; pleased@60/formal^2; chuffed@75/rough; not bad@42/rough
sadness adj: down@40; sad@60; upset@68; miserable@86^2; gutted@85/rough; low@45/formal^3; heartbroken@95^2
shame adj: sheepish@30^3; embarrassed@55; ashamed@75^2; mortified@93^3; silly@40/childish
fear adj: nervous@35^2; afraid@55; scared@66; terrified@90^2; petrified@96/formal^3; spooked@50/teen; frightened@70
stress adj: tense@40^2; stressed@62^2; fed up@72; frazzled@82^3; at breaking point@95^3; wound up@70/rough
sickness adj: poorly@50/childish; ill@60; sick@66; rough@70/rough; really ill@85; unwell@55/formal^2; queasy@45^3
surprise adj: surprised@50; amazed@80^2; shocked@85^2; stunned@92^3

# --- States of things.
smashed adj: broken; smashed; in pieces; in bits/childish
mended adj: mended; in one piece; fixed; whole again
broken adj: broken; bust/rough; kaput/teen; out of order/formal^3; wrecked/teen; not working
working adj: working; fine; all right; mended; as good as new^2
empty adj: empty; bare^2; cleaned out/rough
full adj: full; well stocked/formal^3; stuffed/childish
dirty adj: dirty@60; filthy@85^2; disgusting@95^2; mucky@60/childish; gross@85/teen; a mess@70; grimy@75/formal^3
clean adj: clean@50; spotless@90^2; sparkling@85; tidy@55; shiny@70/childish
locked adj: locked; shut
taken adj: taken; busy; occupied/formal^3; in use
free adj: free; empty
late adj: late; past bedtime; getting late
early adj: early
unfair adj: unfair; not fair/childish; so unfair/teen; unjust/formal^3; out of order/rough
tasty adj: nice@40; tasty@60; delicious@85^2; yummy@70/childish; not bad@45/teen; superb@93/formal^3; lovely@65; scrumptious@90^3
nasty adj: bland@35^2; awful@70; disgusting@90^2; yucky@70/childish; gross@80/teen; vile@94/formal^3; horrible@80
funny adj: funny@55; hilarious@90^2; a laugh@50/rough; comical@60/formal^3
boring adj: dull@50^2; boring@65; tedious@85/formal^3; lame@70/teen; rubbish@75/rough
scary adj: scary@60; creepy@65/teen; spooky@60/childish; frightening@75^2; eerie@55/formal^3
loud adj: loud; noisy; deafening^3
quiet adj: quiet; peaceful^2; silent^2
good adj: good@50; great@75; excellent@90^2; brilliant@85; cool@65/teen; super@70/childish; awesome@85/childish; fine@35; splendid@88/formal^3; wonderful@88; fantastic@90; lovely@70
bad adj: bad@55; terrible@85; awful@80; dreadful@88/formal^3; rubbish@65/rough; lousy@60; the worst@92/teen
true adj: true; right; correct/formal^2
false adj: not true; wrong; a lie; nonsense^2; rubbish/rough
safe adj: safe
ready adj: ready; done; finished
busy adj: busy; in the middle of something
kind adj: kind; nice; sweet; thoughtful^3; good to me
mean adj: mean; nasty; horrid/childish; unkind/formal^2; rotten
clever adj: clever; smart; bright; sharp^2; brainy/childish
silly adj: silly; daft/rough; foolish/formal^3; ridiculous^2; dumb/teen
brave adj: brave; bold^2; fearless^3
lazy adj: lazy; idle/formal^3; bone idle/rough
messy adj: messy; untidy^2; a slob/teen
handy adj: handy; good with tools; practical^3
quick adj: quick; fast; speedy/childish
slow adj: slow; sluggish^3
greedy adj: greedy; piggy/childish

# --- Actions. The first word is the verb.
eat verb: eat; have; wolf down/rough; scoff/rough; gobble up/childish
drink verb: drink; have
cook verb: cook; make; rustle up/rough
bake verb: bake; make
laze verb: laze about; lie about; lounge about; nap; snooze
sleep verb: sleep; rest; doze; kip/rough; go to bed
wash verb: wash; have a wash; clean up; freshen up/formal^3
break verb: break; bust/rough; wreck/teen; smash
repair verb: fix; mend; repair/formal^2; sort out/rough
clean verb: clean; tidy up; scrub; wipe; mop
see verb: see; spot; notice^2
look verb: look; check; have a look
find verb: find; come across^2
say verb: say
tell verb: tell
ask verb: ask
want verb: want; fancy/rough; feel like
need verb: need; could do with
like verb: like; love@85; enjoy/formal^2; be into/teen; adore@95/formal^3; be fond of@60/formal^3
hate verb: hate; really dislike; loathe/formal^3; detest/formal^3
know verb: know
think verb: think; reckon/rough; believe/formal^2; guess; suppose^2
promise verb: promise; swear
break-promise verb: break a promise to; go back on a deal with
keep-promise verb: keep a promise to
allow verb: let; allow/formal^2
learn verb: learn; pick up
lie verb: lie; fib/childish; make things up
lie-to verb: lie to; fib to/childish
chat-with verb: chat with; talk to; have a chat with
hug verb: hug; cuddle
row-with verb: have a row with; argue with; fight with/childish; quarrel with/formal^3; have words with/formal^3; fall out with
prank verb: play a trick on; prank/teen; trick; wind up/rough
comfort verb: comfort; cheer up; look after; be there for
apologise-to verb: say sorry to; apologise to/formal^2; make it up to
snub verb: ignore; blank/teen; snub^3
thank verb: thank
walk-in-on verb: walk in on; barge in on
catch verb: catch; spot; see
flood verb: flood
burn verb: burn
help verb: help; help out; assist/formal^3
wait-for verb: wait for; queue for^2
give-up-on verb: give up on; pack in/rough
go-to verb: go to; head to; pop to/rough
come verb: come; come over
leave verb: leave; go away; clear off/rough; get lost/teen
stop verb: stop; quit; pack it in/rough; cut it out
play verb: play
watch verb: watch
read verb: read
listen-to verb: listen to
work-on verb: work on; tinker with
hide verb: hide
chase verb: chase; run after
take verb: take; grab; nick/rough; borrow
give verb: give; hand; pass
have verb: have
get-into verb: get into; sneak into
share verb: share
forgive verb: forgive; let it go
remember verb: remember; recall/formal^3
forget verb: forget
tease verb: tease; make fun of; mock/formal^3; wind up/rough; take the mickey out of/rough
do verb: do; finish; get done
shop verb: shop; do the shopping; get the groceries
mind verb: mind
care verb: care
try verb: try; have a go
win verb: win; beat
lose verb: lose
hurry verb: hurry; hurry up; get a move on/rough
calm-down verb: calm down; cool off; chill/teen; settle down
melt-down verb: lose it; blow up; have a meltdown; flip/teen; throw a fit
fall-ill verb: fall ill; get sick; come down with something^2
recover verb: get better; recover/formal^2; feel better
be-sick verb: be sick; throw up; puke/teen
collapse verb: collapse; drop; conk out/rough
have-accident verb: have an accident
have-mishap verb: have a mishap; mess up; make a mess of it
find-out verb: find out; discover/formal^2; work out
face-fear verb: face it; be brave
overcome-fear verb: get over it
fulfil-wish verb: do it; make it; pull it off
queue-for verb: queue for; wait for; line up for
drop verb: drop
snore verb: snore
accuse verb: accuse; blame
blackmail verb: blackmail; lean on/rough

# --- Things that are not objects in the house.
food noun: food; something to eat; grub/rough; a bite/formal^2; din-dins/childish; nosh/rough
meal noun: meal; dinner; supper^2; tea/rough
cake noun: cake
snack noun: snack; nibble^2; bite
sandwich noun: sandwich; sarnie/rough; butty/rough
leftovers noun: leftovers; yesterday's dinner
sausage noun: sausage; banger/rough
homework noun: homework; schoolwork/formal
bedtime noun: bedtime; time for bed
toilet noun: toilet; loo/formal; bathroom
news noun: news
truth noun: truth
lie noun: lie; fib/childish; porky/rough
deal noun: deal; bargain^2; agreement/formal^3
promise noun: promise; word
trick noun: trick; prank; joke
mess noun: mess; pigsty/rough; tip/rough; disaster/teen
hour noun: hour
fault noun: fault
problem noun: problem; trouble; bother/formal
idea noun: idea; plan; thought/formal
ghost noun: ghost; spook/childish; monster/childish
weather noun: weather
day noun: day
night noun: night
morning noun: morning
voice noun: Voice
plate noun: plate
house noun: house
whole-house noun: whole house; whole place

# --- What nicknames are made of: a title; and the deed in a word. "Captain Flood".
title.m noun: Captain; Professor; Sir; King
title.f noun: Captain; Professor; Lady; Queen
nick.flooded noun: Flood; Splash; Puddle
nick.broke noun: Smash; Crash; Butterfingers
nick.burnt noun: Charcoal; Smoke; Cinders
nick.dropped noun: Butterfingers; Splat; Crumbs
nick.collapsed noun: Snooze; Flop; Thud
nick.ate noun: Gobble; Crumbs; Hoover

# --- Time; place and manner.
now time: now; right now; this minute
today time: today
yesterday time: yesterday
last-week time: last week
the-other-day time: the other day; a few days ago
this-morning time: this morning
tonight time: tonight
again time: again; once more/formal; yet again
always time: always; all the time; every time
never time: never; not once
often time: often; a lot
sometimes time: sometimes; now and then
soon time: soon; in a minute; in a bit/rough
later time: later; afterwards/formal^2; after
earlier time: earlier; before; a while ago
an-hour-ago time: an hour ago
already time: already
still time: still
too time: too; as well; also/formal
first time: first
for-an-hour time: for one hour; for an hour
all-day time: all day; for ages; for hours
just-now time: just now; a minute ago
upstairs time: upstairs
downstairs time: downstairs
outside time: outside; out in the garden
here time: here
there time: there
quickly time: quickly; fast
slowly time: slowly
together time: together
on-purpose time: on purpose; deliberately/formal^3

# --- People words: how to call someone.
mother kin: Mom; Mommy/childish; Mother/formal; Ma/rough
father kin: Dad; Daddy/childish; Father/formal; Pa/rough
brother kin: brother
sister kin: sister
pet pet: sweetie; love; darling; dear; honey; pet; sweetheart; my dear/formal; pumpkin; champ; kiddo; sunshine; poppet; petal; duck/rough; mate/rough; buddy; pal; treasure; angel
insult insult: squirt; grump; pest; twerp; nitwit; brat; slob; nag; pain; dork/teen; loser/teen; weirdo/teen; meanie/childish; silly billy/childish; poo-head/childish; stinker/childish; smarty-pants; bossy boots; lazybones; grouch; clown; numpty/rough; muppet/rough; plonker/rough; misery guts/rough; know-it-all; crybaby/childish; show-off; drama queen/teen; fusspot

# --- Voice words: openers; by the tone of what follows.
open.neutral opener: Well; So; You know; Listen; Look; Oh; Right; Hey; Honestly; Actually; Anyway; By the way; Hm; Now then/formal; I say/formal; Here/rough; Oi/rough; Um/childish; Guess what/childish; So like/teen; Okay so/teen
open.irritated opener: Ugh; Honestly; Oh come on; For goodness' sake; Seriously/teen; Argh; Typical; Great; Oh for crying out loud; Really; Not again; Tsk; Hmph; Oh man/teen; Aw/childish; Bloomin' heck/rough; Good grief/formal
open.angry opener: Right; That is it; Enough; How dare you/formal; Oi/rough; Hey; No; Stop
open.excited opener: Hey; Wow; Ooh; Guess what; Whoa; Yay/childish; Woohoo/childish; Oh wow; Look; Yes; Awesome/teen; No way/teen; Brilliant; Blimey/rough; Oh my/formal
open.playful opener: Hey; Ha; Ooh; Psst; Hee hee/childish; Well well; Look who it is; Oho; Heh/teen
open.sad opener: Oh; Ah well; Well; Aw; Oh dear; Hm
open.cold opener: Oh; Hm; So; Well; Fine; Whatever/teen; I see/formal
open.warm opener: Hey; Oh; Aw; Ah; You know; Honestly; Well
open.ashamed opener: Um; Er; Well; Look; Oh; Uh
open.afraid opener: Oh no; Help; Eek/childish; Uh-oh; Oh dear; Yikes/teen

# --- Strengtheners and softeners.
strong strong: really; very; so; quite; pretty; rather/formal; terribly/formal; awfully/formal; totally/teen; literally/teen; seriously/teen; super/childish; sooo/childish; mega/childish; dead/rough; proper/rough; well/rough; extremely^3; incredibly^2
soft soft: please; maybe; perhaps/formal; a bit; a little; kind of/teen; sort of; if you like; if that is all right/formal; pretty please/childish; if you do not mind/formal; I guess/teen; I suppose

# --- Exclamations.
excl.bad excl: Oh no; Oh dear; Ugh; Hmph; Pfft/teen; Good grief; Blimey/rough; Drat; Darn; Bother/formal; Rats; Bummer/teen; Oh bother/childish; Crikey/rough; Dear me/formal; Not again
excl.good excl: Wow; Yay/childish; Hooray/childish; Phew; Yes; Woohoo/childish; Brilliant; Sweet/teen; Nice; Whoopee/childish; Splendid/formal; Get in/rough; Cool/teen; Oh good; Lovely; Good; That is good news

# --- Set phrases.
greet.morning phrase: Good morning; Morning; A very good morning/formal; Mornin'/rough
greet.day phrase: Hello; Hi; Hey; Hi there; Hello there/formal; Yo/teen; Hiya/childish; Hey there; Good afternoon/formal; Sup/teen
greet.evening phrase: Evening; Good evening/formal; Hi; Hey; Hello
greet.cold phrase: Oh. It is you; Hm; You; Oh; Not you again; You again
greet.night phrase: Good night; Night night/childish; Sleep well; Sweet dreams; Night; Nighty night/childish
farewell phrase: See you later; Later/teen; Right then; Talk later; Anyway; Well, I must get on; Back to it; Catch you later/teen; See you in a bit; Bye/childish; Right, things to do; Off I go; Must dash/formal; Laters/teen
agree phrase: Yes; Yeah; Sure; Of course; Okay; All right; Fine by me; Indeed/formal; Yep; True; Right; Totally/teen; Yup/childish; Exactly; Quite so/formal; Too right/rough; I know; Definitely; Absolutely; Mm-hm
so-do-i phrase: Me too; Same here; Same/teen; So do I; Who does not; Yum/childish
me-too phrase: Me too; Same here; Same/teen; So am I; Join the club; Tell me about it
disagree phrase: No; Nope; No way; I do not think so; Not really; That is not true; Nah/teen; Uh-uh/childish; I doubt it; Hardly/formal; Rubbish/rough; As if/teen; You are wrong; Nonsense/formal
refuse phrase: No; Not now; No way; Not a chance; Forget it/teen; I would rather not/formal; Absolutely not; Not today; Nope; No chance/rough; Dream on/teen; I said no; Out of the question/formal
accept phrase: Okay; All right; Sure; Why not; Go on then; Fine; Yes; Good idea; Yes please/childish; Deal; Very well/formal; Oh, go on; Okay then; Yeah, okay/teen; Sounds good
thanks phrase: Thanks; Thank you; Thanks a lot; Cheers/rough; Thank you so much; Ta/rough; Many thanks/formal; Thanks a million; Thank you very much/formal; Thanks/teen
welcome phrase: You are welcome; Any time; No problem; Do not mention it/formal; Sure; No worries; My pleasure/formal; That is okay
sorry phrase: Sorry; I am sorry; I am so sorry; My bad/teen; I apologise/formal; Sorry about that; I am really sorry; Sowwy/childish; I do apologise/formal; Soz/teen
forgive phrase: It is all right; Never mind; It is fine; Forget it; Apology accepted/formal; Okay. But do not do it again; Water under the bridge^3; It is okay; No harm done; Fine. We are good/teen; I forgive you
unforgive phrase: Sorry is not enough; Too late; I do not want to hear it; Whatever/teen; Save it/teen; Not good enough; You always say that; Go away; Leave me alone; I am still cross
comfort phrase: There, there; It will be all right; Poor you; Chin up; I am here; You will feel better soon; Come here; Do not worry; It is not so bad; Hang in there; I know it is hard; It will pass
dismiss phrase: Whatever; So what; Not my problem; Get over it; Big deal/teen; Oh well; Tough/rough; Too bad; Deal with it/teen; That is life; Stop moaning/rough; Hm
dunno phrase: I do not know; No idea; Dunno/teen; Who knows; I have not the faintest idea/formal; Beats me; I am not sure; Search me/rough; How should I know
why phrase: Why; But why; How come; Why is that; What for
stand phrase: Suit yourself; Go and look, then; See for yourself; Have it your way; If you say so; Believe what you like; Fine. Go and see
said-so phrase: Because I said so; That is just how it is; Because; It just is; Ask your mother; Enough questions
laugh phrase: Ha; Ha ha; Hee hee/childish; Good one; That is funny; Lol/teen; Ha ha ha; Oh, stop it; You crack me up
will-do phrase: Right; Okay; Leave it with me; No problem; On it/teen; Do not worry; Fine
meant-not phrase: No. It is not good; No, that is bad; I did not mean it; No. Not great at all; I was being sarcastic/teen; It is a figure of speech/formal; No, you numpty/rough
groan phrase: Oh, please; Very funny; Ha. Ha; Hilarious/teen; Not funny; Give it a rest
wait phrase: Wait; Hang on; Hold on; One moment/formal; Just a minute; Hold your horses
stop phrase: Stop it; Enough; Cut it out; Knock it off/rough; That is enough; Pack it in/rough; Stop that; Leave it; Quit it/teen; Give over/rough
fed-up phrase: I have had enough; That is it. I have had it; I am sick of this; I cannot take any more of this; I have had it up to here; Nobody ever listens to me/teen; Everyone is so mean/childish
storm-off phrase: I am done; I am out of here/teen; Forget it; Leave me alone; I have had enough; Fine; I am going to my room/teen; I am not talking to you/childish; This conversation is over/formal
promise phrase: I promise; Cross my heart/childish; You have my word/formal; I swear; Honest; Pinky promise/childish; Scout's honour
please phrase: Please; Pretty please/childish; Oh, please; Come on/teen; Pleeease/childish; I am begging you
how-are-you phrase: How are you; Are you okay; How are things; You all right/rough; How are you doing; What is up/teen; How are you feeling; Everything okay
whats-wrong phrase: What is wrong; What is the matter; What happened; What is up/teen; Something wrong
nothing phrase: Nothing; Never mind; It does not matter; Forget it; Nothing much
oh-no phrase: Oh no; That is bad; Oh dear; Uh-oh; That is not good; Yikes/teen; What a pain
i-know phrase: I know; I saw; I heard; Yes, I know; So I heard
really phrase: Really; Is that so; Seriously/teen; No way/teen; Are you sure; You are joking; Honestly; For real/teen
your-turn phrase: And you; What about you; You; How about you
it-was-not-me phrase: It was not me; I did not do it; Not me; I never did; Wrong person; I had nothing to do with it^2
it-was-me phrase: It was me; I did it; Okay, it was me; Fine. I did it; Guilty; Yes. That was me
admit-it phrase: Admit it; Just say it; Own up; I know it was you; Do not lie to me
i-saw phrase: I saw it; I saw it myself; I was there; I saw it happen
giggle phrase: Ha; Ha ha; Hee hee/childish; Ha ha ha; Tee hee/childish
i-looked phrase: I looked; I saw it; I checked; I saw it myself; I was just there
hurry phrase: Hurry up; Come on; I am bursting out here; Get a move on/rough; Any day now/teen; Chop chop; Hurry up in there; Quick/childish
yield phrase: Oh; Oh. Okay; Okay then; If you say so; Fine. You win; Oh. Right; Hm. Okay
mutter phrase: Hm; Now then; Right; Let me see; Oh well; Typical

# --- Truth and lies.
i-see phrase: I see; Right; Hm. I see; Okay; Is that so; So that is how it was^2; Thank you for telling me/formal; Good to know
give-in phrase: Fine. I will do it; Okay, okay; All right, all right; You win; Ugh. Fine/teen; Fine. Just do not tell; Okay. But you keep quiet
not-believe phrase: I do not believe you; You are lying; That is a lie; Do not lie to me; Nice try/teen; Pull the other one/rough; I was not born yesterday^3; That is a fib/childish; I can tell when you are lying
not-my-fault phrase: It was not my fault; It was an accident; I did not mean to; It just happened; It could happen to anyone^2; It was not on purpose
scold phrase: Be more careful next time; Do not let it happen again; Thank you for telling me. But be more careful; Next time, come and tell me at once; Well. At least you told me; You know better than that
enough phrase: Enough; That is enough; Stop it; That will do/formal^2; Pack it in/rough
gossip phrase: Did you hear; Have you heard; Guess what; You know what; Heard the latest^2
gossip.hush phrase: Between you and me; Do not tell anyone; Keep this to yourself; This stays between us^2; It is a secret/childish
have-to phrase: Do I have to; Must I/formal; Really; Now; Right now; Why me; Seriously/teen; Do I really have to
let-in phrase: Let me in; Open the door; Open up; I am locked out; Is anybody in there; Somebody open the door
mine phrase: No. Mine; Hands off; Get your own; Not a chance. Mine; No. Ask nicely next time
here phrase: Here; Here you go; There you are; Here you are; Take it
dinner phrase: Dinner is ready; Dinner; Come and eat; Food is on the table; Dinner time; To the table, everyone
film phrase: Film night; The film is starting; Everyone to the sofa. Film night; Time for the film
dream phrase: I had the strangest dream; I had a dream last night; You will not believe what I dreamt; I had such a weird dream/teen; I had a funny dream/childish
bed phrase: Bed; Time for bed; Off to bed; Bedtime; It is late. Bed; Lights out
not-yet phrase: Five more minutes; Not yet; In a minute; Just five more minutes; I am not tired; But it is early/childish; Seriously/teen
rota phrase: The chores for today are on the fridge; Everybody has a chore today; Here is who does what today; The chores are handed out. No arguing; I have written down who does what today
chore phrase: Your chore; You have a chore to do; The chore will not do itself; Have you done your chore; You know what you have to do; There is a chore with your name on it
did-it phrase: I have done it; It is done; Already done; All done/childish; Did it ages ago/teen; I did it. Honestly
excuse phrase: The bus was late; I missed the bus; The bus never came; My phone died; I had to walk a friend home; There was no bus. I walked
deny-out phrase: I was here all night; I was in my room; I never left the house; I was asleep. Honestly; I was in bed. Ask anyone
ask-out phrase: Can I go out tonight; May I go out tonight/formal; Is it all right if I go out tonight; Can I go into town tonight; Everybody is going out tonight. Can I/teen; Can I go out. Please
ask-later phrase: Can I have an hour more; One more hour. Please; Can I stay out a bit longer; Everybody else stays out later. Can I/teen; Can it be an hour later
agree-out phrase: All right. Be home on time; Go on, then. Do not be late; Fine. Home on time, please; Have a good time. And be back on time; Yes. But not a minute late
agree-later phrase: One hour. Not a minute more; All right. One hour more; Fine. An hour, and no more; Just this once. One hour
refuse-out phrase: No. Not tonight; You are staying in tonight; Not tonight; No. You are staying in; No. And that is final
refuse-later phrase: No. On time; Do not push it; The time stays as it is; No. And do not ask again; On time, or not at all
chore-first phrase: Not until your work is done; Your work first; Finish what you have to do first; First the work, then the fun; Not before you have done your part
after-this phrase: Afterwards; Not before we are done here; Later. This is family time; After, not before; We do this together first
grounded phrase: You are grounded; You are not going anywhere; That is it. You are grounded; No going out for you; You are staying in. For days
on-time phrase: Next time, be on time; Do not let it happen again; On time means on time; Once more and you are grounded; I was worried. Be on time
confess-late phrase: I know. I am late. Sorry; I lost track of time. Sorry; Sorry. I should have been back; I forgot the time. I am sorry; I know what time it is. Sorry
stop-it phrase: Stop it, both of you; Enough; That is enough; Break it up; Stop that at once; Hey. Stop it
fire phrase: Fire; Fire. Fire; Help. Fire; It is burning; Something is burning; Fire in the house
punish phrase: No screens for two days; That is two days without screens; No television and no games for two days; Two days without screens. Think about it
self-mock phrase: Classic me; Typical me; Nobody is perfect; I am a walking disaster^2; Do not all clap at once^2; Silly me; What am I like/rough
`;
