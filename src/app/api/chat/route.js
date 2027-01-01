import { streamAgentChat } from "@/agent/server/stream-chat";

export const maxDuration = 60;

export function POST(request) {
  return streamAgentChat(request);
}
