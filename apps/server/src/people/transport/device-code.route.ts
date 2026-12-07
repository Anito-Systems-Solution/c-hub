import { ChubError, type Logger } from "@chub/core";
import { type FastifyRequest } from "fastify";
import { type RouteRegistration } from "../../shared/http-server.js";
import { deviceCodeLifetimeSeconds, type DeviceLogin } from "../domain/device-authorization.js";
import { type Person } from "../domain/person.js";
import { type PersonStore } from "../domain/person-store.port.js";
import { displayApprovalCode } from "../domain/user-code.js";

/** What the device login routes need. */
export interface DeviceRouteOptions {
  login: DeviceLogin;
  people: Pick<PersonStore, "findById">;
  /** The signed-in Person of a request's session cookie (never a CLI token), or throws CHUB_E_UNAUTHENTICATED. */
  personOf: (request: FastifyRequest) => Promise<Person>;
  logger: Logger;
  /** CHUB_PUBLIC_URL, without a trailing slash. */
  publicUrl: string;
}

const maxMachineNameLength = 200;

/** A required, non-empty string field of a JSON body, or CHUB_E_VALIDATION. */
export function stringField(body: unknown, name: string, maxLength = 1000): string {
  const value: unknown =
    typeof body === "object" && body !== null ? (body as Record<string, unknown>)[name] : undefined;
  if (typeof value !== "string" || value.trim() === "" || value.length > maxLength)
    throw new ChubError("CHUB_E_VALIDATION", {
      message: `The body needs "${name}": a non-empty string of at most ${String(maxLength)} characters.`,
    });
  return value.trim();
}

/**
 * `POST /v1/auth/device` `{ machine_name }`: starts a `chub login` (RFC 8628 §3.2). The CLI keeps the device code and
 * polls with it; the Person opens `verification_uri_complete` to approve. Neither code reaches a log line.
 */
export function deviceCodeRoute(options: DeviceRouteOptions): RouteRegistration {
  const { login, logger, publicUrl } = options;
  return (server) => {
    server.post("/v1/auth/device", async (request) => {
      const machineName = stringField(request.body, "machine_name", maxMachineNameLength);
      const issued = await login.issue(machineName);
      const approvalCode = displayApprovalCode(issued.approvalCode);
      logger.info("device.code_issued", { correlation_id: request.id, machine_name: machineName });
      return {
        device_code: issued.deviceCode,
        user_code: approvalCode,
        verification_uri: `${publicUrl}/device`,
        verification_uri_complete: `${publicUrl}/device?code=${approvalCode}`,
        interval: issued.intervalSeconds,
        expires_in: deviceCodeLifetimeSeconds,
      };
    });
  };
}
