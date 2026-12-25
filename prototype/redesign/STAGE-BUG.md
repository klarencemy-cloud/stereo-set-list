Fix one bug in the real app (Stereo Set): in Stage, a full slide can lose its last line. Check and fix only this. Don't touch `prototype/`.

**What goes wrong**

Stage counts how many rows a slide takes, then picks the text size from that count. In two cases the browser draws one row more than was counted. The last line then falls below the edge, `.stage-body` has `overflow: hidden`, and that line is on no other slide. The musician never sees it and gets no sign that it is missing.

**Cause 1: a stage note in capitals**

- `shownLength` in `src/shared/stageWrap.ts` counts a note as if each letter were as wide as a monospace letter of the song text.
- The note is drawn in another font: `.stage-note` in `src/app/styles.css` (line 811) is system-ui, bold, italic. Capitals in that font are wider than a monospace letter.
- So a note that just fits beside its line on paper wraps onto an extra row on the screen.

To see it: window 844 x 390, text size Fit, one column, lyrics and chords both on. Sheet:

```
[Verse 1]
Made up words for a line
And the next one goes on
Then a third comes along
Round and round we go now
Made up words for a line
And the next one goes on
```

Add the stage note `DRUMS COME IN` to the line "And the next one goes on" (the first one, sheet line 2 counted from 0). 24 letters + 2 spaces + 13 letters = 39, exactly the width of the slide.

Measured in Chrome on Windows: 7 rows counted, 8 drawn. A row is 46.9 px high and 40.9 px of the last line is cut off. Stage says 1/1. With the same note in small letters, or with no note, it is 7 counted and 7 drawn.

**Cause 2: "(cont.)", no note needed**

- When a part goes on to a next slide, `RowLine` in `src/app/components/StageSlide.tsx` (line 29) adds " (cont.)" to the part's label.
- `rowLength` in `src/shared/stageWrap.ts` (line 92) counts the label without those 8 characters, so a label that wraps because of them is counted as one row.

To see it: window 360 x 740, Fit, one column. Sheet: `[Verse 1]`, then 36 lines "Oh la 1" to "Oh la 36". On slide 2, 10 rows are counted and 11 drawn; 44.7 of the 67 px of "Oh la 36" are cut off.

**How often**

Over many made-up layouts, with a note in capitals, the last line was more than half hidden in 170 of 2,474 columns at Fit, 340 of 2,502 at 24 px and 684 of 4,878 at 40 px. With notes in small or mixed letters: 0 of about 19,800.

**Not tested**

- iPhone and Android, whose system fonts have other widths.
- The stage PDF. It cuts and draws through the same code (`stageCut.ts`, `StageSlide.tsx`), so it probably has the same bug. Check it.

**Where the count is used**

`rowLength`, `notesShown`, `shownLength` and `heightOf` in `src/shared/stageWrap.ts`; `stageSlides` in `src/shared/stage.ts`; `fitSize` and `cutStage` in `src/app/components/stageCut.ts`. `src/shared/` must stay free of browser code.

**Done when**

- In both examples every line shows in full, on that slide or the next.
- The rows counted are never fewer than the rows drawn, also with long notes, two columns, a chosen text size, and in the stage PDF.
- A note still never makes the text smaller just by being wide: it takes rows instead, as now.
- A test in `tests/browser/` draws Stage in a real Chrome and compares counted with drawn rows. The tests today only check the count, which is why they missed this.
- `npm test`, `npm run build` and `npm run check:covered` pass.

Reproduce both cases before you change anything. Follow `CLAUDE.md`. Don't commit, push or merge unless the user says so.
