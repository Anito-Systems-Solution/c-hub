import { ChubError, type ChubErrorCode } from "@chub/core";
import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { type DeviceRouteOptions, stringField } from "./device-code.route.js";

/**
 * A refused poll, RFC 8628 §3.5's shape so any device-flow client understands it: `error` is the RFC's code. The two
 * final refusals also carry chub's CHUB_E_* code, message and hint; every one carries the correlation id.
 */
function refusal(request: FastifyRequest, error: string, extra: Record<string, unknown> = {}) {
  return { error, ...extra, correlation_id: request.id };
}

function finalRefusal(request: FastifyRequest, error: string, code: ChubErrorCode) {
  const { message, hint } = new ChubError(code);
  return refusal(request, error, { error_description: message, code, hint });
}

/**
 * `POST /v1/auth/device/token` `{ device_code }`: the CLI's poll. `authorization_pending` until the Person decides,
 * `slow_down` when polled faster than the interval, `expired_token` or `access_denied` at the end, and once approved,
 * a new CLI token, handed out once. The token never reaches a log line.
 */
export function deviceTokenRoute(options: DeviceRouteOptions): RouteRegistration {
  const { login, people, logger } = options;
  return (server) => {
    server.post("/v1/auth/device/token", async (request, reply) => {
      const outcome = await login.poll(stringField(request.body, "device_code"));
      const refuse = (body: Record<string, unknown>) => {
        if (outcome.kind === "expired" || outcome.kind === "denied")
          logger.info("device.token_refused", { correlation_id: request.id, reason: outcome.kind });
        return reply.code(400).send(body);
      };
      switch (outcome.kind) {
        case "pending":
          return refuse(refusal(request, "authorization_pending"));
        case "slow_down":
          return refuse(refusal(request, "slow_down", { interval: outcome.intervalSeconds }));
        case "expired":
          return refuse(finalRefusal(request, "expired_token", "CHUB_E_DEVICE_CODE_EXPIRED"));
        case "denied":
          return refuse(finalRefusal(request, "access_denied", "CHUB_E_DEVICE_CODE_DENIED"));
        case "approved": {
          const person = await people.findById(outcome.personId);
          if (person === undefined) throw new ChubError("CHUB_E_UNAUTHENTICATED");
          logger.info("device.token_issued", { correlation_id: request.id, person_id: person.id });
          return {
            access_token: outcome.cliToken,
            token_type: "bearer",
            person: { login: person.login, name: person.name },
          };
        }
      }
    });
  };
}
