import { invoke } from "@tauri-apps/api/core";
import { escapeHtml } from "./format";
import { TEXT_NAME_LIMIT } from "./text-limits";

export function payeeField(id: string, value = "", placeholder = "") {
  return `
    <div class="transaction-payee">
      <label>Tiers<input name="label" required maxlength="${TEXT_NAME_LIMIT}" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}"></label>
      <div id="${id}" class="payee-suggestions" role="listbox" aria-label="Suggestions de tiers" hidden></div>
    </div>`;
}

const normalize = (value: string) =>
  value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const loads = new WeakMap<HTMLElement, AbortController>();

export async function loadPayeeSuggestions(list: HTMLElement, onChoose?: (label: string) => void) {
  loads.get(list)?.abort();
  const controller = new AbortController();
  loads.set(list, controller);
  const { signal } = controller;
  const input = list.parentElement!.querySelector("input")!;
  let active = -1;
  let payees: string[] = [];
  let open = document.activeElement === input;

  function close() {
    open = false;
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function show() {
    open = true;
    const query = normalize(input.value);
    const matches = payees.filter((name) => normalize(name).includes(query));
    list.replaceChildren(
      ...matches.map((name, index) => {
        const option = document.createElement("div");
        option.id = `${list.id}-${index}`;
        option.setAttribute("role", "option");
        option.textContent = name;
        return option;
      }),
    );
    active = -1;
    list.scrollTop = 0;
    input.removeAttribute("aria-activedescendant");
    list.hidden = !matches.length;
    input.setAttribute("aria-expanded", String(!list.hidden));
  }

  function choose(option: Element) {
    input.value = option.textContent ?? "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    close();
    onChoose?.(input.value);
  }

  list.hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
  input.addEventListener("focus", show, { signal });
  input.addEventListener(
    "click",
    () => {
      if (list.hidden) show();
    },
    { signal },
  );
  input.addEventListener("input", show, { signal });
  input.addEventListener("blur", close, { signal });
  list.addEventListener("mousedown", (event) => event.preventDefault(), { signal });
  list.addEventListener(
    "click",
    (event) => {
      const option = (event.target as Element).closest('[role="option"]');
      if (option) choose(option);
    },
    { signal },
  );
  input.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape" && !list.hidden) {
        event.preventDefault();
        event.stopPropagation();
        close();
      } else if (event.key === "Enter" && active >= 0) {
        event.preventDefault();
        choose(list.children[active]!);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (list.hidden) show();
        if (list.hidden) return;
        event.preventDefault();
        list.children[active]?.removeAttribute("aria-selected");
        const last = list.children.length - 1;
        active =
          event.key === "ArrowDown"
            ? Math.min(last, active + 1)
            : active < 0
              ? last
              : Math.max(0, active - 1);
        const option = list.children[active]!;
        option.setAttribute("aria-selected", "true");
        input.setAttribute("aria-activedescendant", option.id);
        option.scrollIntoView({ block: "nearest" });
      }
    },
    { signal },
  );

  try {
    payees = await invoke<string[]>("list_payees");
    if (!signal.aborted && open) show();
  } catch (error) {
    console.error("Impossible de charger les suggestions de tiers.", error);
  }
}
