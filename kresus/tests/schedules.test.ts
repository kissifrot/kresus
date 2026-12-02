// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

type Series = {
  accountId: string;
  label: string;
  category: string;
  nextDue: string;
  amount: number;
  kind: string;
  anchorDay: number;
  destinationAccountId?: string | null;
  note?: string | null;
};
type Schedule = Omit<Series, "anchorDay"> & {
  id: string;
  frequency: string;
  remainingCount?: number | null;
  endDate?: string | null;
  series: Series;
  futureOverrides?: (Omit<Series, "anchorDay"> & { originalDue: string })[];
};

const baseSeries = (date: string, day: number): Series => ({
  accountId: "account",
  label: "Yolo",
  category: "Divers",
  nextDue: date,
  amount: -100,
  kind: "debit",
  anchorDay: day,
});
const recurring = (date: string, day: number, frequency = "Annuelle"): Schedule => {
  const series = baseSeries(date, day);
  return { ...series, id: "schedule", frequency, series };
};

async function openCalendar(
  schedules: Schedule[],
  twoAccounts = false,
  onRecord?: (id: string) => void,
) {
  const categories = ["Divers", "Alimentation"].map((name) => ({
    id: name,
    name,
    parentId: null as string | null,
  }));
  // Convert fixture euros to the integer-cent API representation.
  schedules.forEach((item) => {
    item.amount = Math.round(item.amount * 100);
    item.series = { ...item.series, amount: Math.round(item.series.amount * 100) };
  });
  // Use the real calendar renderer with an isolated fake Tauri backend.
  const invoke = vi.fn(
    async (
      command: string,
      args?: { schedule?: Schedule; scope?: string; id?: string; originalDue?: string },
    ) => {
      if (command === "startup_database") return { path: null, warning: null };
      if (command === "list_accounts")
        return [
          {
            id: "account",
            name: "Compte",
            kind: "Compte courant",
            openingBalance: 0,
            currentBalance: 0,
            bank: "",
          },
          ...(twoAccounts
            ? [
                {
                  id: "saving",
                  name: "Épargne",
                  kind: "Épargne",
                  openingBalance: 0,
                  currentBalance: 0,
                  bank: "",
                },
              ]
            : []),
        ];
      if (command === "list_schedules") return schedules;
      if (command === "list_categories") return categories;
      if (command === "create_category") {
        categories.push((args as any).category);
        return;
      }
      if (command === "list_transactions") return [];
      if (command === "list_register")
        return {
          rows: [],
          totalCount: 0,
          filteredCount: 0,
          unreconciledCount: 0,
          income: 0,
          expenses: 0,
          creditCount: 0,
          debitCount: 0,
          page: 1,
          pageCount: 1,
        };
      if (command === "list_payees") return ["Marché <bio>", "EDF"];
      if (command === "create_schedule" && args?.schedule) {
        const item = args.schedule;
        schedules.push({
          ...item,
          series: {
            accountId: item.accountId,
            label: item.label,
            category: item.category,
            nextDue: item.nextDue,
            amount: item.amount,
            kind: item.kind,
            destinationAccountId: item.destinationAccountId,
            anchorDay: Number(item.nextDue.slice(-2)),
          },
        });
        return;
      }
      if (command === "record_schedule") {
        onRecord?.(args!.id!);
        return;
      }
      if (command === "delete_schedule") {
        const index = schedules.findIndex((schedule) => schedule.id === args?.id);
        if (index < 0) throw new Error("Échéance introuvable");
        schedules.splice(index, 1);
        return;
      }
      if (command === "update_future_occurrence" && args?.schedule && args.originalDue) {
        const series = schedules.find((item) => item.id === args.schedule!.id)!;
        series.futureOverrides = (series.futureOverrides ?? []).filter(
          (item) => item.originalDue !== args.originalDue,
        );
        series.futureOverrides.push({ ...args.schedule, originalDue: args.originalDue });
        return;
      }
      if (command === "update_schedule" && args?.schedule && args.scope === "occurrence") {
        schedules[0] = { ...args.schedule, series: schedules[0].series };
        return;
      }
      if (command === "update_schedule" && args?.schedule && args.scope === "series") {
        const updated = args.schedule;
        const original = schedules[0].series;
        const anchorDay =
          updated.nextDue === original.nextDue
            ? original.anchorDay
            : Number(updated.nextDue.slice(-2));
        schedules[0] = {
          ...updated,
          series: {
            accountId: updated.accountId,
            label: updated.label,
            category: updated.category,
            nextDue: updated.nextDue,
            amount: updated.amount,
            kind: updated.kind,
            destinationAccountId: updated.destinationAccountId,
            anchorDay,
          },
        };
        return;
      }
      throw new Error(`Unexpected command: ${command}`);
    },
  );
  vi.doMock("@tauri-apps/api/core", () => ({ invoke }));
  await import("../src/main");
  await vi.waitFor(() => expect(document.querySelector("#schedules-nav")).not.toBeNull());
  (document.querySelector("#schedules-nav") as HTMLButtonElement).click();
  return invoke;
}

