import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import NewAddressNotice from "../../src/app/components/NewAddressNotice";

const stay = (e: Event) => e.preventDefault(); // jsdom can't follow a link
beforeEach(() => {
  localStorage.clear();
  document.addEventListener("click", stay);
});
afterEach(() => {
  document.removeEventListener("click", stay);
  vi.restoreAllMocks();
});

const link = () => screen.getByRole("link", { name: "Go to the new address" });

it("shows nothing without a new address", () => {
  const { container } = render(<NewAddressNotice address={undefined} />);
  expect(container).toBeEmptyDOMElement();
});

it("shows nothing at the new address itself", () => {
  const { container } = render(<NewAddressNotice address={location.origin} />);
  expect(container).toBeEmptyDOMElement();
});

it("says the address is new, what comes along and what doesn't", () => {
  render(<NewAddressNotice address="https://new.example" />);
  expect(screen.getByText("Stereo Set has a new address.")).toBeInTheDocument();
  expect(
    screen.getByText("Your stage notes and settings on this phone come with you. Save your gigs for offline again there."),
  ).toBeInTheDocument();
  expect(link()).toHaveAttribute("href", expect.stringMatching(/^https:\/\/new\.example\/#move=/));
});

it("links to the new address with this phone's settings as they are when tapped", () => {
  render(<NewAddressNotice address="https://new.example" />);
  localStorage.setItem("stereo-set:show-chords", "off");
  fireEvent.click(link());
  expect(link().getAttribute("href")).toContain(encodeURIComponent('"stereo-set:show-chords":"off"'));
});

it("still links to the new address when the browser blocks storage", () => {
  const blocked = vi.spyOn(globalThis, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  render(<NewAddressNotice address="https://new.example" />);
  fireEvent.click(link());
  expect(link()).toHaveAttribute("href", "https://new.example");
  blocked.mockRestore();
});
