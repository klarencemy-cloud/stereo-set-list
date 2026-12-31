/**
 * What a button gets that can't be pressed while `off`. Not `disabled`, which takes the focus: the keyboard keeps its
 * place, and a screen reader hears what the button says next.
 *
 * `disabled` is still right for a box or a file input, and for a button that isn't the one just pressed when it goes off,
 * such as one with nothing to do yet. Not every button that can go off under a press follows this yet.
 */
export const pressUnless = (off: boolean | undefined, onPress: () => void) => ({
  "aria-disabled": off || undefined,
  onClick: () => {
    if (!off) onPress();
  },
});