function calendarEvents() {
  return [...document.querySelectorAll<HTMLElement>(".calendar-cell")].filter((cell) =>
    cell.querySelector(".calendar-event"),
  );
}

describe("schedule calendar", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date"] });
    document.body.innerHTML = '<div id="app"></div>';
    localStorage.clear();
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("@tauri-apps/api/core");
  });

  it("creates a category from an unfinished schedule and selects it", async () => {
    const invoke = await openCalendar([]);
    (document.querySelector("#new-schedule") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    (form.elements.namedItem("label") as HTMLInputElement).value = "Assurance";
    (form.elements.namedItem("amount") as HTMLInputElement).value = "15";
    (form.querySelector(".add-category") as HTMLButtonElement).click();
    const quick = document.querySelector<HTMLFormElement>("#quick-category-form")!;
    (quick.elements.namedItem("name") as HTMLInputElement).value = "Assurances";
    quick.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect((form.elements.namedItem("category") as HTMLSelectElement).value).toBe("Assurances"),
    );
    expect((form.elements.namedItem("label") as HTMLInputElement).value).toBe("Assurance");
    expect((form.elements.namedItem("amount") as HTMLInputElement).value).toBe("15");
    expect(invoke).toHaveBeenCalledWith("create_category", {
      category: expect.objectContaining({ name: "Assurances", parentId: null }),
    });
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "create_schedule",
        expect.objectContaining({ schedule: expect.objectContaining({ category: "Assurances" }) }),
      ),
    );
  });

  it("shows a yearly overview with leap-day projections, limits and month navigation", async () => {
    vi.setSystemTime(new Date(2028, 0, 1, 12));
    const item = recurring("2028-01-31", 31, "Mensuelle");
    item.remainingCount = 2;
    await openCalendar([item]);
    (document.querySelector("#schedule-year-view") as HTMLButtonElement).click();
    const rows = document.querySelectorAll(".annual-schedules tbody tr");
    expect(rows).toHaveLength(12);
    expect(rows[0]?.textContent).toContain("31 · Yolo");
    expect(rows[1]?.textContent).toContain("29 · Yolo (prévision)");
    expect(rows[2]?.textContent).not.toContain("Yolo");
    (document.querySelector('[data-annual-month="1"]') as HTMLButtonElement).click();
    expect(document.querySelector(".calendar-toolbar h2")?.textContent).toBe("février 2028");
    expect(calendarEvents()[0]?.textContent).toContain("29Yolo");
    (document.querySelector("#schedule-year-view") as HTMLButtonElement).click();
    (document.querySelector("#next-year") as HTMLButtonElement).click();
    expect(document.querySelector(".annual-toolbar h2")?.textContent).toBe("2029");
    expect(document.querySelector(".annual-schedules tbody")?.textContent).not.toContain("Yolo");
  });

  it("opens overdue occurrences from the annual view", async () => {
    vi.setSystemTime(new Date(2028, 0, 15, 12));
    await openCalendar([recurring("2028-01-10", 10, "Mensuelle")]);
    (document.querySelector("#schedule-year-view") as HTMLButtonElement).click();
    (document.querySelector("#show-overdue") as HTMLButtonElement).click();
    expect(document.querySelector(".annual-schedules")).toBeNull();
    expect(document.querySelector(".schedule-list-heading")?.textContent).toContain("en retard");
    expect(document.querySelector("[data-record-schedule]")).not.toBeNull();
  });

  it.each([
    { year: 2027, februaryDay: 28 },
    { year: 2028, februaryDay: 29 },
  ])("projects every two months through February $year", async ({ year, februaryDay }) => {
    vi.setSystemTime(new Date(year, 1, 1, 12));
    await openCalendar([recurring(`${year - 1}-12-31`, 31, "Bimestrielle")]);
    expect(calendarEvents()).toHaveLength(1);
    expect(calendarEvents()[0]?.textContent).toContain(String(februaryDay));
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents()).toHaveLength(0);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents()[0]?.textContent).toContain("30");
  });

  it("projects a two-month schedule to 19 January 2027", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    await openCalendar([recurring("2026-11-19", 19, "Bimestrielle")]);
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["19Yolo"]);
  });

  it.each([
    { frequency: "Mensuelle", months: 1, expectedDay: 28 },
    { frequency: "Bimestrielle", months: 2, expectedDay: 31 },
    { frequency: "Trimestrielle", months: 3, expectedDay: 30 },
    { frequency: "Semestrielle", months: 6, expectedDay: 31 },
    { frequency: "Annuelle", months: 12, expectedDay: 31 },
  ])("projects $frequency after $months month(s)", async ({ frequency, months, expectedDay }) => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    await openCalendar([recurring("2027-01-31", 31, frequency)]);
    for (let i = 0; i < months; i++) {
      (document.querySelector("#next-month") as HTMLButtonElement).click();
      if (i < months - 1) expect(calendarEvents()).toHaveLength(0);
    }
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual([`${expectedDay}Yolo`]);
  });

  it.each([
    { year: 2027, last: 28 },
    { year: 2028, last: 29 },
  ])("projects bimonthly on the 15th and month end in February $year", async ({ year, last }) => {
    vi.setSystemTime(new Date(year, 1, 1, 12));
    const item = recurring(`${year}-01-31`, 31, "Bimensuelle");
    await openCalendar([item]);
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["15Yolo", `${last}Yolo`]);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["15Yolo", "31Yolo"]);
  });

  it("honors bimonthly occurrence limits and future edits", async () => {
    vi.setSystemTime(new Date(2028, 1, 1, 12));
    const item = recurring("2028-02-15", 15, "Bimensuelle");
    item.remainingCount = 2;
    const invoke = await openCalendar([item]);
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["15Yolo", "29Yolo"]);
    document.querySelector<HTMLButtonElement>('[data-original-due="2028-02-29"]')!.click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    (form.elements.namedItem("nextDue") as HTMLInputElement).value = "2028-02-28";
    (form.elements.namedItem("label") as HTMLInputElement).value = "Exception";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_future_occurrence",
        expect.objectContaining({
          originalDue: "2028-02-29",
          schedule: expect.objectContaining({ nextDue: "2028-02-28", label: "Exception" }),
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["15Yolo", "28Exception"]),
    );
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents()).toHaveLength(0);
  });

  it("stops projections at the count and inclusive leap-day end date", async () => {
    vi.setSystemTime(new Date(2028, 0, 1, 12));
    const counted = recurring("2028-01-31", 31, "Mensuelle");
    counted.remainingCount = 2;
    const dated = recurring("2028-01-31", 31, "Mensuelle");
    dated.id = "dated";
    dated.endDate = "2028-02-29";
    await openCalendar([counted, dated]);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(document.querySelectorAll(".calendar-event")).toHaveLength(2);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(document.querySelectorAll(".calendar-event")).toHaveLength(0);
  });

  it("submits a count limit for a new series", async () => {
    vi.setSystemTime(new Date(2028, 0, 1, 12));
    const invoke = await openCalendar([]);
    (document.querySelector("#new-schedule") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
    field("label").value = "Mensualité";
    field("amount").value = "10,00";
    field("limitType").value = "count";
    field("limitType").dispatchEvent(new Event("change"));
    field("remainingCount").value = "3";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "create_schedule",
        expect.objectContaining({
          schedule: expect.objectContaining({ remainingCount: 3, endDate: null }),
        }),
      ),
    );
  });

  it("shows an imported schedule comment in the list and edit form", async () => {
    vi.setSystemTime(new Date(2026, 11, 1, 12));
    const item = recurring("2026-12-10", 10, "Mensuelle");
    item.note = "garantie santé <famille>";
    item.series.note = item.note;
    await openCalendar([item]);
    expect(document.querySelector(".schedule-row-copy")?.textContent).toContain(item.note);
    expect(document.querySelector(".schedule-row-copy famille")).toBeNull();
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    expect((form.elements.namedItem("note") as HTMLTextAreaElement).value).toBe(item.note);
  });

  it("edits a schedule comment and trims its outer whitespace", async () => {
    vi.setSystemTime(new Date(2028, 0, 1, 12));
    const item = recurring("2028-01-15", 15, "Mensuelle");
    const invoke = await openCalendar([item]);
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    (form.elements.namedItem("note") as HTMLTextAreaElement).value = "  Note familiale  ";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_schedule",
        expect.objectContaining({
          schedule: expect.objectContaining({ note: "Note familiale" }),
        }),
      ),
    );
  });

  it("limits the monthly and annual calendars to January 1970 or later", async () => {
    vi.setSystemTime(new Date(1970, 0, 15, 12));
    await openCalendar([]);
    expect(document.querySelector<HTMLButtonElement>("#previous-month")?.disabled).toBe(true);
    expect(document.querySelector<HTMLInputElement>('[name="nextDue"]')?.min).toBe("1970-01-01");
    expect(document.querySelector<HTMLInputElement>('[name="endDate"]')?.min).toBe("1970-01-01");
    document.querySelector<HTMLButtonElement>("#schedule-year-view")!.click();
    expect(document.querySelector<HTMLButtonElement>("#previous-year")?.disabled).toBe(true);
    document.querySelector<HTMLButtonElement>("#next-year")!.click();
    expect(document.querySelector<HTMLButtonElement>("#previous-year")?.disabled).toBe(false);
  });

  it("exposes the full calendar label in a native tooltip", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    const entry = recurring("2027-01-15", 15, "Mensuelle");
    entry.label = 'Abonnement <internet> "maison"';
    await openCalendar([entry]);
    const event = document.querySelector<HTMLElement>(".calendar-event")!;
    expect(event.title).toBe('Abonnement <internet> "maison"');
    expect(event.textContent).toBe(entry.label);
    expect(event.querySelector("internet")).toBeNull();
  });

  it("distinguishes an overdue occurrence from the next future projection", async () => {
    vi.setSystemTime(new Date(2026, 9, 29, 12));
    await openCalendar([recurring("2026-09-29", 29, "Annuelle")]);
    const summary = document.querySelector(".schedule-summary")!;
    expect(summary.textContent).toContain("29 sept. 2027");
    expect(summary.textContent).toContain("Prévision · Yolo");
    expect(summary.textContent).toContain("1 échéance en retard");
    (document.querySelector("#previous-month") as HTMLButtonElement).click();
    expect(document.querySelector(".schedule-list")?.textContent).toContain("Yolo");
    expect(document.querySelector("[data-record-schedule]")).not.toBeNull();
  });

  it("treats an occurrence due today as upcoming", async () => {
    vi.setSystemTime(new Date(2026, 9, 29, 12));
    await openCalendar([recurring("2026-10-29", 29, "Mensuelle")]);
    expect(document.querySelector(".schedule-summary")?.textContent).toContain("29 oct. 2026");
    expect(document.querySelector(".schedule-summary")?.textContent).not.toContain("en retard");
    expect(document.querySelector(".schedule-summary")?.textContent).not.toContain("Prévision ·");
  });

  it("sums schedule amounts in cents and submits exact cents", async () => {
    vi.setSystemTime(new Date(2026, 9, 1, 12));
    const first = recurring("2026-10-15", 15, "Mensuelle");
    first.amount = -0.1;
    first.series.amount = -0.1;
    const second = recurring("2026-10-16", 16, "Mensuelle");
    second.id = "second";
    second.amount = -0.2;
    second.series.amount = -0.2;
    const invoke = await openCalendar([first, second]);
    expect(document.querySelector(".schedule-summary")?.textContent).toContain("0,30");
    (document.querySelector('[data-edit-schedule="schedule"]') as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    expect((form.elements.namedItem("amount") as HTMLInputElement).value).toBe("0,10");
    (form.elements.namedItem("amount") as HTMLInputElement).value = "0.29";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_schedule",
        expect.objectContaining({ schedule: expect.objectContaining({ amount: -29 }) }),
      ),
    );
  });

  it("confirms deletion of an overdue series and retains the overdue view", async () => {
    vi.setSystemTime(new Date(2026, 9, 29, 12));
    const invoke = await openCalendar([recurring("2026-09-29", 29, "Mensuelle")]);
    (document.querySelector("#show-overdue") as HTMLButtonElement).click();
    (document.querySelector("[data-delete-schedule]") as HTMLButtonElement).click();
    expect(document.querySelector(".confirmation-message")?.textContent).toContain(
      "Les opérations déjà enregistrées seront conservées",
    );
    document
      .querySelector<HTMLDialogElement>(".confirmation-dialog")!
      .dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(invoke).not.toHaveBeenCalledWith("delete_schedule", expect.anything());
    (document.querySelector("[data-delete-schedule]") as HTMLButtonElement).click();
    (document.querySelector(".confirmation-accept") as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain(
        "Aucune échéance en retard",
      ),
    );
    expect(invoke).toHaveBeenCalledWith("delete_schedule", { id: "schedule" });
    expect(document.querySelector("#show-overdue")).toBeNull();
  });

  it("can delete a series from one of its projected occurrences", async () => {
    vi.setSystemTime(new Date(2026, 9, 1, 12));
    const invoke = await openCalendar([recurring("2026-10-15", 15, "Mensuelle")]);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(document.querySelector(".schedule-projected")).not.toBeNull();
    (document.querySelector("[data-delete-schedule]") as HTMLButtonElement).click();
    (document.querySelector(".confirmation-accept") as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain(
        "Aucune échéance pour ce mois",
      ),
    );
    expect(invoke).toHaveBeenCalledWith("delete_schedule", { id: "schedule" });
  });

  it("reports a failed deletion and leaves the series available", async () => {
    vi.setSystemTime(new Date(2026, 9, 1, 12));
    const invoke = await openCalendar([recurring("2026-10-15", 15, "Mensuelle")]);
    invoke.mockRejectedValueOnce(new Error("base indisponible"));
    const button = document.querySelector<HTMLButtonElement>("[data-delete-schedule]")!;
    button.click();
    (document.querySelector(".confirmation-accept") as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-message")?.textContent).toContain(
        "Suppression impossible",
      ),
    );
    expect(button.disabled).toBe(false);
    expect(document.querySelector(".schedule-row")?.textContent).toContain("Yolo");
  });

  it("opens overdue occurrences from the summary and keeps the list updated after recording", async () => {
    vi.setSystemTime(new Date(2026, 9, 29, 12));
    const older = { ...recurring("2025-09-29", 29, "Annuelle"), id: "older", label: "Ancienne" };
    const recent = { ...recurring("2026-09-29", 29, "Mensuelle"), id: "recent", label: "Récente" };
    const today = { ...recurring("2026-10-29", 29), id: "today", label: "Aujourd’hui" };
    const items = [recent, today, older];
    const invoke = await openCalendar(items, false, (id) => {
      const item = items.find((schedule) => schedule.id === id)!;
      // One recording can leave another occurrence of the same series overdue.
      item.nextDue = item.nextDue === "2025-09-29" ? "2026-09-29" : "2026-11-29";
    });
    (document.querySelector("#show-overdue") as HTMLButtonElement).click();
    let rows = [...document.querySelectorAll<HTMLElement>(".schedule-row")];
    expect(rows.map((row) => row.querySelector(".schedule-row-copy strong")?.textContent)).toEqual([
      "Ancienne",
      "Récente",
    ]);
    expect(rows[0].textContent).toContain("2025");
    (rows[0].querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    expect(
      (
        document
          .querySelector<HTMLFormElement>("#schedule-form")!
          .elements.namedItem("label") as HTMLInputElement
      ).value,
    ).toBe("Ancienne");
    (document.querySelector(".schedule-close.secondary-button") as HTMLButtonElement).click();
    (rows[0].querySelector("[data-record-schedule]") as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "record_schedule",
        expect.objectContaining({ id: "older" }),
      ),
    );
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).not.toContain("2025"),
    );
    expect(document.querySelectorAll(".schedule-row")).toHaveLength(2);
    (document.querySelector('[data-record-schedule="older"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(document.querySelectorAll(".schedule-row")).toHaveLength(1));
    (document.querySelector('[data-record-schedule="recent"]') as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain(
        "Aucune échéance en retard",
      ),
    );
    (document.querySelector("#back-to-month") as HTMLButtonElement).click();
    expect(document.querySelector(".schedule-list-heading h2")?.textContent).toBe(
      "Échéances du mois",
    );
  });

  it("suggests existing payees for new and edited schedules without replacing typed text", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    const invoke = await openCalendar([recurring("2027-01-15", 15, "Mensuelle")]);
    (document.querySelector("#new-schedule") as HTMLButtonElement).click();
    let form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    let input = form.elements.namedItem("label") as HTMLInputElement;
    expect(input.getAttribute("aria-controls")).toBe("schedule-payee-suggestions");
    input.focus();
    await vi.waitFor(() =>
      expect(
        [...form.querySelectorAll('#schedule-payee-suggestions [role="option"]')].map(
          (option) => option.textContent,
        ),
      ).toEqual(["Marché <bio>", "EDF"]),
    );
    expect(input.value).toBe("");
    (form.querySelector(".schedule-close.secondary-button") as HTMLButtonElement).click();
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    input = form.elements.namedItem("label") as HTMLInputElement;
    expect(input.value).toBe("Yolo");
    input.value = "";
    input.focus();
    input.dispatchEvent(new Event("input"));
    await vi.waitFor(() =>
      expect(form.querySelectorAll('#schedule-payee-suggestions [role="option"]')).toHaveLength(2),
    );
    input.value = "Nouveau destinataire";
    (form.elements.namedItem("amount") as HTMLInputElement).value = "25";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain(
        "Nouveau destinataire",
      ),
    );
    expect(invoke).toHaveBeenCalledWith(
      "update_schedule",
      expect.objectContaining({
        schedule: expect.objectContaining({ label: "Nouveau destinataire" }),
      }),
    );
    expect(invoke.mock.calls.filter(([command]) => command === "list_payees")).toHaveLength(2);
  });

  it("shows an annual 29 February schedule on 28 February in a common year and on 29 February in a leap year", async () => {
    vi.setSystemTime(new Date(2025, 1, 10, 12));
    await openCalendar([recurring("2024-02-29", 29)]);
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["28Yolo"]);
    for (let i = 0; i < 36; i++)
      (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(document.querySelector(".calendar-toolbar h2")?.textContent).toBe("février 2028");
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["29Yolo"]);
    expect(document.querySelector(".schedule-projected")?.textContent).toBe("Prévision");
    expect(document.querySelector("[data-record-schedule]")).toBeNull();
  });

  it("places a quarterly schedule in the correct months across a year boundary", async () => {
    vi.setSystemTime(new Date(2027, 0, 10, 12));
    await openCalendar([recurring("2026-11-30", 30, "Trimestrielle")]);
    expect(calendarEvents()).toHaveLength(0);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["28Yolo"]);
    for (let i = 0; i < 3; i++)
      (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["30Yolo"]);
  });

  it("shows a one-time exception on its changed date while future projections use the series values", async () => {
    vi.setSystemTime(new Date(2027, 1, 1, 12));
    const series = baseSeries("2027-01-31", 31);
    const changed: Schedule = {
      id: "schedule",
      frequency: "Mensuelle",
      series,
      accountId: "account",
      label: "Exception",
      category: "Divers",
      nextDue: "2027-02-02",
      amount: -25,
      kind: "debit",
    };
    await openCalendar([changed]);
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["2Exception", "28Yolo"]);
    expect(document.querySelector(".schedule-list")?.textContent).toContain("25,00");
    expect(document.querySelectorAll("[data-record-schedule]")).toHaveLength(1);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["31Yolo"]);
    expect(document.querySelector(".schedule-list")?.textContent).toContain("100,00");
    expect(document.querySelector(".schedule-list")?.textContent).not.toContain("Exception");
  });

  it.each(["calendar", "annual"])(
    "edits a future occurrence from the %s view and moves it across months",
    async (view) => {
      vi.setSystemTime(new Date(2028, 0, 1, 12));
      const invoke = await openCalendar([recurring("2028-01-31", 31, "Mensuelle")]);
      if (view === "annual") {
        (document.querySelector("#schedule-year-view") as HTMLButtonElement).click();
      } else {
        (document.querySelector("#next-month") as HTMLButtonElement).click();
      }
      (
        document.querySelector(
          '[data-edit-future][data-original-due="2028-02-29"]',
        ) as HTMLButtonElement
      ).click();
      const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
      expect(form.querySelector<HTMLElement>(".schedule-scope")!.hidden).toBe(true);
      (form.elements.namedItem("nextDue") as HTMLInputElement).value = "2028-03-02";
      (form.elements.namedItem("label") as HTMLInputElement).value = "Exception";
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await vi.waitFor(() =>
        expect(invoke).toHaveBeenCalledWith(
          "update_future_occurrence",
          expect.objectContaining({
            originalDue: "2028-02-29",
            schedule: expect.objectContaining({ nextDue: "2028-03-02", label: "Exception" }),
          }),
        ),
      );
      await vi.waitFor(() =>
        expect(document.querySelector("#schedule-dialog")!.hasAttribute("open")).toBe(false),
      );
      if (view === "annual") {
        const rows = document.querySelectorAll(".annual-schedules tbody tr");
        expect(rows[1]!.textContent).not.toContain("Yolo");
        expect(rows[2]!.textContent).toContain("02 · Exception");
        expect(rows[2]!.textContent).toContain("31 · Yolo");
      } else {
        expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["2Exception", "31Yolo"]);
        (document.querySelector("#previous-month") as HTMLButtonElement).click();
        expect(calendarEvents()).toHaveLength(0);
      }
    },
  );

  it("accepts an occurrence reference independently of the payment method", async () => {
    vi.setSystemTime(new Date(2028, 0, 1, 12));
    const invoke = await openCalendar([recurring("2028-01-31", 31, "Mensuelle")]);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    (document.querySelector("[data-edit-future]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    const reference = form.elements.namedItem("reference") as HTMLInputElement;
    expect(reference.disabled).toBe(false);
    expect(reference.maxLength).toBe(50);
    reference.value = "REF-123";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_future_occurrence",
        expect.objectContaining({
          schedule: expect.objectContaining({ cheque: "REF-123" }),
        }),
      ),
    );
    await vi.waitFor(() =>
      expect(document.querySelector("#schedule-dialog")!.hasAttribute("open")).toBe(false),
    );
    expect(document.querySelector(".schedule-row-copy")?.textContent).toContain("Réf. REF-123");
    (document.querySelector("[data-edit-future]") as HTMLButtonElement).click();
    expect(document.querySelector<HTMLInputElement>('[name="reference"]')!.value).toBe("REF-123");
  });

  it("saves an occurrence edit and displays its updated date and amount", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    const invoke = await openCalendar([recurring("2027-01-15", 15, "Mensuelle")]);
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    (form.elements.namedItem("nextDue") as HTMLInputElement).value = "2027-01-20";
    (form.elements.namedItem("amount") as HTMLInputElement).value = "25";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain("25,00"),
    );
    expect(invoke).toHaveBeenCalledWith(
      "update_schedule",
      expect.objectContaining({
        scope: "occurrence",
        schedule: expect.objectContaining({ nextDue: "2027-01-20", amount: -2500 }),
      }),
    );
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["20Yolo"]);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["15Yolo"]);
    expect(document.querySelector(".schedule-list")?.textContent).toContain("100,00");
  });

  it("updates the current occurrence and following projections when the series scope is selected", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    const invoke = await openCalendar([recurring("2027-01-15", 15, "Mensuelle")]);
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    const scope = form.elements.namedItem("scope") as HTMLSelectElement;
    const frequency = form.elements.namedItem("frequency") as HTMLSelectElement;
    expect(scope.value).toBe("occurrence");
    expect(frequency.disabled).toBe(true);
    scope.value = "series";
    scope.dispatchEvent(new Event("change", { bubbles: true }));
    expect(frequency.disabled).toBe(false);
    frequency.value = "Trimestrielle";
    (form.elements.namedItem("nextDue") as HTMLInputElement).value = "2027-01-20";
    (form.elements.namedItem("label") as HTMLInputElement).value = "Nouveau loyer";
    (form.elements.namedItem("amount") as HTMLInputElement).value = "125";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain("125,00"),
    );
    expect(invoke).toHaveBeenCalledWith(
      "update_schedule",
      expect.objectContaining({
        scope: "series",
        schedule: expect.objectContaining({
          nextDue: "2027-01-20",
          frequency: "Trimestrielle",
          label: "Nouveau loyer",
          amount: -12500,
        }),
      }),
    );
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["20Nouveau loyer"]);
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents()).toHaveLength(0);
    for (let i = 0; i < 2; i++)
      (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["20Nouveau loyer"]);
    expect(document.querySelector(".schedule-list")?.textContent).toContain("125,00");
    expect(document.querySelector(".schedule-projected")?.textContent).toBe("Prévision");
  });

  it("cancels a series edit without saving changes", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 12));
    const invoke = await openCalendar([recurring("2027-01-15", 15, "Mensuelle")]);
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    const scope = form.elements.namedItem("scope") as HTMLSelectElement;
    scope.value = "series";
    scope.dispatchEvent(new Event("change", { bubbles: true }));
    (form.elements.namedItem("amount") as HTMLInputElement).value = "250";
    (form.querySelector(".schedule-close.secondary-button") as HTMLButtonElement).click();
    expect(invoke).not.toHaveBeenCalledWith("update_schedule", expect.anything());
    expect(calendarEvents().map((cell) => cell.textContent)).toEqual(["15Yolo"]);
    expect(document.querySelector(".schedule-list")?.textContent).toContain("100,00");
  });

  it("creates and records a recurring transfer with distinct accounts", async () => {
    vi.setSystemTime(new Date(2028, 0, 15, 12));
    const invoke = await openCalendar([], true);
    (document.querySelector("#new-schedule") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    const kind = form.elements.namedItem("kind") as HTMLSelectElement;
    kind.value = "transfer";
    kind.dispatchEvent(new Event("change", { bubbles: true }));
    const destination = form.elements.namedItem("destinationAccountId") as HTMLSelectElement;
    expect(destination.disabled).toBe(false);
    expect(destination.value).toBe("saving");
    (form.elements.namedItem("label") as HTMLInputElement).value = "Épargne mensuelle";
    (form.elements.namedItem("amount") as HTMLInputElement).value = "50";
    (form.elements.namedItem("nextDue") as HTMLInputElement).value = "2028-01-31";
    destination.value = "account";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(form.querySelector("[role=alert]")?.textContent).toContain("deux comptes différents");
    destination.value = "saving";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain("Épargne mensuelle"),
    );
    expect(invoke).toHaveBeenCalledWith(
      "create_schedule",
      expect.objectContaining({
        schedule: expect.objectContaining({
          kind: "transfer",
          accountId: "account",
          destinationAccountId: "saving",
          amount: -5000,
        }),
      }),
    );
    expect(document.querySelector(".schedule-list")?.textContent).toContain("Compte → Épargne");
    (document.querySelector("[data-record-schedule]") as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "record_schedule",
        expect.objectContaining({ id: expect.any(String) }),
      ),
    );
  });

  it("edits one transfer occurrence while retaining the destination of the series", async () => {
    vi.setSystemTime(new Date(2028, 0, 15, 12));
    const series = {
      ...baseSeries("2028-01-31", 31),
      kind: "transfer",
      destinationAccountId: "saving",
    };
    const item: Schedule = { ...series, id: "scheduled-transfer", frequency: "Mensuelle", series };
    const invoke = await openCalendar([item], true);
    (document.querySelector("[data-edit-schedule]") as HTMLButtonElement).click();
    const form = document.querySelector<HTMLFormElement>("#schedule-form")!;
    expect((form.elements.namedItem("kind") as HTMLSelectElement).value).toBe("transfer");
    expect((form.elements.namedItem("destinationAccountId") as HTMLSelectElement).value).toBe(
      "saving",
    );
    (form.elements.namedItem("amount") as HTMLInputElement).value = "20";
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(document.querySelector(".schedule-list")?.textContent).toContain("20,00"),
    );
    expect(invoke).toHaveBeenCalledWith(
      "update_schedule",
      expect.objectContaining({
        scope: "occurrence",
        schedule: expect.objectContaining({
          kind: "transfer",
          destinationAccountId: "saving",
          amount: -2000,
        }),
      }),
    );
    (document.querySelector("#next-month") as HTMLButtonElement).click();
    expect(document.querySelector(".schedule-list")?.textContent).toContain("100,00");
    expect(document.querySelector(".schedule-list")?.textContent).toContain("Compte → Épargne");
  });
});
