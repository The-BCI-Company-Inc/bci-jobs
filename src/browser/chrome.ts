import { find } from "./dom.ts";
import { NO_SEARCH, toggleMail } from "./mail-panel.ts";

const subscribeButton = find(HTMLButtonElement, "#subBtn");
subscribeButton.addEventListener("click", (event) => {
  event.stopPropagation();
  toggleMail(subscribeButton, NO_SEARCH);
});
