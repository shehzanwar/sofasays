# Design language: Subtitles, in the Screening room look

Chosen by the owner on 30 December 2026 from three sketches. Refined on 31 December 2026 as Red Velvet, with a playful voice, which the owner approved from pictures. On the same day the owner chose the Screening room look over it: dusty rose for coral, one left edge, uneven poster groups, and picks you swipe or compare. Built in `web/index.html`. The values live in `web/next/style.css`.

## Overview

**The poster leads, and the app talks in subtitles.**

People come here to choose a film, so they see films. Rose text is always the app talking: a question, a reason, or a message. Everything else stays quiet. The mood is warm, premium and playful: no rigid grids, and nothing that looks like a streaming service.

Main user: one person, alone, on a phone. Everything has to work with a thumb at 360 by 640 pixels.

## Colors

| Name | Hex | Used for | On ground | On raised | On lift |
|---|---|---|---|---|---|
| Ground | `#231116` | Every screen | | | |
| Raised | `#48252f` | Buttons, sheets, dividers | | | |
| Lift | `#5a313c` | A button under a mouse | | | |
| Cream | `#fff6ea` | Titles, labels, the main or selected button, the ticket, focus outlines | 16.9 | 12.4 | 10.1 |
| Quiet | `#d9b9ba` | Years, genres, secondary text | 10.0 | 7.3 | 6.0 |
| Rose | `#d9a5aa` | The app talking, and the drawn sofa | 8.5 | 6.3 | 5.1 |

Numbers are contrast ratios. Ground text on cream is 16.9, and 14.5 on the darker cream (`#f2e4d3`) under a mouse. In `style.css` cream is `--white` and rose is `--sub`. Rose and quiet are close, so a pick's facts are cream and its reason is large. There is one theme, dark, because the screen is mostly posters and mostly used in the evening.

The score symbols have colours of their own, chosen by the owner on 31 December 2026 and used nowhere else:

| Colour | Hex | Used for | On ground |
|---|---|---|---|
| Gold | `#f7be2d` | IMDb's star | 10.6 |
| Tomato | `#e8442e` | The tomato, and the popcorn carton's stripes | 4.6 |
| Leaf | `#6cb244` | The tomato's stem | 7.0 |
| Kernel | `#c9a98f` | Two small lines on the popcorn | |

Covers for missing posters use five deep warm colours with cream text: `#7a2a1c` (9.0), `#5c3a0e` (9.5), `#3d431b` (9.7), `#4f2455` (11.4), `#7c1d45` (9.3). The title decides which one, so it never changes.

## Typography

Gabarito is the app's voice in rose, and the cream headings that name a pick or a group. Libre Franklin is everything else. Both are stored in `web/next/fonts/`.

| | Face | Size on phones | Weight |
|---|---|---|---|
| Question | Gabarito, rose | 25 to 32px | 600 |
| Reason, "Any good?" | Gabarito, rose, lines 1.3 apart | 20px, 18px on short phones, 17px in Compare, 24px on wide screens | 500 |
| The name of a pick or screen | Gabarito, cream | 24px | 600 |
| A group's words | Gabarito, cream | 21 to 25px | 600 |
| Pick title | Libre Franklin | 36px, 30px on short phones, 29px when long | 700 |
| Genre and niche buttons | Libre Franklin | 17px, or 16px on short phones | 600 |
| Other buttons | Libre Franklin | 16 to 17px | 600 |
| Facts, advice, quiet links | Libre Franklin | 15px, 14px in Compare | 500 |

Sentence case everywhere, except the brand's own names: Sofa Says, Your Vibe, Switch It Up, Hear Me Out. Films and shows use the same three. For shows, Hear Me Out is a different length: 12 hours or less, or something longer if you said a weekend.

## Layout

- One left edge, 20px in. Nothing is centred on a phone except the sofa.
- Posters are whole, 2:3, with square corners and clean edges. The opening poster is the exception: it is cropped to the room there is.
- Something always leads: one poster is bigger than the rest.
- Genre and niche buttons are as wide as their words, in uneven rows, with 8px corners. Never an even grid.
- Only the main action is a filled cream button. "Seen it" and "Swap" are plain words.
- No shadows, glows, glass, tabs, cards or decorative icons. Drawn things: the back arrow, the person, the three posters on "Compare all 3", and the sofa.
- Spare room goes to the posters, not to more words or buttons. When space is short, the poster shrinks and the words don't.
- Touch targets are 44px or taller. Focus is a cream outline.
- From 900px wide, posters sit on the left with the words beside them, and the three groups stand side by side.

## Motion

Only after a tap or swipe, with one exception: on the genre and niche screens, well-known posters take turns, five seconds each with a slow crossfade. Tapping the poster pauses them. Elsewhere it lasts between 180 and 280ms, and everything else stays still.

