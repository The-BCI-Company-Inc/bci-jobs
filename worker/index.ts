import { collect } from "./collect.ts";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return env.ASSETS.fetch(request);
  },
  scheduled(controller: ScheduledController, env: Env, context: ExecutionContext): void {
    context.waitUntil(collect(env.DB, new Date(controller.scheduledTime).toISOString()));
  },
};
