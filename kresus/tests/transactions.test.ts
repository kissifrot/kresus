// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openRegister, field, submit, click } from "./register-fixtures";

describe("transaction register", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(window, "confirm").mockReturnValue(true);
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
    vi.restoreAllMocks();
    vi.doUnmock("@tauri-apps/api/core");
  });

  it("ventilates an operation on creation and reopens its detail from the single pointed row", async () => {
    const invoke = await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Ticket ventilé";
    field(form, "amount").value = "100";
    click("#transaction-form .toggle-splits");
    const parts = form.querySelectorAll(".split-row");
    parts[0]!.querySelector<HTMLSelectElement>("select")!.value = "Alimentation";
    parts[1]!.querySelector<HTMLSelectElement>("select")!.value = "Divers";
    parts[0]!.querySelector<HTMLInputElement>(".split-amount")!.value = "80";
    const second = parts[1]!.querySelector<HTMLInputElement>(".split-amount")!;
    second.value = "19,99";
    second.dispatchEvent(new Event("input", { bubbles: true }));
    expect(form.querySelector(".split-balance")?.textContent).toContain("0,01");
    submit(form);
    expect(form.querySelector(".transaction-error")?.textContent).toContain("somme");
    expect(invoke.mock.calls.some(([command]) => command === "create_transaction")).toBe(false);
    second.value = "20";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Ticket ventilé"),
    );
    const row = Array.from(
      document.querySelectorAll<HTMLTableRowElement>("tr[data-transaction]"),
    ).find((item) => item.textContent?.includes("Ticket ventilé"))!;
    expect(row.querySelectorAll("[data-reconcile]")).toHaveLength(1);
    expect(row.textContent).toContain("Ventilée");
    click(`[data-reconcile="${row.dataset.transaction}"]`);
    await vi.waitFor(() =>
      expect(
        document
          .querySelector(`[data-reconcile="${row.dataset.transaction}"]`)
          ?.getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    click(`[data-transaction="${row.dataset.transaction}"]`);
    const edit = document.querySelector(".transaction-editor")!;
    expect(
      Array.from(edit.querySelectorAll<HTMLInputElement>(".split-amount"), (part) => part.value),
    ).toEqual(["80,00", "20,00"]);
  });

  it("creates and selects a subcategory without losing the operation being entered", async () => {
    const invoke = await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Courses en cours";
    field(form, "amount").value = "25,00";
    click("#transaction-form .add-category");
    const categoryForm = document.querySelector<HTMLFormElement>("#quick-category-form")!;
    field(categoryForm, "name").value = "  Épicerie  ";
    field(categoryForm, "parent").value = "Alimentation";
    submit(categoryForm);
    await vi.waitFor(() => expect(field(form, "category").value).toBe("Alimentation · Épicerie"));
    expect(field(form, "label").value).toBe("Courses en cours");
    expect(field(form, "amount").value).toBe("25,00");
    expect(invoke).toHaveBeenCalledWith("create_category", {
      category: expect.objectContaining({ name: "Épicerie", parentId: "Alimentation" }),
    });
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "create_transaction",
        expect.objectContaining({
          transaction: expect.objectContaining({ category: "Alimentation · Épicerie" }),
        }),
      ),
    );
  });

  it("keeps the category form open after a duplicate error and allows cancellation", async () => {
    await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Saisie conservée";
    click("#transaction-form .add-category");
    const categoryForm = document.querySelector<HTMLFormElement>("#quick-category-form")!;
    field(categoryForm, "name").value = "Divers";
    submit(categoryForm);
    await vi.waitFor(() =>
      expect(categoryForm.querySelector(".editor-error")?.textContent).toContain("existe déjà"),
    );
    click(".quick-category-cancel");
    expect(document.querySelector("#quick-category-form")).toBeNull();
    expect(field(form, "label").value).toBe("Saisie conservée");
  });

  it("creates and saves a category while editing an existing operation", async () => {
    const invoke = await openRegister();
    click('tr[data-transaction="debit"]');
    const form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "note").value = "Saisie conservée";
    click(".transaction-editor .add-category");
    const categoryForm = document.querySelector<HTMLFormElement>("#quick-category-form")!;
    field(categoryForm, "name").value = "Entretien";
    submit(categoryForm);
    await vi.waitFor(() => expect(field(form, "category").value).toBe("Entretien"));
    expect(field(form, "note").value).toBe("Saisie conservée");
    expect(document.querySelector<HTMLElement>(".summary-grid")!.hidden).toBe(true);
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("update_transaction", {
        transaction: expect.objectContaining({
          id: "debit",
          category: "Entretien",
          note: "Saisie conservée",
        }),
      }),
    );
  });

  it("keeps an imported long payee when editing another field", async () => {
    const label = "é".repeat(201);
    const invoke = await openRegister({
      transactions: [
        {
          id: "long",
          accountId: "one",
          date: "2027-01-01",
          label,
          category: "Divers",
          amount: -100,
        },
      ],
    });
    expect(
      document.querySelector<HTMLInputElement>('#transaction-form input[name="label"]')!.maxLength,
    ).toBe(200);
    click('tr[data-transaction="long"]');
    const form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(field(form, "label").value).toBe(label);
    expect(field(form, "label").maxLength).toBe(200);
    field(form, "note").value = "Complément";
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_transaction",
        expect.objectContaining({
          transaction: expect.objectContaining({ label, note: "Complément" }),
        }),
      ),
    );
  });

  it("opens an operation with Enter and restores row focus after cancel and save", async () => {
    const invoke = await openRegister();
    let row = document.querySelector<HTMLTableRowElement>('tr[data-transaction="debit"]')!;
    expect(row.tabIndex).toBe(0);
    row.focus();
    row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    let form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(document.activeElement).toBe(field(form, "label"));
    click(".cancel-editor");
    expect(document.activeElement).toBe(row);
    expect(document.querySelector(".transaction-editor")).toBeNull();
    row.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "label").value = "Courses modifiées";
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_transaction",
        expect.objectContaining({
          transaction: expect.objectContaining({ id: "debit", label: "Courses modifiées" }),
        }),
      ),
    );
    await vi.waitFor(() => expect(document.querySelector(".transaction-editor")).toBeNull());
    row = document.querySelector<HTMLTableRowElement>('tr[data-transaction="debit"]')!;
    expect(document.activeElement).toBe(row);
    row
      .querySelector<HTMLButtonElement>("[data-reconcile]")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(document.querySelector(".transaction-editor")).toBeNull();
  });

  it("edits a Money reference through the combined field", async () => {
    const invoke = await openRegister({
      transactions: [
        {
          id: "ref",
          accountId: "one",
          date: "2027-01-01",
          label: "Libellé",
          category: "Divers",
          amount: -10,
          note: "Commentaire",
          reference: "0      200001",
        },
      ],
    });
    expect(document.querySelector(".cheque-cell")?.textContent).toBe("200001");
    expect(document.querySelector("thead")?.textContent).toContain("RÉF. / N° CHÈQUE");
    const search = document.querySelector<HTMLInputElement>("#transaction-search")!;
    search.value = "200001";
    submit(document.querySelector<HTMLFormElement>("#transaction-search-form")!);
    await vi.waitFor(() =>
      expect(document.querySelector('tr[data-transaction="ref"]')).not.toBeNull(),
    );
    click('tr[data-transaction="ref"]');
    const form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(field(form, "reference").value).toBe("200001");
    expect(field(form, "reference").maxLength).toBe(50);
    expect(form.querySelector('[name="cheque"]')).toBeNull();
    field(form, "reference").value = "  REF-42  ";
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_transaction",
        expect.objectContaining({
          transaction: expect.objectContaining({
            reference: "REF-42",
            cheque: null,
            note: "Commentaire",
          }),
        }),
      ),
    );
  });

  it("edits a cheque number as a single reference", async () => {
    const invoke = await openRegister({
      transactions: [
        {
          id: "cheque",
          accountId: "one",
          date: "2027-01-01",
          label: "Exemple",
          category: "Divers",
          amount: -10,
          cheque: "0012345",
        },
      ],
    });
    click('tr[data-transaction="cheque"]');
    const form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(field(form, "reference").value).toBe("0012345");
    field(form, "reference").value = "123456";
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "update_transaction",
        expect.objectContaining({
          transaction: expect.objectContaining({ reference: "123456", cheque: null }),
        }),
      ),
    );
  });

  it("formats padded Money references without changing other references", async () => {
    const common = {
      accountId: "one",
      date: "2027-01-01",
      label: "Exemple",
      category: "Divers",
      amount: -10,
    };
    await openRegister({
      transactions: [
        { ...common, id: "money", reference: "0     1757043" },
        { ...common, id: "custom", reference: "0 123" },
        { ...common, id: "cheque", cheque: "0012345" },
        { ...common, id: "same", reference: "0     0012345", cheque: "0012345" },
        { ...common, id: "html", reference: "<ref>" },
      ],
    });
    const cell = (id: string) =>
      document.querySelector(`tr[data-transaction="${id}"] .cheque-cell`)!;
    expect(cell("money").textContent).toBe("1757043");
    expect(cell("custom").textContent).toBe("0 123");
    expect(cell("cheque").textContent).toBe("0012345");
    expect(cell("same").textContent).toBe("0012345");
    expect(cell("html").textContent).toBe("<ref>");
    expect(cell("html").querySelector("ref")).toBeNull();
  });

  it("shows padded Money references on both sides of an imported transfer", async () => {
    await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 200, bank: "" },
      ],
      transactions: [
        {
          id: "d",
          accountId: "one",
          date: "2027-01-15",
          label: "Virement vers Épargne",
          category: "Divers",
          amount: -10,
          transferId: "transfer",
          reference: "0   100000001",
        },
        {
          id: "c",
          accountId: "two",
          date: "2027-01-15",
          label: "Virement depuis Principal",
          category: "Divers",
          amount: 10,
          transferId: "transfer",
          reference: "0     2000012",
        },
      ],
    });
    expect(document.querySelector(".cheque-cell")?.textContent).toBe("100000001");
    click('tr[data-transaction="d"]');
    await vi.waitFor(() => expect(document.querySelector(".transfer-editor")).not.toBeNull());
    const form = document.querySelector<HTMLFormElement>(".transfer-editor")!;
    expect(field(form, "debitReference").value).toBe("100000001");
    expect(field(form, "creditReference").value).toBe("2000012");
    click(".transfer-editor .cancel-editor");
    click('[data-account="two"]');
    await vi.waitFor(() =>
      expect(document.querySelector(".cheque-cell")?.textContent).toBe("2000012"),
    );
  });

  it("requires confirmation before deleting an ordinary operation", async () => {
    const invoke = await openRegister();
    const button = document.querySelector<HTMLButtonElement>('[data-delete="debit"]')!;
    expect(button.textContent).toBe("Supprimer");
    button.click();
    expect(document.querySelector<HTMLDialogElement>("#delete-transaction-dialog")!.open).toBe(
      true,
    );
    expect(document.querySelector(".delete-confirmation-message")?.textContent).toBe(
      "Supprimer l’opération « Courses » ?",
    );
    expect(invoke).not.toHaveBeenCalledWith("delete_transaction", expect.anything());
    expect(document.querySelector('tr[data-transaction="debit"]')).not.toBeNull();
    click(".delete-cancel");
    expect(document.querySelector<HTMLDialogElement>("#delete-transaction-dialog")!.open).toBe(
      false,
    );
    button.click();
    click(".delete-confirm");
    await vi.waitFor(() =>
      expect(document.querySelector('tr[data-transaction="debit"]')).toBeNull(),
    );
    expect(invoke).toHaveBeenCalledWith("delete_transaction", { id: "debit" });
  });

  it("searches the whole account history, combines filters and clears the search", async () => {
    const entries = Array.from({ length: 120 }, (_, i) => ({
      id: `item-${String(i).padStart(3, "0")}`,
      accountId: "one",
      date: "2027-01-01",
      label: i === 0 ? "Électricité" : `Opération ${i}`,
      category: "Divers",
      amount: -1,
      reconciled: false,
    }));
    const invoke = await openRegister({ transactions: entries });
    click("#next-page");
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLInputElement>("#page-input")?.value).toBe("2"),
    );
    document.querySelector<HTMLInputElement>("#transaction-search")!.value = "ÉLECTRICITÉ";
    submit(document.querySelector<HTMLFormElement>("#transaction-search-form")!);
    await vi.waitFor(() =>
      expect(document.querySelectorAll("tr[data-transaction]")).toHaveLength(1),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Électricité");
    expect(document.querySelector<HTMLInputElement>("#page-input")?.value).toBe("1");
    expect(invoke).toHaveBeenCalledWith(
      "list_register",
      expect.objectContaining({ search: "ÉLECTRICITÉ", page: 1 }),
    );
    const filter = document.querySelector<HTMLSelectElement>("#transaction-filter")!;
    filter.value = "credit";
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Aucune opération"),
    );
    document.querySelector<HTMLInputElement>("#transaction-search")!.value = "";
    submit(document.querySelector<HTMLFormElement>("#transaction-search-form")!);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenLastCalledWith(
        "list_register",
        expect.objectContaining({ search: "", filter: "credit" }),
      ),
    );
  });

  it("combines filters across accounts and opens the matching row on its register page", async () => {
    const accounts = [
      { id: "one", name: "Compte principal", kind: "Compte courant", openingBalance: 0, bank: "" },
      { id: "two", name: "Compte secondaire", kind: "Épargne", openingBalance: 0, bank: "" },
    ];
    const matching = {
      date: "2027-01-10",
      label: "Électricité",
      category: "Divers",
      reconciled: false,
    };
    const invoke = await openRegister({
      accounts,
      transactions: [
        { ...matching, id: "first", accountId: "one", amount: 20 },
        { ...matching, id: "target", accountId: "two", amount: -20 },
        { ...matching, id: "outside", accountId: "one", amount: -20, date: "2027-02-01" },
        { ...matching, id: "different", accountId: "one", amount: -30 },
        ...Array.from({ length: 100 }, (_, index) => ({
          ...matching,
          id: `filler-${index}`,
          accountId: "two",
          label: "Autre",
          amount: -20,
        })),
      ],
    });

    click("#amount-filter");
    const amountForm = document.querySelector<HTMLFormElement>("#amount-filter-form")!;
    field(amountForm, "exact").value = "20";
    submit(amountForm);
    await vi.waitFor(() =>
      expect(document.querySelector("#amount-filter-quick-clear")).not.toBeNull(),
    );

    document.querySelector<HTMLInputElement>("#transaction-search")!.value = "électricité";
    const scope = document.querySelector<HTMLSelectElement>("#transaction-search-scope")!;
    scope.value = "all";
    scope.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelectorAll("[data-search-result]")).toHaveLength(3),
    );

    click("#period-filter");
    const periodForm = document.querySelector<HTMLFormElement>("#period-filter-form")!;
    field(periodForm, "end").value = "2027-01-10";
    submit(periodForm);
    await vi.waitFor(() =>
      expect(document.querySelectorAll("[data-search-result]")).toHaveLength(2),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Compte principal");
    expect(document.querySelector("tbody")?.textContent).toContain("Compte secondaire");
    expect(invoke).toHaveBeenCalledWith("search_operations", {
      page: 1,
      search: "électricité",
      amountRange: { min: 2000, max: 2000 },
      dateRange: { start: null, end: "2027-01-10" },
    });

    click('[data-search-result="target"]');
    await vi.waitFor(() =>
      expect(document.activeElement).toMatchObject({ dataset: { transaction: "target" } }),
    );
    expect(document.querySelector<HTMLInputElement>("#page-input")?.value).toBe("2");
    expect(document.querySelector("h1")?.textContent).toBe("Compte secondaire");
    expect(document.querySelector("#amount-filter-quick-clear")).toBeNull();
    expect(document.querySelector("#period-filter-quick-clear")).toBeNull();
  });

  it("displays the active amount and clears it directly from the register", async () => {
    const invoke = await openRegister();
    click("#amount-filter");
    const dialog = document.querySelector<HTMLDialogElement>("#amount-filter-dialog")!;
    const form = dialog.querySelector("form")!;
    const input = (name: string) => form.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(input("exact"));
    input("exact").value = "20,00";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("#amount-filter")?.textContent).toMatch(/Montant · 20,00\s€/),
    );
    expect(invoke).toHaveBeenCalledWith(
      "list_register",
      expect.objectContaining({ amountRange: { min: 2000, max: 2000 }, page: 1 }),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Courses");
    expect(document.querySelector("tbody")?.textContent).not.toContain("Salaire");

    click("#amount-filter");
    const editedForm = document.querySelector<HTMLFormElement>("#amount-filter-form")!;
    const mode = editedForm.querySelector<HTMLSelectElement>('[name="mode"]')!;
    const min = editedForm.querySelector<HTMLInputElement>('[name="min"]')!;
    const max = editedForm.querySelector<HTMLInputElement>('[name="max"]')!;
    expect(editedForm.querySelector<HTMLInputElement>('[name="exact"]')?.value).toBe("20,00");
    mode.value = "range";
    mode.dispatchEvent(new Event("change", { bubbles: true }));
    expect(min.closest(".form-row")?.hasAttribute("hidden")).toBe(false);
    min.value = "30";
    submit(editedForm);
    expect(editedForm.querySelector(".editor-error")?.textContent).toContain("minimum");
    expect(editedForm.closest("dialog")?.open).toBe(true);
    max.value = "";
    submit(editedForm);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Salaire"),
    );
    expect(document.querySelector("tbody")?.textContent).not.toContain("Courses");

    expect(document.querySelector("#amount-filter")?.textContent).toMatch(/Au moins 30,00\s€/);
    document.querySelector<HTMLButtonElement>("#amount-filter-quick-clear")!.focus();
    click("#amount-filter-quick-clear");
    await vi.waitFor(() =>
      expect(document.querySelectorAll("tr[data-transaction]")).toHaveLength(2),
    );
    expect(document.querySelector("#amount-filter")?.textContent).toBe("Montant");
    expect(document.querySelector("#amount-filter-quick-clear")).toBeNull();
    expect(document.querySelector<HTMLDialogElement>("#amount-filter-dialog")?.open).toBe(false);
    expect(document.activeElement?.id).toBe("amount-filter");
  });

  it("validates optional period dates and clears the period without opening the dialog", async () => {
    const invoke = await openRegister();
    click("#period-filter");
    const form = document.querySelector<HTMLFormElement>("#period-filter-form")!;
    const start = form.querySelector<HTMLInputElement>('[name="start"]')!;
    const end = form.querySelector<HTMLInputElement>('[name="end"]')!;
    expect(document.activeElement).toBe(start);
    start.value = "2027-01-02";
    end.value = "2027-01-01";
    submit(form);
    expect(form.closest("dialog")?.open).toBe(true);
    expect(form.querySelector(".editor-error")?.textContent).toContain("date de début");
    start.value = "";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("#period-filter")?.textContent).toBe(
        "Période · Jusqu’au 01/01/2027",
      ),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Courses");
    expect(document.querySelector("tbody")?.textContent).not.toContain("Salaire");
    expect(invoke).toHaveBeenLastCalledWith(
      "list_register",
      expect.objectContaining({ dateRange: { start: null, end: "2027-01-01" }, page: 1 }),
    );
    click("#period-filter");
    expect(
      document.querySelector<HTMLInputElement>('#period-filter-form [name="end"]')?.value,
    ).toBe("2027-01-01");
    click("#period-filter-dialog .dialog-close");
    click("#period-filter-quick-clear");
    await vi.waitFor(() => expect(document.querySelector("#period-filter-quick-clear")).toBeNull());
    expect(document.querySelector("#period-filter")?.textContent).toBe("Période");
    expect(document.querySelector("tbody")?.textContent).toContain("Salaire");
  });

  it("fills editable calendar periods, including January and leap-year February", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2028, 0, 15, 12));
    const invoke = await openRegister();
    click("#period-filter");
    const form = document.querySelector<HTMLFormElement>("#period-filter-form")!;
    const start = field(form, "start");
    const end = field(form, "end");
    expect(start.min).toBe("1970-01-01");
    expect(end.min).toBe("1970-01-01");
    const dates = () => [start.value, end.value];
    const registerLoads = invoke.mock.calls.filter(
      ([command]) => command === "list_register",
    ).length;

    click('[data-period-shortcut="this-month"]');
    expect(dates()).toEqual(["2028-01-01", "2028-01-31"]);
    click('[data-period-shortcut="last-month"]');
    expect(dates()).toEqual(["2027-12-01", "2027-12-31"]);
    click('[data-period-shortcut="this-year"]');
    expect(dates()).toEqual(["2028-01-01", "2028-12-31"]);

    vi.setSystemTime(new Date(2028, 2, 1, 12));
    click('[data-period-shortcut="last-month"]');
    expect(dates()).toEqual(["2028-02-01", "2028-02-29"]);
    expect(form.closest("dialog")?.open).toBe(true);
    expect(invoke.mock.calls.filter(([command]) => command === "list_register")).toHaveLength(
      registerLoads,
    );

    end.value = "2028-02-15";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("#period-filter")?.textContent).toBe(
        "Période · 01/02/2028 au 15/02/2028",
      ),
    );
    expect(invoke).toHaveBeenLastCalledWith(
      "list_register",
      expect.objectContaining({ dateRange: { start: "2028-02-01", end: "2028-02-15" } }),
    );
  });

  it("shows the year for historical operations with the same day and month", async () => {
    await openRegister({
      transactions: [
        {
          id: "old",
          accountId: "one",
          date: "2016-10-29",
          label: "Ancienne",
          category: "Divers",
          amount: -1,
          reconciled: false,
        },
        {
          id: "recent",
          accountId: "one",
          date: "2026-10-29",
          label: "Récente",
          category: "Divers",
          amount: -1,
          reconciled: false,
        },
      ],
    });
    expect(document.querySelector('tr[data-transaction="old"] .date-cell')?.textContent).toContain(
      "2016",
    );
    expect(
      document.querySelector('tr[data-transaction="recent"] .date-cell')?.textContent,
    ).toContain("2026");
  });

  it("distinguishes negative balances from zero and updates after an operation", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 2, 1, 12));
    await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 0, bank: "" },
      ],
      transactions: [],
    });
    expect(document.querySelector(".balance-card")?.classList.contains("negative-balance")).toBe(
      false,
    );
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Paiement";
    field(form, "date").value = "2027-01-01";
    field(form, "amount").value = "0.01";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector(".balance-card")?.classList.contains("negative-balance")).toBe(
        true,
      ),
    );
    expect(document.querySelector(".balance-card strong")?.textContent).toContain("0,01");
    click("[data-delete]");
    click(".delete-confirm");
    await vi.waitFor(() =>
      expect(document.querySelector(".balance-card")?.classList.contains("negative-balance")).toBe(
        false,
      ),
    );
  });

  it("filters unreconciled operations from the summary and returns to the first page", async () => {
    const entries = Array.from({ length: 150 }, (_, i) => ({
      id: `item-${String(i).padStart(3, "0")}`,
      accountId: "one",
      date: "2027-01-01",
      label: `Opération ${i}`,
      category: "Divers",
      amount: -1,
      reconciled: i % 2 === 0,
    }));
    const invoke = await openRegister({ transactions: entries });
    click("#next-page");
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLInputElement>("#page-input")?.value).toBe("2"),
    );
    click("#filter-unreconciled");
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLSelectElement>("#transaction-filter")?.value).toBe(
        "unreconciled",
      ),
    );
    expect(document.querySelector<HTMLInputElement>("#page-input")?.value).toBe("1");
    expect(document.querySelectorAll("tr[data-transaction]")).toHaveLength(75);
    expect(invoke).toHaveBeenCalledWith(
      "list_register",
      expect.objectContaining({ filter: "unreconciled", page: 1 }),
    );
    expect(document.querySelector(".reconciliation-card")?.textContent).toContain("75");
  });

  it("allows the summary filter when no operations are awaiting reconciliation", async () => {
    await openRegister({ transactions: [] });
    click("#filter-unreconciled");
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLSelectElement>("#transaction-filter")?.value).toBe(
        "unreconciled",
      ),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Aucune opération");
  });

  it("filters current-month credits and debits from their summary cards", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 15, 12));
    const entry = (id: string, date: string, amount: number) => ({
      id,
      accountId: "one",
      date,
      label: id,
      category: "Divers",
      amount,
      reconciled: false,
    });
    const invoke = await openRegister({
      transactions: [
        entry("Entrée du mois", "2027-01-01", 15),
        entry("Sortie du mois", "2027-01-02", -5),
        entry("Ancienne entrée", "2026-12-01", 30),
        entry("Ancienne sortie", "2026-12-02", -10),
      ],
    });
    click("#filter-month-credit");
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLSelectElement>("#transaction-filter")?.value).toBe(
        "month-credit",
      ),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Entrée du mois");
    expect(document.querySelector("tbody")?.textContent).not.toContain("Ancienne entrée");
    expect(invoke).toHaveBeenCalledWith(
      "list_register",
      expect.objectContaining({ filter: "month-credit", month: "2027-01", page: 1 }),
    );
    click("#filter-month-debit");
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLSelectElement>("#transaction-filter")?.value).toBe(
        "month-debit",
      ),
    );
    expect(document.querySelector("tbody")?.textContent).toContain("Sortie du mois");
    expect(document.querySelector("tbody")?.textContent).not.toContain("Ancienne sortie");
  });

  it("paginates filtered history with stable same-day ordering and cent-accurate balances", async () => {
    const entries = Array.from({ length: 205 }, (_, i) => ({
      id: `id-${String(i).padStart(3, "0")}`,
      accountId: "one",
      date: "2027-01-01",
      label: `Opération ${i}`,
      category: "Divers",
      amount: i % 2 ? -0.1 : 0.2,
      reconciled: false,
    }));
    await openRegister({ transactions: entries });
    expect(document.querySelectorAll("tr[data-transaction]")).toHaveLength(100);
    expect(document.querySelector("tbody tr")?.getAttribute("data-transaction")).toBe("id-204");
    expect(
      document.querySelector('tr[data-transaction="id-204"] .running-balance')?.textContent,
    ).toContain("110,40");
    click("#next-page");
    await vi.waitFor(() =>
      expect(document.querySelector("tbody tr")?.getAttribute("data-transaction")).toBe("id-104"),
    );
    expect(
      document.querySelector('tr[data-transaction="id-104"] .running-balance')?.textContent,
    ).toContain("105,40");
    const form = document.querySelector<HTMLFormElement>("#page-form")!;
    document.querySelector<HTMLInputElement>("#page-input")!.value = "3";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelectorAll("tr[data-transaction]")).toHaveLength(5),
    );
    expect(
      document.querySelector('tr[data-transaction="id-000"] .running-balance')?.textContent,
    ).toContain("100,20");
    const filter = document.querySelector<HTMLSelectElement>("#transaction-filter")!;
    filter.value = "debit";
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLInputElement>("#page-input")!.value).toBe("1"),
    );
    expect(document.querySelector(".table-footer")?.textContent).toContain("102");
    click("#next-page");
    await vi.waitFor(() =>
      expect(document.querySelectorAll("tr[data-transaction]")).toHaveLength(2),
    );
    expect(
      document.querySelector('tr[data-transaction="id-001"] .running-balance')?.textContent,
    ).toContain("100,10");
  });

  it("summarizes only the selected account's operations in the current local month", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 0, 15, 12));
    const entry = (id: string, accountId: string, date: string, amount: number) => ({
      id,
      accountId,
      date,
      amount,
      label: id,
      category: "Divers",
      reconciled: false,
    });
    await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 0, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 0, bank: "" },
      ],
      transactions: [
        entry("credit-1", "one", "2027-01-01", 0.1),
        entry("credit-2", "one", "2027-01-31", 0.2),
        entry("debit", "one", "2027-01-15", -12.5),
        entry("past-year", "one", "2026-01-15", 500),
        entry("previous-month", "one", "2026-12-31", -200),
        entry("next-month", "one", "2027-02-01", 300),
        entry("other-account", "two", "2027-01-15", 700),
      ],
    });
    const cards = () => document.querySelectorAll<HTMLElement>(".summary-card");
    expect(cards()[1].textContent).toContain("0,30");
    expect(cards()[1].textContent).toContain("2 opérations créditrices");
    expect(cards()[2].textContent).toContain("12,50");
    expect(cards()[2].textContent).toContain("1 opération débitrice");
    const filter = document.querySelector<HTMLSelectElement>("#transaction-filter")!;
    filter.value = "debit";
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    expect(cards()[1].textContent).toContain("0,30");
    click('[data-account="two"]');
    await vi.waitFor(() =>
      expect(document.querySelector(".page-heading h1")?.textContent).toBe("Épargne"),
    );
    expect(cards()[1].textContent).toContain("700,00");
    expect(cards()[1].textContent).toContain("1 opération créditrice");
    expect(cards()[2].textContent).toContain("0,00");
    expect(cards()[2].textContent).toContain("0 opérations débitrices");
  });

  it("creates a debit with a reference and refreshes the account balance", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 2, 1, 12));
    const invoke = await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Réparation";
    field(form, "date").value = "2027-01-03";
    field(form, "amount").value = "12,34 €";
    expect(field(form, "reference").maxLength).toBe(50);
    field(form, "reference").value = "REF-0012345";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Réparation"),
    );
    expect(invoke).toHaveBeenCalledWith("create_transaction", {
      transaction: expect.objectContaining({
        accountId: "one",
        amount: -1234,
        reference: "REF-0012345",
      }),
    });
    expect(document.querySelector(".balance-card")?.textContent).toContain("117,66");
    expect(document.querySelector(".account-item.active .account-balance")?.textContent).toContain(
      "117,66",
    );
  });

  it("rejects excessive or non-positive amounts before sending an operation", async () => {
    const invoke = await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Test plafond";
    for (const amount of ["1 000 000 000,01 €", "0", "-1"]) {
      field(form, "amount").value = amount;
      submit(form);
      expect(invoke).not.toHaveBeenCalledWith("create_transaction", expect.anything());
      expect(form.querySelector(".transaction-error")?.textContent).toBeTruthy();
    }
  });

  it("creates, edits, cancels and clears an operation comment safely", async () => {
    const invoke = await openRegister({ transactions: [], showTransactionComments: true });
    click("#new-transaction");
    let form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").value = "Test commentaire";
    field(form, "date").value = "2027-01-03";
    field(form, "amount").value = "12.34";
    field(form, "note").value = "  Note <importante>\nSeconde ligne  ";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector(".transaction-comment:not([hidden])")?.textContent).toContain(
        "Note <importante>",
      ),
    );
    expect(invoke).toHaveBeenCalledWith(
      "create_transaction",
      expect.objectContaining({
        transaction: expect.objectContaining({ note: "Note <importante>\nSeconde ligne" }),
      }),
    );
    expect(document.querySelector(".transaction-note > importante")).toBeNull();
    click("tr[data-transaction] .date-cell");
    form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(field(form, "note").value).toBe("Note <importante>\nSeconde ligne");
    field(form, "note").value = "Annulé";
    click(".cancel-editor");
    expect(document.querySelector(".transaction-note")?.textContent).not.toContain("Annulé");
    click("tr[data-transaction] .date-cell");
    form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "note").value = "Modifié";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector(".transaction-note")?.textContent).toBe("Modifié"),
    );
    click("tr[data-transaction] .date-cell");
    form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "note").value = "";
    submit(form);
    await vi.waitFor(() => expect(document.querySelector(".transaction-note")).toBeNull());
  });

  it("hides comments by default and applies the display preference to the register and search", async () => {
    const invoke = await openRegister({
      transactions: [
        {
          id: "debit",
          accountId: "one",
          date: "2027-01-01",
          bankDate: "2027-01-02",
          label: "Courses",
          category: "Alimentation",
          amount: -20,
          reconciled: true,
          note: "Marché du samedi",
        },
      ],
    });
    const { runMenuAction } = await import("../src/accounts");
    const comment = () => document.querySelector<HTMLElement>(".transaction-comment")!;
    expect(document.querySelector("#show-transaction-comments")).toBeNull();
    expect(comment().hidden).toBe(true);
    expect(document.querySelector(".date-cell .transaction-note")?.textContent).toContain("Banque");
    click('tr[data-transaction="debit"] .date-cell');
    const editor = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(field(editor, "note").value).toBe("Marché du samedi");
    click(".cancel-editor");

    document.querySelector<HTMLInputElement>("#transaction-search")!.value = "Marché du samedi";
    document.querySelector<HTMLSelectElement>("#transaction-search-scope")!.value = "all";
    submit(document.querySelector<HTMLFormElement>("#transaction-search-form")!);
    await vi.waitFor(() => expect(document.querySelector("[data-search-result]")).not.toBeNull());
    expect(comment().hidden).toBe(true);

    await runMenuAction("toggle-transaction-comments");
    expect(comment().hidden).toBe(false);
    expect(invoke).toHaveBeenCalledWith("set_show_transaction_comments", { show: true });
    click("[data-search-result]");
    await vi.waitFor(() =>
      expect(document.querySelector('[data-transaction="debit"]')).not.toBeNull(),
    );
    expect(comment().hidden).toBe(false);

    await runMenuAction("toggle-transaction-comments");
    expect(comment().hidden).toBe(true);
    expect(invoke).toHaveBeenCalledWith("set_show_transaction_comments", { show: false });
  });

  it("prefills only explicitly chosen payees and preserves manual changes", async () => {
    const invoke = await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    const label = field(form, "label");
    const amount = field(form, "amount") as HTMLInputElement;
    const type = field(form, "type");
    const category = field(form, "category");
    field(form, "date").value = "2027-01-03";
    label.focus();
    label.value = "Salaire";
    label.dispatchEvent(new Event("input"));
    const option = '#payee-suggestions [role="option"]';
    await vi.waitFor(() => expect(form.querySelector(option)?.textContent).toBe("Salaire"));
    expect(invoke).not.toHaveBeenCalledWith("payee_defaults", expect.anything());
    click(option);
    await vi.waitFor(() => expect(amount.value).toBe("50,00"));
    expect(type.value).toBe("credit");
    expect(category.value).toBe("Revenus");
    expect(field(form, "date").value).toBe("2027-01-03");
    expect(document.activeElement).toBe(amount);
    expect([amount.selectionStart, amount.selectionEnd]).toEqual([0, 5]);

    amount.value = "12,34";
    amount.dispatchEvent(new Event("input"));
    category.value = "Divers";
    category.dispatchEvent(new Event("change"));
    label.focus();
    label.value = "Courses";
    label.dispatchEvent(new Event("input"));
    expect(type.value).toBe("debit");
    (form.querySelector(option) as HTMLElement).scrollIntoView = vi.fn();
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    label.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await Promise.resolve();
    expect(invoke).toHaveBeenCalledWith("payee_defaults", { accountId: "one", label: "Courses" });
    expect(amount.value).toBe("12,34");
    expect(category.value).toBe("Divers");
  });

  it("ignores stale defaults and clears automatic values when typing a new payee", async () => {
    await openRegister();
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    const label = field(form, "label");
    const option = '#payee-suggestions [role="option"]';
    label.focus();
    await vi.waitFor(() => expect(form.querySelector(option)).toBeTruthy());
    click(option);
    label.value = "Autre";
    label.dispatchEvent(new Event("input"));
    await Promise.resolve();
    expect(field(form, "amount").value).toBe("");
    label.value = "Courses";
    label.dispatchEvent(new Event("input"));
    click(option);
    await vi.waitFor(() => expect(field(form, "amount").value).toBe("20,00"));
    label.value = "";
    label.dispatchEvent(new Event("input"));
    expect(field(form, "amount").value).toBe("");
  });

  it("suggests previous payees from other accounts while allowing a new label", async () => {
    const invoke = await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 0, bank: "" },
      ],
      transactions: [
        ...Array.from({ length: 1200 }, (_, i) => ({
          id: `payee-${i}`,
          accountId: "two",
          date: "2027-01-01",
          label: `Commerce ${i}`,
          category: "Divers",
          amount: -10,
          reconciled: false,
        })),
        {
          id: "other",
          accountId: "two",
          date: "2027-01-01",
          label: "Marché <bio>",
          category: "Divers",
          amount: -10,
          reconciled: false,
        },
      ],
    });
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "label").focus();
    expect(field(form, "label").getAttribute("aria-controls")).toBe("payee-suggestions");
    await vi.waitFor(() =>
      expect(
        [...form.querySelectorAll('#payee-suggestions [role="option"]')].map(
          (option) => option.textContent,
        ),
      ).toContain("Marché <bio>"),
    );
    const list = form.querySelector<HTMLElement>("#payee-suggestions")!;
    expect(list.children).toHaveLength(1201);
    const input = field(form, "label");
    input.value = "arche";
    input.dispatchEvent(new Event("input"));
    expect(list.children).toHaveLength(1);
    const match = list.firstElementChild as HTMLElement;
    match.scrollIntoView = vi.fn();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(input.getAttribute("aria-activedescendant")).toBe(match.id);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(input.value).toBe("Marché <bio>");
    expect(list.hidden).toBe(true);
    expect(invoke).toHaveBeenCalledWith("list_payees");
    field(form, "label").value = "Nouveau destinataire";
    field(form, "date").value = "2027-01-02";
    field(form, "amount").value = "5";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Nouveau destinataire"),
    );
    click("#new-transaction");
    document.querySelector<HTMLInputElement>('#transaction-form input[name="label"]')!.focus();
    await vi.waitFor(() =>
      expect(
        [...document.querySelectorAll('#payee-suggestions [role="option"]')].map(
          (option) => option.textContent,
        ),
      ).toContain("Nouveau destinataire"),
    );
  });

  it("suggests payees when editing without replacing the existing or typed label", async () => {
    const invoke = await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 0, bank: "" },
      ],
      transactions: [
        {
          id: "original",
          accountId: "one",
          date: "2027-01-01",
          label: "Libellé initial",
          category: "Divers",
          amount: -10,
          reconciled: false,
        },
        {
          id: "other",
          accountId: "two",
          date: "2027-01-02",
          label: "Marché <bio>",
          category: "Divers",
          amount: -5,
          reconciled: false,
        },
      ],
    });
    click('tr[data-transaction="original"] td.date-cell');
    const form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    expect(field(form, "label").value).toBe("Libellé initial");
    expect(field(form, "label").getAttribute("aria-controls")).toBe("edit-payee-suggestions");
    field(form, "label").value = "marche";
    field(form, "label").focus();
    await vi.waitFor(() =>
      expect(
        [...form.querySelectorAll('#edit-payee-suggestions [role="option"]')].map(
          (option) => option.textContent,
        ),
      ).toContain("Marché <bio>"),
    );
    expect(field(form, "label").value).toBe("marche");
    field(form, "label").value = "Nouveau libellé";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Nouveau libellé"),
    );
    expect(invoke).toHaveBeenCalledWith("update_transaction", {
      transaction: expect.objectContaining({ id: "original", label: "Nouveau libellé" }),
    });
  });

  it("treats an external transfer as a debit and disables internal transfers for one account", async () => {
    const invoke = await openRegister({ transactions: [] });
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    expect(form.querySelector<HTMLOptionElement>('option[value="transfer"]')!.disabled).toBe(true);
    field(form, "label").value = "Virement au propriétaire";
    field(form, "amount").value = "50";
    submit(form);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "create_transaction",
        expect.objectContaining({
          transaction: expect.objectContaining({
            label: "Virement au propriétaire",
            amount: -5000,
          }),
        }),
      ),
    );
    expect(invoke).not.toHaveBeenCalledWith("create_transfer", expect.anything());
  });

  it("restores ordinary fields when switching away from an internal transfer", async () => {
    await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 0, bank: "" },
      ],
    });
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    const type = field(form, "type");
    type.value = "transfer";
    type.dispatchEvent(new Event("change"));
    expect(field(form, "label").disabled).toBe(true);
    expect(field(form, "sourceId").disabled).toBe(false);
    type.value = "debit";
    type.dispatchEvent(new Event("change"));
    expect(field(form, "label").disabled).toBe(false);
    expect(field(form, "label").required).toBe(true);
    expect(field(form, "sourceId").disabled).toBe(true);
    expect(form.querySelector<HTMLElement>(".transaction-payee")!.hidden).toBe(false);
  });

  it("creates a linked transfer visible in both accounts and deletes both sides", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 2, 1, 12));
    const invoke = await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 200, bank: "" },
      ],
      transactions: [],
    });
    click("#new-transaction");
    const form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "type").value = "transfer";
    field(form, "type").dispatchEvent(new Event("change"));
    expect(form.querySelector<HTMLElement>(".transaction-payee")!.hidden).toBe(true);
    expect(field(form, "label").disabled).toBe(true);
    field(form, "destinationId").value = "one";
    field(form, "amount").value = "25.50";
    submit(form);
    expect(form.querySelector("[role=alert]")?.textContent).toContain("deux comptes différents");
    expect(invoke.mock.calls.filter(([command]) => command === "create_transfer")).toHaveLength(0);
    field(form, "destinationId").value = "two";
    field(form, "date").value = "2027-01-15";
    field(form, "note").value = "Épargne";
    field(form, "debitReference").value = "DEBIT-42";
    field(form, "creditReference").value = "CREDIT-42";
    expect(field(form, "debitReference").maxLength).toBe(50);
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Virement vers Épargne"),
    );
    expect(invoke).toHaveBeenCalledWith("create_transfer", {
      transfer: expect.objectContaining({
        sourceId: "one",
        destinationId: "two",
        amount: 2550,
        date: "2027-01-15",
        note: "Épargne",
        debitReference: "DEBIT-42",
        creditReference: "CREDIT-42",
      }),
    });
    expect(document.querySelector(".cheque-cell")?.textContent).toContain("DEBIT-42");
    expect(document.querySelector('[data-account="one"] .account-balance')?.textContent).toContain(
      "74,50",
    );
    expect(document.querySelector('[data-account="two"] .account-balance')?.textContent).toContain(
      "225,50",
    );
    click('[data-account="two"]');
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Virement depuis Principal"),
    );
    expect(document.querySelector(".cheque-cell")?.textContent).toContain("CREDIT-42");
    click("[data-delete]");
    expect(document.querySelector<HTMLDialogElement>("#delete-transaction-dialog")!.open).toBe(
      true,
    );
    expect(document.querySelector(".delete-confirmation-message")?.textContent).toBe(
      "Supprimer ce virement et ses deux opérations ?",
    );
    expect(invoke).not.toHaveBeenCalledWith("delete_transaction", expect.anything());
    expect(document.querySelector("tbody")?.textContent).toContain("Virement depuis Principal");
    click(".delete-cancel");
    click("[data-delete]");
    click(".delete-confirm");
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).not.toContain("Virement"),
    );
    expect(document.querySelector('[data-account="one"] .account-balance')?.textContent).toContain(
      "100,00",
    );
    expect(document.querySelector('[data-account="two"] .account-balance')?.textContent).toContain(
      "200,00",
    );
    vi.restoreAllMocks();
  });

  it("edits a linked transfer from the credited account and updates both balances", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 2, 1, 12));
    const invoke = await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 200, bank: "" },
      ],
      transactions: [],
    });
    click("#new-transaction");
    let form = document.querySelector<HTMLFormElement>("#transaction-form")!;
    field(form, "type").value = "transfer";
    field(form, "type").dispatchEvent(new Event("change"));
    field(form, "destinationId").value = "two";
    field(form, "amount").value = "25";
    field(form, "date").value = "2027-01-15";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Virement vers Épargne"),
    );
    click('[data-account="two"]');
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Virement depuis Principal"),
    );
    const transferRow = document.querySelector<HTMLTableRowElement>("tr[data-transaction]")!;
    transferRow.focus();
    transferRow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLFormElement>(".transfer-editor")).not.toBeNull(),
    );
    form = document.querySelector<HTMLFormElement>(".transfer-editor")!;
    expect(form.closest(".transaction-editor-panel")?.querySelector("h2")?.textContent).toBe(
      "Modifier le virement",
    );
    expect(document.querySelector<HTMLElement>(".summary-grid")!.hidden).toBe(true);
    expect(document.activeElement).toBe(field(form, "sourceId"));
    field(form, "destinationId").value = "one";
    submit(form);
    expect(form.querySelector(".editor-error")?.textContent).toContain("deux comptes différents");
    expect(invoke).not.toHaveBeenCalledWith("update_transfer", expect.anything());
    field(form, "destinationId").value = "two";
    expect(field(form, "sourceId").value).toBe("one");
    expect(field(form, "destinationId").value).toBe("two");
    field(form, "amount").value = "40";
    field(form, "debitReference").value = "Réf débit";
    field(form, "creditReference").value = "Réf crédit";
    field(form, "date").value = "2027-02-01";
    click(".transfer-editor .add-category");
    const categoryForm = document.querySelector<HTMLFormElement>("#quick-category-form")!;
    field(categoryForm, "name").value = "Transferts";
    submit(categoryForm);
    await vi.waitFor(() => expect(field(form, "category").value).toBe("Transferts"));
    expect(field(form, "amount").value).toBe("40");
    submit(form);
    await vi.waitFor(() =>
      expect(
        document.querySelector('[data-account="two"] .account-balance')?.textContent,
      ).toContain("240,00"),
    );
    expect(document.querySelector('[data-account="one"] .account-balance')?.textContent).toContain(
      "60,00",
    );
    expect(invoke).toHaveBeenCalledWith("update_transfer", {
      transfer: expect.objectContaining({
        sourceId: "one",
        destinationId: "two",
        amount: 4000,
        date: "2027-02-01",
        category: "Transferts",
        debitReference: "Réf débit",
        creditReference: "Réf crédit",
      }),
    });
    expect(document.querySelector("tbody")?.textContent).toContain("Réf crédit");
    click('[data-account="one"]');
    await vi.waitFor(() =>
      expect(document.querySelector(".page-heading h1")?.textContent).toBe("Principal"),
    );
    await vi.waitFor(() => expect(document.querySelector("tbody")?.textContent).toContain("40,00"));
    expect(document.querySelector("tbody")?.textContent).toContain("Réf débit");
    click("tbody tr[data-transaction] .date-cell");
    await vi.waitFor(() => expect(document.querySelector(".transfer-editor")).not.toBeNull());
    expect(
      field(document.querySelector<HTMLFormElement>(".transfer-editor")!, "amount").value,
    ).toBe("40,00");
    click(".transfer-editor .cancel-editor");
    expect(document.querySelector(".transfer-editor")).toBeNull();
    expect(document.querySelector<HTMLElement>(".summary-grid")!.hidden).toBe(false);
  });

  it("shows current balances for all accounts and updates them after editing and deleting", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2027, 2, 1, 12));
    await openRegister({
      accounts: [
        { id: "one", name: "Principal", kind: "Compte courant", openingBalance: 100, bank: "" },
        { id: "two", name: "Épargne", kind: "Épargne", openingBalance: 200, bank: "" },
      ],
      transactions: [
        {
          id: "debit",
          accountId: "one",
          date: "2027-01-01",
          label: "Courses",
          category: "Alimentation",
          amount: -20,
          reconciled: false,
        },
        {
          id: "other",
          accountId: "two",
          date: "2027-01-02",
          label: "Intérêts",
          category: "Divers",
          amount: 25,
          reconciled: false,
        },
      ],
    });
    const balance = (id: string) =>
      document.querySelector(`[data-account="${id}"] .account-balance`)?.textContent;
    expect(balance("one")).toContain("80,00");
    expect(balance("two")).toContain("225,00");
    click('tr[data-transaction="debit"] td.date-cell');
    const form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "amount").value = "30";
    submit(form);
    await vi.waitFor(() => expect(balance("one")).toContain("70,00"));
    click('[data-delete="debit"]');
    click(".delete-confirm");
    await vi.waitFor(() => expect(balance("one")).toContain("100,00"));
    expect(balance("two")).toContain("225,00");
  });

  it("edits a transaction and restores the summary after saving or cancelling", async () => {
    const invoke = await openRegister();
    click('tr[data-transaction="debit"] td.date-cell');
    expect(document.querySelector<HTMLElement>(".summary-grid")?.hidden).toBe(true);
    let form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "label").value = "Courses modifiées";
    field(form, "amount").value = "30";
    submit(form);
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Courses modifiées"),
    );
    expect(invoke).toHaveBeenCalledWith("update_transaction", {
      transaction: expect.objectContaining({
        id: "debit",
        amount: -3000,
        label: "Courses modifiées",
      }),
    });
    expect(document.querySelector<HTMLElement>(".summary-grid")?.hidden).toBe(false);
    click('tr[data-transaction="debit"] td.date-cell');
    form = document.querySelector<HTMLFormElement>(".transaction-editor")!;
    field(form, "label").value = "Annulé";
    click(".cancel-editor");
    expect(document.querySelector(".transaction-editor")).toBeNull();
    expect(document.querySelector<HTMLElement>(".summary-grid")?.hidden).toBe(false);
    expect(document.querySelector("tbody")?.textContent).not.toContain("Annulé");
    expect(invoke.mock.calls.filter(([command]) => command === "update_transaction")).toHaveLength(
      1,
    );
  });

  it("filters, reconciles and deletes operations while retaining running balances", async () => {
    const invoke = await openRegister();
    const filter = document.querySelector<HTMLSelectElement>("#transaction-filter")!;
    filter.value = "unreconciled";
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    expect(document.querySelector("tbody")?.textContent).toContain("Courses");
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).not.toContain("Salaire"),
    );
    expect(
      document.querySelector('tr[data-transaction="debit"] .running-balance')?.textContent,
    ).toContain("80,00");
    click('[data-reconcile="debit"]');
    await vi.waitFor(() =>
      expect(document.querySelector("tbody")?.textContent).toContain("Aucune opération"),
    );
    expect(invoke).toHaveBeenCalledWith("toggle_transaction_reconciliation", { id: "debit" });
    const reset = document.querySelector<HTMLSelectElement>("#transaction-filter")!;
    reset.value = "all";
    reset.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.waitFor(() =>
      expect(document.querySelector('[data-reconcile="debit"]')?.textContent).toBe("P"),
    );
    click('[data-delete="debit"]');
    click(".delete-confirm");
    await vi.waitFor(() =>
      expect(document.querySelector('tr[data-transaction="debit"]')).toBeNull(),
    );
    expect(invoke).toHaveBeenCalledWith("delete_transaction", { id: "debit" });
    expect(document.querySelector("tbody")?.textContent).toContain("Salaire");
  });
});
