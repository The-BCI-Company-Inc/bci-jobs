let lastInputWasKey = false;

addEventListener("keydown", () => {
  lastInputWasKey = true;
});
addEventListener("pointerdown", () => {
  lastInputWasKey = false;
});

function transitionOf(event: Event): ViewTransition | null {
  if ("viewTransition" in event && event.viewTransition instanceof ViewTransition) {
    return event.viewTransition;
  }
  return null;
}

function navigationTypeOf(event: Event): string {
  if ("activation" in event && typeof event.activation === "object" && event.activation !== null && "navigationType" in event.activation) {
    return String(event.activation.navigationType);
  }
  return "push";
}

addEventListener("pageswap", (event) => {
  const transition = transitionOf(event);
  if (transition === null) {
    return;
  }
  transition.types.add(navigationTypeOf(event) === "traverse" ? "back" : "forward");
  if (lastInputWasKey) {
    transition.types.add("keys");
  }
});

addEventListener("pagereveal", (event) => {
  const transition = transitionOf(event);
  if (transition === null) {
    return;
  }
  transition.types.add(navigationTypeOf(event) === "traverse" ? "back" : "forward");
  if (lastInputWasKey) {
    transition.types.add("keys");
  }
});
