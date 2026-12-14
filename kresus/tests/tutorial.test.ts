// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { click, field, openRegister, submit } from "./register-fixtures";

const next = () => click(".driver-popover-next-btn");
const skip = () => click(".driver-popover-close-btn");
const title = () => document.querySelector(".driver-popover-title")?.textContent;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  document.body.innerHTML = '<div id="app"></div>';
});

afterEach(async () => {
  (await import("../src/tutorial")).pauseTutorial();
  vi.doUnmock("@tauri-apps/api/core");
});

it("keeps the register tour after skipping setup and completes it once", async () => {
  await openRegister({ firstRun: true, accounts: [], transactions: [] });
  expect(title()).toBe("Bienvenue dans Kresus");
  next();
  expect(document.querySelector("#empty-add-account.driver-active-element")).toBeTruthy();
  click(".driver-popover-prev-btn");
  expect(title()).toBe("Bienvenue dans Kresus");
  skip();
  const form = document.querySelector<HTMLFormElement>("#account-form")!;
  field(form, "name").value = "Courant";
  submit(form);
  await vi.waitFor(() => expect(title()).toBe("Passer d’un compte à l’autre"));
  for (const selector of [
    ".sidebar-accounts",
    ".register-table",
    "#new-transaction",
    "#bank-import",
    "#start-reconciliation",
    "#schedules-nav",
  ]) {
    expect(document.querySelector(selector + ".driver-active-element")).toBeTruthy();
    next();
  }
  expect(title()).toBeUndefined();
  const { reloadDatabase } = await import("../src/accounts");
  await reloadDatabase(null);
  expect(title()).toBeUndefined();
});

it("resumes setup after restart and dismisses it with Escape", async () => {
  await openRegister({ firstRun: true, accounts: [] });
  next();
  next();
  expect(title()).toBe("Reprendre vos données Money");
  (await import("../src/tutorial")).pauseTutorial();
  vi.resetModules();
  await openRegister({ accounts: [] });
  expect(title()).toBe("Reprendre vos données Money");
  window.dispatchEvent(new KeyboardEvent("keyup", { key: "Escape" }));
  expect(title()).toBeUndefined();
  (await import("../src/tutorial")).resumeTutorial();
  expect(title()).toBeUndefined();
});

it("leaves existing installations alone and replays either tour from Help", async () => {
  await openRegister();
  expect(title()).toBeUndefined();
  const { runMenuAction } = await import("../src/accounts");
  await runMenuAction("tour-setup");
  next();
  expect(document.querySelector(".add-account.driver-active-element")).toBeTruthy();
  skip();
  await runMenuAction("tour-register");
  expect(title()).toBe("Passer d’un compte à l’autre");
  skip();
});

it("starts the register tour for an imported database and remembers dismissal across files", async () => {
  const invoke = await openRegister({ firstRun: true, accounts: [], transactions: [] });
  next();
  next();
  next();
  expect(title()).toBeUndefined();
  for (const id of ["one", "two"]) {
    await invoke("create_account", {
      account: { id, name: id, kind: "Compte courant", openingBalance: 0, bank: "" },
    });
  }
  const { reloadDatabase } = await import("../src/accounts");
  await reloadDatabase("/tmp/import.kresus");
  expect(title()).toBe("Passer d’un compte à l’autre");
  skip();
  await reloadDatabase("/tmp/other.kresus");
  expect(title()).toBeUndefined();
});
