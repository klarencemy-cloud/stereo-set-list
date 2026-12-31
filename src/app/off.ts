/**
 * What a button gets that can't be pressed while `off`. Not `disabled`, which takes the focus: the keyboard keeps its
 * place, and a screen reader hears what the button says next.
 *
 * `disabled` is still right for a box or a file input, and for a button that isn't the one just pressed when it goes off,
 * such as one with nothing to do yet. On a gig's page Edit setlist, Cancel and Save under the setlist, and the buttons
 * of Import Playlist still go off with `disabled`: those are to follow.
 */
export const pressUnless = (off: boolean | undefined, onPress: () => void) => ({
  "aria-disabled": off || undefined,
  onClick: () => {
    if (!off) onPress();
  },
});
