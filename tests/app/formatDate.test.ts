import { dayParts, formatDay, formatSoon } from "../../src/app/formatDate";

const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute);

it.each([
  ["today, 11:59 PM", at(23, 23, 59)],
  ["tomorrow, 12:00 AM", at(24, 0)],
  ["tomorrow, 12:05 PM", at(24, 12, 5)],
  ["25 January, 4:20 PM", at(25, 16, 20)],
])("says %s", (words, time) => {
  expect(formatSoon(time.toISOString(), at(23, 16, 20).getTime())).toBe(words);
});

it("gives a day and its month apart, and together", () => {
  const time = new Date(2027, 8, 3, 12).toISOString();
  expect(dayParts(time)).toEqual({ day: "3", month: "September" });
  expect(formatDay(time)).toBe("3 September");
});

it.each(["", "soon"])("makes no day up from %j", (time) => {
  expect(dayParts(time)).toEqual({ day: "", month: "" });
  expect(formatDay(time)).toBe("");
});
