# The stage PDF is built in the app

A stage PDF is made by the app itself and downloaded in one tap, not through the browser's print dialog the way the print editor saves its PDFs. The stage PDF is a last-minute backup, often made on a phone just before a gig. On phones the print dialog is where it goes wrong: you have to choose "Save as PDF" every time, margins get added, the black stage background can be dropped, and on an iPhone it takes print, then share, then Save to Files. Building the file in the app gives every page the exact size of the screen it was made on, with the colours as stage showed them.

## Considered options

- **The browser's print-to-PDF, as the print editor does.** It needs little new code and no library, but it was rejected for the phone problems above.

## Consequences

- The app carries a PDF library. It loads only when a stage PDF is made or a gig is saved for offline (so a stage PDF can still be made with no signal), never when the site opens, so it doesn't slow that down.
- A page's text may be saved as a picture of the slide, so it can't be selected or searched. That doesn't matter for reading on stage.
- The print editor and the stage PDF make PDFs in two different ways. That's deliberate: a lyric sheet is meant for paper and a printer, and a stage PDF is meant for a screen.
