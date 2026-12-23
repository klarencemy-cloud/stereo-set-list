/**
 * Whether to save something the user chose in place of the value on show. A save only counts as a conflict when the page
 * hasn't got the bandmate's version yet; once theirs shows, it would be replaced without a word. So a choice that waits
 * (a photo to try again, a tempo) keeps the value it was made over, and this asks first when that has changed since.
 */
export function confirmReplace<T>(what: string, madeOver: T, onShow: T): boolean {
  return JSON.stringify(madeOver) === JSON.stringify(onShow) || window.confirm(`${what} has changed since you chose yours. Replace it?`);
}
