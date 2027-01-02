import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../../src/app/api", async () => ({
  ...(await vi.importActual<typeof import("../../src/app/api")>("../../src/app/api")),
  api: { listEvents: vi.fn(), listCategories: vi.fn(), createCategory: vi.fn(), updateCategory: vi.fn(), deleteCategory: vi.fn() },
}));

import { api, ApiError } from "../../src/app/api";
import CategoriesPage from "../../src/app/pages/CategoriesPage";
import { anEvent, RECORDING, REHEARSAL, loseInternet, setOnline, startCalendar } from "./calendarBand";

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => startCalendar(mocked, { events: [anEvent(), anEvent({ id: "e2" })] }));
afterEach(() => vi.useRealTimers());

const open = () => render(<MemoryRouter><CategoriesPage /></MemoryRouter>);
const row = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name}`) });
const sheet = () => within(screen.getByRole("dialog"));
const typeName = (name: string) => fireEvent.change(sheet().getByLabelText("Name"), { target: { value: name } });
const press = (name: string) => fireEvent.click(sheet().getByRole("button", { name }));

describe("CategoriesPage", () => {
  it("lists the categories with how many events use each", async () => {
    open();
    expect(await row("Rehearsal")).toHaveTextContent("2 events");
    expect(await row("Recording")).toHaveTextContent("Not used yet");
  });

  it("counts an event whose own category is unknown for the one it shows as", async () => {
    mocked.listEvents.mockResolvedValue([anEvent({ categoryId: "gone" })]);
    open();
    expect(await row("Rehearsal")).toHaveTextContent("1 event");
  });

  it("adds one, in a colour that is still free", async () => {
    mocked.createCategory.mockResolvedValue({ id: "c3", name: "Photos", colour: "purple", updatedAt: "x" });
    open();
    await row("Rehearsal");
    fireEvent.click(screen.getByRole("button", { name: "Add a category" }));
    expect(sheet().getByLabelText("Name")).toHaveFocus();
    typeName("Photos");
    press("Add category");
    expect(await screen.findByText("Added Photos.")).toBeInTheDocument();
    expect(mocked.createCategory).toHaveBeenCalledWith({ name: "Photos", colour: "purple" });
    await waitFor(async () => expect(await row("Photos")).toHaveFocus());
  });

  it("refuses a name that is taken, and keeps it typed", async () => {
    open();
    await row("Rehearsal");
    fireEvent.click(screen.getByRole("button", { name: "Add a category" }));
    typeName("recording");
    press("Add category");
    expect(sheet().getByRole("alert")).toBeInTheDocument();
    expect(sheet().getByLabelText("Name")).toHaveAccessibleDescription('The band already has "Recording". Choose another name.');
    expect(sheet().getByLabelText("Name")).toHaveValue("recording");
    expect(mocked.createCategory).not.toHaveBeenCalled();
  });

  it("changes a name, with the version it was loaded at", async () => {
    mocked.updateCategory.mockResolvedValue({ ...REHEARSAL, name: "Practice" });
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    expect(await screen.findByText("Rehearsal is now called Practice.")).toBeInTheDocument();
    expect(mocked.updateCategory).toHaveBeenCalledWith("c1", { name: "Practice", colour: "green" }, "c1-v1");
  });

  it("keeps the draft and explains at Name, brought into sight, that the category was deleted", async () => {
    const moved = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      moved(this);
    };
    onTestFinished(() => void Reflect.deleteProperty(Element.prototype, "scrollIntoView"));
    mocked.updateCategory.mockRejectedValue(new ApiError(404, "Not found"));
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    expect(await sheet().findByRole("alert")).toHaveTextContent("Someone else deleted this category.");
    expect(sheet().getByLabelText("Name")).toHaveAccessibleDescription("Someone else deleted this category.");
    expect(sheet().getByLabelText("Name")).toHaveValue("Practice");
    expect(moved).toHaveBeenLastCalledWith(sheet().getByLabelText("Name"));
  });

  it("takes away that the category was deleted when saving it is tried again", async () => {
    mocked.updateCategory.mockRejectedValueOnce(new ApiError(404, "Not found"));
    mocked.updateCategory.mockRejectedValueOnce(new ApiError(500, "The server had a problem."));
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    await sheet().findByText("Someone else deleted this category.");
    press("Save");
    expect(await sheet().findByText("The server had a problem.")).toBeInTheDocument();
    expect(sheet().queryByText("Someone else deleted this category.")).toBeNull();
  });

  it("offers someone else's version instead of writing over it", async () => {
    const theirs = { ...REHEARSAL, name: "Band night", updatedAt: "c1-v2" };
    mocked.updateCategory.mockRejectedValue(new ApiError(409, "Someone else changed this category.", theirs));
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    fireEvent.click(await sheet().findByRole("button", { name: "Reload" }));
    expect(sheet().getByLabelText("Name")).toHaveValue("Band night");
    // Saving again sends the version it reloaded.
    mocked.updateCategory.mockResolvedValue({ ...theirs, name: "Practice" });
    typeName("Practice");
    press("Save");
    expect(await screen.findByText("Band night is now called Practice.")).toBeInTheDocument();
    expect(mocked.updateCategory).toHaveBeenLastCalledWith("c1", { name: "Practice", colour: "green" }, "c1-v2");
  });

  it("leaves a sheet opened meanwhile alone when a slow save arrives", async () => {
    let saved!: (category: unknown) => void;
    mocked.updateCategory.mockReturnValue(new Promise((resolve) => (saved = resolve)));
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    press("Cancel");
    fireEvent.click(await row("Recording"));
    await act(async () => saved({ ...REHEARSAL, name: "Practice" }));
    expect(sheet().getByLabelText("Name")).toHaveValue("Recording");
    expect(screen.getByRole("button", { name: /^Practice/, hidden: true })).toBeInTheDocument();
    expect(sheet().queryByText("Rehearsal is now called Practice.")).toBeNull();
    expect(screen.getByText("Rehearsal is now called Practice.")).toBeInTheDocument();
  });

  it("goes back to the row when deleting it is cancelled", async () => {
    open();
    const opener = await row("Rehearsal");
    opener.focus();
    fireEvent.click(opener);
    press("Delete category");
    press("Cancel");
    expect(opener).toHaveFocus();
  });

  it("says that a change was lost to a bandmate's when its sheet is already closed", async () => {
    let refuse!: (e: unknown) => void;
    mocked.updateCategory.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    press("Cancel");
    await act(async () => refuse(new ApiError(409, "Someone else changed this category.", { ...REHEARSAL, updatedAt: "c1-v2" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(/Someone else changed this category/)).toBeInTheDocument();
  });

  it.each([
    [500, "The server had a problem.", "The server had a problem."],
    [404, "Not found", "Someone else deleted this category."],
  ] as const)("says which change failed (%i) on the page, not in a sheet opened meanwhile", async (status, message, explanation) => {
    let refuse!: (e: unknown) => void;
    mocked.updateCategory.mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    open();
    fireEvent.click(await row("Rehearsal"));
    typeName("Practice");
    press("Save");
    press("Cancel");
    fireEvent.click(await row("Recording"));
    await act(async () => refuse(new ApiError(status, message)));
    expect(sheet().queryByText(explanation)).toBeNull();
    expect(screen.getByText("Could not change Rehearsal. " + explanation)).toBeInTheDocument();
  });

  it("moves the events of a category in use before deleting it", async () => {
    mocked.deleteCategory.mockResolvedValue(undefined);
    open();
    fireEvent.click(await row("Rehearsal"));
    press("Delete category");
    press("Move events and delete");
    expect(sheet().getByText("Choose a category first.")).toBeInTheDocument();
    expect(mocked.deleteCategory).not.toHaveBeenCalled();
    fireEvent.click(sheet().getByRole("radio", { name: "Recording" }));
    press("Move events and delete");
    expect(await screen.findByText("Deleted Rehearsal. 2 events moved to Recording.")).toBeInTheDocument();
    expect(mocked.deleteCategory).toHaveBeenCalledWith("c1", "c2");
    expect(screen.queryByRole("button", { name: /^Rehearsal/ })).toBeNull();
  });

  it("says once that there is no signal", async () => {
    open();
    fireEvent.click(await row("Recording"));
    press("Delete category");
    const noSignal = new ApiError(0, "Can't reach the server. Check your connection.");
    for (const fn of Object.values(mocked)) fn.mockRejectedValue(noSignal);
    press("Delete category");
    await waitFor(() => expect(mocked.listEvents).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(screen.getAllByRole("alert", { hidden: true })).toHaveLength(1);
    expect(sheet().getByRole("alert")).toBeInTheDocument();
  });

  it("counts the moved events for their new category, also when they can't be asked for again", async () => {
    mocked.deleteCategory.mockResolvedValue(undefined);
    mocked.listCategories.mockResolvedValue([{ ...REHEARSAL, id: "c0", name: "Other" }, REHEARSAL, RECORDING]);
    open();
    fireEvent.click(await row("Rehearsal"));
    press("Delete category");
    fireEvent.click(sheet().getByRole("radio", { name: "Recording" }));
    mocked.listEvents.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    press("Move events and delete");
    await screen.findByText("Deleted Rehearsal. 2 events moved to Recording.");
    expect(await row("Recording")).toHaveTextContent("2 events");
    expect(await row("Other")).toHaveTextContent("Not used yet");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("moves an event whose own category is unknown along with those of the one it shows as", async () => {
    mocked.deleteCategory.mockResolvedValue(undefined);
    mocked.listCategories.mockResolvedValue([REHEARSAL, { ...REHEARSAL, id: "c0", name: "Other" }, RECORDING]);
    mocked.listEvents.mockResolvedValue([anEvent({ categoryId: "gone" }), anEvent({ id: "e2" })]);
    open();
    fireEvent.click(await row("Rehearsal"));
    press("Delete category");
    fireEvent.click(sheet().getByRole("radio", { name: "Recording" }));
    mocked.listEvents.mockRejectedValue(new ApiError(0, "Can't reach the server."));
    press("Move events and delete");
    await screen.findByText("Deleted Rehearsal. 2 events moved to Recording.");
    expect(await row("Recording")).toHaveTextContent("2 events");
    expect(await row("Other")).toHaveTextContent("Not used yet");
  });

  it("deletes an unused one without asking where to", async () => {
    mocked.deleteCategory.mockResolvedValue(undefined);
    open();
    fireEvent.click(await row("Recording"));
    press("Delete category");
    press("Delete category");
    expect(await screen.findByText("Deleted Recording.")).toBeInTheDocument();
    expect(mocked.deleteCategory).toHaveBeenCalledWith("c2", undefined);
  });

  it("keeps the last one", async () => {
    mocked.listCategories.mockResolvedValue([RECORDING]);
    open();
    fireEvent.click(await row("Recording"));
    expect(sheet().queryByRole("button", { name: "Delete category" })).toBeNull();
    expect(sheet().getByText(/This is the only category/)).toBeInTheDocument();
  });

  it("can only be looked at without internet", async () => {
    setOnline(false);
    open();
    expect(await row("Rehearsal")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Add a category" })).toBeDisabled();
    expect(screen.getByText("No internet")).toBeInTheDocument();
  });

  it("can't change or delete one once the internet goes while its sheet is open", async () => {
    open();
    fireEvent.click(await row("Recording"));
    typeName("Studio");
    loseInternet();
    expect(sheet().getByRole("button", { name: "Save" })).toBeDisabled();
    expect(sheet().getByRole("button", { name: "Delete category" })).toBeDisabled();
    expect(sheet().getByText("Changes need internet.")).toBeInTheDocument();
    expect(sheet().getByLabelText("Name")).toHaveValue("Studio");
  });

  it("can't delete one once the internet goes while it asks", async () => {
    open();
    fireEvent.click(await row("Recording"));
    press("Delete category");
    loseInternet();
    expect(sheet().getByRole("button", { name: "Delete category" })).toBeDisabled();
    expect(sheet().getByText("Changes need internet.")).toBeInTheDocument();
  });
});
