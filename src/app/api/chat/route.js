import { streamAgentChat } from "@/agent/server/stream-chat";

export function POST(request) {
  return streamAgentChat(request);
}
