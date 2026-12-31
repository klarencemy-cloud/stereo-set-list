/**
 * What a button gets that can't be pressed while `off`. Not `disabled`, which takes the focus: the keyboard keeps its
 * place, and a screen reader hears what the button says next.
 */
export const pressUnless = (off: boolean | undefined, onPress: () => void) => ({
  "aria-disabled": off || undefined,
  onClick: () => {
    if (!off) onPress();
  },
});