- Buttons shrink slightly under the thumb (to .96). A whole group or time row shrinks less (.985). Both take 160ms.
- Rating moves nothing. Only what is said and the buttons change, and new words and buttons lift 8px into place.
- A swap fades the poster and the words. The buttons stay still.
- A poster fades in from the ground. Its title cover shows only when it takes more than a second, fails or is missing.
- "Surprise me" tears its stub, and moves on 220ms later.
- Tapping a genre shows a poster from it for a moment before moving on, and never waits more than 650ms.
- The strip of posters follows your finger and settles on one. The words change once the next poster is nearest the middle: old ones go in 90ms, new ones rise in 150ms.

It's all off when the device asks for less motion. A pressed button then dims instead of shrinking.

## Components

- **Niche question:** after a genre tap, narrower choices such as "Twisty" take the genre buttons' place, "Any" first. The poster takes the room the other buttons left, the back button is in the top row, and there are no quiet links.
- **Sofa:** seen from behind, in rose, watching the opening poster. It stands over the poster's lower edge, and only on the genre and niche screens.
- **Poster:** a cover with the title underneath and the image on top. While loading it is plain ground, or raised between other posters. Large show posters load a small version first.
- **Choice button:** raised, or cream when selected.
- **Ticket:** "Surprise me" on the genre screen. Cream, with a notch in each end and a dotted line before the stub. The stub is torn while pressed or selected. Its focus ring widens to clear it. "Surprise me" on the next screen is a quiet link.
- **Which feels closest:** the question leads, beside the back button, on two lines for a group.
- **Group:** one large poster with two small ones. On tall phones the small ones stand side by side with the words they share under them, so the group fills the width. On shorter phones they are stacked, with the words beside them. The middle group is mirrored. The whole group is one button. Under them, "Different ones" and "Surprise me".
- **Pick:** the role's name and "Compare all 3", a strip of posters, the chosen one two thirds of a phone's width so its neighbours can be recognised, the neighbours' names, then title, facts, for shows when to stop, the reason in rose, the scores and the buttons. The strip goes round: Your Vibe, Switch It Up, Hear Me Out.
- **Compare:** "Tonight's picks" in the same order, each with its poster, role, title, facts and reason: one list on phones, three columns from 900px wide. The chosen one also has its scores and buttons. Tapping a row goes back to that pick. It never changes the picks by itself.
- **Score:** only on picks, always with its source, and unseen while the app asks "Any good?", keeping its room. Three symbols we drew, 20px, each beside a cream number: a star for IMDb, a tomato for the critics, and popcorn for the audience, which is TMDB's score for films and TVmaze's for shows. Screen readers and a mouse get the source's name, and About explains them. The same symbol whatever the score. Never use IMDb's or Rotten Tomatoes' own artwork, badges or emoji.
  - The scores sit in a line under the reason. Each is a link at least 44px tall that opens the title's page at its source. A missing one is left out.
  - With neither, one public score ends the year and genre line instead, such as "8.2 on TMDB", in quiet text.
- **Rating:** "Any good?" and "Never mind" share the reason's slot, and three answers take the buttons' place at the same height. With a group, "Only for tonight." sits beside "Never mind".
- **Length:** films say "2h 7m" when Wikidata agrees on it. Films read "2013 · Thriller, Crime · 2h 33m". Shows say "Season 1 of 3 · about 6 hours", with when to stop in the reason or underneath, and "Longer than you asked for." when it is.
- **Quiet button:** grey text for things most people skip.
- **Sheet:** rises from the bottom on phones, centred on wide screens. Closes with "Done", or as soon as you choose when it holds a single choice. With a group, the history sheet first asks whose file it is. It also takes a pasted link.
- **Your films:** counts, "Save my films" as the main button, then the list by Loved, Seen and Not for me, scrolling inside the sheet, each title with Remove. "Clear everything" asks again in the same place. "Show QR code" sits beside "Save my films".
- **Code sheet:** the saved link as a QR code, black on a white square with square corners, one line of warning and "Back". A list too long to scan gets a line in rose instead.
- **Link question:** "Add these films?" with the counts, "Add them" and "Not now". A link that can't be read gets one line in rose.
- **Reminder:** a sheet shown once, with "Save my films" and how to reach the home screen.
- **About:** the app's name, larger than anything under it, a short privacy part, then the credits. TMDB's logo is used as supplied: 24px tall, never recoloured.
- **Icon:** a sofa with a speech-bubble tail, in rose on ground.
- **Nothing left:** says so in rose and offers two or three ways on. When swapped titles could fill the place, the first brings them back.

## Don'ts

1. Use rose for anything but the app talking and its sofa.
2. Show a title without its poster or cover.
3. Use a symbol people have to learn. The three score symbols are the exception, chosen by the owner on 31 December 2026, and About explains them.
4. Put text straight onto a poster.
5. Move anything the person didn't touch.
6. Line the choices up in an even grid.
