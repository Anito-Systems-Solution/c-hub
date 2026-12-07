import { ChubError } from "@chub/core";
import { type RouteRegistration } from "../../shared/http-server.js";
import { type DeviceDecision } from "../domain/device-authorization.js";
import { displayApprovalCode } from "../domain/user-code.js";
import { type DeviceRouteOptions, stringField } from "./device-code.route.js";

const events: Record<DeviceDecision, string> = { approved: "device.approved", denied: "device.denied" };

/**
 * The `/device` page's calls, for a signed-in Person: `GET /v1/auth/device?code=` shows which machine asks, and
 * `POST /v1/auth/device/approve|deny` `{ user_code }` decides. A code that isn't pending any more (decided, expired or
 * unknown) is CHUB_E_DEVICE_CODE_EXPIRED. The `code` query value is blanked in request logs (http-server.ts).
 */
export function deviceDecisionRoutes(options: DeviceRouteOptions): RouteRegistration {
  const { login, personOf, logger } = options;
  const decide = (decision: DeviceDecision, path: string): RouteRegistration => {
    return (server) => {
      server.post(path, async (request, reply) => {
        const person = await personOf(request);
        const decided = await login.decide(stringField(request.body, "user_code", 20), decision, person.id);
        if (!decided) throw new ChubError("CHUB_E_DEVICE_CODE_EXPIRED");
        logger.info(events[decision], { correlation_id: request.id, person_id: person.id });
        return reply.code(204).send();
      });
    };
  };
  const show: RouteRegistration = (server) => {
    server.get<{ Querystring: { code?: string } }>("/v1/auth/device", async (request) => {
      await personOf(request);
      const pending = await login.pending(request.query.code ?? "");
      if (pending === undefined) throw new ChubError("CHUB_E_DEVICE_CODE_EXPIRED");
      return { user_code: displayApprovalCode(pending.approvalCode), machine_name: pending.machineName };
    });
  };
  return (server) => {
    show(server);
    decide("approved", "/v1/auth/device/approve")(server);
    decide("denied", "/v1/auth/device/deny")(server);
  };
}
