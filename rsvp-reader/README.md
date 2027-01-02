# RSVP Reader

A phone app that shows a text one word at a time, always in the same spot, so your eyes don't have to move. This is called rapid serial visual presentation (RSVP). It reads web pages, social media posts, PDFs, EPUB books, Word files and text files.

Live page: https://neillinehan.github.io/NeilLinehanPortfolio/rsvp-reader/

## On a phone

Open the live page in Chrome, then the menu (three dots), then **Add to home screen**, then **Install**. After that it opens without a connection and is listed when you tap Share in other apps.

There are three ways to put something in it:

- **Share** a page, a post, a file or selected text from another app, and pick RSVP.
- Copy text or a link, then tap **Paste text or a link**.
- Tap **Open a file**.

## Controls

| To | Do this |
| --- | --- |
| Read | Hold your thumb anywhere |
| Stop | Lift it |
| Go faster or slower | While holding, slide right or left |
| Go back or ahead a little | Tap the left or right half of the screen, or **Back** and **Ahead** |
| See the full text | Swipe up, or tap **Full text** |
| Start from another word | Tap that word in the full text |
| Return to one word at a time | Hold your thumb on the full text, or tap **One word** |
| Go a long way | Drag the bar, or pick a chapter under **Contents** |

In **Settings** you can swap the direction for faster, or have the full text appear whenever you lift your thumb.

With a keyboard: hold the space bar to read, use the arrow keys to move and to change speed, and T to switch views.

## Limits

- **Faster reading means less understanding.** A review of the research found a trade-off between the two, and that doubling or tripling your speed without losing understanding is unlikely ([Rayner and others, 2016](https://doi.org/10.1177/1529100615623267)). Being unable to look back at earlier words also lowers understanding ([Schotter, Tran and Rayner, 2014](https://doi.org/10.1177/0956797614531148)), which is why going back takes one tap here. For comparison, adults read English at about 240 words a minute on average ([Brysbaert, 2019](https://doi.org/10.1016/j.jml.2019.104047)).
- **Pages that only people who are signed in can see**, as with many social media posts, can't be opened from a link. Copy the text and paste it.
- **Some files can't be read:** copy-protected books, Kindle files, PDFs with a password, and scanned PDFs, which hold pictures of pages and no text.
- **Tables and program code** make no sense one word at a time. The one-word view shows `[table]` or `[code]` instead. The full text shows them whole.
- **PDFs** don't record where paragraphs or columns are, only where each scrap of text is printed. The app works out the rest, and unusual layouts can come out in the wrong order.

## What leaves the phone

Your texts, places and settings stay in the browser's storage on your phone.

Browsers don't let one website read another. So when you open a link, its address goes to a public service that fetches the page: [defuddle.md](https://defuddle.md), or if that fails [microlink.io](https://microlink.io), then [r.jina.ai](https://jina.ai/reader). Other people run these, and they limit how many pages you can open for free.

Such a service sees the address of the page and, like any website you visit, your phone's address on the internet and the kind of browser you use. It isn't told where this app is hosted, because that address can contain a name. Don't open a link that is itself a secret, such as a private document's sharing link. Pasting text or opening a file sends nothing.

Wikipedia, Bluesky, Mastodon and pages hosted on GitHub are read directly. A service is only asked if that fails.

## Files

- `index.html`, `style.css`: the page
- `js/app.js`: your list, opening things, settings
- `js/reader.js`: the reading screen and its touch controls
- `js/words.js`: splits text into words, and decides where pauses and jumps go
- `js/pace.js`: when the next word appears, and how a slide changes the speed
- `js/ask.js`: asks other sites for pages without telling them where this app is hosted
- `js/open.js`: works out what it has been given, then uses `web.js`, `pdftext.js`, `book.js`, `zip.js`, `html.js` or `text.js` to read it
- `js/store.js`: keeps texts and settings on the phone
- `sw.js`: makes the app work without a connection, and receives what other apps share
- `vendor/`, `fonts/`, `icons/`: other people's code and typeface, with their licenses, and the app's icons

## Changing it

There is nothing to build. Run `python -m http.server` in this folder and open `http://localhost:8000/`. Run the tests with `npm test` (needs Node 22).

Phones update by themselves: each launch looks for changed files, and the next launch uses them. If you add a file, add it to the list in `sw.js` too. A test checks this.
