import { afterEach, expect, it, type Mock, mock, spyOn } from "bun:test";

import { sendEmail } from "../lib/email";
import { announceErrors } from "./jobs";
import { telemetryService } from "./service";

const send = sendEmail as unknown as Mock<typeof sendEmail>;

const error = (id: string, returnedAt: Date | null = null) =>
  ({ id, code: `code.${id}`, name: "TypeError", message: "", returnedAt }) as never;

afterEach(() => {
  mock.restore();
  send.mockReset();
});

it("sends one email with everything, then remembers it", async () => {
  spyOn(telemetryService, "unannouncedErrors").mockResolvedValue([error("a"), error("b", new Date())]);
  spyOn(telemetryService, "adminEmails").mockResolvedValue(["admin@test.localhost"]);
  const remember = spyOn(telemetryService, "markAnnounced").mockResolvedValue();

  await announceErrors();
  expect(send).toHaveBeenCalledTimes(1);
  const [to, subject, , text] = send.mock.calls[0]!;
  expect(to).toBe("admin@test.localhost");
  expect(subject).toBe("2 new errors");
  expect(text).toContain("code.a, new");
  expect(text).toContain("code.b, came back");
  expect(text).toContain("https://app.test.localhost/admin/errors");
  expect(remember).toHaveBeenCalledWith(["a", "b"]);
});

it("tries again when the mail server is down", async () => {
  spyOn(telemetryService, "unannouncedErrors").mockResolvedValue([error("a")]);
  spyOn(telemetryService, "adminEmails").mockResolvedValue(["admin@test.localhost"]);
  const remember = spyOn(telemetryService, "markAnnounced").mockResolvedValue();
  send.mockRejectedValueOnce(new Error("down"));

  await expect(announceErrors()).rejects.toThrow("down");
  expect(remember).not.toHaveBeenCalled();
});

it("doesn't repeat the email for everyone because of one bad address", async () => {
  spyOn(telemetryService, "unannouncedErrors").mockResolvedValue([error("a")]);
  spyOn(telemetryService, "adminEmails").mockResolvedValue(["gone@test.localhost", "admin@test.localhost"]);
  const remember = spyOn(telemetryService, "markAnnounced").mockResolvedValue();
  send.mockRejectedValueOnce(new Error("no such mailbox"));

  await announceErrors();
  expect(send).toHaveBeenCalledTimes(2);
  expect(remember).toHaveBeenCalledWith(["a"]);
});

it("sends nothing without news or without an admin", async () => {
  const errors = spyOn(telemetryService, "unannouncedErrors").mockResolvedValue([]);
  spyOn(telemetryService, "adminEmails").mockResolvedValue([]);
  await announceErrors();
  errors.mockResolvedValue([error("a")]);
  await announceErrors();
  expect(send).not.toHaveBeenCalled();
});
