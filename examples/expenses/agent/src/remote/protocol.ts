import { z } from "zod";
import { AGENTS } from "../types";

const agent = z.enum(AGENTS);
const account = z.object({
  status: z.enum(["checking", "signedOut", "signedIn", "signingIn", "error"]),
  label: z.string().nullable(),
  plan: z.string().nullable(),
  url: z.url({ protocol: /^https$/ }).nullable(),
  needsCode: z.boolean(),
  error: z.string().nullable(),
});
const models = z.array(z.object({ id: z.string(), title: z.string() }));

/** 원격 서버가 PC의 연결기에 보내는 메시지. 연결기는 이 밖의 것을 실행하지 않는다. */
export const toConnector = z.discriminatedUnion("type", [
  z.object({ type: z.literal("turn"), id: z.string(), agent, model: z.string().nullable(), text: z.string() }),
  z.object({ type: z.literal("abort"), id: z.string() }),
  z.object({ type: z.literal("models"), id: z.string(), agent }),
  z.object({ type: z.literal("reset") }),
  // 로그아웃은 원격에서 요청할 수 없다.
  z.object({ type: z.literal("account"), agent, action: z.enum(["check", "login", "code", "cancel"]), code: z.string().max(2048).optional() }),
  z.object({ type: z.literal("tool.result"), id: z.string(), text: z.string(), isError: z.boolean() }),
]);

export const toRelay = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hello"), agents: z.array(agent), signIn: z.boolean() }),
  z.object({ type: z.literal("accounts"), accounts: z.partialRecord(agent, account) }),
  z.object({ type: z.literal("delta"), id: z.string(), text: z.string() }),
  z.object({ type: z.literal("notice"), id: z.string(), text: z.string() }),
  z.object({ type: z.literal("done"), id: z.string(), error: z.string().nullable() }),
  z.object({ type: z.literal("models.result"), id: z.string(), models, error: z.string().nullable() }),
  z.object({ type: z.literal("tool.call"), id: z.string(), turn: z.string(), name: z.string(), args: z.unknown().optional() }),
]);

export type ToConnector = z.infer<typeof toConnector>;
export type ToRelay = z.infer<typeof toRelay>;
export const MAX_MESSAGE = 1 << 20;
/** 승인을 기다리는 동안 프록시가 유휴 연결을 끊지 않도록 보내는 주기 */
export const PING_MS = 30_000;
