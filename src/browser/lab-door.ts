import { post } from "../adapters/lab-post.ts";
import { escapeHtml } from "../core/markup.ts";
import { find, findAll } from "./dom.ts";

const form = find(HTMLFormElement, "#doorForm");
const error = find(HTMLElement, "#doorErr");
const send = find(HTMLButtonElement, "#doorSend");
const kinds = findAll(HTMLInputElement, 'input[name="kind"]', form);

function value(name: string): string {
  const field = form.elements.namedItem(name);
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field.value.trim() : "";
}

function chosenKind(): string {
  return kinds.find((input) => input.checked)?.value ?? "";
}

function show(message: string, field: string): void {
  error.textContent = message;
  error.hidden = message === "";
  for (const input of findAll(HTMLElement, "[aria-invalid]", form)) {
    input.removeAttribute("aria-invalid");
  }
  const target = form.elements.namedItem(field);
  if (target instanceof HTMLElement) {
    target.setAttribute("aria-invalid", "true");
    target.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  show("", "");
  send.disabled = true;
  const request = { title: value("title"), kind: chosenKind(), email: value("email"), lab: value("lab"), deadline: value("deadline"), apply: value("apply"), description: value("description") };
  void post(request).then((result) => {
    if (!result.accepted) {
      send.disabled = false;
      show(result.message, result.field);
      return;
    }
    const sent = find(HTMLElement, "#doorSent");
    sent.innerHTML = `<h1>Check your email</h1><p>We sent a link to <b>${escapeHtml(request.email.toLowerCase())}</b>. Open it to put the role on bci.jobs.</p>`;
    form.hidden = true;
    sent.hidden = false;
    sent.scrollIntoView({ block: "start" });
  });
});
