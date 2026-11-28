export interface PostRequest {
  readonly title: string;
  readonly kind: string;
  readonly email: string;
  readonly lab: string;
  readonly deadline: string;
  readonly apply: string;
  readonly description: string;
}

export interface PostResult {
  readonly accepted: boolean;
  readonly field: string;
  readonly message: string;
}

export type Post = (request: PostRequest) => Promise<PostResult>;

const FAILED: PostResult = { accepted: false, field: "", message: "The form could not be sent. Check your connection and try again." };

export const post: Post = async (request) => {
  try {
    const response = await fetch("/api/post", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request) });
    const answer: unknown = await response.json();
    if (typeof answer !== "object" || answer === null) {
      return FAILED;
    }
    const field = "field" in answer && typeof answer.field === "string" ? answer.field : "";
    const message = "message" in answer && typeof answer.message === "string" ? answer.message : "";
    return { accepted: response.ok, field, message: message === "" && !response.ok ? FAILED.message : message };
  } catch {
    return FAILED;
  }
};
