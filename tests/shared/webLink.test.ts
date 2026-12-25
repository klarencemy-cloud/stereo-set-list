import { describe, expect, it } from "vitest";
import { webLinkFrom } from "../../src/shared/webLink";

describe("webLinkFrom", () => {
  it.each(["", "   "])("has no link in '%s'", (text) => {
    expect(webLinkFrom(text)).toBeNull();
  });

  it.each([
    ["https://a.com/x", "https://a.com/x"],
    ["http://a.com/x", "http://a.com/x"],
    ["  https://a.com/x  ", "https://a.com/x"],
    ["HTTPS://A.com", "HTTPS://A.com"],
    ["https://a.com/Señorita tab?q=a@b.com#top", "https://a.com/Señorita tab?q=a@b.com#top"],
  ])("keeps '%s' as typed, without spaces around it", (text, link) => {
    expect(webLinkFrom(text)).toBe(link);
  });

  it.each([
    ["tabs.ultimate-guitar.com/tab/123", "https://tabs.ultimate-guitar.com/tab/123"],
    [" a.com ", "https://a.com"],
    ["a.com:8080/x", "https://a.com:8080/x"],
    ["a.com?next=https://b.com", "https://a.com?next=https://b.com"],
    ["a.com/@band", "https://a.com/@band"],
  ])("puts https:// in front of '%s'", (text, link) => {
    expect(webLinkFrom(text)).toBe(link);
  });

  it.each([
    "hello", "hello not a link", "localhost:3000", "https://localhost/x", "localhost.", ".com", "https://", "123", "a.com is good",
    "javascript:alert(1)", "javascript://a.com/%0aalert(1)", " JavaScript:alert(1)", "java\nscript:alert(1)",
    "data:text/html,a.com", "mailto:a@b.com", "ftp://a.com/x",
    "a@b.com", "https://me@a.com", "https://me:secret@a.com/x", "me:secret@a.com",
    "//a.com/x", "https:a.com", "https:/a.com", "https:///a.com", "\\\\a.com\\x", "/a.com",
  ])("finds no link in '%s'", (text) => {
    expect(webLinkFrom(text)).toBeUndefined();
  });
});
