import { wwwRedirect } from "./www-redirect.ts";

export default {
  fetch(request: Request): Response {
    return wwwRedirect(request);
  },
};
